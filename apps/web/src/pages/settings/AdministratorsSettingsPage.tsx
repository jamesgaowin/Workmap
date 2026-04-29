import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Table, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { workspaceAccessRoleLabel } from '@/lib/role-labels';
import { supabase } from '@/lib/supabase';

const { Paragraph } = Typography;

type MemberRow = {
  member_user_id: string;
  access_role: 'primary_admin' | 'admin' | 'member' | 'guest';
};

export function AdministratorsSettingsPage() {
  const { workspaceId, session } = useWorkspace();
  const [rows, setRows] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());

  const me = useMemo(() => rows.find((r) => r.member_user_id === session.user.id) ?? null, [rows, session.user.id]);
  const meCanManage = me?.access_role === 'primary_admin' || me?.access_role === 'admin';

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('workspace_memberships')
      .select('member_user_id, access_role')
      .eq('workspace_id', workspaceId)
      .order('joined_at', { ascending: true });
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const list = (data ?? []) as MemberRow[];
    setRows(list);
    const map = await fetchProfilesMap(list.map((r) => r.member_user_id));
    setNames(new Map([...map].map(([id, v]) => [id, v.full_name?.trim() || `${id.slice(0, 8)}…`])));
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const setRole = async (userId: string, role: MemberRow['access_role']) => {
    setSavingId(userId);
    const { error } = await supabase
      .from('workspace_memberships')
      .update({ access_role: role })
      .eq('workspace_id', workspaceId)
      .eq('member_user_id', userId);
    setSavingId(null);
    if (error) {
      message.error(error.message);
      return;
    }
    message.success('Administrator roles updated.');
    await load();
  };

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Administrators</h1>
      <Paragraph type="secondary">
        Dedicated admin assignment view (legacy style split from member permissions): owners and admins can grant or
        revoke administrator role here.
      </Paragraph>
      <Card className="mt-4">
        <Table<MemberRow>
          rowKey="member_user_id"
          loading={loading}
          pagination={false}
          dataSource={rows}
          columns={[
            {
              title: 'Member',
              render: (_, r) => names.get(r.member_user_id) ?? r.member_user_id,
            },
            {
              title: 'Current role',
              dataIndex: 'access_role',
              width: 140,
              render: (role: string) => workspaceAccessRoleLabel(role),
            },
            {
              title: 'Admin controls',
              key: 'ops',
              width: 280,
              render: (_, r) =>
                meCanManage ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="small"
                      disabled={r.access_role === 'admin' || r.access_role === 'primary_admin'}
                      loading={savingId === r.member_user_id}
                      onClick={() => void setRole(r.member_user_id, 'admin')}
                    >
                      Make admin
                    </Button>
                    <Button
                      size="small"
                      disabled={r.access_role === 'primary_admin' || r.access_role === 'member'}
                      loading={savingId === r.member_user_id}
                      onClick={() => void setRole(r.member_user_id, 'member')}
                    >
                      Remove admin
                    </Button>
                  </div>
                ) : (
                  '—'
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
