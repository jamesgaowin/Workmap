import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Dropdown, Input, Menu, Spin, message } from 'antd';
import { CaretRightOutlined, SearchOutlined, SortAscendingOutlined } from '@ant-design/icons';
import { TodoLeftRail, type TodoNavKey } from '@/components/pc40/TodoLeftRail';
import {
  DATE_BUCKET_ORDER,
  type DateBucketKey,
  bucketForReminder,
} from '@/lib/date-buckets';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { supabase } from '@/lib/supabase';

type InboxRow = {
  id: string;
  subject: string;
  progress: string;
  linked_task_id: string | null;
  linked_project_id: string | null;
  created_at: string;
  updated_at: string;
  reminds_at: string | null;
};

const NAV_TITLE: Record<TodoNavKey, string> = {
  myTodo: 'My to-do',
  allTask: 'Waiting for my completion',
  todayAdd: 'Waiting for my confirmation',
  todayFinish: 'Waiting for my assignment',
  approvalItems: 'Approval items',
  workReport: 'Work report',
};

const TODO_GROUP_LABEL: Record<DateBucketKey, string> = {
  overdue: 'Overdue',
  today: "Today's to-do",
  week: 'Within 7 days',
  later: 'Later',
  none: 'Unscheduled',
};

/** Legacy `sortList` keys from saas-pc4.0 `pages/todo/data.js`: 1 / 3 / 2. */
type SortKey = '1' | '2' | '3';

const SORT_LABEL: Record<SortKey, string> = {
  '1': 'Earliest created',
  '3': 'Recently updated',
  '2': 'Manual (list order)',
};

function navShowsInbox(nav: TodoNavKey) {
  return nav === 'myTodo' || nav === 'allTask' || nav === 'todayAdd';
}

