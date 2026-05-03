import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, Input, InputNumber, Select, Space, Switch, Typography, message } from 'antd';
import { supabase } from '@/lib/supabase';
import { ensureRealtimeAuthFromSession } from '@/lib/realtime-auth';
import { toErrorMessage } from '@/lib/supabase-error';
import { useRealtimeDebouncedFn } from '@/lib/realtime-debounce';

const { Text } = Typography;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type CustomFieldHostKind = 'task' | 'project' | 'task_comment';

type Def = {
  id: string;
  internal_code: string;
  display_label: string;
  data_shape: string;
  choice_options: Json;
  is_mandatory: boolean;
  list_position: number;
  parent_definition_id: string | null;
};

type ValRow = { id: string; definition_id: string; value: Json };

export type WorkspaceCustomFieldsPanelProps = {
  workspaceId: string;
  /** `tasks.id` | `projects.id` | `task_thread_messages.id` */
  hostRecordId: string;
  appliesTo: CustomFieldHostKind;
  editorUserId: string;
  /** Optional section title (English UI). */
  sectionTitle?: string;
};

function parseChoices(raw: Json): { value: string; label: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => {
      if (x && typeof x === 'object' && 'value' in x && 'label' in x) {
        return { value: String((x as { value: unknown }).value), label: String((x as { label: unknown }).label) };
      }
      if (typeof x === 'string') return { value: x, label: x };
      return null;
    })
    .filter((x): x is { value: string; label: string } => !!x);
}

function valueToControl(shape: string, raw: Json | undefined): unknown {
  if (raw === null || raw === undefined) {
    if (shape === 'boolean') return false;
    if (shape === 'number') return undefined;
    if (shape === 'multi_select') return [];
    return '';
  }
  if (shape === 'multi_select' && Array.isArray(raw)) return raw.map(String);
  if (shape === 'json' && typeof raw === 'object') return JSON.stringify(raw, null, 2);
  return raw as unknown;
}

function controlToJsonb(shape: string, v: unknown): Json {
  switch (shape) {
    case 'subform':
      return (v ?? {}) as Json;
    case 'number':
      return (v === '' || v === undefined || v === null ? null : Number(v)) as unknown as Json;
    case 'boolean':
      return Boolean(v) as unknown as Json;
    case 'multi_select':
      return (Array.isArray(v) ? v : []) as unknown as Json;
    case 'json': {
      const s = String(v ?? '').trim();
      if (!s) return {} as Json;
      try {
        return JSON.parse(s) as Json;
      } catch {
        return { _parseError: true, raw: s } as unknown as Json;
      }
    }
    default:
      return (v === '' || v === undefined ? null : String(v)) as unknown as Json;
  }
}

function readSubformFields(raw: Json | undefined): Record<string, Json> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const o = raw as { fields?: unknown };
  if (o.fields && typeof o.fields === 'object' && !Array.isArray(o.fields)) {
    return o.fields as Record<string, Json>;
  }
  return {};
}

function wrapSubformFields(fields: Record<string, Json>): Json {
  return { fields } as Json;
}

