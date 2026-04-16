import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Input, List, Typography, message } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type TaskHit = {
  id: string;
  headline: string;
  project_id: string;
  projects: { title: string } | null;
};

function normalizeProject(
  pr: { title: string } | { title: string }[] | null | undefined,
): { title: string } | null {
  const proj = Array.isArray(pr) ? pr[0] : pr;
  return proj ? { title: proj.title } : null;
}

function mergeTaskRows(raw: Record<string, unknown>[]): TaskHit[] {
  const map = new Map<string, TaskHit>();
  for (const r of raw) {
    const id = r.id as string;
    const pr = normalizeProject(r.projects as { title: string } | { title: string }[] | null | undefined);
    map.set(id, {
      id,
      headline: r.headline as string,
      project_id: r.project_id as string,
      projects: pr,
    });
  }
  return [...map.values()];
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q0 = params.get('q') ?? '';
  const { workspaceId } = useWorkspace();
  const [q, setQ] = useState(q0);
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [tasks, setTasks] = useState<TaskHit[]>([]);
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
        .or(`title.ilike.${like},summary.ilike.${like}`)
        .limit(50);
      if (e1) throw e1;
      setProjects((ps ?? []) as { id: string; title: string }[]);

      const baseSelect = 'id, headline, project_id, projects(title)';
      const { data: th, error: e2 } = await supabase
        .from('work_tasks')
        .select(baseSelect)
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .ilike('headline', like)
        .limit(40);
      if (e2) throw e2;
      const { data: tb, error: e3 } = await supabase
        .from('work_tasks')
        .select(baseSelect)
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .ilike('body', like)
        .limit(40);
      if (e3) throw e3;

      const { data: matchProjects, error: e4 } = await supabase
        .from('projects')
        .select('id')
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .ilike('title', like)
        .limit(80);
      if (e4) throw e4;
      const pids = [...new Set((matchProjects ?? []).map((p) => p.id as string))];
      let tp: Record<string, unknown>[] = [];
      if (pids.length > 0) {
        const { data: byProj, error: e5 } = await supabase
          .from('work_tasks')
          .select(baseSelect)
          .eq('workspace_id', workspaceId)
          .is('deleted_at', null)
          .in('project_id', pids)
          .limit(60);
        if (e5) throw e5;
        tp = (byProj ?? []) as Record<string, unknown>[];
      }

      const merged = mergeTaskRows([
        ...((th ?? []) as Record<string, unknown>[]),
        ...((tb ?? []) as Record<string, unknown>[]),
        ...tp,
      ]);
      setTasks(merged.slice(0, 50));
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
    <div className="pc40-page pc40-search-page">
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
                  <Link to={`/app/projects/${t.project_id}`} onClick={(e) => e.stopPropagation()}>
                    {t.headline}
                  </Link>
                  <div>
                    <Text type="secondary" className="text-xs">
                      Project:{' '}
                      {t.projects?.title ? (
                        <Link to={`/app/projects/${t.project_id}`}>{t.projects.title}</Link>
                      ) : (
                        <Link to={`/app/projects/${t.project_id}`}>{t.project_id.slice(0, 8)}…</Link>
                      )}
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