function formatReminder(iso: string | null) {
  if (!iso) return 'No reminder';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function TodoPage() {
  const { session, workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<InboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [navKey, setNavKey] = useState<TodoNavKey>('myTodo');
  const [sortKey, setSortKey] = useState<SortKey>('3');
  const [searchDraft, setSearchDraft] = useState('');
  const [searchValue, setSearchValue] = useState('');
  const [isSearch, setIsSearch] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<DateBucketKey, boolean>>(() => ({
    overdue: true,
    today: true,
    week: true,
    later: true,
    none: true,
  }));

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('personal_inbox_items')
      .select(
        'id, subject, progress, linked_task_id, linked_project_id, created_at, updated_at, reminds_at',
      )
      .eq('owner_user_id', session.user.id)
      .eq('workspace_id', workspaceId)
      .in('progress', ['pending', 'in_progress'])
      .order('list_position', { ascending: true })
      .order('created_at', { ascending: false });
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    setRows((data ?? []) as InboxRow[]);
  }, [session.user.id, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCount = rows.length;

  const counts = useMemo<Partial<Record<TodoNavKey, number>>>(
    () => ({
      myTodo: openCount,
      allTask: openCount,
      todayAdd: openCount,
      todayFinish: 0,
      approvalItems: 0,
      workReport: 0,
    }),
    [openCount],
  );

  const visibleRows = useMemo(() => {
    if (!navShowsInbox(navKey)) return [];
    let list = rows;
    const q = searchValue.trim().toLowerCase();
    if (q) list = list.filter((r) => r.subject.toLowerCase().includes(q));
    const sorted = [...list];
    if (sortKey === '1') {
      sorted.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    } else if (sortKey === '3') {
      sorted.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }
    return sorted;
  }, [rows, navKey, searchValue, sortKey]);

  const grouped = useMemo(() => {
    const m = new Map<DateBucketKey, InboxRow[]>();
    for (const k of DATE_BUCKET_ORDER) m.set(k, []);
    for (const r of visibleRows) {
      const b = bucketForReminder(r.reminds_at);
      m.get(b)!.push(r);
    }
    for (const k of DATE_BUCKET_ORDER) {
      m.get(k)!.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }
    return m;
  }, [visibleRows]);

  const markDone = async (item: InboxRow) => {
    const { error } = await supabase
      .from('personal_inbox_items')
      .update({ progress: 'done', finished_at: new Date().toISOString() })
      .eq('id', item.id)
      .eq('owner_user_id', session.user.id);
    if (error) message.error(error.message);
    else {
      message.success('Marked done.');
      await load();
    }
  };

  const sortMenu = (
    <Menu
      selectedKeys={[sortKey]}
      onClick={({ key }) => {
        setSortKey(key as SortKey);
      }}
    >
      {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
        <Menu.Item key={k}>{SORT_LABEL[k]}</Menu.Item>
      ))}
    </Menu>
  );

  const showQuick = navShowsInbox(navKey) && (navKey === 'myTodo' || navKey === 'allTask') && searchValue === '';

  const toggleGroup = (g: DateBucketKey) => {
    setOpenGroups((o) => ({ ...o, [g]: !o[g] }));
  };

  const renderItem = (item: InboxRow) => (
    <div key={item.id} className="ant4-todo-item">
      <div className="ant4-todo-item-box">
        <div className="ant4-todo-item-content">
          <div className="ant4-todo-item-left">
            <div className="ant4-todo-left-name">
              <span className="ant4-todo-item-left-name">{item.subject}</span>
            </div>
            <div className="ant4-todo-left-info">
              <span>{item.progress}</span>
              <span>{formatReminder(item.reminds_at)}</span>
            </div>
          </div>
          <div className="ant4-todo-item-right ant4-todo-item-right--always">
            {item.linked_task_id ? (
              <Button type="link" className="px-0" onClick={() => openTask(item.linked_task_id!)}>
                Open task
              </Button>
            ) : null}
            {item.linked_project_id ? (
              <Link to={`/app/projects/${item.linked_project_id}`}>Project</Link>
            ) : null}
            <Button type="link" className="px-0" onClick={() => void markDone(item)}>
              Done
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="ant4-todo-container">
      <TodoLeftRail
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
        selected={navKey}
        onSelect={setNavKey}
        counts={counts}
      />
      <div className="ant4-todo">
        <div className="ant4-todo-header">
          <div className="ant4-todo-header-left">
            <div className="ant4-todo-header-left-title">{NAV_TITLE[navKey]}</div>
            <div className="ant4-todo-header-left-count">{visibleRows.length}</div>
          </div>
          <div className="ant4-todo-header-right">
            {navShowsInbox(navKey) ? (
              <>
                <div className="ant4-todo-header-right-search">
                  {isSearch ? (
                    <Input
                      allowClear
                      autoFocus
                      placeholder="Search"
                      value={searchDraft}
                      onChange={(e) => setSearchDraft(e.target.value)}
                      onPressEnter={() => setSearchValue(searchDraft.trim())}
                      onBlur={() => {
                        setSearchValue(searchDraft.trim());
                        if (!searchDraft.trim()) setIsSearch(false);
                      }}
                      style={{ width: 220 }}
                    />
                  ) : (
                    <div
                      className="ant4-icon-search"
                      role="button"
                      tabIndex={0}
                      onClick={() => setIsSearch(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setIsSearch(true);
                        }
                      }}
                    >
                      <SearchOutlined />
                      Search
                    </div>
                  )}
                </div>
                <Dropdown overlay={sortMenu} trigger={['click']} overlayClassName="ant4-todo-dropdown">
                  <div className="ant4-todo-header-right-sort">
                    <SortAscendingOutlined />
                    {SORT_LABEL[sortKey]}
                  </div>
                </Dropdown>
                <Button type="link" className="ml-2" onClick={() => void load()}>
                  Refresh
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {showQuick ? <div className="ant4-todo-quick" /> : null}

        <div className="ant4-todo-scroll">
          <div className="ant4-todo-scroll-container">
            <div className="ant4-todo-group-content">
              <Spin spinning={loading}>
                {!navShowsInbox(navKey) ? (
                  <div className="px-8 py-6 text-sm text-neutral-500">
                    This category is not wired in v2 yet. Use &quot;My to-do&quot;, &quot;Waiting for my completion&quot;, or
                    &quot;Waiting for my confirmation&quot; for your inbox.
                  </div>
                ) : visibleRows.length === 0 ? (
                  <div className="px-8 py-6 text-sm text-neutral-500">
                    No open to-do items. Assign tasks (responsible / confirmer) to receive workbench entries.
                  </div>
                ) : (
                  DATE_BUCKET_ORDER.map((bk) => {
                    const items = grouped.get(bk) ?? [];
                    if (items.length === 0) return null;
                    const expanded = openGroups[bk];
                    return (
                      <div key={bk} className="ant4-todo-group-block">
                        <div
                          className="ant4-todo-group-title"
                          role="button"
                          tabIndex={0}
                          onClick={() => toggleGroup(bk)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleGroup(bk);
                            }
                          }}
                        >
                          <span className="ant4-todo-group-title-icon">
                            <CaretRightOutlined
                              style={{ transform: expanded ? 'rotate(90deg)' : undefined, transition: 'transform 0.2s' }}
                            />
                          </span>
                          <span className="ant4-todo-group-title-name">{TODO_GROUP_LABEL[bk]}</span>
                          <span className="ant4-todo-group-title-count">{items.length}</span>
                        </div>
                        {expanded ? <div className="ant4-todo-group-body">{items.map(renderItem)}</div> : null}
                      </div>
                    );
                  })
                )}
              </Spin>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
