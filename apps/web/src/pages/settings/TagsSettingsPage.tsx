import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Form, Input, Radio, Select, Table, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

const { Paragraph } = Typography;

type Tag = { id: string; tag_kind: 'project' | 'task'; name: string; color: string | null };

export function TagsSettingsPage() {
  const { workspaceId } = useWorkspace();
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [form] = Form.useForm<{ tag_kind: 'project' | 'task'; name: string; color?: string }>();
  const [tagTab, setTagTab] = useState<'project' | 'task'>('project');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('workspace_tags')
      .select('id, tag_kind, name, color')
      .eq('workspace_id', workspaceId)
      .order('tag_kind', { ascending: true })
      .order('name', { ascending: true });
    setLoading(false);
    if (error) {
      message.error(
        error.message.includes('workspace_tags')
          ? 'Apply migration 20260415180000 for tags.'
          : error.message,
      );
      return;
    }
    setTags((data ?? []) as Tag[]);
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    form.setFieldsValue({ tag_kind: tagTab });
  }, [tagTab, form]);

  const createTag = async () => {
    try {
      const v = await form.validateFields();
      const { error } = await supabase.from('workspace_tags').insert({
        workspace_id: workspaceId,
        tag_kind: v.tag_kind,
        name: v.name.trim(),
        color: v.color?.trim() || null,
      });
      if (error) throw error;
      message.success('Tag created.');
      form.resetFields();
      await load();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Failed.');
    }
  };

  const filteredTags = useMemo(() => tags.filter((t) => t.tag_kind === tagTab), [tags, tagTab]);

  const remove = async (id: string) => {
    const { error } = await supabase.from('workspace_tags').delete().eq('id', id);
    if (error) message.error(error.message);
    else {
      message.success('Deleted.');
      await load();
    }
  };

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Tags</h1>
      <Paragraph type="secondary">Project tags and task tags for classification (retained settings scope).</Paragraph>
      <Radio.Group
        value={tagTab}
        onChange={(e) => setTagTab(e.target.value)}
        className="mt-2"
        buttonStyle="solid"
      >
        <Radio.Button value="project">Project tags</Radio.Button>
        <Radio.Button value="task">Task tags</Radio.Button>
      </Radio.Group>
      <Card className="mt-4">
        <Table<Tag>
          loading={loading}
          rowKey="id"
          dataSource={filteredTags}
          pagination={false}
          columns={[
            { title: 'Kind', dataIndex: 'tag_kind', width: 100 },
            { title: 'Name', dataIndex: 'name' },
            { title: 'Color', dataIndex: 'color', width: 120 },
            {
              title: '',
              key: 'x',
              width: 100,
              render: (_, r) => (
                <Button type="link" danger onClick={() => void remove(r.id)}>
                  Delete
                </Button>
              ),
            },
          ]}
        />
      </Card>
      <Card title="New tag" className="mt-4 max-w-md">
        <Form form={form} layout="vertical" initialValues={{ tag_kind: 'project' }}>
          <Form.Item name="tag_kind" label="Kind" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'project', label: 'Project' },
                { value: 'task', label: 'Task' },
              ]}
            />
          </Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="color" label="Color (optional)">
            <Input placeholder="#3366ff" />
          </Form.Item>
          <Button type="primary" onClick={() => void createTag()}>
            Add
          </Button>
        </Form>
      </Card>
    </div>
  );
}
