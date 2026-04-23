import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Select, Spin, Typography, message } from 'antd';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  activityActionLabel,
  activityDetailHint,
  timelineKnownActionFilterOptions,
  timelineMindMapRefFromDetail,
} from '@/lib/activity-feed';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { getWorkspaceMembersForMindMap, isWorkmapSchemaError } from '@/lib/workmap';

const { Text } = Typography;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

type Ev = {
  id: string;
  action_code: string;
  summary: string;
  created_at: string;
  actor_user_id: string | null;
  project_id: string | null;
  task_id: string | null;
  detail: Json;
};

type ProjOpt = { id: string; title: string };

type MemberOpt = { id: string; label: string };

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** Local calendar day key (for grouping), e.g. 2026-04-22 */
function localYmd(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Display heading for a day group (English, weekday + numeric date). */
function formatDayHeading(ymd: string): string {
  const [y, m, day] = ymd.split('-').map((x) => parseInt(x, 10));
  if (!y || !m || !day) return ymd;
  const d = new Date(y, m - 1, day, 12, 0, 0, 0);
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function formatTimeShort(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function actorInitial(name: string | undefined): string {
  const t = (name ?? '').trim();
  if (!t) return '?';
  return t.slice(0, 1).toUpperCase();
}

export function ActivityPage() {
  const { workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<Ev[]>([]);
  const [loading, setLoading] = useState(true);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [projects, setProjects] = useState<ProjOpt[]>([]);
  const [members, setMembers] = useState<MemberOpt[]>([]);
  const [taskTitles, setTaskTitles] = useState<Map<string, string>>(new Map());
  const [mindMapTitles, setMindMapTitles] = useState<Map<string, string>>(new Map());

  const [dateStart, setDateStart] = useState<string>('');
  const [dateEnd, setDateEnd] = useState<string>('');
  const [projectFilter, setProjectFilter] = useState<string | 'all'>('all');
  const [actorFilter, setActorFilter] = useState<string | 'all'>('all');
  const [actionFilter, setActionFilter] = useState<string | 'all'>('all');

  const projectTitleById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of projects) m.set(p.id, p.title);
    return m;
  }, [projects]);

  const loadProjects = useCallback(async () => {
    const { data, error } = await supabase
      .from('projects')
      .select('id, title')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .order('title', { ascending: true });
    if (error) {
      message.error(error.message);
      return;
    }
    setProjects((data ?? []) as ProjOpt[]);
  }, [workspaceId]);

  const loadMembers = useCallback(async () => {
    try {
      const rowsM = await getWorkspaceMembersForMindMap(workspaceId);
      const opts: MemberOpt[] = rowsM.map((r) => ({
        id: r.id,
        label: (r.name && r.name.trim()) || `${r.id.slice(0, 8)}…`,
      }));
      opts.sort((a, b) => a.label.localeCompare(b.label));
      setMembers(opts);
    } catch {
      setMembers([]);
    }
  }, [workspaceId]);

  const enrichEntityTitles = useCallback(async (list: Ev[]) => {
    const taskIds = [...new Set(list.map((e) => e.task_id).filter((x): x is string => !!x))];
    const nextTasks = new Map<string, string>();
    if (taskIds.length) {
      const { data, error } = await supabase
        .from('work_tasks')
        .select('id, headline')
        .eq('workspace_id', workspaceId)
        .in('id', taskIds);
      if (!error && data?.length) {
        for (const r of data as { id: string; headline: string }[]) {
          if (r.headline?.trim()) nextTasks.set(r.id, r.headline.trim());
        }
      }
    }
    setTaskTitles(nextTasks);

    const mindIds = [
      ...new Set(
        list.map((e) => timelineMindMapRefFromDetail(e.detail)?.id).filter((x): x is string => !!x),
      ),
    ];
    const nextMind = new Map<string, string>();
    if (mindIds.length) {
      try {
        const { data, error } = await supabase
          .schema('workmap')
          .from('mind_maps')
          .select('id, name')
          .eq('workspace_id', workspaceId)
          .in('id', mindIds);
        if (error) {
          if (!isWorkmapSchemaError(error)) console.warn('Timeline mind_maps fetch:', error.message);
        } else if (data?.length) {
          for (const r of data as { id: string; name: string }[]) {
            if (r.name?.trim()) nextMind.set(r.id, r.name.trim());
          }
        }
      } catch (e) {
        if (!isWorkmapSchemaError(e)) console.warn('Timeline mind_maps fetch failed', e);
      }
    }
    setMindMapTitles(nextMind);
  }, [workspaceId]);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from('activity_timeline_events')
      .select('id, action_code, summary, created_at, actor_user_id, project_id, task_id, detail')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(500);

    if (projectFilter !== 'all') q = q.eq('project_id', projectFilter);
    if (actorFilter !== 'all') q = q.eq('actor_user_id', actorFilter);
    if (actionFilter !== 'all') q = q.eq('action_code', actionFilter);

    if (dateStart.trim()) {
      const s = new Date(`${dateStart.trim()}T00:00:00`);
      if (!Number.isNaN(s.getTime())) q = q.gte('created_at', s.toISOString());
    }
    if (dateEnd.trim()) {
      const e = new Date(`${dateEnd.trim()}T23:59:59.999`);
      if (!Number.isNaN(e.getTime())) q = q.lte('created_at', e.toISOString());
    }

    const { data, error } = await q;
    setLoading(false);
    if (error) {
      message.error(
        error.message.includes('activity_timeline_events')
          ? 'Activity feed is unavailable until migration 20260415180000 is applied.'
          : error.message,
      );
      setRows([]);
      return;
    }
    const list = (data ?? []).map((r) => ({
      ...(r as Ev),
      detail: ((r as Ev).detail ?? {}) as Json,
    }));
    setRows(list);
    const ids = [...new Set(list.map((e) => e.actor_user_id).filter((x): x is string => !!x))];
    if (ids.length) {
      const pmap = await fetchProfilesMap(ids);
      setNames(new Map([...pmap].map(([k, v]) => [k, v.full_name?.trim() || `${k.slice(0, 8)}…`])));
    } else {
      setNames(new Map());
    }
    void enrichEntityTitles(list);
  }, [workspaceId, projectFilter, actorFilter, actionFilter, dateStart, dateEnd, enrichEntityTitles]);

  useEffect(() => {
    setTaskTitles(new Map());
    setMindMapTitles(new Map());
  }, [workspaceId]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    void load();
  }, [load]);

  const groupedDays = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, Ev[]>();
    for (const row of rows) {
      const ymd = localYmd(row.created_at);
      if (!map.has(ymd)) {
        order.push(ymd);
        map.set(ymd, []);
      }
      map.get(ymd)!.push(row);
    }
    return order.map((ymd) => ({
      ymd,
      heading: formatDayHeading(ymd),
      items: map.get(ymd)!,
    }));
  }, [rows]);

  const typeOptions = useMemo(
    () => [{ value: 'all', label: 'All types' }, ...timelineKnownActionFilterOptions().map((o) => ({ value: o.value, label: o.label }))],
    [],
  );

  const clearFilters = () => {
    setDateStart('');
    setDateEnd('');
    setProjectFilter('all');
    setActorFilter('all');
    setActionFilter('all');
  };

  return (
    <div className="aimlink-timeline-page">
      <aside className="aimlink-timeline-filters" aria-label="Timeline filters">
        <div className="aimlink-timeline-filters__title">Filters</div>

        <label className="aimlink-timeline-filters__field">
          <span className="aimlink-timeline-filters__label">Time range</span>
          <div className="aimlink-timeline-filters__dates">
            <input
              type="date"
              className="aimlink-timeline-filters__date"
              value={dateStart}
              onChange={(e) => setDateStart(e.target.value)}
              aria-label="Start date"
            />
            <input
              type="date"
              className="aimlink-timeline-filters__date"
              value={dateEnd}
              onChange={(e) => setDateEnd(e.target.value)}
              aria-label="End date"
            />
          </div>
        </label>

        <label className="aimlink-timeline-filters__field">
          <span className="aimlink-timeline-filters__label">Project</span>
          <Select
            className="aimlink-timeline-filters__select"
            value={projectFilter}
            onChange={(v) => setProjectFilter(v)}
            showSearch
            optionFilterProp="label"
            notFoundContent={<span className="aimlink-activity-select-empty">No projects.</span>}
            options={[
              { value: 'all', label: 'All projects' },
              ...projects.map((p) => ({ value: p.id, label: p.title })),
            ]}
          />
        </label>

        <label className="aimlink-timeline-filters__field">
          <span className="aimlink-timeline-filters__label">Person</span>
          <Select
            className="aimlink-timeline-filters__select"
            value={actorFilter}
            onChange={(v) => setActorFilter(v)}
            showSearch
            optionFilterProp="label"
            notFoundContent={<span className="aimlink-activity-select-empty">No members.</span>}
            options={[
              { value: 'all', label: 'All people' },
              ...members.map((m) => ({ value: m.id, label: m.label })),
            ]}
          />
        </label>

        <label className="aimlink-timeline-filters__field">
          <span className="aimlink-timeline-filters__label">Type</span>
          <Select
            className="aimlink-timeline-filters__select"
            value={actionFilter}
            onChange={(v) => setActionFilter(v)}
            showSearch
            optionFilterProp="label"
            options={typeOptions}
          />
        </label>

        <Button type="default" block className="aimlink-timeline-filters__clear" onClick={clearFilters}>
          Clear filters
        </Button>

        <Text type="secondary" className="aimlink-timeline-filters__hint">
          All operations in this workspace that write to the activity feed. Use Work Map from the top nav for maps.
        </Text>
      </aside>

      <main className="aimlink-timeline-main">
        <Spin spinning={loading}>
          {rows.length === 0 ? (
            <div className="aimlink-timeline-empty">
              {projectFilter !== 'all' || actorFilter !== 'all' || actionFilter !== 'all' || dateStart || dateEnd
                ? 'No activity matches these filters.'
                : 'No activity yet in this workspace.'}
            </div>
          ) : (
            <div className="aimlink-timeline-days">
              {groupedDays.map((day) => (
                <section key={day.ymd} className="aimlink-timeline-day">
                  <h2 className="aimlink-timeline-day__heading">{day.heading}</h2>
                  <ul className="aimlink-timeline-day__list">
                    {day.items.map((item) => {
                      const actorName = item.actor_user_id ? names.get(item.actor_user_id) : undefined;
                      const detailHint = activityDetailHint(item.action_code, item.detail);
                      const mm = timelineMindMapRefFromDetail(item.detail);
                      const taskTitle = item.task_id
                        ? taskTitles.get(item.task_id) ??
                          (typeof (item.detail as Record<string, Json>)?.headline === 'string'
                            ? String((item.detail as Record<string, Json>).headline)
                            : undefined)
                        : undefined;
                      const projectTitle = item.project_id ? projectTitleById.get(item.project_id) : undefined;
                      const mindTitle = mm ? mindMapTitles.get(mm.id) ?? mm.name : undefined;

                      return (
                        <li key={item.id} className="aimlink-timeline-item">
                          <div className="aimlink-timeline-item__time">{formatTimeShort(item.created_at)}</div>
                          <div className="aimlink-timeline-item__rail" aria-hidden />
                          <div className="aimlink-timeline-item__body">
                            <div className="aimlink-timeline-item__head">
                              <div className="aimlink-timeline-item__avatar" aria-hidden>
                                {actorInitial(actorName)}
                              </div>
                              <div className="aimlink-timeline-item__meta">
                                <span className="aimlink-timeline-item__actor">{actorName ?? 'System'}</span>
                                <span className="aimlink-timeline-item__action">{activityActionLabel(item.action_code)}</span>
                              </div>
                            </div>
                            <div className="aimlink-timeline-item__summary">{item.summary}</div>
                            {detailHint ? (
                              <div className="aimlink-timeline-item__detail">{detailHint}</div>
                            ) : null}
                            <div className="aimlink-timeline-item__links">
                              {item.project_id ? (
                                <Link className="aimlink-timeline-chip" to={`/app/projects/${item.project_id}`}>
                                  {projectTitle ?? 'Project'}
                                </Link>
                              ) : null}
                              {item.task_id ? (
                                <button
                                  type="button"
                                  className="aimlink-timeline-chip aimlink-timeline-chip--button"
                                  onClick={() => openTask(item.task_id!)}
                                >
                                  {taskTitle ?? 'Task'}
                                </button>
                              ) : null}
                              {mm ? (
                                <Link className="aimlink-timeline-chip aimlink-timeline-chip--map" to={`/app/work-map?map=${encodeURIComponent(mm.id)}`}>
                                  {mindTitle ?? 'Mind map'}
                                </Link>
                              ) : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Spin>
      </main>
    </div>
  );
}
