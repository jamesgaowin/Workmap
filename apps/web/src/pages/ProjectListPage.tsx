import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RightOutlined } from '@ant-design/icons';
import { Form, Input, Modal, Spin, message } from 'antd';
import { ProjectLeftRail, type ProjectMenuKey } from '@/components/pc40/ProjectLeftRail';
import { ProjectOperatorBlock } from '@/components/pc40/ProjectOperatorBlock';
import { useWorkspace } from '@/context/WorkspaceContext';
import { createProjectWithBlueprint } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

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

/** DOM/classes mirror saas-pc4.0 project page + operate.bar + list.view (flat list). */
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

  const sectionTitle = useMemo(() => SECTION_TITLES[menuKey], [menuKey]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('projects')
      .select('id, title, summary, created_at')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    setRows((data ?? []) as ProjectRow[]);
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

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
      navigate(`/app/projects/${id}`);
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Could not create project.');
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
        archivedCount={0}
      />
      <div className="ant4-project-wrapper">
        <div className="ant4-project-filter">
          <ProjectOperatorBlock
            title={sectionTitle}
            archivedView={menuKey === 'archived'}
            onNewProject={() => setModalOpen(true)}
          />
        </div>

        <div className="ant4-project-list">
          <Spin spinning={loading} wrapperClassName="ant4-project-list-spin" size="large">
            <div className="ant4-project-list-wrapper">
              {rows.length === 0 && !loading ? (
                <div className="ant4-project-list-empty">No projects yet. Create one to get started.</div>
              ) : (
                rows.map((r) => (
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
