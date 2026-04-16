import { useCallback, useEffect, useState } from 'react';
import { Button, Card, List, Spin, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type AlertRow = {
  id: string;
  subject: string;
  detail: string | null;
  issued_at: string;
  seen_at: string | null;
};

export function MessagesPage() {
  const { session, workspaceId, refreshWorkspaces } = useWorkspace();
  const [rows, setRows] = useState<AlertRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('user_alert_feed')
      .select('id, subject, detail, issued_at, seen_at')
      .eq('recipient_user_id', session.user.id)
      .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
      .order('issued_at', { ascending: false })
      .limit(100);
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    setRows((data ?? []) as AlertRow[]);
  }, [session.user.id, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const markAllRead = async () => {
    const { error } = await supabase
      .from('user_alert_feed')
      .update({ seen_at: new Date().toISOString() })
      .eq('recipient_user_id', session.user.id)
      .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
      .is('seen_at', null);
    if (error) message.error(error.message);
    else {
      message.success('Marked as read.');
      await load();
      await refreshWorkspaces();
    }
  };

  return (
    <div className="pc40-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Messages</h1>
        <Button onClick={() => void markAllRead()}>Mark all read</Button>
      </div>
      <Card className="mt-4" size="small">
        <Spin spinning={loading}>
          <List
            dataSource={rows}
            locale={{ emptyText: 'No notifications.' }}
            renderItem={(item) => (
              <List.Item>
                <List.Item.Meta
                  title={
                    <span>
                      {item.subject}{' '}
                      {!item.seen_at ? <Text type="warning">(unread)</Text> : null}
                    </span>
                  }
                  description={
                    <div>
                      {item.detail ? <div>{item.detail}</div> : null}
                      <Text type="secondary" className="text-xs">
                        {new Date(item.issued_at).toLocaleString()}
                      </Text>
                    </div>
                  }
                />
              </List.Item>
            )}
          />
        </Spin>
      </Card>
    </div>
  );
}
