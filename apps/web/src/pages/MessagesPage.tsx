import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellOutlined } from '@ant-design/icons';
import { Badge, Button, Spin, message } from 'antd';
import { MessagesLeftRail, type MessagesNavKey } from '@/components/app-chrome/MessagesLeftRail';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

type AlertRow = {
  id: string;
  subject: string;
  detail: string | null;
  issued_at: string;
  seen_at: string | null;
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
  const [rows, setRows] = useState<AlertRow[]>([]);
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
        .select('id, subject, detail, issued_at, seen_at')
        .eq('recipient_user_id', session.user.id)
        .or(`workspace_id.eq.${workspaceId},workspace_id.is.null`)
        .order('issued_at', { ascending: false })
        .range(from, to);
    },
    [session.user.id, workspaceId],
  );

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
    const list = (data ?? []) as AlertRow[];
    setRows(list);
    setHasMore(list.length === PAGE_SIZE);
    await refreshHeadCounts();
  }, [fetchSlice, refreshHeadCounts]);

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
    const next = (data ?? []) as AlertRow[];
    setRows((prev) => [...prev, ...next]);
    setHasMore(next.length === PAGE_SIZE);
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
                      {item.detail ? (
                        <div className="news-log">
                          <div className="news-log-item">{item.detail}</div>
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
