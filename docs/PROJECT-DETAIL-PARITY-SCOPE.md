# Project detail — visual parity reference & scope (PD-002 / PD-003)

## Token & class sources (PD-002)

| Layer | v2 path |
|--------|---------|
| Theme variables | `apps/web/src/styles/aimlink-web-theme-scope.scss` (from legacy `theme.scss`) |
| Project list / port styles | `apps/web/src/styles/aimlink-web-project-port.scss` |
| Task shell (taskAndFile) | `apps/web/src/styles/aimlink-web-project-detail-task-shell.scss` |
| App chrome | `apps/web/src/styles/aimlink-web-app-shell.scss`, `aimlink-web-shell-layout.scss` |

Authoritative **BEM / ant4-*** names for project detail: `ant4-project-detail-*`, `ant4-project-details-task-*`, `ant4-project-tasklist-*`.

Legacy reference tree: the archived Aim.link desktop **`project.details/`** tree (especially `taskAndFile/`, `header/`, `overview/`).

## Out of scope for current phase (PD-003) — examples

- Live **WBS map**, **Gantt**, **Process map** editors and viewers (tabs remain disabled placeholders unless otherwise specified).
- **DingTalk** / **WebSocket** task refresh parity.
- Full **OperateBar** filters, saved views, grouping, multi-sort (UI may show placeholders).
- **BatchEdit** / import-export / drag reorder tasks (see checklist **Future** rows).
- **Inventory** list create AI / drag reorder / `icon-allTask` mode switch (unless backend added).

Current checklist rows tagged **`(Future, N/A v2 current phase)`** are deferred by this scope and should not block this phase release.

## URL convention (PD-043)

- Optional query **`?view=`** on project detail: `list` \| `table` \| `board` \| `overview` \| `mind` \| `files`.
- Optional query **`?task=<taskId>`** is now supported: opening a task writes `task`, closing drawer clears it; page load with `task` opens the drawer for that ID.
- Default tab **Task list** omits `view` from the query string for a cleaner URL.

## Golden screenshots (PD-001)

Add PNG/SVG under **`docs/assets/project-detail/`** (folder is now tracked), one file per sub-view, named for example:

- `task-list.png`, `table.png`, `kanban.png`, `mind.png`, `files.png`, `overview.png`

**Current repo state**: the six `*.png` files exist as **English-labeled placeholders** at **1280×800**; swap them for real captures when you lock the baseline.

Reference legacy build: **`archived Aim.link desktop app`** branch used for parity (record exact branch/commit in PR when updating screenshots).  
Runbook: **`docs/assets/project-detail/README.md`**, step checklist **`docs/assets/project-detail/replacement-checklist.md`**, and capture log **`docs/assets/project-detail/capture-notes.md`**.

## Scroll & sticky header (PD-200)

- The project **title / summary / settings** block and the **primary task control row** (List / New task / Search / …) are **not sticky**; they scroll with the page shell like the current v2 layout.
- When the **task shell** is visible, the main vertical scroll for list/table/board content is **`ant4-project-details-task-right-content`** (`overflow: auto`), not the full viewport—avoid nesting second scroll unless a future PR explicitly makes the header sticky.

## Network errors & retry (PD-181)

- **No automatic retry** for failed Supabase reads/writes on this page. After an error toast, the user **refreshes the browser** or **navigates away and back** to re-run `load()`. Optional later work: explicit **Retry** on toast or inline banner.

## Narrow viewport & Kanban width (PD-201 / PD-202)

- **`< 1024px`**: page horizontal padding follows **`aimlink-web-shell-layout.scss`** (same as other `aimlink-web-page` routes). The task shell **stacks** the left **Task lists** rail above the right column (**`aimlink-web-project-detail-task-shell.scss`** media query).
- **Kanban**: the column track uses **horizontal scroll** inside a **`min-width: 0`** tab content holder so the **page width does not grow** with many columns (`aimlink-web-project-port.scss`).

## Visual baseline & diff tolerance (PD-220 / PD-221)

- **Baseline capture**: at **1280×800**, export PNGs for **Task list**, **Table**, **Kanban**, and **Overview** (see filenames under **Golden screenshots** above).
- **Allowed delta**: small differences in **font rasterization** (macOS vs Windows), **sub-pixel text width**, and **scrollbar width** are acceptable; assert **layout grid**, **spacing steps**, and **token colors** (G10/G30/B80, etc.) rather than bit-identical screenshots.

## File downloads — signed URLs (PD-251)

- **`getAssetSignedUrl`** (`apps/web/src/lib/project-files.ts`) uses **`createSignedUrl`** with default **`expiresSec = 3600`** (1 hour). The UI opens the URL in a **new tab** and does **not** persist the signed query string in app state beyond the click.

## Legacy ↔ v2 traceability (PD-261)

| Legacy area (`archived Aim.link desktop app`) | v2 implementation |
|----------------------------|---------------------|
| `src/pages/project.details/` (page shell, header) | `ProjectDetailPage.tsx` + `aimlink-web-project-port.scss` (`.ant4-project-detail*`) |
| `project.details/taskAndFile/` (split layout, list rail, operate strip) | Same page + `aimlink-web-project-detail-task-shell.scss` (`ant4-project-details-task-*`) |
| Task list / table / board listing | `ProjectDetailPage.tsx` (Tabs + list/grid/kanban) + `aimlink-web-project-port.scss` (`ant4-project-tasklist-*`, table, kanban) |
| Overview / participants / lead | `ProjectDetailPage.tsx` (`overviewSections`) |
| Files list | `ProjectDetailPage.tsx` (Files tab) + `uploadProjectFile` / `getAssetSignedUrl` in `lib/project-files.ts` |
| Mind / tree | `ProjectDetailPage.tsx` (Mind tab) + `Tree` |
| Task drawer | `TaskDetailDrawer.tsx` + `TaskDrawerContext.tsx` (app shell) |

## Manual RLS & security tests (PD-250 / PD-252)

- See **`docs/PROJECT-DETAIL-RLS-MANUAL-TEST.md`** for the step matrix (two-account checks, file remove, signed URL expectations).

## Large task list behavior (PD-183)

- Current v2 list flattening uses a **parent → children map** in one pass before DFS rendering, avoiding repeated O(n²) scans for large task sets.
- Virtualized rendering is still a future enhancement; this pass keeps existing UI while improving baseline responsiveness.
