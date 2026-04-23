import { useEffect, useState } from 'react';
import { Button, Card, Form, Input, Typography, message } from 'antd';

const { Paragraph } = Typography;
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

export function TeamSettingsPage() {
  const { workspaceId, refreshWorkspaces } = useWorkspace();
  const [form] = Form.useForm<{ name: string }>();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.from('workspaces').select('name').eq('id', workspaceId).single();
      setLoading(false);
      if (error) {
        message.error(error.message);
        return;
      }
      form.setFieldsValue({ name: data.name });
    })();
  }, [workspaceId, form]);

  const save = async () => {
    try {
      const v = await form.validateFields();
      const { error } = await supabase.from('workspaces').update({ name: v.name.trim() }).eq('id', workspaceId);
      if (error) throw error;
      message.success('Saved.');
      await refreshWorkspaces();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Save failed.');
    }
  };

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Team profile</h1>
      <Card loading={loading} className="mt-4 max-w-xl">
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Workspace name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Button type="primary" onClick={() => void save()}>
            Save
          </Button>
        </Form>
      </Card>
      <Card title="Sign-in & authorization" className="mt-4 max-w-xl">
        <Paragraph type="secondary">
          Authentication uses Supabase Auth (email, OAuth providers you enable in the dashboard). There is no
          separate “authorization officer” list in this build—workspace membership and roles under{' '}
          <strong>Members & access</strong> control who can administer the team.
        </Paragraph>
      </Card>
    </div>
  );
}
