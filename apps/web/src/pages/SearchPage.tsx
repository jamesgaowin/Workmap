import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Input, List, Typography, message } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q0 = params.get('q') ?? '';
  const { workspaceId } = useWorkspace();
  const [q, setQ] = useState(q0);
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [tasks, setTasks] = useState<{ id: string; headline: string; project_id: string }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setQ(q0);
  }, [q0]);

  const run = async (term: string) => {
    const t = term.trim();
    setParams(t ? { q: t } : {});
    if (!t) {
      setProjects([]);
      setTasks([]);
      return;
    }
    setBusy(true);
    try {
      const like = `%${t}%`;
      const { data: ps, error: e1 } = await supabase
        .from('projects')
        .select('id, title')
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .ilike('title', like)
        .limit(50);
      if (e1) throw e1;
      setProjects((ps ?? []) as { id: string; title: string }[]);

      const { data: ts, error: e2 } = await supabase
        .from('work_tasks')
        .select('id, headline, project_id')
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .ilike('headline', like)
        .limit(50);
      if (e2) throw e2;
      setTasks((ts ?? []) as { id: string; headline: string; project_id: string }[]);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Search failed.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (q0) void run(q0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on workspace / initial q
  }, [workspaceId, q0]);

  return (
    <div className="pc40-page">
      <h1>Search</h1>
      <Input.Search
        size="large"
        enterButton={<SearchOutlined />}
        placeholder="Search projects and tasks"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onSearch={(v) => void run(v)}
        loading={busy}
        className="max-w-xl"
      />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card title="Projects" size="small">
          <List
            size="small"
            dataSource={projects}
            locale={{ emptyText: 'No project matches.' }}
            renderItem={(p) => (
              <List.Item>
                <Link to={`/app/projects/${p.id}`}>{p.title}</Link>
              </List.Item>
            )}
          />
        </Card>
        <Card title="Tasks" size="small">
          <List
            size="small"
            dataSource={tasks}
            locale={{ emptyText: 'No task matches.' }}
            renderItem={(t) => (
              <List.Item>
                <div>
                  <Link to={`/app/projects/${t.project_id}`}>{t.headline}</Link>
                  <div>
                    <Text type="secondary" className="text-xs">
                      In project{' '}
                      <Link to={`/app/projects/${t.project_id}`}>{t.project_id.slice(0, 8)}…</Link>
                    </Text>
                  </div>
                </div>
              </List.Item>
            )}
          />
        </Card>
      </div>
    </div>
  );
}
