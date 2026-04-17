# aim.link (v2) — 产品需求文档（独立）

> **范围**：仅描述 aim.link v2。不替代、不合并 Vouchap 任何 PRD。  
> **输入源**：用户提示词见 `docs/PROMPTS-LOG.md`；REQ 由此提炼并持续增量更新。

---

## 1. 产品定位（简述）

- Greenfield 重制 **aim.link** 协作能力，后端 **Supabase**，Web **Cloudflare**，移动端 **Expo + React Native**。
- 具体功能范围以 REQ 为准，随提示词迭代。

---

## 2. 技术栈约束（当前）

| 层级 | 选型 |
|------|------|
| 数据与鉴权 | Supabase（Postgres、Auth、Storage；按需 Realtime / Edge Functions） |
| Web | Cloudflare Pages / Workers（实现细节另 REQ） |
| App | Expo、React Native |
| App UI | **NativeWind**；共享组件见 `docs/COMPONENT-LIBRARY.md` |
| 工程约定（命名） | 标识符以**业务语义与可维护性**为准，**不必**迁就 legacy 字面命名；见 **REQ-ENG-001** 与 `.cursor/rules/naming-conventions.mdc` |

---

## 3. 需求登记（REQ）

### REQ-ENG-001 — 代码命名以可维护性与业务语义为先

- **描述**：变量、函数、类型、组件、模块路径、常量及**本仓库拥有定义权**的配置键等，**无需**为「对齐 **saas-pc4.0 / saas-mobile-app** 等原项目」而沿用其拼写、缩写或历史俗称。命名应反映当前域模型与职责，与 **`docs/PRD.md`**、**`docs/DATABASE-SCHEMA.md`** 术语一致，**优先可读、一致、可搜索**。Legacy 主要用于**行为、流程、视觉与交互**参照；若需记录与旧版概念的一一对应，在**注释或 PRD** 中说明映射即可。
- **验收**：实现与 CR 以本条及 **`.cursor/rules/naming-conventions.mdc`** 为准；不将「旧代码也叫这个名字」作为必须通过的理由。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（命名规则）。

### REQ-PM-001 — 提示词归档与独立 PRD

- **描述**：用户在本项目对话中提交的提示词须**持久保存**；从中提炼的需求须**即时反映**到本仓库 `docs/PRD.md`，不修改 Vouchap 仓库内任何 PRD 或溯源文件。
- **验收**：每条实质提示词在 `docs/PROMPTS-LOG.md` 有记录；对应 REQ 或变更在当轮内写入 PRD「变更记录」。
- **来源**：`PROMPTS-LOG.md` 2026-04-08 条。

### REQ-UI-001 — NativeWind 组件库与 legacy UI/交互复用

- **描述**：以 **aim.link** 原项目（优先 `saas-mobile-app`，参考 `saas-pc4.0`）为**交互与视觉范式来源**，抽取并维护一套 **React Native + NativeWind** 的**共享组件库**；v2 同类场景**默认使用库内组件**，禁止多处复制实现。
- **验收**：新屏复用已登记 primitive；新增模式先在 `docs/COMPONENT-LIBRARY.md` 登记并实现再接入业务。
- **来源**：`PROMPTS-LOG.md` 2026-04-08 条。

### REQ-AUTH-001 — 邮件注册确认与 Google 登录（Web）

