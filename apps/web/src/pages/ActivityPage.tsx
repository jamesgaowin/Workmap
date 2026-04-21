import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Select, Spin, Tabs, Typography, message } from 'antd';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { activityActionLabel, activityDetailHint } from '@/lib/activity-feed';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { ProjectMapPage } from '@/pages/ProjectMapPage';

const { TabPane } = Tabs;
const { Text } = Typography;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

type Ev = {
  id: string;
  action_code: string;
  summary: string;
  created_at: string;
  actor_user_id: string | null;
  project_id: string | null;
  task_id: string | null;
  detail: Json;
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
      .select('id, action_code, summary, created_at, actor_user_id, project_id, task_id, detail')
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
    const list = (data ?? []).map((r) => ({
      ...(r as Ev),
      detail: ((r as Ev).detail ?? {}) as Json,
    }));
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
        <TabPane tab="Timeline" key="1">
          <div className="ant4-activity-workspace">
            <div className="ant4-activity-workspace__toolbar">
              <Text type="secondary" className="ant4-activity-workspace__hint">
                Task, project, and discussion updates in this workspace.
              </Text>
              <Select
                className="ant4-activity-workspace__select"
                value={projectFilter}
                onChange={(v) => setProjectFilter(v)}
                notFoundContent={<span className="ant4-activity-select-empty">No projects available.</span>}
                options={[
                  { value: 'all', label: 'All projects' },
                  ...projects.map((p) => ({ value: p.id, label: p.title })),
                ]}
              />
            </div>
            <Spin spinning={loading}>
              {rows.length === 0 ? (
                <div className="ant4-activity-workspace__empty">
                  {projectFilter === 'all'
                    ? 'No activity yet in this workspace.'
                    : 'No activity for this project.'}
                </div>
              ) : (
                <ul className="ant4-activity-feed">
                  {rows.map((item) => {
                    const detailHint = activityDetailHint(item.action_code, item.detail);
                    return (
                      <li key={item.id} className="ant4-activity-feed__row">
                        <div className="ant4-activity-feed__main">
                          <div className="ant4-activity-feed__title">
                            <span className="ant4-activity-feed__code">{activityActionLabel(item.action_code)}</span>
                            {item.actor_user_id ? (
                              <span className="ant4-activity-feed__actor">{names.get(item.actor_user_id) ?? '—'}</span>
                            ) : null}
                          </div>
                          <div className="ant4-activity-feed__summary">{item.summary}</div>
                          {detailHint ? (
                            <div className="ant4-activity-feed__detail text-sm text-neutral-500">{detailHint}</div>
                          ) : null}
                          <div className="ant4-activity-feed__meta">
                            <span>
                              {new Date(item.created_at).toLocaleString(undefined, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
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
                                  className="ant4-activity-open-task"
                                  onClick={() => openTask(item.task_id!)}
                                >
                                  Open task
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Spin>
          </div>
        </TabPane>
        <TabPane tab="Work Map" key="2">
          <ProjectMapPage />
        </TabPane>
      </Tabs>
    </div>
  );
}
