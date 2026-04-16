import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RightOutlined } from '@ant-design/icons';
import { Form, Input, Modal, Spin, Table, message } from 'antd';
import {
  ProjectLeftRail,
  type ProjectMenuKey,
} from '@/components/pc40/ProjectLeftRail';
import {
  ProjectOperatorBlock,
  type ProjectViewMode,
} from '@/components/pc40/ProjectOperatorBlock';
import { useWorkspace } from '@/context/WorkspaceContext';
import { createProjectWithBlueprint } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

type ProjectRow = {
  id: string;
  title: string;
  summary: string | null;
  created_at: string;
};

const SECTION_TITLES: Record<ProjectMenuKey, string> = {
  participating: 'Participating',
  owned: 'Owned',
  created: 'Created',
  all: 'All projects',
  archived: 'Archived',
};

/** DOM/classes mirror saas-pc4.0 project page + operate.bar + list.view. */
export function ProjectListPage() {
  const navigate = useNavigate();
  const { session, workspaceId } = useWorkspace();
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm<{ title: string; summary?: string }>();

  const [drawerOpen, setDrawerOpen] = useState(true);
  const [menuKey, setMenuKey] = useState<ProjectMenuKey>('all');
  const [archivedCount, setArchivedCount] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [viewMode, setViewMode] = useState<ProjectViewMode>('list');

  const sectionTitle = useMemo(() => SECTION_TITLES[menuKey], [menuKey]);

  const displayRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        (r.summary ?? '').toLowerCase().includes(q),
    );
  }, [rows, searchText]);

  const loadArchivedCount = useCallback(async () => {
    const { count, error } = await supabase
      .from('projects')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .not('archived_at', 'is', null);
    if (!error && count != null) setArchivedCount(count);
  }, [workspaceId]);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from('projects')
      .select('id, title, summary, created_at, created_by_user_id')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (menuKey === 'archived') {
      q = q.not('archived_at', 'is', null);
    } else {
      q = q.is('archived_at', null);
    }

    const uid = session.user.id;
    if (menuKey === 'owned' || menuKey === 'created') {
      q = q.eq('created_by_user_id', uid);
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
      const ids = [...new Set((gs ?? []).map((g) => g.project_id))];
      if (ids.length === 0) {
        setRows([]);
        setLoading(false);
        return;
      }
      q = q.in('id', ids);
    }

    const { data, error } = await q;
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    setRows((data ?? []) as ProjectRow[]);
  }, [workspaceId, menuKey, session.user.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadArchivedCount();
  }, [loadArchivedCount]);

  const onCreate = async () => {
    try {
      const v = await form.validateFields();
      setCreating(true);
      const id = await createProjectWithBlueprint({
        workspaceId,
        title: v.title,
        summary: v.summary,
        createdByUserId: session.user.id,
      });
      message.success('Project created.');
      setModalOpen(false);
      form.resetFields();
      await load();
      await loadArchivedCount();
      navigate(`/app/projects/${id}`);
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not create project.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="ant4-project">
      <ProjectLeftRail
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
        selected={menuKey}
        onSelect={setMenuKey}
        archivedCount={archivedCount}
      />
      <div className="ant4-project-wrapper">
        <div className="ant4-project-filter">
          <ProjectOperatorBlock
            title={sectionTitle}
            archivedView={menuKey === 'archived'}
            onNewProject={() => setModalOpen(true)}
            searchText={searchText}
            onSearchTextChange={setSearchText}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
          />
        </div>

        <div className="ant4-project-list">
          <Spin spinning={loading} wrapperClassName="ant4-project-list-spin" size="large">
            <div className="ant4-project-list-wrapper">
              {displayRows.length === 0 && !loading ? (
                <div className="ant4-project-list-empty">
                  No projects match this view. Create one or adjust search.
                </div>
              ) : viewMode === 'table' ? (
                <Table<ProjectRow>
                  rowKey="id"
                  dataSource={displayRows}
                  pagination={{ pageSize: 20 }}
                  onRow={(r) => ({
                    onClick: () => navigate(`/app/projects/${r.id}`),
                    style: { cursor: 'pointer' },
                  })}
                  columns={[
                    {
                      title: 'Title',
                      dataIndex: 'title',
                      render: (t: string) => (
                        <span className="font-medium text-neutral-900">{t}</span>
                      ),
                    },
                    {
                      title: 'Summary',
                      dataIndex: 'summary',
                      render: (s: string | null) => s?.trim() || '—',
                    },
                    {
                      title: 'Created',
                      dataIndex: 'created_at',
                      width: 200,
                      render: (d: string) => new Date(d).toLocaleString(),
                    },
                  ]}
                />
              ) : viewMode === 'card' ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {displayRows.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="rounded-lg border border-neutral-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:shadow"
                      onClick={() => navigate(`/app/projects/${r.id}`)}
                    >
                      <div className="ant4-ellipsis text-base font-semibold text-neutral-900">
                        {r.title}
                      </div>
                      <div className="mt-2 line-clamp-3 text-sm text-neutral-600">
                        {r.summary?.trim() ? r.summary : '—'}
                      </div>
                      <div className="mt-3 text-xs text-neutral-400">
                        {new Date(r.created_at).toLocaleString()}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                displayRows.map((r) => (
                  <div key={r.id} className="ant4-project-list-item">
                    <div
                      className="ant4-project-list-item__wrapper"
                      role="button"
                      tabIndex={0}
                      onClick={() => navigate(`/app/projects/${r.id}`)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          navigate(`/app/projects/${r.id}`);
                        }
                      }}
                    >
                      <div className="ant4-project-list-item__info">
                        <div className="ant4-project-list-item__name ant4-ellipsis">{r.title}</div>
                        <div className="ant4-project-list-item__extra">
                          <span>{r.summary?.trim() ? r.summary : '—'}</span>
                          <span>{new Date(r.created_at).toLocaleString()}</span>
                        </div>
                      </div>
                      <RightOutlined className="ant4-project-list-item__trail-icon" aria-hidden />
                    </div>
                  </div>
                ))
              )}
            </div>
          </Spin>
        </div>
      </div>

      <Modal
        title="New project"
        visible={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        onOk={onCreate}
        confirmLoading={creating}
        destroyOnClose
      >
        <Form form={form} layout="vertical" className="mt-2">
          <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Required' }]}>
            <Input placeholder="Project name" maxLength={200} />
          </Form.Item>
          <Form.Item name="summary" label="Summary">
            <Input.TextArea placeholder="Optional description" rows={3} maxLength={2000} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
