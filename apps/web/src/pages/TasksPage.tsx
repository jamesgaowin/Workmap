import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Col, Row, Spin, Table, Tabs, Typography, message } from 'antd';

const { TabPane } = Tabs;
import { TasksLeftRail, type TasksMenuKey } from '@/components/pc40/TasksLeftRail';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type Row = {
  id: string;
  headline: string;
  project_id: string;
  assignee_user_id: string | null;
  confirmer_user_id: string | null;
  workflow_state_id: string | null;
  projects: { title: string } | null;
};

export function TasksPage() {
  const { session, workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());
  const [stateLabels, setStateLabels] = useState<Map<string, string>>(new Map());
  const [stateOrder, setStateOrder] = useState<string[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [menuKey, setMenuKey] = useState<TasksMenuKey>('mine');
  const [mainTab, setMainTab] = useState('list');

  const load = useCallback(async () => {
    setLoading(true);
    const uid = session.user.id;
    let q = supabase
      .from('work_tasks')
      .select(
        'id, headline, project_id, assignee_user_id, confirmer_user_id, workflow_state_id, projects(title)',
      )
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null);

    if (menuKey === 'mine') {
      q = q.or(`assignee_user_id.eq.${uid},confirmer_user_id.eq.${uid},created_by_user_id.eq.${uid}`);
    } else if (menuKey === 'participating') {
      const { data: gs, error: ge } = await supabase
        .from('project_access_grants')
        .select('project_id')
        .eq('granted_user_id', uid);
      if (ge) {
        message.error(ge.message);
        setLoading(false);
        return;
      }
      const pids = [...new Set((gs ?? []).map((g) => g.project_id as string))];
      if (pids.length === 0) {
        setRows([]);
        setLoading(false);
        setStateLabels(new Map());
        setStateOrder([]);
        return;
      }
      q = q.in('project_id', pids);
    }

    const { data, error } = await q.order('updated_at', { ascending: false }).limit(400);
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const raw = (data ?? []) as Record<string, unknown>[];
    const list: Row[] = raw.map((r) => {
      const pr = r.projects as { title: string } | { title: string }[] | null | undefined;
      const proj = Array.isArray(pr) ? pr[0] : pr;
      return {
        id: r.id as string,
        headline: r.headline as string,
        project_id: r.project_id as string,
        assignee_user_id: (r.assignee_user_id as string | null) ?? null,
        confirmer_user_id: (r.confirmer_user_id as string | null) ?? null,
        workflow_state_id: (r.workflow_state_id as string | null) ?? null,
        projects: proj ? { title: proj.title } : null,
      };
    });
    setRows(list);
    const ids = [
      ...new Set(
        list.flatMap((r) => [r.assignee_user_id, r.confirmer_user_id]).filter((x): x is string => !!x),
      ),
    ];
    if (ids.length) setProfileMap(await fetchProfilesMap(ids));

    const sids = [...new Set(list.map((r) => r.workflow_state_id).filter((x): x is string => !!x))];
    if (sids.length) {
      const { data: states } = await supabase
        .from('task_workflow_states')
        .select('id, display_label, list_position')
        .in('id', sids)
        .order('list_position', { ascending: true });
      const st = (states ?? []) as { id: string; display_label: string }[];
      setStateLabels(new Map(st.map((s) => [s.id, s.display_label])));
      setStateOrder(st.map((s) => s.id));
    } else {
      setStateLabels(new Map());
      setStateOrder([]);
    }
  }, [session.user.id, workspaceId, menuKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const dn = (id: string | null) => {
    if (!id) return '—';
    return profileMap.get(id)?.full_name?.trim() || `${id.slice(0, 8)}…`;
  };

  const boardOrder = useMemo(() => {
    const inRows = [...new Set(rows.map((r) => r.workflow_state_id).filter((x): x is string => !!x))];
    const ordered = stateOrder.filter((s) => inRows.includes(s));
    const rest = inRows.filter((s) => !ordered.includes(s));
    return [...ordered, ...rest];
  }, [rows, stateOrder]);

  const tableColumns = [
    {
      title: 'Title',
      dataIndex: 'headline',
      render: (t: string, r: Row) => (
        <Button type="link" className="px-0" onClick={() => openTask(r.id)}>
          {t}
        </Button>
      ),
    },
    {
      title: 'Project',
      key: 'proj',
      render: (_: unknown, r: Row) =>
        r.projects?.title ? (
          <Link to={`/app/projects/${r.project_id}`}>{r.projects.title}</Link>
        ) : (
          '—'
        ),
    },
    {
      title: 'State',
      key: 'st',
      width: 140,
      render: (_: unknown, r: Row) =>
        r.workflow_state_id ? stateLabels.get(r.workflow_state_id) ?? '—' : '—',
    },
    { title: 'Responsible', key: 'a', render: (_: unknown, r: Row) => dn(r.assignee_user_id) },
    { title: 'Confirmer', key: 'c', render: (_: unknown, r: Row) => dn(r.confirmer_user_id) },
  ];

  return (
    <div className="ant4-task">
      <TasksLeftRail
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
        selected={menuKey}
        onSelect={setMenuKey}
      />
      <div className="ant4-task-wrapper">
        <div className="ant4-task-filter">
          <div className="second-menu flex flex-row items-center justify-between px-4">
            <div className="text-sm font-medium text-neutral-800">
              Tasks
              <Text type="secondary" className="ml-3 font-normal">
                {menuKey === 'mine'
                  ? 'Items you own, are assigned to, or must confirm.'
                  : menuKey === 'participating'
                    ? 'Tasks in projects where you are a participant.'
                    : 'All tasks in projects you can access.'}
              </Text>
            </div>
            <Button size="small" onClick={() => void load()}>
              Refresh
            </Button>
          </div>
        </div>
        <div className="ant4-task-list">
          <div className="view-list">
            <Spin spinning={loading}>
              <Tabs activeKey={mainTab} onChange={setMainTab} destroyInactiveTabPane>
                <TabPane tab="List" key="list">
                  <Table<Row>
                    rowKey="id"
                    pagination={{ pageSize: 30 }}
                    dataSource={rows}
                    columns={tableColumns}
                  />
                </TabPane>
                <TabPane tab="Board" key="board">
                  {boardOrder.length === 0 ? (
                    <Text type="secondary">No workflow states in the current result set.</Text>
                  ) : (
                    <Row gutter={[16, 16]}>
                      {boardOrder.map((sid) => (
                        <Col key={sid} xs={24} sm={12} md={8} lg={6}>
                          <Card title={stateLabels.get(sid) ?? 'State'} size="small">
                            <div className="flex flex-col gap-2">
                              {rows
                                .filter((t) => t.workflow_state_id === sid)
                                .map((t) => (
                                  <Button key={t.id} block type="default" onClick={() => openTask(t.id)}>
                                    {t.headline}
                                  </Button>
                                ))}
                            </div>
                          </Card>
                        </Col>
                      ))}
                    </Row>
                  )}
                </TabPane>
              </Tabs>
            </Spin>
          </div>
        </div>
      </div>
    </div>
  );
}
