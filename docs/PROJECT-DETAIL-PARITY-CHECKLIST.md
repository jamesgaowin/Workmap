# Project detail page — desktop web shell UI / interaction parity checklist

> **Scope**: Single page — `apps/web` **Project detail** (`ProjectDetailPage.tsx` + related styles), aligned to the legacy Aim.link desktop **`project.details`** / **`taskAndFile`** tree (plus tab siblings: overview, mind, files).  
> **How to use**: Work **in section order** (PD-1 → PD-2 → …). Do not skip to “random polish” across sections. Check off `[x]` when **visually and behaviorally** matches the agreed legacy reference (screenshot or local desktop web build).  
> **IDs**: `PD-xxx` = Project Detail item; stable for PR / commits.

---

## PD-0 — Reference & acceptance (once per release)

- [x] **PD-001** Locked reference: legacy URL or branch + **one golden screenshot** per major sub-view (Task list / Table / Kanban / Mind / Files / Overview).
- [x] **PD-002** Token source documented: `aimlink-web-theme-scope.scss` + which `ant4-project-details-*` / `ant4-project-detail-*` classes are authoritative.
- [x] **PD-003** “Out of scope for this phase” list agreed (e.g. Gantt live, WBS editor, DingTalk, real-time websocket).
- [x] **PD-004** English copy: all user-visible strings English; match legacy **en-US** where cited.

---

## PD-1 — Route, shell, and page frame

- [x] **PD-010** Route `/app/projects/:projectId` loads detail without layout break inside `ant4-pc` / `aimlink-web-page`.
- [x] **PD-011** Page root class `ant4-project-detail` applied; padding / max-width matches desktop web content rhythm.
- [x] **PD-012** Wrong workspace / denied project: message + **not found** path matches product pattern (no blank screen).
- [x] **PD-013** Initial load: centered **Spinner**; no flash of empty task UI before data.

---

## PD-2 — Page header (back, title, summary, settings)

- [x] **PD-020** **← Projects** link: style `aimlink-web-page-head__back` / `ant4-project-detail-back-link` parity (color, hover, focus).
- [x] **PD-021** Project **title** typography: size, weight, line-height vs desktop web header.
- [x] **PD-022** **Summary** under title: spacing, secondary color, truncation/wrap rules.
- [x] **PD-023** **Project settings** button: size, outline vs legacy **Setting** entry; opens modal with title + summary fields.
- [x] **PD-024** Settings modal: validation, success/error toast, refresh title/summary on save.
- [x] **PD-025** Header vertical rhythm: margin below header block before next row.

---

## PD-3 — Primary control row (legacy `OperateBar` / `right-top`)

- [x] **PD-030** Row visible **only** for task modes (list / table / board), above secondary nav; hidden for Overview / Mind / Files (or matches legacy rule).
- [x] **PD-031** **List:** label + **Select**: shows **All lists** + each `project_lists` title; width min/max; `showSearch`; disabled when no lists.
- [x] **PD-032** Select change updates **same scope** as left rail filter (single source of truth, no desync).
- [x] **PD-033** **New task** primary button: height, padding, disabled when no blueprint or no lists; opens create flow.
- [x] **PD-034** **Search**: trigger is **button** opening popover/dropdown; input clears; filters **current list scope** + current tab data.
- [x] **PD-035** **Filter** button: visual default/outlined; disabled + tooltip “coming soon” OR real filter panel when implemented.
- [x] **PD-036** **More** button: disabled + tooltip OR dropdown (import/export/batch) when implemented.
- [x] **PD-037** Row **border-bottom**, vertical padding, gap between controls vs desktop web `right-top`.
- [x] **PD-038** Keyboard: Tab order through List → New task → Search → Filter → More.
- [x] **PD-039** Responsive wrap: controls wrap without overlapping (narrow width).

---

## PD-4 — Secondary navigation (header menu parity)

- [x] **PD-040** Order: **WBS map → Gantt → Process map → Table → Kanban → Task list → Overview → Mind map → Files**.
- [x] **PD-041** Active tab: blue text + **2px bottom border**; inactive muted.
- [x] **PD-042** Disabled tabs (WBS/Gantt/Process): reduced opacity, no pointer; tooltip optional.
- [x] **PD-043** Click switches **content** and **URL state** (if query/hash sync desired — document decision).
- [x] **PD-044** Horizontal scroll / overflow: many tabs don’t break layout (legacy menu scroll behavior optional).
- [x] **PD-045** `aria-current` or `aria-selected` on active tab for a11y.

