import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Input, Typography, message } from 'antd';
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
      const plist = ((ps ?? []) as { id: string; title: string }[]).slice().sort((a, b) => a.title.localeCompare(b.title));
      setProjects(plist);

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
      const sortedTasks = merged.slice(0, 50).sort((a, b) => a.headline.localeCompare(b.headline));
      setTasks(sortedTasks);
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
    <div className="aimlink-search-workspace">
      <div className="aimlink-search-workspace__head">
        <h1 className="aimlink-search-workspace__title">Search</h1>
        <Input.Search
          size="middle"
          enterButton={<SearchOutlined />}
          placeholder="Search projects and tasks…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onSearch={(v) => void run(v)}
          loading={busy}
          className="aimlink-search-workspace__input"
          allowClear
        />
      </div>
      <div className="aimlink-search-workspace__columns">
        <section className="aimlink-search-panel">
          <div className="aimlink-search-panel__head">Projects</div>
          <div className="aimlink-search-panel__body">
            {projects.length === 0 ? (
              <div className="aimlink-search-panel__empty">
                {q.trim() ? 'No matching projects.' : 'Type a keyword, then press Enter or click the search icon.'}
              </div>
            ) : (
              <ul className="aimlink-search-result-list">
                {projects.map((p) => (
                  <li key={p.id} className="aimlink-search-result-row">
                    <Link to={`/app/projects/${p.id}`} className="aimlink-search-result-row__title">
                      {p.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        <section className="aimlink-search-panel">
          <div className="aimlink-search-panel__head">Tasks</div>
          <div className="aimlink-search-panel__body">
            {tasks.length === 0 ? (
              <div className="aimlink-search-panel__empty">
                {q.trim() ? 'No matching tasks.' : 'Type a keyword, then press Enter or click the search icon.'}
              </div>
            ) : (
              <ul className="aimlink-search-result-list">
                {tasks.map((t) => (
                  <li key={t.id} className="aimlink-search-result-row">
                    <Link to={`/app/projects/${t.project_id}`} className="aimlink-search-result-row__title">
                      {t.headline}
                    </Link>
                    <div className="aimlink-search-result-row__meta">
                      <Text type="secondary">
                        Project:{' '}
                        {t.projects?.title ? (
                          <Link to={`/app/projects/${t.project_id}`}>{t.projects.title}</Link>
                        ) : (
                          <Link to={`/app/projects/${t.project_id}`}>{t.project_id.slice(0, 8)}…</Link>
                        )}
                      </Text>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