export function WorkspaceCustomFieldsPanel({
  workspaceId,
  hostRecordId,
  appliesTo,
  editorUserId,
  sectionTitle = 'Custom fields',
}: WorkspaceCustomFieldsPanelProps) {
  const [allDefs, setAllDefs] = useState<Def[]>([]);
  const [valuesByDef, setValuesByDef] = useState<Map<string, ValRow>>(new Map());
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: d1, error: e1 } = await supabase
      .from('workspace_field_definitions')
      .select(
        'id, internal_code, display_label, data_shape, choice_options, is_mandatory, list_position, parent_definition_id',
      )
      .eq('workspace_id', workspaceId)
      .eq('applies_to', appliesTo)
      .is('retired_at', null)
      .order('list_position', { ascending: true });

    if (e1) {
      if (
        e1.message.includes('workspace_field_definitions') ||
        e1.message.includes('parent_definition_id') ||
        e1.message.includes('task_comment')
      ) {
        setAllDefs([]);
        setValuesByDef(new Map());
        setLoading(false);
        return;
      }
      message.error(toErrorMessage(e1, 'Could not load field definitions.'));
      setLoading(false);
      return;
    }

    const list = (d1 ?? []) as Def[];
    setAllDefs(list);

    if (!list.length) {
      setValuesByDef(new Map());
      setLoading(false);
      return;
    }

    const { data: d2, error: e2 } = await supabase
      .from('workspace_field_values')
      .select('id, definition_id, value')
      .eq('workspace_id', workspaceId)
      .eq('applies_to', appliesTo)
      .eq('host_record_id', hostRecordId);

    if (e2) {
      message.error(toErrorMessage(e2, 'Could not load field values.'));
      setValuesByDef(new Map());
      setLoading(false);
      return;
    }

    const m = new Map<string, ValRow>();
    for (const r of (d2 ?? []) as ValRow[]) m.set(r.definition_id, r);
    setValuesByDef(m);
    setLoading(false);
  }, [workspaceId, hostRecordId, appliesTo]);

  useEffect(() => {
    void load();
  }, [load]);

  const debouncedLoad = useRealtimeDebouncedFn(() => void load(), 220);

  useEffect(() => {
    if (!workspaceId || !hostRecordId) return;
    let cancelled = false;
    let ch: ReturnType<typeof supabase.channel> | null = null;
    void (async () => {
      try {
        await ensureRealtimeAuthFromSession();
      } catch (e) {
        if (import.meta.env.DEV) console.warn('[WorkspaceCustomFieldsPanel realtime] setAuth', e);
      }
      if (cancelled) return;
      ch = supabase
        .channel(`workspace-field-values:${workspaceId}:${appliesTo}:${hostRecordId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'workspace_field_values',
            filter: `host_record_id=eq.${hostRecordId}`,
          },
          debouncedLoad,
        )
        .subscribe();
      if (cancelled && ch) {
        void supabase.removeChannel(ch);
        ch = null;
      }
    })();
    return () => {
      cancelled = true;
      if (ch) void supabase.removeChannel(ch);
    };
  }, [workspaceId, hostRecordId, appliesTo, debouncedLoad]);

  const rootDefs = useMemo(
    () => allDefs.filter((d) => !d.parent_definition_id).sort((a, b) => a.list_position - b.list_position),
    [allDefs],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Def[]>();
    for (const d of allDefs) {
      if (!d.parent_definition_id) continue;
      const arr = map.get(d.parent_definition_id) ?? [];
      arr.push(d);
      map.set(d.parent_definition_id, arr);
    }
    for (const [, arr] of map) arr.sort((a, b) => a.list_position - b.list_position);
    return map;
  }, [allDefs]);

  const persistValue = useCallback(
    async (def: Def, controlVal: unknown) => {
      const jsonVal = controlToJsonb(def.data_shape, controlVal);
      const existing = valuesByDef.get(def.id);
      const base = {
        workspace_id: workspaceId,
        definition_id: def.id,
        applies_to: appliesTo,
        host_record_id: hostRecordId,
        value: jsonVal,
        last_editor_user_id: editorUserId,
      };
      try {
        if (existing?.id) {
          const { error } = await supabase.from('workspace_field_values').update(base).eq('id', existing.id);
          if (error) throw error;
          setValuesByDef((p) => {
            const n = new Map(p);
            n.set(def.id, { ...existing, value: jsonVal });
            return n;
          });
        } else {
          const { data, error } = await supabase.from('workspace_field_values').insert(base).select('id').single();
          if (error) throw error;
          setValuesByDef((p) => {
            const n = new Map(p);
            n.set(def.id, { id: (data as { id: string }).id, definition_id: def.id, value: jsonVal });
            return n;
          });
        }
      } catch (e) {
        message.error(toErrorMessage(e, 'Could not save custom field.'));
      }
    },
    [workspaceId, hostRecordId, appliesTo, editorUserId, valuesByDef],
  );

  const persistSubformChild = useCallback(
    async (parentDef: Def, child: Def, controlVal: unknown) => {
      const childVal = controlToJsonb(child.data_shape, controlVal);
      const parentRow = valuesByDef.get(parentDef.id);
      const prevRaw = parentRow?.value;
      const fields = { ...readSubformFields(prevRaw) };
      fields[child.internal_code] = childVal;
      const merged = wrapSubformFields(fields);
      await persistValue(parentDef, merged);
    },
    [persistValue, valuesByDef],
  );

  const renderLeafControl = useCallback(
    (
      def: Def,
      mode: 'root' | 'sub',
      persist: (d: Def, v: unknown) => void,
      nested?: { parentDef: Def },
    ) => {
      const parentDef = nested?.parentDef;
      const raw =
        mode === 'sub' && parentDef
          ? readSubformFields(valuesByDef.get(parentDef.id)?.value)[def.internal_code]
          : valuesByDef.get(def.id)?.value;
      const v = valueToControl(def.data_shape, raw);
      const choices = parseChoices(def.choice_options);
      const label = (
        <Text type="secondary">
          {def.display_label}
          {def.is_mandatory ? ' *' : ''}
        </Text>
      );

      switch (def.data_shape) {
        case 'subform':
          return null;
        case 'number':
          return (
            <div key={`${mode}-${def.id}`}>
              {label}
              <div className="mt-1">
                <InputNumber
                  className="w-full"
                  value={typeof v === 'number' ? v : undefined}
                  onChange={(n) => persist(def, n)}
                />
              </div>
            </div>
          );
        case 'boolean':
          return (
            <div key={`${mode}-${def.id}`} className="flex items-center justify-between gap-4">
              {label}
              <Switch checked={Boolean(v)} onChange={(c) => persist(def, c)} />
            </div>
          );
        case 'select':
          return (
            <div key={`${mode}-${def.id}`}>
              {label}
              <div className="mt-1">
                <Select
                  className="w-full"
                  allowClear
                  value={(v as string) || undefined}
                  options={choices}
                  onChange={(x) => persist(def, x ?? '')}
                />
              </div>
            </div>
          );
        case 'multi_select':
          return (
            <div key={`${mode}-${def.id}`}>
              {label}
              <div className="mt-1">
                <Select
                  mode="multiple"
                  className="w-full"
                  value={Array.isArray(v) ? (v as string[]) : []}
                  options={choices}
                  onChange={(x) => persist(def, x)}
                />
              </div>
            </div>
          );
        case 'date':
          return (
            <div key={`${mode}-${def.id}`}>
              {label}
              <div className="mt-1">
                <Input
                  type="date"
                  key={`${def.id}-${String(v ?? '')}`}
                  defaultValue={typeof v === 'string' ? v : ''}
                  onBlur={(e) => persist(def, e.target.value.trim() || null)}
                />
              </div>
            </div>
          );
        case 'url':
          return (
            <div key={`${mode}-${def.id}`}>
              {label}
              <div className="mt-1">
                <Input
                  type="url"
                  key={`${def.id}-url`}
                  defaultValue={typeof v === 'string' ? v : ''}
                  onBlur={(e) => persist(def, e.target.value.trim() || null)}
                />
              </div>
            </div>
          );
        case 'json':
          return (
            <div key={`${mode}-${def.id}`}>
              {label}
              <div className="mt-1">
                <Input.TextArea
                  rows={4}
                  key={`${def.id}-json`}
                  defaultValue={typeof v === 'string' ? v : ''}
                  onBlur={(e) => persist(def, e.target.value)}
                />
              </div>
            </div>
          );
        case 'text':
        default:
          return (
            <div key={`${mode}-${def.id}`}>
              {label}
              <div className="mt-1">
                <Input.TextArea
                  rows={2}
                  key={`${def.id}-text-${String(raw ?? '')}`}
                  defaultValue={typeof v === 'string' ? v : v == null ? '' : String(v)}
                  onBlur={(e) => persist(def, e.target.value)}
                />
              </div>
            </div>
          );
      }
    },
    [valuesByDef, persistValue, persistSubformChild],
  );

  if (loading) {
    return (
      <div>
        <Text type="secondary">{sectionTitle}</Text>
        <div className="mt-1 text-sm text-neutral-500">Loading…</div>
      </div>
    );
  }

  if (!rootDefs.length) {
    return null;
  }

  return (
    <div>
      <Text strong>{sectionTitle}</Text>
      <Space direction="vertical" size="middle" className="mt-3 w-full">
        {rootDefs.map((def) => {
          if (def.data_shape === 'subform') {
            const kids = childrenByParent.get(def.id) ?? [];
            return (
              <Card key={def.id} size="small" title={def.display_label}>
                {kids.length === 0 ? (
                  <Text type="secondary" className="text-sm">
                    No nested field definitions for this sub-form yet.
                  </Text>
                ) : (
                  <Space direction="vertical" size="small" className="w-full">
                    {kids.map((child) =>
                      renderLeafControl(
                        child,
                        'sub',
                        (d, val) => void persistSubformChild(def, d as Def, val),
                        { parentDef: def },
                      ),
                    )}
                  </Space>
                )}
              </Card>
            );
          }
          return renderLeafControl(def, 'root', (d, val) => void persistValue(d as Def, val));
        })}
      </Space>
    </div>
  );
}