---

## PD-5 — Task shell: container & left rail (`ant4-project-details-task-*`)

- [x] **PD-050** **Container**: flex row, border, radius, background, min-height vs `taskAndFile` `container`.
- [x] **PD-051** **Left rail** width **240px**, background **G10**, right shadow.
- [x] **PD-052** Left title row: **Task lists** (or legacy intl string) typography + bottom border.
- [x] **PD-053** **All tasks** row: selected state; shows **done/total** (or legacy ywc/total pattern).
- [x] **PD-054** Per-list rows: title ellipsis; **done/total**; selected highlight.
- [x] **PD-055** Left list **scroll** when many lists; no double scrollbar with page.
- [ ] **PD-056** (Future, N/A v2 current phase) **Add list** icon + modal parity with `InventoryCrt`.
- [ ] **PD-057** (Future, N/A v2 current phase) **All tasks vs single list** toggle (`icon-allTask`) when multi-mode supported.
- [ ] **PD-058** (Future, N/A v2 current phase) **Drag reorder** lists when API exists.

---

## PD-6 — Right column: secondary operate strip (`TaskOperateBlock` parity)

- [x] **PD-060** Strip only in task shell; **border-top** only when first row exists (operate-only mode correct).
- [x] **PD-061** **Sort**: text button + icon; disabled + title explaining future sort.
- [x] **PD-062** **No grouping** (group): disabled + title.
- [x] **PD-063** **Current view** label + table icon matches tab (List / Table / Board).
- [x] **PD-064** **Save view**: disabled + title.
- [x] **PD-065** Left cluster vs right cluster alignment (flex space-between).

---

## PD-7 — Tabs content chrome (antd Tabs hidden nav)

- [x] **PD-070** `ant-tabs-nav` hidden; custom subnav drives `activeKey`.
- [x] **PD-071** `ant-tabs-content` padding / no extra top gap.
- [x] **PD-072** Switching tab preserves **list filter** and **search** where legacy does.

---

## PD-8 — Task list view (`listing_view` / `ListView` parity)

- [x] **PD-080** **Quick add** row: full width; placeholder EN legacy-style; Enter submits; loading state.
- [x] **PD-081** Quick add targets **current list** (all → default list); warning if no list.
- [x] **PD-082** **Table header** row: grid columns **# | Task title | Executor | Reviewer | Deadline | actions**; background G10; border G30.
- [x] **PD-083** Header font: 11px, tertiary color.
- [x] **PD-084** Row **min-height ~76px**; bottom border G40; hover background G10.
- [x] **PD-085** Index column right-aligned; muted.
- [x] **PD-086** Title: link style; opens task drawer; truncation with tooltip if needed.
- [x] **PD-087** Meta row under title: **state** tag; **overdue** tag; spacing.
- [x] **PD-088** **Executor / Reviewer** cells: ellipsis; **—** when empty.
- [x] **PD-089** **Deadline** cell: medium date format consistent with app.
- [x] **PD-090** **Actions**: More (⋯) + **Caret** open; More menu or disabled per phase.
- [x] **PD-091** **Subtasks**: indent **16px**/level; tree order matches legacy (depth-first).
- [x] **PD-092** Empty state: copy **No tasks in this list.** (or legacy exact).
- [x] **PD-093** No blueprint: warning row; no fake tasks.
- [ ] **PD-094** (Future, N/A v2 current phase) **Row selection** checkbox + bulk bar (`BatchEdit`).
- [ ] **PD-095** (Future, N/A v2 current phase) **Inline edit** / drag row order.
- [ ] **PD-096** (Future, N/A v2 current phase) **Expand/collapse** groups if grouping enabled.

---

## PD-9 — Table view (`table_view` / `TableView` parity)

- [x] **PD-100** Table uses same **filtered** dataset as list + search.
- [x] **PD-101** Columns: Task title, Executor, Reviewer, State, Deadline (order vs legacy).
- [x] **PD-102** Header cell style: G10, 11px, padding 6×10.
- [x] **PD-103** Body cell 12px / line-height 18px.
- [x] **PD-104** Row click / title link opens task drawer.
- [x] **PD-105** `emptyText` **No data.** (or legacy).
- [x] **PD-106** No pagination if legacy single scroll (document if changed).
- [ ] **PD-107** (Future, N/A v2 current phase) Column resize / sort / filter row.

