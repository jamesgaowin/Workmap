import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Input, Table, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

const { Paragraph } = Typography;

type Row = {
  member_user_id: string;
  access_role: string;
  feature_caps: Record<string, boolean>;
};

export function MembersSettingsPage() {
  const { workspaceId, session } = useWorkspace();
  const [rows, setRows] = useState<Row[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [capsJson, setCapsJson] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [meAdmin, setMeAdmin] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('workspace_memberships')
      .select('member_user_id, access_role, feature_caps')
      .eq('workspace_id', workspaceId);
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const list = (data ?? []) as Row[];
    setRows(list);
    const my = list.find((r) => r.member_user_id === session.user.id);
    setMeAdmin(my?.access_role === 'owner' || my?.access_role === 'admin');
    const pmap = await fetchProfilesMap(list.map((r) => r.member_user_id));
    setNames(
      new Map(
        [...pmap].map(([id, v]) => [id, v.full_name?.trim() || `${id.slice(0, 8)}…`]),
      ),
    );
    const cj: Record<string, string> = {};
    for (const r of list) {
      cj[r.member_user_id] = JSON.stringify(r.feature_caps ?? {}, null, 2);
    }
    setCapsJson(cj);
  }, [workspaceId, session.user.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveCaps = async (userId: string) => {
    let parsed: Record<string, boolean> = {};
    try {
      parsed = JSON.parse(capsJson[userId] || '{}') as Record<string, boolean>;
    } catch {
      message.error('Invalid JSON for feature caps.');
      return;
    }
    const { error } = await supabase
      .from('workspace_memberships')
      .update({ feature_caps: parsed })
      .eq('workspace_id', workspaceId)
      .eq('member_user_id', userId);
    if (error) message.error(error.message);
    else {
      message.success('Feature caps updated.');
      await load();
    }
  };

  const promote = async (userId: string, role: string) => {
    const { error } = await supabase
      .from('workspace_memberships')
      .update({ access_role: role })
      .eq('workspace_id', workspaceId)
      .eq('member_user_id', userId);
    if (error) message.error(error.message);
    else {
      message.success('Role updated.');
      await load();
    }
  };

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Members & access</h1>
      <Paragraph type="secondary">
        <strong>Admins:</strong> use <em>Make admin</em> / <em>Make member</em> to assign workspace administrators.
        Owners and admins can edit per-member feature caps. Feature caps are a JSON map of feature key → boolean;
        an empty object means all features allowed. Invitations use Supabase Auth outside this UI.
      </Paragraph>
      <Card className="mt-4">
        <Table<Row>
          loading={loading}
          rowKey="member_user_id"
          pagination={false}
          dataSource={rows}
          columns={[
            { title: 'Member', render: (_, r) => names.get(r.member_user_id) ?? r.member_user_id },
            { title: 'Role', dataIndex: 'access_role' },
            {
              title: 'Promote / demote',
              key: 'prom',
              render: (_, r) =>
                meAdmin ? (
                  <div className="flex flex-wrap gap-1">
                    <Button size="small" onClick={() => void promote(r.member_user_id, 'admin')}>
                      Make admin
                    </Button>
                    <Button size="small" onClick={() => void promote(r.member_user_id, 'member')}>
                      Make member
                    </Button>
                  </div>
                ) : (
                  '—'
                ),
            },
            {
              title: 'Feature caps (JSON)',
              key: 'caps',
              width: 360,
              render: (_, r) =>
                meAdmin ? (
                  <div className="flex gap-2">
                    <Input.TextArea
                      rows={3}
                      value={capsJson[r.member_user_id] ?? '{}'}
                      onChange={(e) =>
                        setCapsJson((prev) => ({ ...prev, [r.member_user_id]: e.target.value }))
                      }
                    />
                    <Button onClick={() => void saveCaps(r.member_user_id)}>Save</Button>
                  </div>
                ) : (
                  <code className="text-xs">{capsJson[r.member_user_id]}</code>
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
