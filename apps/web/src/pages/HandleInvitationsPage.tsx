import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Empty, Space, Spin, Tag, Typography, message } from 'antd';
import { supabase } from '@/lib/supabase';
import { navigateToPostAuthLanding } from '@/lib/workspace-gate';
import {
  acceptWorkspaceInvitation,
  declineWorkspaceInvitation,
  getPendingWorkspaceInvitationsForCurrentUser,
  getWorkspaceInvitationByToken,
  setPendingInvitePromptSkipFlag,
  type PendingWorkspaceInvitation,
} from '@/lib/workspace-invitations';
import { setDefaultWorkspace } from '@/lib/workspace-registry';

const { Paragraph, Text, Title } = Typography;

function RoleTag({ role }: { role: string }) {
  const color =
    role === 'admin'
      ? 'purple'
      : role === 'guest'
        ? 'default'
        : 'blue';
  return <Tag color={color}>{role.toUpperCase()}</Tag>;
}

export function HandleInvitationsPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token')?.trim() ?? '';
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [items, setItems] = useState<PendingWorkspaceInvitation[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user?.id) {
        const redirect = `/handle-invitations${token ? `?token=${encodeURIComponent(token)}` : ''}`;
        let emailQ = '';
        if (token) {
          try {
            const byToken = await getWorkspaceInvitationByToken(token);
            if (byToken?.invited_email) {
              emailQ = `&email=${encodeURIComponent(byToken.invited_email)}`;
            }
          } catch {
            /* ignore — still send user to sign-in */
          }
        }
        navigate(`/signin?redirect=${encodeURIComponent(redirect)}${emailQ}`, { replace: true });
        return;
      }
      setUserId(session.user.id);

      const pending = await getPendingWorkspaceInvitationsForCurrentUser();
      if (!token) {
        setItems(pending);
        return;
      }

      const byToken = await getWorkspaceInvitationByToken(token);
      if (!byToken) {
        setItems(pending);
        message.warning('Invitation link is invalid.');
        return;
      }

      const merged = [byToken, ...pending.filter((p) => p.id !== byToken.id)];
      setItems(merged);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not load invitations.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [navigate, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const accept = async (inv: PendingWorkspaceInvitation) => {
    if (!userId) return;
    setBusyId(inv.id);
    try {
      await acceptWorkspaceInvitation(inv.id);
      await setDefaultWorkspace(userId, inv.workspace_id);
      message.success(`Joined ${inv.workspace_name}.`);
      await load();
      await navigateToPostAuthLanding(navigate, userId);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not accept invitation.');
    } finally {
      setBusyId(null);
    }
  };

  const decline = async (inv: PendingWorkspaceInvitation) => {
    setBusyId(inv.id);
    try {
      await declineWorkspaceInvitation(inv.id);
      message.success('Invitation declined.');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not decline invitation.');
    } finally {
      setBusyId(null);
    }
  };

  const dealWithLater = async () => {
    if (!userId) return;
    setPendingInvitePromptSkipFlag();
    await navigateToPostAuthLanding(navigate, userId);
  };

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => Number(new Date(b.created_at)) - Number(new Date(a.created_at))),
    [items],
  );

  if (loading) {
    return (
      <div className="aimlink-pc flex min-h-screen items-center justify-center bg-neutral-100">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div className="aimlink-pc flex min-h-screen items-center justify-center bg-neutral-100 px-4 py-8">
      <Card style={{ width: 760, maxWidth: '100%' }}>
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <div>
            <Title level={3} style={{ marginBottom: 8 }}>
              Invitation requests
            </Title>
            <Paragraph type="secondary" style={{ marginBottom: 0 }}>
              Choose an invitation to accept, decline, or deal with later.
            </Paragraph>
          </div>

          {sortedItems.length === 0 ? (
            <Empty
              description="No pending invitations."
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ) : (
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              {sortedItems.map((inv) => (
                <Card key={inv.id} size="small">
                  <Space direction="vertical" size={8} style={{ width: '100%' }}>
                    <Space wrap>
                      <Text strong>{inv.workspace_name}</Text>
                      <RoleTag role={inv.invited_role} />
                    </Space>
                    <Text type="secondary">
                      Invited by {inv.invited_by_name?.trim() || 'workspace admin'} · Expires{' '}
                      {new Date(inv.expires_at).toLocaleString()}
                    </Text>
                    <Space>
                      <Button
                        type="primary"
                        loading={busyId === inv.id}
                        onClick={() => void accept(inv)}
                      >
                        Accept
                      </Button>
                      <Button
                        danger
                        loading={busyId === inv.id}
                        onClick={() => void decline(inv)}
                      >
                        Decline
                      </Button>
                    </Space>
                  </Space>
                </Card>
              ))}
            </Space>
          )}

          <div className="flex justify-end">
            <Button onClick={() => void dealWithLater()}>Deal with later</Button>
          </div>
        </Space>
      </Card>
    </div>
  );
}