- **描述**：在 **`apps/web`** 复用 **overseas** 线 **`saas-weblogin`**（**`origin/master-oversea`**）的 **`login.new`** 布局与交互：**`aimlink-auth-shell`** 白底全屏壳 + **`aimlink-login-panel`** BEM 样式块（顶栏 **`brand-mark`**、`Log In`、侧向 Email/Password 标签、`Or Sign in with` / Google；注册流 `Continue with Google`、`Or`、右侧渐变插图等），视觉 ported 自 `login.new/components/login/index.scss`（legacy 曾用 `antbim-*` / `antLoge` 等前缀，v2 已改为业务向命名，见 **REQ-ENG-001**）。**认证**由 **Supabase**（8–16 位密码、邮件确认、Google OAuth、reset 邮件）实现，不调用 legacy `standalone/*`。**PKCE** 回调路径 **`/auth/callback`** 对 `?code=` 显式换票；**已登录**访问 **`/signin`** 跳转 **`/app`**；**未确认邮箱**支持 **`auth.resend`（signup）**；首登在无 workspace 成员关系时创建 **默认 workspace** 并写回 **`user_profiles.default_workspace_id`**（见 `lib/auth-helpers.ts`）。
- **验收**：界面与 **domestic `home.email` 长营销页**区分明显；本地 `VITE_SUPABASE_*`、Redirect URLs、Email 确认、Google Provider 按 `apps/web/README.md`。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（Web 认证）；2026-04-08（完善注册登录流程）。

### REQ-DB-001 — Supabase 核心域模型（空间 / 项目 / 任务 / 待办 / 通知 / OAuth 桥）

- **描述**：在 **`supabase/migrations`** 落地与产品能力域对齐的表结构；**表名与字段名为业务语义英文命名**（如 `workspaces`、`workspace_memberships`、`work_tasks`、`uploaded_assets`、`personal_inbox_items`、`user_alert_feed` 等），不绑定历史/Vouchap 字面命名。覆盖：**多租户**、**项目与准入**（`project_access_grants`）、**任务蓝本与工作流**、**协作评论与附件**、**个人收件箱**、**提醒与出队/活动流占位**、**外部 IdP 关联**（`linked_oauth_profiles`）。配套 **RLS** 与 **`docs/DATABASE-SCHEMA.md`**。
- **验收**：迁移可在 Supabase 项目执行无语法错误；`docs/DATABASE-SCHEMA.md` 与当前迁移一致；Storage 与 Realtime 按运维步骤补齐。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（数据库域）；2026-04-08 命名修订条。

### REQ-PROJ-001 — Web：创建项目、项目成员与责任人（对齐 legacy 流程）

- **描述**：在 **`apps/web`** 实现与 **saas-pc4.0** 产品顺序一致的闭环：**创建项目** → **将已有 workspace 成员加入项目**（`project_access_grants`）→ **设置项目负责人**（`projects.primary_responsible_user_id`，对应 legacy **项目负责人**）→ **创建任务并指派负责人**（`work_tasks.assignee_user_id`，对应 legacy **任务负责人**）。每个 workspace 通过迁移/触发器具备默认 **`general`** 任务蓝本（**Open → Done**），新建项目时客户端将蓝本关联到 **`project_task_blueprints`**。**不**在首版实现「通过邮箱邀请新 Auth 用户进 workspace」（需后续 Edge / Admin API）。
- **验收**：`supabase db push` 含 `20260409140000_workspace_default_blueprint_project_lead.sql`；登录后 **`/app/projects`** 可建项、加人、设 lead、建任务并选 assignee；`apps/web/README.md` 流程说明一致。
- **来源**：`PROMPTS-LOG.md` 2026-04-09（项目与责任人全流程）。

### REQ-WEB-UI-001 — Web 主壳与项目列表对标 saas-pc4.0（首阶段）

