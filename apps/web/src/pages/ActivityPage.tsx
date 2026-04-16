import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, List, Select, Space, Spin, Tabs, Typography, message } from 'antd';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { ProjectMapPage } from '@/pages/ProjectMapPage';

const { TabPane } = Tabs;
const { Text } = Typography;

type Ev = {
  id: string;
  action_code: string;
  summary: string;
  created_at: string;
  actor_user_id: string | null;
  project_id: string | null;
  task_id: string | null;
};

type ProjOpt = { id: string; title: string };

export function ActivityPage() {
  const { workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<Ev[]>([]);
  const [loading, setLoading] = useState(true);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [projects, setProjects] = useState<ProjOpt[]>([]);
  const [projectFilter, setProjectFilter] = useState<string | 'all'>('all');
  const [mainTab, setMainTab] = useState('1');

  const loadProjects = useCallback(async () => {
    const { data, error } = await supabase
      .from('projects')
      .select('id, title')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .order('title', { ascending: true });
    if (error) {
      message.error(error.message);
      return;
    }
    setProjects((data ?? []) as ProjOpt[]);
  }, [workspaceId]);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from('activity_timeline_events')
      .select('id, action_code, summary, created_at, actor_user_id, project_id, task_id')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(150);
    if (projectFilter !== 'all') {
      q = q.eq('project_id', projectFilter);
    }
    const { data, error } = await q;
    setLoading(false);
    if (error) {
      message.error(
        error.message.includes('activity_timeline_events')
          ? 'Activity feed is unavailable until migration 20260415180000 is applied.'
          : error.message,
      );
      setRows([]);
      return;
    }
    const list = (data ?? []) as Ev[];
    setRows(list);
    const ids = [...new Set(list.map((e) => e.actor_user_id).filter((x): x is string => !!x))];
    if (ids.length) {
      const m = await fetchProfilesMap(ids);
      setNames(new Map([...m].map(([k, v]) => [k, v.full_name?.trim() || `${k.slice(0, 8)}…`])));
    }
  }, [workspaceId, projectFilter]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="ant4-dynamic-tab-main">
      <Tabs activeKey={mainTab} onChange={setMainTab} destroyInactiveTabPane>
        <TabPane tab="Project tasks" key="1">
          <div className="px-4 pb-4">
            <Text type="secondary">Timeline of task, project, and discussion updates in this workspace.</Text>
            <div className="mt-4">
              <Space wrap className="mb-4">
                <Text type="secondary">Project:</Text>
                <Select
                  style={{ minWidth: 240 }}
                  value={projectFilter}
                  onChange={(v) => setProjectFilter(v)}
                  options={[
                    { value: 'all', label: 'All projects' },
                    ...projects.map((p) => ({ value: p.id, label: p.title })),
                  ]}
                />
              </Space>
              <Spin spinning={loading}>
                <List
                  dataSource={rows}
                  locale={{ emptyText: 'No activity for this filter.' }}
                  renderItem={(item) => (
                    <List.Item>
                      <List.Item.Meta
                        title={
                          <span>
                            <Text strong>{item.action_code}</Text>
                            {item.actor_user_id ? (
                              <Text type="secondary" className="ml-2">
                                {names.get(item.actor_user_id) ?? '—'}
                              </Text>
                            ) : null}
                          </span>
                        }
                        description={
                          <div>
                            <div>{item.summary}</div>
                            <div className="mt-1 text-xs text-neutral-500">
                              {new Date(item.created_at).toLocaleString()}
                              {item.project_id ? (
                                <>
                                  {' · '}
                                  <Link to={`/app/projects/${item.project_id}`}>Project</Link>
                                </>
                              ) : null}
                              {item.task_id ? (
                                <>
                                  {' · '}
                                  <Button
                                    type="link"
                                    className="px-0 align-baseline"
                                    onClick={() => openTask(item.task_id!)}
                                  >
                                    Open task
                                  </Button>
                                </>
                              ) : null}
                            </div>
                          </div>
                        }
                      />
                    </List.Item>
                  )}
                />
              </Spin>
            </div>
          </div>
        </TabPane>
        <TabPane tab="Project map" key="2">
          <ProjectMapPage />
        </TabPane>
      </Tabs>
    </div>
  );
}
