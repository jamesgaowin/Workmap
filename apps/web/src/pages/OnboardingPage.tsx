import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Checkbox, Space, Typography, message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import { mergeOnboardingCompleted } from '@/lib/user-preferences';
import { supabase } from '@/lib/supabase';

const { Paragraph, Title } = Typography;

export function OnboardingPage() {
  const navigate = useNavigate();
  const { session, refreshUserPreferences } = useWorkspace();
  const [checks, setChecks] = useState({ org: false, project: false, task: false, activity: false });
  const [saving, setSaving] = useState(false);

  const all = checks.org && checks.project && checks.task && checks.activity;

  const persistAndLeave = async (skipped: boolean) => {
    setSaving(true);
    try {
      const { data: prof, error: readErr } = await supabase
        .from('user_profiles')
        .select('preferences')
        .eq('id', session.user.id)
        .maybeSingle();
      if (readErr) throw readErr;
      const next = mergeOnboardingCompleted(prof?.preferences, new Date().toISOString());
      const { error: writeErr } = await supabase
        .from('user_profiles')
        .update({ preferences: next })
        .eq('id', session.user.id);
      if (writeErr) throw writeErr;
      await refreshUserPreferences();
      if (skipped && !all) {
        message.info('You can reopen the tour from the account menu anytime.');
      }
      navigate('/app/todo', { replace: true });
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="aimlink-web-page mx-auto max-w-2xl">
      <Title level={2}>Welcome to aim.link</Title>
      <Paragraph type="secondary">
        Quick tour of the modules you enabled for v2. All UI is in English.
      </Paragraph>
      <Card className="mt-4">
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Checkbox
            checked={checks.org}
            onChange={(e) => setChecks((c) => ({ ...c, org: e.target.checked }))}
          >
            Use the avatar menu to switch workspace or open “Switch organization…” for the full list.
          </Checkbox>
          <Checkbox
            checked={checks.project}
            onChange={(e) => setChecks((c) => ({ ...c, project: e.target.checked }))}
          >
            Projects contain lists; each list holds a hierarchy of tasks with responsible and confirmer roles.
          </Checkbox>
          <Checkbox
            checked={checks.task}
            onChange={(e) => setChecks((c) => ({ ...c, task: e.target.checked }))}
          >
            Open any task from Projects, Tasks, or the board to use the detail drawer, status, and discussion.
          </Checkbox>
          <Checkbox
            checked={checks.activity}
            onChange={(e) => setChecks((c) => ({ ...c, activity: e.target.checked }))}
          >
            Timeline aggregates operations across tasks, projects, and mind maps in one workspace feed.
          </Checkbox>
        </Space>
      </Card>
      <div className="mt-6 flex gap-3">
        <Button type="primary" disabled={!all} loading={saving} onClick={() => void persistAndLeave(false)}>
          Finish
        </Button>
        <Button loading={saving} onClick={() => void persistAndLeave(true)}>
          Skip for now
        </Button>
      </div>
    </div>
  );
}
