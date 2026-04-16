import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, List, Spin, Typography, message } from 'antd';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type InboxRow = {
  id: string;
  subject: string;
  progress: string;
  linked_task_id: string | null;
  linked_project_id: string | null;
};

export function TodoPage() {
  const { session, workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<InboxRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('personal_inbox_items')
      .select('id, subject, progress, linked_task_id, linked_project_id')
      .eq('owner_user_id', session.user.id)
      .eq('workspace_id', workspaceId)
      .in('progress', ['pending', 'in_progress'])
      .order('created_at', { ascending: false });
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    setRows((data ?? []) as InboxRow[]);
  }, [session.user.id, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const markDone = async (item: InboxRow) => {
    const { error } = await supabase
      .from('personal_inbox_items')
      .update({ progress: 'done', finished_at: new Date().toISOString() })
      .eq('id', item.id)
      .eq('owner_user_id', session.user.id);
    if (error) message.error(error.message);
    else {
      message.success('Marked done.');
      await load();
    }
  };

  return (
    <div className="pc40-page">
      <h1>To-do</h1>
      <Text type="secondary">Personal workbench items linked to tasks or projects.</Text>
      <Card className="mt-4" size="small">
        <Spin spinning={loading}>
          <List
            dataSource={rows}
            locale={{ emptyText: 'No open to-do items. Assign tasks (responsible / confirmer) to receive workbench entries.' }}
            renderItem={(item) => (
              <List.Item
                actions={[
                  item.linked_task_id ? (
                    <Button key="o" type="link" className="px-0" onClick={() => openTask(item.linked_task_id!)}>
                      Open task
                    </Button>
                  ) : null,
                  item.linked_project_id ? (
                    <Link key="p" to={`/app/projects/${item.linked_project_id}`}>
                      Project
                    </Link>
                  ) : null,
                  <Button key="d" type="link" className="px-0" onClick={() => void markDone(item)}>
                    Done
                  </Button>,
                ].filter(Boolean)}
              >
                <List.Item.Meta title={item.subject} description={`Status: ${item.progress}`} />
              </List.Item>
            )}
          />
        </Spin>
      </Card>
      <Button className="mt-4" type="dashed" onClick={() => void load()}>
        Refresh
      </Button>
    </div>
  );
}