- **描述**：登录后 **`apps/web`** 与 **`saas-pc4.0`** 的 **DOM/CSS 可追溯对齐**：根壳为 **`.ant4-pc.pc40-app-chrome`**，加载 **legacy 同源 tokens**（**`saas-pc4-theme-scope.scss`**）。**顶栏**使用与 **`layouts/header/index.jsx`** 一致的 **`ant4-header` / `ant4-header-left` / `ant4-header-nav` / `ant4-header-right`**（**`Pc40NavHeader`** + **`saas-pc4-app-shell.scss`**，背景 **`--nav-bg`**）。**项目列表页**在 **`ant4-project`** 下增加 **`ant4-drawer-static` + `ant4-project-left` + `ant4-sidebar-*`**（对应 **LeftDrawer + SideMenu + Archived**，**`ProjectLeftRail`**；侧栏筛选逻辑可后接）。**OperateBar 第二行**为 **`ant4-operator-bar` / `ant4-operator-bar-left` / `ant4-operator-bar-right` / `ant4-operator-bar-item`**（**`ProjectOperatorBlock`**；排序/分组/视图/搜索/筛选/More 现为占位 **`ant4-disabled`**）。列表主区仍为 **`ant4-project-wrapper` → `ant4-project-filter` → `ant4-project-list`**（**`saas-pc4-project-port.scss`** 注释对齐 **`project/index.scss` + `list.view`**）。**`pc40-app.scss`** 保留 **详情页 `pc40-page` / `pc40-card-section`** 与 **`pc40-content` / `pc40-app-shell-main`** 填充规则；**已移除**浅灰独立 **`Sider`**（主导航迁入顶栏，与 PC4 一致）。占位 **Tasks / Statistics** 仍在顶栏。
- **验收**：代码审查可见 **`.ant4-*` 与 legacy 项目页对应关系**；列表行为：新建、点击进入详情；文案 **English**；`npm run typecheck` + `npm run build` 通过。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（登录后主壳对齐 PC 4.0）；2026-04-08（显性复用 ant4 结构条）。

---

## 4. 变更记录

