import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, List, Spin, Typography, message } from 'antd';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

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

export function ActivityPage() {
  const { workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<Ev[]>([]);
  const [loading, setLoading] = useState(true);
  const [names, setNames] = useState<Map<string, string>>(new Map());

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('activity_timeline_events')
      .select('id, action_code, summary, created_at, actor_user_id, project_id, task_id')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(150);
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
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="pc40-page">
      <h1>Activity</h1>
      <Text type="secondary">Timeline of task, project, and discussion updates in this workspace.</Text>
      <Card className="mt-4" size="small">
        <Spin spinning={loading}>
          <List
            dataSource={rows}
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
                            <Button type="link" className="px-0 align-baseline" onClick={() => openTask(item.task_id!)}>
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
      </Card>
    </div>
  );
}
