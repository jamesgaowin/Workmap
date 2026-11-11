import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Input, Select, Space, Table, Tag, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import {
  cancelWorkspaceInvitation,
  createWorkspaceInvitation,
  listWorkspaceInvitations,
  type WorkspaceInvitationRole,
  type WorkspaceInvitationRow,
} from '@/lib/workspace-invitations';
import { workspaceAccessRoleLabel, workspaceInvitationRoleLabel } from '@/lib/role-labels';

const { Paragraph } = Typography;

type Row = {
  member_user_id: string;
  access_role: string;
  feature_caps: Record<string, boolean>;
};

export function MembersSettingsPage() {
  const { workspaceId, workspaces, session } = useWorkspace();
  const [rows, setRows] = useState<Row[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [capsJson, setCapsJson] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [meAdmin, setMeAdmin] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceInvitationRole>('member');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [invitations, setInvitations] = useState<WorkspaceInvitationRow[]>([]);

  const loadInvitations = useCallback(async () => {
    if (!workspaceId) return;
    setInvitationsLoading(true);
    try {
      const rows = await listWorkspaceInvitations(workspaceId);
      setInvitations(rows);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not load invitations.');
    } finally {
      setInvitationsLoading(false);
    }
  }, [workspaceId]);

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
    const admin = my?.access_role === 'primary_admin' || my?.access_role === 'admin';
    setMeAdmin(admin);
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
    if (admin) {
      await loadInvitations();
    } else {
      setInvitations([]);
    }
  }, [workspaceId, session.user.id, loadInvitations]);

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

  const sendInvite = async () => {
    const email = inviteEmail.trim();
    if (!email) {
      message.warning('Please enter an email.');
      return;
    }
    setInviteLoading(true);
    try {
      const workspaceName =
        workspaces.find((w) => w.id === workspaceId)?.name || 'a workspace';
      const inviterName =
        (session.user.user_metadata?.full_name as string | undefined)?.trim() ||
        session.user.email?.split('@')[0] ||
        'Someone';
      const result = await createWorkspaceInvitation(workspaceId, email, inviteRole, {
        workspaceName,
        inviterName,
      });
      try {
        await navigator.clipboard.writeText(result.invite_url);
      } catch {
        /* clipboard optional */
      }
      message.success(
        result.email_sent
          ? 'Invitation sent by email. Invite link also copied.'
          : 'Invitation created. Invite link copied (email skipped for existing accounts).',
      );
      setInviteEmail('');
      setInviteRole('member');
      await loadInvitations();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not create invitation.');
    } finally {
      setInviteLoading(false);
    }
  };

  const cancelInvite = async (invitationId: string) => {
    try {
      await cancelWorkspaceInvitation(invitationId);
      message.success('Invitation cancelled.');
      await loadInvitations();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not cancel invitation.');
    }
  };

  const copyInviteLink = async (token: string) => {
    const url = `${window.location.origin}/invite/${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      message.success('Invite link copied.');
    } catch {
      message.error('Could not copy invite link.');
    }
  };

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Members & access</h1>
      <Paragraph type="secondary">
        <strong>Admins:</strong> use <em>Make admin</em> / <em>Make member</em> to move someone between the{' '}
        <strong>Admin</strong> and <strong>Member</strong> team roles. The <strong>Admin</strong> label applies to both
        the workspace creator and promoted administrators (see PRD · REQ-DOMAIN-001 role naming). Admins can edit
        per-member feature caps. Feature caps are a JSON map of feature key → boolean; an empty object means all
        features allowed.
      </Paragraph>
      <Card className="mt-4" title="Invite members">
        {meAdmin ? (
          <Space wrap style={{ width: '100%' }}>
            <Input
              style={{ width: 280 }}
              placeholder="Invitee email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <Select<WorkspaceInvitationRole>
              style={{ width: 140 }}
              value={inviteRole}
              onChange={(v) => setInviteRole(v)}
              options={[
                { value: 'admin', label: 'Admin' },
                { value: 'member', label: 'Member' },
                { value: 'guest', label: 'Guest' },
              ]}
            />
            <Button type="primary" loading={inviteLoading} onClick={() => void sendInvite()}>
              Send invitation
            </Button>
          </Space>
        ) : (
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            Only owners/admins can invite members.
          </Paragraph>
        )}
      </Card>
      <Card className="mt-4">
        <Table<Row>
          loading={loading}
          rowKey="member_user_id"
          pagination={false}
          dataSource={rows}
          columns={[
            { title: 'Member', render: (_, r) => names.get(r.member_user_id) ?? r.member_user_id },
            {
              title: 'Role',
              dataIndex: 'access_role',
              render: (role: string) => workspaceAccessRoleLabel(role),
            },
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
      <Card className="mt-4" title="Invitations">
        <Table<WorkspaceInvitationRow>
          loading={invitationsLoading}
          rowKey="id"
          pagination={{ pageSize: 20 }}
          dataSource={invitations}
          columns={[
            { title: 'Email', dataIndex: 'invited_email' },
            {
              title: 'Role',
              dataIndex: 'invited_role',
              render: (role: string) => <Tag>{workspaceInvitationRoleLabel(role)}</Tag>,
            },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (status: string) => {
                const color =
                  status === 'pending'
                    ? 'processing'
                    : status === 'accepted'
                      ? 'success'
                      : status === 'declined'
                        ? 'warning'
                        : status === 'cancelled'
                          ? 'default'
                          : 'error';
                return <Tag color={color}>{status.toUpperCase()}</Tag>;
              },
            },
            {
              title: 'Expires',
              dataIndex: 'expires_at',
              render: (v: string) => new Date(v).toLocaleString(),
            },
            {
              title: 'Actions',
              key: 'actions',
              render: (_, r) => (
                <Space size={8}>
                  <Button size="small" onClick={() => void copyInviteLink(r.invitation_token)}>
                    Copy link
                  </Button>
                  {meAdmin && r.status === 'pending' ? (
                    <Button size="small" danger onClick={() => void cancelInvite(r.id)}>
                      Cancel
                    </Button>
                  ) : null}
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
