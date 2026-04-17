import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, List, Spin, Typography } from 'antd';
import { supabase } from '@/lib/supabase';
import { LEGACY_APP_DOCUMENT_TITLE } from '@/lib/document-meta';
import { fetchUserWorkspaces, setDefaultWorkspace } from '@/lib/workspace-registry';

const { Text } = Typography;

/**
 * Full-page organization switcher (retained weblogin /organization pattern).
 */
export function OrganizationPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<{ id: string; name: string }[]>([]);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session?.user) {
        navigate('/signin', { replace: true });
        return;
      }
      setUserId(session.user.id);
      const { data: prof } = await supabase
        .from('user_profiles')
        .select('default_workspace_id')
        .eq('id', session.user.id)
        .maybeSingle();
      setCurrent(prof?.default_workspace_id ?? null);
      const list = await fetchUserWorkspaces(session.user.id);
      setWorkspaces(list);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  useEffect(() => {
    if (!loading && userId) {
      document.title = LEGACY_APP_DOCUMENT_TITLE;
    }
  }, [loading, userId]);

  const pick = async (id: string) => {
    if (!userId) return;
    await setDefaultWorkspace(userId, id);
    navigate('/app/projects', { replace: true });
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <h1 className="mb-2 text-2xl font-semibold">Choose organization</h1>
      <Text type="secondary">Select the workspace to use as your default when you open aim.link.</Text>
      <Card className="mt-6">
        <List
          dataSource={workspaces}
          renderItem={(w) => (
            <List.Item
              actions={[
                <Button type="link" key="go" onClick={() => void pick(w.id)}>
                  {w.id === current ? 'Current default' : 'Set default'}
                </Button>,
              ]}
            >
              <List.Item.Meta title={w.name} description={w.id === current ? 'Active default' : undefined} />
            </List.Item>
          )}
        />
      </Card>
      <Button className="mt-6" type="default" onClick={() => navigate('/app/projects')}>
        Back to app
      </Button>
    </div>
  );
}
