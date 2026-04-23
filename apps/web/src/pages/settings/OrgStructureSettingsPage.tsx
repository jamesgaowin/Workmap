import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Form, Input, Select, Tree, Typography, message } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Paragraph } = Typography;

type Unit = { id: string; parent_org_unit_id: string | null; name: string; sort_order: number };

export function OrgStructureSettingsPage() {
  const { workspaceId } = useWorkspace();
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [form] = Form.useForm<{ name: string; parent_org_unit_id?: string }>();

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('org_units')
      .select('id, parent_org_unit_id, name, sort_order')
      .eq('workspace_id', workspaceId)
      .order('sort_order', { ascending: true });
    setLoading(false);
    if (error) {
      message.error(
        error.message.includes('org_units')
          ? 'Apply migration 20260415180000 to enable org units.'
          : error.message,
      );
      return;
    }
    setUnits((data ?? []) as Unit[]);
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const treeData: DataNode[] = (() => {
    const byParent = new Map<string | null, Unit[]>();
    for (const u of units) {
      const k = u.parent_org_unit_id;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k)!.push(u);
    }
    const build = (parent: string | null): DataNode[] =>
      (byParent.get(parent) ?? []).map((u) => ({
        title: u.name,
        key: u.id,
        children: build(u.id).length ? build(u.id) : undefined,
      }));
    return build(null);
  })();

  const addUnit = async () => {
    try {
      const v = await form.validateFields();
      const { error } = await supabase.from('org_units').insert({
        workspace_id: workspaceId,
        name: v.name.trim(),
        parent_org_unit_id: v.parent_org_unit_id || null,
        sort_order: units.length,
      });
      if (error) throw error;
      message.success('Unit created.');
      form.resetFields();
      await load();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Failed.');
    }
  };

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Org structure</h1>
      <Paragraph type="secondary">Multi-level departments or customer teams. Assign people in the database or a future picker.</Paragraph>
      <Card loading={loading} className="mt-4">
        {treeData.length ? <Tree defaultExpandAll treeData={treeData} /> : <Paragraph>No units yet.</Paragraph>}
      </Card>
      <Card title="Add unit" className="mt-4 max-w-md">
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="parent_org_unit_id" label="Parent (optional)">
            <Select
              allowClear
              options={units.map((u) => ({ value: u.id, label: u.name }))}
              placeholder="Root level"
            />
          </Form.Item>
          <Button type="primary" onClick={() => void addUnit()}>
            Create
          </Button>
        </Form>
      </Card>
    </div>
  );
}
