import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Modal, Table, Tabs, Typography, message } from 'antd';

const { TabPane } = Tabs;
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Paragraph } = Typography;

type DeletedAsset = { id: string; original_filename: string; deleted_at: string };
type DeletedLink = {
  id: string;
  project_id: string;
  deleted_at: string;
  projects: { title: string } | { title: string }[] | null;
  uploaded_assets: { original_filename: string } | { original_filename: string }[] | null;
};

export function RecycleBinSettingsPage() {
  const { workspaceId, session } = useWorkspace();
  const [isAdmin, setIsAdmin] = useState(false);
  const [projects, setProjects] = useState<{ id: string; title: string; deleted_at: string }[]>([]);
  const [tasks, setTasks] = useState<{ id: string; headline: string; deleted_at: string }[]>([]);
  const [lists, setLists] = useState<{ id: string; title: string; deleted_at: string }[]>([]);
  const [assets, setAssets] = useState<DeletedAsset[]>([]);
  const [fileLinks, setFileLinks] = useState<DeletedLink[]>([]);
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
    const { data: das } = await supabase
      .from('uploaded_assets')
      .select('id, original_filename, deleted_at')
      .eq('workspace_id', workspaceId)
      .not('deleted_at', 'is', null);
    const { data: dlk } = await supabase
      .from('project_asset_links')
      .select(
        `
        id, project_id, deleted_at,
        projects ( title ),
        uploaded_assets ( original_filename )
      `,
      )
      .eq('workspace_id', workspaceId)
      .not('deleted_at', 'is', null);
    setProjects((dp ?? []) as typeof projects);
    setTasks((dt ?? []) as typeof tasks);
    setLists((dl ?? []) as typeof lists);
    setAssets((das ?? []) as DeletedAsset[]);
    setFileLinks((dlk ?? []) as DeletedLink[]);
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

  const restoreAsset = async (id: string) => {
    const { error } = await supabase
      .from('uploaded_assets')
      .update({ deleted_at: null, deleted_by_user_id: null })
      .eq('id', id);
    if (error) message.error(error.message);
    else {
      message.success('Restored.');
      await load();
    }
  };

  const purgeProject = (id: string) => {
    Modal.confirm({
      title: 'Permanently delete this project?',
      content: 'This removes the project record from the workspace. It cannot be undone.',
      okText: 'Delete forever',
      okType: 'danger',
      onOk: async () => {
        const { error } = await supabase.from('projects').delete().eq('id', id);
        if (error) message.error(error.message);
        else {
          message.success('Project purged.');
          await load();
        }
      },
    });
  };

  const purgeTask = (id: string) => {
    Modal.confirm({
      title: 'Permanently delete this task?',
      content: 'This cannot be undone.',
      okText: 'Delete forever',
      okType: 'danger',
      onOk: async () => {
        const { error } = await supabase.from('work_tasks').delete().eq('id', id);
        if (error) message.error(error.message);
        else {
          message.success('Task purged.');
          await load();
        }
      },
    });
  };

  const purgeList = (id: string) => {
    Modal.confirm({
      title: 'Permanently delete this list?',
      content: 'This cannot be undone.',
      okText: 'Delete forever',
      okType: 'danger',
      onOk: async () => {
        const { error } = await supabase.from('project_lists').delete().eq('id', id);
        if (error) message.error(error.message);
        else {
          message.success('List purged.');
          await load();
        }
      },
    });
  };

  const purgeAsset = (id: string) => {
    Modal.confirm({
      title: 'Permanently delete this file record?',
      content: 'Storage blobs are not removed by this action.',
      okText: 'Delete forever',
      okType: 'danger',
      onOk: async () => {
        const { error } = await supabase.from('uploaded_assets').delete().eq('id', id);
        if (error) message.error(error.message);
        else {
          message.success('File record purged.');
          await load();
        }
      },
    });
  };

  const purgeFileLink = (id: string) => {
    Modal.confirm({
      title: 'Permanently delete this link?',
      content: 'This cannot be undone.',
      okText: 'Delete forever',
      okType: 'danger',
      onOk: async () => {
        const { error } = await supabase.from('project_asset_links').delete().eq('id', id);
        if (error) message.error(error.message);
        else {
          message.success('Link purged.');
          await load();
        }
      },
    });
  };

  const restoreFileLink = async (id: string) => {
    const { error } = await supabase
      .from('project_asset_links')
      .update({ deleted_at: null, deleted_by_user_id: null })
      .eq('id', id);
    if (error) message.error(error.message);
    else {
      message.success('Restored.');
      await load();
    }
  };

  const linkProjectTitle = (r: DeletedLink) => {
    const p = r.projects;
    const o = Array.isArray(p) ? p[0] : p;
    return o?.title ?? r.project_id.slice(0, 8);
  };

  const linkFileName = (r: DeletedLink) => {
    const a = r.uploaded_assets;
    const o = Array.isArray(a) ? a[0] : a;
    return o?.original_filename ?? '—';
  };

  if (!isAdmin) {
    return (
      <div className="aimlink-web-page aimlink-settings-page">
        <h1>Recycle bin</h1>
        <Paragraph type="secondary">Only workspace owners and admins can view deleted records.</Paragraph>
      </div>
    );
  }

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Recycle bin</h1>
      <Paragraph type="secondary">
        Restore soft-deleted projects, lists, tasks, uploaded files, and project file links.
      </Paragraph>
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
                    <span className="flex flex-wrap gap-2">
                      <Button type="link" onClick={() => void restoreProject(r.id)}>
                        Restore
                      </Button>
                      <Button type="link" danger onClick={() => purgeProject(r.id)}>
                        Purge
                      </Button>
                    </span>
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
                    <span className="flex flex-wrap gap-2">
                      <Button type="link" onClick={() => void restoreList(r.id)}>
                        Restore
                      </Button>
                      <Button type="link" danger onClick={() => purgeList(r.id)}>
                        Purge
                      </Button>
                    </span>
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
                    <span className="flex flex-wrap gap-2">
                      <Button type="link" onClick={() => void restoreTask(r.id)}>
                        Restore
                      </Button>
                      <Button type="link" danger onClick={() => purgeTask(r.id)}>
                        Purge
                      </Button>
                    </span>
                  ),
                },
              ]}
            />
          </TabPane>
          <TabPane tab="Files" key="f">
            <Paragraph type="secondary">
              Uploaded blobs removed from the workspace, and project file links removed from a project (metadata only).
            </Paragraph>
            <h3 className="mb-2 mt-4 text-sm font-semibold">Uploaded files</h3>
            <Table
              rowKey="id"
              dataSource={assets}
              pagination={false}
              locale={{ emptyText: 'No deleted files.' }}
              columns={[
                { title: 'Filename', dataIndex: 'original_filename' },
                { title: 'Deleted', dataIndex: 'deleted_at', render: (d: string) => new Date(d).toLocaleString() },
                {
                  title: '',
                  render: (_, r) => (
                    <span className="flex flex-wrap gap-2">
                      <Button type="link" onClick={() => void restoreAsset(r.id)}>
                        Restore
                      </Button>
                      <Button type="link" danger onClick={() => purgeAsset(r.id)}>
                        Purge
                      </Button>
                    </span>
                  ),
                },
              ]}
            />
            <h3 className="mb-2 mt-6 text-sm font-semibold">Project file links</h3>
            <Table
              rowKey="id"
              dataSource={fileLinks}
              pagination={false}
              locale={{ emptyText: 'No removed links.' }}
              columns={[
                { title: 'Project', key: 'pt', render: (_, r) => linkProjectTitle(r) },
                { title: 'File', key: 'fn', render: (_, r) => linkFileName(r) },
                { title: 'Removed', dataIndex: 'deleted_at', render: (d: string) => new Date(d).toLocaleString() },
                {
                  title: '',
                  render: (_, r) => (
                    <span className="flex flex-wrap gap-2">
                      <Button type="link" onClick={() => void restoreFileLink(r.id)}>
                        Restore
                      </Button>
                      <Button type="link" danger onClick={() => purgeFileLink(r.id)}>
                        Purge
                      </Button>
                    </span>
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
