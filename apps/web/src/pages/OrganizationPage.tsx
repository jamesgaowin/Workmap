import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ConfigProvider, Form, Input, Modal, Spin, Typography, message } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import enUS from 'antd/es/locale/en_US';
import { supabase } from '@/lib/supabase';
import { LEGACY_APP_DOCUMENT_TITLE } from '@/lib/document-meta';
import {
  createWorkspaceAsOwner,
  fetchUserWorkspaces,
  setDefaultWorkspace,
} from '@/lib/workspace-registry';
import { AIMLINK_LOGO_DARK_ON_LIGHT } from '@/lib/brand-logos';
import registerHeroSvg from '@/assets/en/register_user.svg';

const { Text, Title } = Typography;

/**
 * Post-auth workspace gate: choose an existing organization or create one (`workspaces` + trigger membership).
 * Matches legacy weblogin `/organization` flow; reads/writes `user_profiles.default_workspace_id`.
 */
export function OrganizationPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<{ id: string; name: string }[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [form] = Form.useForm<{ name: string }>();

  const reload = useCallback(async (uid: string) => {
    const { data: prof } = await supabase
      .from('user_profiles')
      .select('default_workspace_id')
      .eq('id', uid)
      .maybeSingle();
    setCurrent(prof?.default_workspace_id ?? null);
    const list = await fetchUserWorkspaces(uid);
    setWorkspaces(list);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session?.user) {
        if (!cancelled) setLoading(false);
        navigate('/signin', { replace: true });
        return;
      }
      setUserId(session.user.id);
      try {
        await reload(session.user.id);
      } catch (e) {
        message.error(e instanceof Error ? e.message : 'Could not load organizations.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [navigate, reload]);

  useEffect(() => {
    if (!loading && userId) {
      document.title = LEGACY_APP_DOCUMENT_TITLE;
    }
  }, [loading, userId]);

  const enterApp = useCallback(() => {
    navigate('/app/todo', { replace: true });
  }, [navigate]);

  const pick = async (id: string) => {
    if (!userId) return;
    try {
      await setDefaultWorkspace(userId, id);
      setCurrent(id);
      enterApp();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not set default organization.');
    }
  };

  const onBack = async () => {
    await supabase.auth.signOut();
    navigate('/signin', { replace: true });
  };

  const openCreate = () => {
    form.resetFields();
    setCreateOpen(true);
  };

  const submitCreate = async () => {
    if (!userId) return;
    let values: { name: string };
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setCreateSubmitting(true);
    try {
      const id = await createWorkspaceAsOwner(values.name);
      await setDefaultWorkspace(userId, id);
      message.success('Organization created.');
      setCreateOpen(false);
      await reload(userId);
      enterApp();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not create organization.');
    } finally {
      setCreateSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <ConfigProvider locale={enUS}>
      <div className="aimlink-pc flex min-h-screen flex-col bg-white md:flex-row">
        <div className="flex min-h-0 flex-1 flex-col px-8 pb-10 pt-8 md:max-w-[560px] md:px-14 md:pt-12">
          <header className="mb-10 flex items-center gap-3">
            <img
              src={AIMLINK_LOGO_DARK_ON_LIGHT}
              alt="aim.link"
              className="block h-9 w-auto max-w-[min(100%,153px)] object-contain object-left"
            />
          </header>
          <Title level={2} className="!mb-2 !mt-0">
            Choose organization
          </Title>
          <Text type="secondary" className="mb-8 block text-base">
            Select an organization to continue, or create a new one. Your choice is saved as the default workspace.
          </Text>

          {workspaces.length === 0 ? (
            <div className="mb-6 rounded border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center">
              <Text type="secondary">You are not a member of any organization yet.</Text>
            </div>
          ) : (
            <ul className="mb-2 divide-y divide-neutral-200 border-y border-neutral-200">
              {workspaces.map((w) => (
                <li key={w.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-4 py-4 text-left transition hover:bg-neutral-50"
                    onClick={() => void pick(w.id)}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-medium text-neutral-900">{w.name}</span>
                      {w.id === current ? (
                        <span className="text-xs text-neutral-500">Current default</span>
                      ) : null}
                    </span>
                    <RightOutlined className="shrink-0 text-neutral-400" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <Button type="link" className="mb-10 h-auto justify-start p-0 text-base" onClick={openCreate}>
            + Create organization
          </Button>

          <div className="mt-auto">
            <Button size="large" className="min-w-[120px]" onClick={() => void onBack()}>
              <LeftOutlined />
              &nbsp;Back
            </Button>
          </div>
        </div>

        <div
          className="hidden min-h-[320px] flex-1 items-center justify-center p-8 md:flex"
          style={{ background: 'linear-gradient(180deg, #ffe8e0 0%, #ffd4c4 100%)' }}
        >
          <img
            src={registerHeroSvg}
            alt=""
            className="max-h-[min(520px,70vh)] w-full max-w-lg object-contain"
          />
        </div>
      </div>

      <Modal
        title="Create organization"
        visible={createOpen}
        onCancel={() => setCreateOpen(false)}
        footer={[
          <Button key="cancel" onClick={() => setCreateOpen(false)}>
            Cancel
          </Button>,
          <Button key="ok" type="primary" loading={createSubmitting} onClick={() => void submitCreate()}>
            Create
          </Button>,
        ]}
        destroyOnClose
      >
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item
            name="name"
            label="Organization name"
            rules={[
              { required: true, message: 'Please enter a name.' },
              { max: 120, message: 'Name must be at most 120 characters.' },
            ]}
          >
            <Input placeholder="e.g. Acme Consulting" autoComplete="organization" />
          </Form.Item>
        </Form>
      </Modal>
    </ConfigProvider>
  );
}
