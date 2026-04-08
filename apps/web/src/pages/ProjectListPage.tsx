import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Form, Input, Modal, Table, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { createProjectWithBlueprint } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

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
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-medium text-neutral-900">Projects</h1>
        <Button type="primary" onClick={() => setModalOpen(true)}>
          New project
        </Button>
      </div>
      <Table<ProjectRow>
        loading={loading}
        rowKey="id"
        dataSource={rows}
        pagination={false}
        columns={[
          {
            title: 'Title',
            dataIndex: 'title',
            render: (t: string, r) => (
              <Link to={`/app/projects/${r.id}`} className="font-medium text-brand hover:underline">
                {t}
              </Link>
            ),
          },
          {
            title: 'Summary',
            dataIndex: 'summary',
            ellipsis: true,
            render: (s: string | null) => s ?? '—',
          },
          {
            title: 'Created',
            dataIndex: 'created_at',
            width: 200,
            render: (d: string) => new Date(d).toLocaleString(),
          },
        ]}
      />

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
