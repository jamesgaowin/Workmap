import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Table, Tabs, Typography, message } from 'antd';

const { TabPane } = Tabs;
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Paragraph } = Typography;

export function RecycleBinSettingsPage() {
  const { workspaceId, session } = useWorkspace();
  const [isAdmin, setIsAdmin] = useState(false);
  const [projects, setProjects] = useState<{ id: string; title: string; deleted_at: string }[]>([]);
  const [tasks, setTasks] = useState<{ id: string; headline: string; deleted_at: string }[]>([]);
  const [lists, setLists] = useState<{ id: string; title: string; deleted_at: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const checkAdmin = useCallback(async () => {
    const { data } = await supabase
      .from('workspace_memberships')
      .select('access_role')
      .eq('workspace_id', workspaceId)
      .eq('member_user_id', session.user.id)
      .maybeSingle();
    const role = data?.access_role;
    setIsAdmin(role === 'owner' || role === 'admin');
  }, [workspaceId, session.user.id]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: dp } = await supabase
      .from('projects')
      .select('id, title, deleted_at')
      .eq('workspace_id', workspaceId)
      .not('deleted_at', 'is', null);
    const { data: dt } = await supabase
      .from('work_tasks')
      .select('id, headline, deleted_at')
      .eq('workspace_id', workspaceId)
      .not('deleted_at', 'is', null);
    const { data: dl } = await supabase
      .from('project_lists')
      .select('id, title, deleted_at')
      .eq('workspace_id', workspaceId)
      .not('deleted_at', 'is', null);
    setProjects((dp ?? []) as typeof projects);
    setTasks((dt ?? []) as typeof tasks);
    setLists((dl ?? []) as typeof lists);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => {
    void checkAdmin();
  }, [checkAdmin]);

  useEffect(() => {
    if (isAdmin) void load();
    else setLoading(false);
  }, [isAdmin, load]);

  const restoreProject = async (id: string) => {
    const { error } = await supabase
      .from('projects')
      .update({ deleted_at: null, deleted_by_user_id: null })
      .eq('id', id);
    if (error) message.error(error.message);
    else {
      message.success('Restored.');
      await load();
    }
  };

  const restoreTask = async (id: string) => {
    const { error } = await supabase
      .from('work_tasks')
      .update({ deleted_at: null, deleted_by_user_id: null })
      .eq('id', id);
    if (error) message.error(error.message);
    else {
      message.success('Restored.');
      await load();
    }
  };

  const restoreList = async (id: string) => {
    const { error } = await supabase
      .from('project_lists')
      .update({ deleted_at: null, deleted_by_user_id: null })
      .eq('id', id);
    if (error) message.error(error.message);
    else {
      message.success('Restored.');
      await load();
    }
  };

  if (!isAdmin) {
    return (
      <div className="pc40-page">
        <h1>Recycle bin</h1>
        <Paragraph type="secondary">Only workspace owners and admins can view deleted records.</Paragraph>
      </div>
    );
  }

  return (
    <div className="pc40-page">
      <h1>Recycle bin</h1>
      <Paragraph type="secondary">Restore soft-deleted projects, lists, and tasks.</Paragraph>
      <Card className="mt-4" loading={loading}>
        <Tabs>
          <TabPane tab="Projects" key="p">
            <Table
              rowKey="id"
              dataSource={projects}
              pagination={false}
              columns={[
                { title: 'Title', dataIndex: 'title' },
                { title: 'Deleted', dataIndex: 'deleted_at', render: (d: string) => new Date(d).toLocaleString() },
                {
                  title: '',
                  render: (_, r) => (
                    <Button type="link" onClick={() => void restoreProject(r.id)}>
                      Restore
                    </Button>
                  ),
                },
              ]}
            />
          </TabPane>
          <TabPane tab="Lists" key="l">
            <Table
              rowKey="id"
              dataSource={lists}
              pagination={false}
              columns={[
                { title: 'Title', dataIndex: 'title' },
                { title: 'Deleted', dataIndex: 'deleted_at', render: (d: string) => new Date(d).toLocaleString() },
                {
                  title: '',
                  render: (_, r) => (
                    <Button type="link" onClick={() => void restoreList(r.id)}>
                      Restore
                    </Button>
                  ),
                },
              ]}
            />
          </TabPane>
          <TabPane tab="Tasks" key="t">
            <Table
              rowKey="id"
              dataSource={tasks}
              pagination={false}
              columns={[
                { title: 'Title', dataIndex: 'headline' },
                { title: 'Deleted', dataIndex: 'deleted_at', render: (d: string) => new Date(d).toLocaleString() },
                {
                  title: '',
                  render: (_, r) => (
                    <Button type="link" onClick={() => void restoreTask(r.id)}>
                      Restore
                    </Button>
                  ),
                },
              ]}
            />
          </TabPane>
        </Tabs>
      </Card>
    </div>
  );
}
