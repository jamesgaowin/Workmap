import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Form, Switch, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';
import {
  effectiveTodoNavEnabled,
  mergeWorkspaceFeatureNav,
  mergeWorkspaceWorkMapAiEnabled,
  type V2FeatureNavKey,
} from '@/lib/workspace-preferences';

const { Paragraph } = Typography;

/** `tasks` is merged into **Todo** in the shell; persisted in sync on save. */
const SWITCHES: { key: V2FeatureNavKey; label: string }[] = [
  { key: 'todo', label: 'Todo' },
  { key: 'projects', label: 'Projects' },
  { key: 'activity', label: 'Activity' },
  { key: 'projectMap', label: 'Work Map' },
];

type FeaturePermissionsForm = Record<V2FeatureNavKey, boolean> & { workMapAiEnabled: boolean };

export function FeaturePermissionsSettingsPage() {
  const { workspaceId, session, featureNav, workMapAiEnabled, refreshWorkspaceFlags } = useWorkspace();
  const [isAdmin, setIsAdmin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<FeaturePermissionsForm>();

  const checkAdmin = useCallback(async () => {
    const { data } = await supabase
      .from('workspace_memberships')
      .select('access_role')
      .eq('workspace_id', workspaceId)
      .eq('member_user_id', session.user.id)
      .maybeSingle();
    const role = data?.access_role;
    setIsAdmin(role === 'primary_admin' || role === 'admin');
  }, [workspaceId, session.user.id]);

  useEffect(() => {
    void checkAdmin();
  }, [checkAdmin]);

  useEffect(() => {
    form.setFieldsValue({
      ...featureNav,
      todo: effectiveTodoNavEnabled(featureNav),
      workMapAiEnabled,
    });
  }, [form, featureNav, workMapAiEnabled]);

  const onSave = async () => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const v = await form.validateFields();
      const { data: ws, error: readErr } = await supabase
        .from('workspaces')
        .select('preferences')
        .eq('id', workspaceId)
        .maybeSingle();
      if (readErr) throw readErr;
      const patch: Partial<Record<V2FeatureNavKey, boolean>> = {};
      SWITCHES.forEach(({ key }) => {
        patch[key] = v[key];
      });
      if (v.todo !== undefined) {
        patch.tasks = v.todo;
      }
      let nextPrefs = mergeWorkspaceFeatureNav(ws?.preferences, patch);
      nextPrefs = mergeWorkspaceWorkMapAiEnabled(nextPrefs, v.workMapAiEnabled !== false);
      const { error: writeErr } = await supabase
        .from('workspaces')
        .update({ preferences: nextPrefs })
        .eq('id', workspaceId);
      if (writeErr) throw writeErr;
      message.success('Feature permissions saved.');
      await refreshWorkspaceFlags();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="aimlink-web-page aimlink-settings-page">
        <h1>Feature permissions</h1>
        <Paragraph type="secondary">Only workspace owners and admins can change these switches.</Paragraph>
      </div>
    );
  }

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <h1>Feature permissions</h1>
      <Paragraph type="secondary">
        Toggle primary navigation modules for all members in this workspace. Disabled areas redirect to the first
        available module.
      </Paragraph>
      <Card className="mt-4">
        <Form form={form} layout="vertical" onFinish={() => void onSave()}>
          {SWITCHES.map(({ key, label }) => (
            <Form.Item key={key} name={key} label={label} valuePropName="checked">
              <Switch />
            </Form.Item>
          ))}
          <Form.Item
            name="workMapAiEnabled"
            label="Work Map AI (third-party model)"
            valuePropName="checked"
            extra="When off, no prompts are sent to the AI provider for Work Map generation or refinement."
          >
            <Switch />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={saving}>
            Save
          </Button>
        </Form>
      </Card>
    </div>
  );
}