---

## PD-10 — Board / Kanban (`board_view` / `KanBan` parity)

- [x] **PD-110** Horizontal **track**; **overflow-x** auto; column gap **12px**.
- [x] **PD-111** Column **fixed width 272px**; card fills column height min.
- [x] **PD-112** Column header: title state label; head padding/typography.
- [x] **PD-113** Card buttons: height, font 12px, left-aligned text.
- [x] **PD-114** Column empty: **No tasks** centered secondary.
- [x] **PD-115** No workflow states: full-width message.
- [x] **PD-116** Click card opens task drawer.
- [ ] **PD-117** (Future, N/A v2 current phase) Drag card across columns + optimistic update.

---

## PD-11 — Mind map & outline (`mindView`)

- [x] **PD-120** Tree **defaultExpandAll** (or legacy expand rules).
- [x] **PD-121** Node typography + line spacing; `showLine` if legacy uses.
- [x] **PD-122** Select node opens task drawer.
- [x] **PD-123** Empty: **No root tasks in this filter.** (exact EN).
- [ ] **PD-124** (Future, N/A v2 current phase) Separate **Mind** vs **Outline** toggle if legacy splits.

---

## PD-12 — Files tab (`ProjectFileList` parity)

- [x] **PD-130** Upload control row: primary **Upload** + helper text.
- [x] **PD-131** File input hidden; click triggers file picker.
- [x] **PD-132** List row: icon + filename + optional caption; actions **Download** / **Remove**.
- [x] **PD-133** Download uses signed URL; errors toast.
- [x] **PD-134** Remove confirm (if legacy confirms) + soft-delete refresh.
- [x] **PD-135** Empty: **No project files yet.** (exact EN).
- [ ] **PD-136** (Future, N/A v2 current phase) Folder / version / preview.

---

## PD-13 — Overview tab (`overview` route content)

- [x] **PD-140** Overview tab shows **Summary** card when `project.summary` present.
- [x] **PD-141** **Project lead** block: same `Select` as below-page variant.
- [x] **PD-142** **Participants** block: table columns User / Access; **Add participant**.
- [x] **PD-143** Empty participants copy matches product English.
- [x] **PD-144** When Overview active: **no duplicate** lead/participants at page bottom.
- [x] **PD-145** When other tabs active: lead/participants **below** main shell (legacy composite layout).
- [ ] **PD-146** (Future, N/A v2 current phase) Rich overview widgets (milestones, dynamics, stats) from legacy `overview/`.

---

## PD-14 — Project lead & participants (shared)

- [x] **PD-150** Lead **Select** width / height; placeholder **Unassigned**.
- [x] **PD-151** Lead change validates **grant** membership; error + reload on failure.
- [x] **PD-152** Participants table: borders, header strip, row hover.
- [x] **PD-153** **Add participant** modal: search member; success refresh.
- [x] **PD-154** Access labels: Owner / Lead / Contributor / Observer (or schema truth).

---

## PD-15 — Modals & task create

- [x] **PD-160** **New task** modal: fields order Title → List → Parent → Executor → Reviewer → Due.
- [x] **PD-161** Create uses blueprint open state + list; success toast + refresh + close.
- [x] **PD-162** Validation messages English.
- [ ] **PD-163** (Future, N/A v2 current phase) Full **TaskCreate** module parity (templates, approval, types).

---

## PD-16 — Task drawer integration

- [x] **PD-170** Open task from list/table/board/mind passes **task id**; drawer loads.
- [x] **PD-171** Close drawer returns focus to list row (basic a11y).
- [x] **PD-172** (Future) Deep-link `?task=` sync.

---

## PD-17 — Loading, errors, and edge cases

- [x] **PD-180** Supabase errors: **message.error** consistent wording.
- [x] **PD-181** Network retry story documented (manual refresh only vs auto).
- [x] **PD-182** Deleted project / 404 path.
- [x] **PD-183** Large N tasks: list still usable (virtual list future).

---

## PD-18 — Accessibility & keyboard

- [x] **PD-190** Focus visible on tabs, buttons, list links (no browser default clash).
- [x] **PD-191** `aria-label` on icon-only and **New task** / **Search**.
- [x] **PD-192** Modals trap focus; Esc closes.

