import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Form, Select, Table, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

const { Paragraph } = Typography;

type Unit = { id: string; name: string };
type Member = { member_user_id: string; access_role: string };
type LinkRow = { org_unit_id: string; member_user_id: string; title: string | null };

export function KaPeopleSettingsPage() {
  const { workspaceId } = useWorkspace();
  const [units, setUnits] = useState<Unit[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<{ org_unit_id: string; member_user_id: string }>();

  const load = useCallback(async () => {
    setLoading(true);
    const [u, m, l] = await Promise.all([
      supabase.from('org_units').select('id, name').eq('workspace_id', workspaceId).order('sort_order', { ascending: true }),
      supabase.from('workspace_memberships').select('member_user_id, access_role').eq('workspace_id', workspaceId),
      supabase
        .from('org_unit_members')
        .select('org_unit_id, member_user_id, title, org_units!inner(workspace_id)')
        .eq('org_units.workspace_id', workspaceId),
    ]);
    setLoading(false);

    if (u.error) {
      message.error(u.error.message);
      return;
    }
    if (m.error) {
      message.error(m.error.message);
      return;
    }
    if (l.error) {
      message.error(l.error.message);
      return;
    }

    const uList = (u.data ?? []) as Unit[];
    const mList = (m.data ?? []) as Member[];
    const lList = (l.data ?? []) as LinkRow[];
    setUnits(uList);
    setMembers(mList);
    setLinks(lList);

    const pmap = await fetchProfilesMap(mList.map((x) => x.member_user_id));
    setNames(new Map([...pmap].map(([id, v]) => [id, v.full_name?.trim() || `${id.slice(0, 8)}…`])));
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);

  const bindMember = async () => {
    try {
      const v = await form.validateFields();
      setSaving(true);
      const { error } = await supabase.from('org_unit_members').upsert({
        org_unit_id: v.org_unit_id,
        member_user_id: v.member_user_id,
      });
      setSaving(false);
      if (error) throw error;
      message.success('KA member binding saved.');
      form.resetFields();
      await load();
    } catch (e) {
      setSaving(false);
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Save failed.');
    }
  };

  const removeBind = async (orgUnitId: string, userId: string) => {
    const { error } = await supabase
      .from('org_unit_members')
      .delete()
      .eq('org_unit_id', orgUnitId)
      .eq('member_user_id', userId);
    if (error) {
      message.error(error.message);
      return;
    }
    message.success('Binding removed.');
    await load();
  };

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>KA people</h1>
      <Paragraph type="secondary">
        Assign workspace members to KA departments. This replicates legacy KA personnel management interactions with an
        explicit bind/unbind flow.
      </Paragraph>
      <Card className="mt-4" title="Bind member to KA department">
        <Form form={form} layout="inline">
          <Form.Item name="org_unit_id" rules={[{ required: true, message: 'Select department' }]}>
            <Select
              style={{ width: 260 }}
              placeholder="KA department"
              options={units.map((u) => ({ value: u.id, label: u.name }))}
            />
          </Form.Item>
          <Form.Item name="member_user_id" rules={[{ required: true, message: 'Select member' }]}>
            <Select
              style={{ width: 280 }}
              placeholder="Member"
              options={members.map((m) => ({
                value: m.member_user_id,
                label: names.get(m.member_user_id) ?? m.member_user_id,
              }))}
            />
          </Form.Item>
          <Button type="primary" loading={saving} onClick={() => void bindMember()}>
            Bind
          </Button>
        </Form>
      </Card>
      <Card className="mt-4" loading={loading}>
        <Table<LinkRow>
          rowKey={(r) => `${r.org_unit_id}:${r.member_user_id}`}
          pagination={false}
          dataSource={links}
          columns={[
            { title: 'KA department', render: (_, r) => unitMap.get(r.org_unit_id) ?? r.org_unit_id },
            { title: 'Member', render: (_, r) => names.get(r.member_user_id) ?? r.member_user_id },
            { title: 'Role title', dataIndex: 'title', width: 180, render: (v) => v ?? '—' },
            {
              title: '',
              width: 110,
              render: (_, r) => (
                <Button type="link" danger onClick={() => void removeBind(r.org_unit_id, r.member_user_id)}>
                  Remove
                </Button>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
