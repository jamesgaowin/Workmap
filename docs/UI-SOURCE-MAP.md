# UI source map (v2 → saas-pc4.0)

Maps **aim.link-v2** routes/components to **aim.link/saas-pc4.0** sources for **layout and class names** (UI replication). Legacy code is reference-only; v2 implements behavior against Supabase.

| v2 route / page | Legacy primary files | Ported SCSS in v2 |
|-----------------|----------------------|-------------------|
| `/app/todo` — `TodoPage` | `src/pages/todo/index.jsx`, `Header.jsx`, `data.js` (`groupList`), `todo.list/index.scss` | `saas-pc4-todo-port.scss`; reminder groups: `lib/date-buckets.ts` (`bucketForReminder`); DB sync from task due: `supabase/migrations/20260415193000_sync_inbox_reminds_from_task_due.sql` |
| `/app/tasks` — `TasksPage` | `src/pages/task/index.jsx`, `components/work/operate.bar/index.jsx`, `index.scss` | `saas-pc4-task-port.scss`; UI: `components/pc40/TaskOperateBlock.tsx`, `TaskCreateCenterModal.tsx`; grouping: `lib/date-buckets.ts` |
| `/app/activity` — `ActivityPage` | `src/pages/dynamic/index.jsx`, `index.scss` | `apps/web/src/styles/saas-pc4-dynamic-port.scss` |
| `/app/messages` — `MessagesPage` | `src/pages/news/index.jsx`, `index.scss` | `apps/web/src/styles/saas-pc4-news-port.scss` |
| `/app/projects` — `ProjectListPage` | `src/pages/project/*`, `components/work/operate.bar` | `saas-pc4-project-port.scss` (existing) |
| App shell / header / drawer | `layouts/*`, `components/common/left.drawer`, `side.menu` | `saas-pc4-app-shell.scss`, `saas-pc4-theme-scope.scss` |

## Class prefixes (must match DOM)

- To-do: `ant4-todo-container`, `ant4-todo`, `ant4-todo-header`, `ant4-todo-scroll`, `ant4-todo-item*`
- Tasks: `ant4-task`, `ant4-task-wrapper`, `ant4-task-filter`, `ant4-task-list`, `view-list`
- Dynamic / activity shell: `ant4-dynamic-tab-main` (tabs: “Project tasks” / “Project map” per legacy `dynamic/index.jsx`)
- Messages: `news-content`, `news-right-content`, `new-right-title`, `news-box`, `news-box-item`

Parent app chrome must stay **`ant4-pc`** (see `AppLayout.tsx`) so CSS variables from `saas-pc4-theme-scope.scss` apply.