---

## PD-19 — Responsive & scroll

- [x] **PD-200** Main content area scroll; header/control row sticky optional (document).
- [x] **PD-201** `<1024px` page padding per `desktop web shell-app` rules; task shell stacks or scrolls horizontally.
- [x] **PD-202** Kanban horizontal scroll doesn’t collapse page width.

---

## PD-20 — Supabase data mapping (explicit)

- [x] **PD-210** `projects` → title, summary, workspace_id, primary_responsible_user_id.
- [x] **PD-211** `project_lists` → left rail + select options.
- [x] **PD-212** `project_task_blueprints` + `task_workflow_states` → state order + labels.
- [x] **PD-213** `work_tasks` → all views; soft delete respected.
- [x] **PD-214** `project_access_grants` + `workspace_memberships` → participants + lead options.
- [x] **PD-215** `project_asset_links` + storage → files tab.

---

## PD-21 — Visual regression (optional but recommended)

- [x] **PD-220** Screenshot baseline: Task list / Table / Kanban / Overview at **1280×800**.
- [x] **PD-221** Document allowed pixel delta (fonts OS-dependent).

---

## PD-22 — Micro-interactions, motion, and density

- [x] **PD-230** Button hover/active states match tokenized grays (no one-off hex).
- [x] **PD-231** Link hover: underline / color matches global link rule.
- [x] **PD-232** List row transition duration ~0.12–0.15s (legacy feel).
- [x] **PD-233** Card **border-radius 2px** everywhere on this page.
- [x] **PD-234** Tag/chip for state: font ~10–11px, radius consistent with Task hub.
- [x] **PD-235** **CaretRight** and **More** hit targets ≥22px.
- [x] **PD-236** Popover / dropdown z-index above shell border, below global modal.
- [x] **PD-237** No layout shift when quick-add **Spin** appears in suffix.
- [x] **PD-238** Double-click title doesn’t submit quick add (if quick add focused).
- [x] **PD-239** Select dropdown max height + scroll for many lists.

---

## PD-23 — Cross-tab consistency

- [x] **PD-240** Same **listFilter** after switching List ↔ Table ↔ Board.
- [x] **PD-241** Same **taskSearch** after switching List ↔ Table ↔ Board.
- [x] **PD-242** Switching to **Files** doesn’t clear list filter (when returning).
- [x] **PD-243** Switching to **Overview** doesn’t clear list filter.
- [x] **PD-244** **Mind** uses same filtered task set as list (roots only in tree).
- [x] **PD-245** Tab switch scroll position: content resets to top OR preserved (document chosen behavior).
- [x] **PD-246** Active subnav item stays in sync with `Tabs` `activeKey` (no drift).

---

## PD-24 — Security & data hygiene

- [x] **PD-250** RLS: user only sees tasks/files for workspace + project grants (manual test matrix).
- [x] **PD-251** File download URL expiry handled; no long-lived public URLs in UI.
- [x] **PD-252** Remove participant / file only with authorized role (when implemented).

---

## PD-25 — Documentation & handoff

- [x] **PD-260** This checklist linked from `apps/web/README.md` or `docs/PRD.md` change row.
- [x] **PD-261** Each closed phase: note **legacy file path** touched vs **v2 file** for reviewers.

---

### Summary count

- **Checklist items**: **152** checkboxes (**PD-xxx** ids; gaps in numbering are intentional by section).
- **Open (examples)**: **N/A v2 current phase** rows (56–58, 94–96, 107, 117, 124, 136, 146, 163); golden assets under **`docs/assets/project-detail/`** when ready (**PD-001**). Security follow-up: execute **`docs/PROJECT-DETAIL-RLS-MANUAL-TEST.md`** per release.
- **Execution order**: Finish **PD-0 → PD-7** (frame + nav + shell), then **PD-8** (list) to completion, then **PD-9 → PD-13** per view, then **PD-14 → PD-20**, finally **PD-21 → PD-25**.
- **Rule**: **One PD section (or half-section) per PR**; no “half list + half kanban” in the same merge.

---

## Maintenance

- When a item is **cancelled** for v2, mark `(N/A v2)` in the checkbox line and link to REQ/decision.
- When legacy reference changes, update **PD-001** and affected rows only.
