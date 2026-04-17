import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Collapse, Spin, Tree, Typography, message } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type Proj = { id: string; title: string };
type ListRow = { id: string; project_id: string; title: string };
type TaskRow = { id: string; project_id: string; list_id: string; parent_task_id: string | null; headline: string };

export function ProjectMapPage() {
  const { workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [projects, setProjects] = useState<Proj[]>([]);
  const [lists, setLists] = useState<ListRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [openPanelKeys, setOpenPanelKeys] = useState<string[]>([]);
  const panelsInitRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: ps, error: e1 } = await supabase
      .from('projects')
      .select('id, title')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .is('archived_at', null)
      .order('title', { ascending: true });
    if (e1) {
      message.error(e1.message);
      setLoading(false);
      return;
    }
    const plist = (ps ?? []) as Proj[];
    setProjects(plist);
    const pids = plist.map((p) => p.id);
    if (!pids.length) {
      setLists([]);
      setTasks([]);
      setLoading(false);
      return;
    }
    const { data: ls, error: e2 } = await supabase
      .from('project_lists')
      .select('id, project_id, title')
      .in('project_id', pids)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true });
    if (e2) {
      message.error(e2.message);
      setLoading(false);
      return;
    }
    setLists((ls ?? []) as ListRow[]);
    const { data: ts, error: e3 } = await supabase
      .from('work_tasks')
      .select('id, project_id, list_id, parent_task_id, headline')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .in('project_id', pids);
    if (e3) message.error(e3.message);
    setTasks((ts ?? []) as TaskRow[]);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    panelsInitRef.current = false;
    setOpenPanelKeys([]);
  }, [workspaceId]);

  useEffect(() => {
    if (!panelsInitRef.current && projects.length > 0) {
      panelsInitRef.current = true;
      setOpenPanelKeys([projects[0]!.id]);
    }
  }, [projects]);

  const treeForList = (listId: string): DataNode[] => {
    const inList = tasks.filter((t) => t.list_id === listId);
    const byParent = new Map<string | null, TaskRow[]>();
    for (const t of inList) {
      const k = t.parent_task_id;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k)!.push(t);
    }
    const build = (parent: string | null): DataNode[] =>
      (byParent.get(parent) ?? []).map((t) => ({
        title: t.headline,
        key: t.id,
        children: build(t.id).length ? build(t.id) : undefined,
      }));
    return build(null);
  };

  return (
    <div className="aimlink-web-page ant4-project-map-page">
      <div className="ant4-project-map-page__head">
        <h1>Project map</h1>
        <Text type="secondary">All projects, lists, and task hierarchies in this workspace.</Text>
      </div>
      <Spin spinning={loading} className="ant4-project-map-page__spin">
        <Collapse
          className="ant4-project-map-collapse"
          activeKey={openPanelKeys}
          onChange={(k) => {
            const next = Array.isArray(k) ? k : k ? [k] : [];
            setOpenPanelKeys(next);
          }}
        >
          {projects.map((p) => (
            <Collapse.Panel
              header={
                <span>
                  {p.title}{' '}
                  <Link
                    to={`/app/projects/${p.id}`}
                    className="ant4-map-project-open"
                    onClick={(e) => e.stopPropagation()}
                  >
                    Open
                  </Link>
                </span>
              }
              key={p.id}
            >
              {lists
                .filter((l) => l.project_id === p.id)
                .map((l) => (
                  <Card key={l.id} size="small" title={l.title} className="ant4-project-map-list-card">
                    {treeForList(l.id).length === 0 ? (
                      <Text type="secondary">No tasks in this list.</Text>
                    ) : (
                      <Tree
                        className="ant4-project-map-tree"
                        showLine
                        blockNode
                        defaultExpandAll
                        treeData={treeForList(l.id)}
                        onSelect={(keys) => {
                          const id = keys[0];
                          if (id) openTask(String(id));
                        }}
                      />
                    )}
                  </Card>
                ))}
            </Collapse.Panel>
          ))}
        </Collapse>
      </Spin>
    </div>
  );
}