| 日期 | 摘要 | 提示词 / 关联 |
|------|------|----------------|
| 2026-04-08 | 新增 REQ-PM-001、REQ-UI-001；确立独立 PRD + 提示词日志机制；确立 NativeWind 组件库策略 | `PROMPTS-LOG.md` 2026-04-08 |
| 2026-04-08 | 新增 REQ-AUTH-001；实现 `apps/web` 登录/注册/Forgot/Google + `/auth/callback`、对照 `saas-weblogin` UI | `PROMPTS-LOG.md` Web 认证条 |
| 2026-04-08 | `apps/web` 迁入 `home.email` + `login` 全套 SCSS、`src/assets/home` 与 `img` 资源；`MarketingLanding` + `LoginPanel` 结构对齐 legacy | `PROMPTS-LOG.md` 完全复用条 |
| 2026-04-08 | 纠正为 **overseas `login.new`**：`antbim-login1` SCSS + `OverseasLoginPanel`，删除 `home.email` 营销页与 `antbim-login` 卡片 | `PROMPTS-LOG.md` overseas 条 |
| 2026-04-08 | 新增 **REQ-DB-001**；初版 `supabase/migrations` 核心表 + RLS + `docs/DATABASE-SCHEMA.md`、`supabase/README.md` | `PROMPTS-LOG.md` 数据库域条 |
| 2026-04-08 | **REQ-DB-001**：迁移更名为业务语义表/列（`20260408210000_aimlink_domain_schema.sql`），移除旧迁移文件名 | `PROMPTS-LOG.md` 数据库命名条 |
| 2026-04-08 | **REQ-AUTH-001** 补充：PKCE `exchangeCodeForSession`、已登录 `/signin` 重定向、`resend` 确认邮件、首登默认 workspace、`/app` 会话订阅 | `PROMPTS-LOG.md` 完善注册登录条 |
| 2026-04-09 | 新增 **REQ-PROJ-001**；Web **`AppLayout`** + **`/app/projects`** 项目列表/详情；迁移默认蓝本 + **`primary_responsible_user_id`** | `PROMPTS-LOG.md` 项目与责任人条 |
| 2026-04-08 | 新增 **REQ-WEB-UI-001**；**`pc40-app.scss`** + **`AppLayout`** 侧栏顶栏 + **`ProjectListPage`** 折叠列表行 + **`ProjectDetailPage`** 卡片区块；**`root.tsx`** 全局引入 PC40 样式 | `PROMPTS-LOG.md` 登录后 UI 对齐 PC 4.0 |
| 2026-04-08 | 新增 **REQ-ENG-001** 与 **`.cursor/rules/naming-conventions.mdc`**：代码命名以业务与可维护性为先，不迁就 legacy 标识符 | `PROMPTS-LOG.md` 命名规则条 |
| 2026-04-08 | **REQ-AUTH-001** 与 **`apps/web`**：登录 SCSS/TS 去掉历史 **`antbim-*` / `antLoge`**，改为 **`aimlink-auth-shell`**、**`aimlink-login-panel`**、**`brand-mark.svg`**；命名规则补充「蚂蚁分工」前缀说明 | `PROMPTS-LOG.md` 去 ant 历史前缀条 |
| 2026-04-08 | **REQ-WEB-UI-001** 加强：**`saas-pc4-theme-scope.scss`** + **`saas-pc4-project-port.scss`**；**`ProjectListPage`** 使用 **`ant4-project` / `ant4-project-list` / `ant4-operator`** 与 legacy 同源类名；**`AppLayout`** 内 **`ant4-pc`** 包裹 **`Outlet`** | `PROMPTS-LOG.md` 显性复用 PC4 条 |
| 2026-04-08 | **REQ-WEB-UI-001**：**PC4 深色顶栏**（**`Pc40NavHeader`** + **`saas-pc4-app-shell.scss`**）、**项目左轨**（**`ProjectLeftRail`**）、**`ant4-operator-bar`**（**`ProjectOperatorBlock`**）；**`AppLayout`** 去独立浅色 **`Sider`** | `PROMPTS-LOG.md` 结构优先对齐条 |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：Web **To-do** 对齐 pc4.0 — 快捷录入行（legacy **`info35`** 英文占位）、**More** 批量完成菜单、行多选与批量条；**Task** 列表批量条文案（`Batch selected N tasks`）、**Time** 视图固定分区顺序与空态、**Board** 固定列宽与卡片字号 | `PROMPTS-LOG.md` 2026-04-16（继续行动） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**Activity**（筛选空项、空态、时间格式、Open task 样式）、**Project map**（首项展开、树线与缩进、Open 链接、树节点打开任务抽屉）、**顶栏/侧栏**（品牌区、搜索焦点、侧栏滚动与 badge、分组间距）、**项目卡片**（hover 阴影、设置钮热区）、**窄视口（1024px 以下）** 主区边距；新增 **`pc40/README`**、**`DEPLOYMENT-CHECKLIST`**、**`ANTD-OVERRIDES`**、**`VISUAL-REGRESSION-PLAN`** | `PROMPTS-LOG.md` 2026-04-16（batch3 收尾） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情**任务区对照 **`project.details/taskAndFile`** — 左栏 **Task lists**（All tasks + 各 list **完成/总数**）、右栏 **搜索 + New task + Filter/More 占位**；**Task list** 行 **~76px**、表头与 **Responsible/Confirmer/Due** 列网格对齐；次级导航顺序与文案 **Task list / Mind map**；**`saas-pc4-project-detail-task-shell.scss`** | `PROMPTS-LOG.md` 2026-04-16（项目详情任务列表） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — **Task list** 顶行 **快捷录入**（legacy 风格英文占位、Enter 创建）；工具条 **第二行** Sort / No grouping / 当前视图标签 / Save view（占位）；**Kanban** **272px** 列横向滚动 + 列内 **No tasks** | `PROMPTS-LOG.md` 2026-04-16（项目详情任务区：快捷行 + 操作条 + Kanban） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — **List:** 顶行（下拉 **All lists**、**New task**、**Search** Popover、Filter/More 占位）在 **次级导航之上**；导航顺序 **WBS / Gantt / Process map / Table / Kanban / Task list / Overview / Mind map / Files**；**Overview** Tab（摘要 + lead + participants）；列表/表格列名 **Task title / Executor / Reviewer / Deadline** | `PROMPTS-LOG.md` 2026-04-16（项目详情页与截图对齐） |
| 2026-04-16 | **REQ-WEB-UI-001** 执行方式：**项目详情** PC4 对照拆分为 **`docs/PROJECT-DETAIL-PC4-PARITY-CHECKLIST.md`**（**152** 条 `PD-xxx`，按模块顺序实施，避免跨页半吊子） | `PROMPTS-LOG.md` 2026-04-16（项目详情复刻清单） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** **`?view=`** 与 Tab 同步；切换 Tab 主内容区滚动复位；次级导航横向滚动 + **tab** 语义；**More** 下拉占位；**`docs/PROJECT-DETAIL-PC4-SCOPE.md`** | `PROMPTS-LOG.md` 2026-04-16（按清单自动推进） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** 清单项批量收口 — **notFound** 分 **missing / wrong_workspace**、加载壳、**max-width** 与标题字重、顶行窄屏、列表 **More** 与表格标题 **Tooltip**、**Remove file** 确认、**`PARITY-CHECKLIST`/`SCOPE`** 更新 | `PROMPTS-LOG.md` 2026-04-16（按清单继续） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情**实现 **`?task=` 深链同步**（URL 与任务抽屉双向更新，关闭清理参数）与大任务量列表基线优化（单次 parent→children 建图 + DFS）；`SCOPE` 补充 URL 与性能说明，清单勾选 **PD-172/PD-183** | `PROMPTS-LOG.md` 2026-04-16（`?task=` 深链与大列表性能） |
| 2026-04-16 | **REQ-WEB-UI-001** 阶段治理：将当前不在发布范围的 Future 条目统一标注 **`N/A v2 current phase`**（PD-056/057/058、094/095/096、107、117、124、136、146、163），并在 `SCOPE` 明确不阻塞本阶段发布 | `PROMPTS-LOG.md` 2026-04-16（Future 项标记 N/A） |
| 2026-04-16 | **REQ-WEB-UI-001** 基线资产化：落地 `docs/assets/project-detail/`（截图命名规范、采集规则、capture notes 模板），并在 `SCOPE` 的 PD-001 段落回链运行说明 | `PROMPTS-LOG.md` 2026-04-16（PD-001 资产目录落地） |
| 2026-04-16 | **REQ-WEB-UI-001** 基线占位图：在 `docs/assets/project-detail/` 入库 **6×1280×800** 英文占位 PNG（可覆盖为真实截图），并更新 README/notes/SCOPE 说明 | `PROMPTS-LOG.md` 2026-04-16（gogogo：PD-001 占位截图） |
| 2026-04-16 | **REQ-WEB-UI-001** 基线替换执行：新增 `docs/assets/project-detail/replacement-checklist.md`（浏览器参数、数据前置、6 视图采集步骤、提交前复核），并回链到 README 与 SCOPE | `PROMPTS-LOG.md` 2026-04-16（gogogo：真实截图替换清单） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — 抽屉关闭**焦点归还**（**`TaskDrawerContext`**）、**Supabase 错误 toast** 统一 **`toErrorMessage`**、顶行 **Tab 顺序**（Filter 可聚焦占位）、**Popover/Dropdown** 挂载详情根 + **z-index** 分层、**Modal** **`keyboard`**、**`:focus-visible`** / 列表标题主色链接、**窄屏任务壳堆叠**、**SCOPE** 补充滚动/重试/截图基线 | `PROMPTS-LOG.md` 2026-04-16（按清单继续：a11y 与文档） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — **PD-238**（快捷录入 **ref**、打开任务前 **blur**、标题双击忽略第二次 **`openTask`**）、**PD-239**（**`listHeight`** 统一）；**`PROJECT-DETAIL-RLS-MANUAL-TEST.md`** + **SCOPE**（**PD-251/261**）+ **README** 链；清单 **PD-250～252** 以手测矩阵与当前 **Remove file** 行为交付 | `PROMPTS-LOG.md` 2026-04-16（PD-238/239 与 RLS 文档） |

---

## 5. 非目标（明确排除）

- 不维护、不迁移 **Vouchap** 文档体系至本文件。
