import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellOutlined } from '@ant-design/icons';
import { Badge, Button, Spin, Typography, message } from 'antd';
import { MessagesLeftRail, type MessagesNavKey } from '@/components/app-chrome/MessagesLeftRail';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { audienceTaskRoleLabel } from '@/lib/message-feed';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

type AlertRow = {
  id: string;
  subject: string;
  detail: string | null;
  issued_at: string;
  seen_at: string | null;
  audience_task_role: string | null;
  about_kind: string | null;
  about_id: string | null;
  payload: Json;
};

const NAV_TITLE: Record<MessagesNavKey, string> = {
  unread: 'Unread',
  atme: 'Mentions',
  all: 'All messages',
};

const PAGE_SIZE = 50;

function looksLikeMention(r: AlertRow) {
  const t = `${r.subject ?? ''} ${r.detail ?? ''}`;
  return t.includes('@');
}

function formatMessageTime(iso: string) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function MessagesPage() {
  const { session, workspaceId, refreshWorkspaces } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<AlertRow[]>([]);
  const [taskProjectByTaskId, setTaskProjectByTaskId] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [navKey, setNavKey] = useState<MessagesNavKey>('unread');
  const [unreadHeadCount, setUnreadHeadCount] = useState(0);
  const [totalHeadCount, setTotalHeadCount] = useState(0);

  const fetchSlice = useCallback(
    async (from: number, to: number) => {
      return supabase
        .from('user_alert_feed')
        .select('id, subject, detail, issued_at, seen_at, audience_task_role, about_kind, about_id, payload')
        .eq('recipient_user_id', session.user.id)
        .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
        .order('issued_at', { ascending: false })
        .range(from, to);
    },
    [session.user.id, workspaceId],
  );

  const resolveTaskProjects = useCallback(async (list: AlertRow[]) => {
    const taskIds = [
      ...new Set(
        list
          .filter((r) => r.about_kind === 'task' && r.about_id)
          .map((r) => r.about_id as string),
      ),
    ];
    if (!taskIds.length) return;
    const { data, error } = await supabase.from('work_tasks').select('id, project_id').in('id', taskIds);
    if (error) return;
    setTaskProjectByTaskId((prev) => {
      const m = new Map(prev);
      for (const r of data ?? []) m.set(r.id as string, r.project_id as string);
      return m;
    });
  }, []);

  const refreshHeadCounts = useCallback(async () => {
    const { count: un, error: e1 } = await supabase
      .from('user_alert_feed')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', session.user.id)
      .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
      .is('seen_at', null);
    const { count: tot, error: e2 } = await supabase
      .from('user_alert_feed')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', session.user.id)
      .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`);
    if (!e1 && un != null) setUnreadHeadCount(un);
    if (!e2 && tot != null) setTotalHeadCount(tot);
  }, [session.user.id, workspaceId]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await fetchSlice(0, PAGE_SIZE - 1);
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const list = (data ?? []).map((r) => ({
      ...(r as AlertRow),
      about_kind: ((r as AlertRow).about_kind ?? null) as string | null,
      about_id: ((r as AlertRow).about_id ?? null) as string | null,
      payload: ((r as AlertRow).payload ?? {}) as Json,
    }));
    setRows(list);
    setHasMore(list.length === PAGE_SIZE);
    await resolveTaskProjects(list);
    await refreshHeadCounts();
  }, [fetchSlice, refreshHeadCounts, resolveTaskProjects]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const from = rows.length;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await fetchSlice(from, to);
    setLoadingMore(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const next = (data ?? []).map((r) => ({
      ...(r as AlertRow),
      about_kind: ((r as AlertRow).about_kind ?? null) as string | null,
      about_id: ((r as AlertRow).about_id ?? null) as string | null,
      payload: ((r as AlertRow).payload ?? {}) as Json,
    }));
    setRows((prev) => [...prev, ...next]);
    setHasMore(next.length === PAGE_SIZE);
    await resolveTaskProjects(next);
  };

  const counts = useMemo(() => {
    const atmeInLoaded = rows.filter((r) => looksLikeMention(r)).length;
    return {
      unread: unreadHeadCount,
      atme: atmeInLoaded,
      all: totalHeadCount,
    } satisfies Record<MessagesNavKey, number>;
  }, [rows, unreadHeadCount, totalHeadCount]);

  const displayed = useMemo(() => {
    if (navKey === 'unread') return rows.filter((r) => !r.seen_at);
    if (navKey === 'atme') return rows.filter((r) => looksLikeMention(r));
    return rows;
  }, [rows, navKey]);

  const emptyCopy: Record<MessagesNavKey, string> = {
    unread: 'No unread messages.',
    atme: 'No mentions in loaded messages.',
    all: 'No messages.',
  };

  const markOneRead = async (id: string) => {
    const { error } = await supabase
      .from('user_alert_feed')
      .update({ seen_at: new Date().toISOString() })
      .eq('id', id)
      .eq('recipient_user_id', session.user.id);
    if (error) message.error(error.message);
    else {
      await load();
      await refreshWorkspaces();
    }
  };

  const markAllRead = async () => {
    const { error } = await supabase
      .from('user_alert_feed')
      .update({ seen_at: new Date().toISOString() })
      .eq('recipient_user_id', session.user.id)
      .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
      .is('seen_at', null);
    if (error) message.error(error.message);
    else {
      message.success('Marked as read.');
      await load();
      await refreshWorkspaces();
    }
  };

  return (
    <div className="news-content news-content--aimlink-web-tight">
      <MessagesLeftRail
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
        selected={navKey}
        onSelect={setNavKey}
        counts={counts}
      />
      <div className="news-right-content">
          <div className="new-right-title">
          <div className="news-tab-title">
            {NAV_TITLE[navKey]}
            <div className="news-count-top">{displayed.length}</div>
          </div>
          <Text type="secondary" className="mr-3 hidden text-sm sm:inline">
            <Link to="/app/activity">Timeline</Link>
          </Text>
          <div
            className="news-set-read"
            role="button"
            tabIndex={0}
            onClick={() => void markAllRead()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void markAllRead();
              }
            }}
          >
            Mark all read
          </div>
        </div>
        <div className="news-box news-box--scroll">
          {loading ? (
            <Spin />
          ) : (
            <div className="news-box-scroll-inner">
              {displayed.length === 0 ? (
                <div className="flex h-48 items-center justify-center text-sm text-neutral-500">
                  {emptyCopy[navKey]}
                </div>
              ) : (
                displayed.map((item) => (
                  <div
                    key={item.id}
                    className={`news-box-item${!item.seen_at ? ' news-box-item--unread' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!item.seen_at) void markOneRead(item.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (!item.seen_at) void markOneRead(item.id);
                      }
                    }}
                  >
                    <Badge dot={!item.seen_at} offset={[-10, 2]}>
                      <div className="news-icon-box">
                        <BellOutlined />
                      </div>
                    </Badge>
                    <div className="news-log-box">
                      <div className="news-title-box">
                        <div className="news-title">{item.subject}</div>
                        <div className="news-time">{formatMessageTime(item.issued_at)}</div>
                      </div>
                      {audienceTaskRoleLabel(item.audience_task_role) ? (
                        <div className="text-xs text-neutral-500">
                          Role: {audienceTaskRoleLabel(item.audience_task_role)}
                        </div>
                      ) : null}
                      {item.detail ? (
                        <div className="news-log">
                          <div className="news-log-item">{item.detail}</div>
                        </div>
                      ) : null}
                      {item.about_kind === 'task' && item.about_id ? (
                        <div
                          className="mt-2 flex flex-wrap gap-x-3 gap-y-1"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          role="presentation"
                        >
                          <Button type="link" className="h-auto p-0" onClick={() => openTask(item.about_id)}>
                            Open task
                          </Button>
                          {taskProjectByTaskId.get(item.about_id) ? (
                            <Link to={`/app/projects/${taskProjectByTaskId.get(item.about_id)}`}>Open project</Link>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
              {hasMore && rows.length > 0 ? (
                <div className="news-load-more-wrap">
                  <Button type="default" size="small" loading={loadingMore} onClick={() => void loadMore()}>
                    Load more messages
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
