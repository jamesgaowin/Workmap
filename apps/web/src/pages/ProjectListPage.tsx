import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RightOutlined } from '@ant-design/icons';
import { Button, Collapse, Form, Input, Modal, Spin, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { createProjectWithBlueprint } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

const { Panel } = Collapse;

type ProjectRow = {
  id: string;
  title: string;
  summary: string | null;
  created_at: string;
};

export function ProjectListPage() {
  const navigate = useNavigate();
  const { session, workspaceId } = useWorkspace();
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm<{ title: string; summary?: string }>();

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
    <div className="pc40-project">
      <div className="pc40-project-filter">
        <span className="pc40-project-filter__title">Projects</span>
        <Button type="primary" onClick={() => setModalOpen(true)}>
          New project
        </Button>
      </div>

      <div className="pc40-project-wrapper">
        <Spin spinning={loading}>
          <Collapse bordered={false} defaultActiveKey={['all']} className="pc40-project-collapse">
            <Panel
              key="all"
              header={
                <span className="pc40-collapse-head">
                  <span>All projects</span>
                  <span className="pc40-count-badge">{rows.length}</span>
                </span>
              }
            >
              {rows.length === 0 && !loading ? (
                <div className="pc40-list-empty">No projects yet. Create one to get started.</div>
              ) : (
                rows.map((r) => (
                  <div
                    key={r.id}
                    className="pc40-list-item"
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
                    <div className="pc40-list-item__row">
                      <div className="pc40-list-item__body">
                        <div className="pc40-list-item__name">{r.title}</div>
                        <div className="pc40-list-item__meta">
                          <span>{r.summary?.trim() ? r.summary : '—'}</span>
                          <span>{new Date(r.created_at).toLocaleString()}</span>
                        </div>
                      </div>
                      <RightOutlined className="pc40-list-item__chev" />
                    </div>
                  </div>
                ))
              )}
            </Panel>
          </Collapse>
        </Spin>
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
