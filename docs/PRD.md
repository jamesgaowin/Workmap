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

- **描述**：变量、函数、类型、组件、模块路径、常量及**本仓库拥有定义权**的配置键等，**无需**为「对齐 **旧版 Aim.link 桌面 Web / saas-mobile-app** 等原项目」而沿用其拼写、缩写或历史俗称。命名应反映当前域模型与职责，与 **`docs/PRD.md`**、**`docs/DATABASE-SCHEMA.md`** 术语一致，**优先可读、一致、可搜索**。Legacy 主要用于**行为、流程、视觉与交互**参照；若需记录与旧版概念的一一对应，在**注释或 PRD** 中说明映射即可。
- **验收**：实现与 CR 以本条及 **`.cursor/rules/naming-conventions.mdc`** 为准；不将「旧代码也叫这个名字」作为必须通过的理由。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（命名：不迁就原项目，以业务与可维护性为准）；2026-04-08（去掉遗留品牌类 CSS/资源前缀；antd 除外）；2026-04-17（去除旧项目历史前缀字面命名）；2026-04-17（PRD 与 PROMPTS 交叉引用收口）。

### REQ-PM-001 — 提示词归档与独立 PRD

- **描述**：用户在本项目对话中提交的提示词须**持久保存**；从中提炼的需求须**即时反映**到本仓库 `docs/PRD.md`，不修改 Vouchap 仓库内任何 PRD 或溯源文件。
- **验收**：每条实质提示词在 `docs/PROMPTS-LOG.md` 有记录；对应 REQ 或变更在当轮内写入 PRD「变更记录」。
- **来源**：`PROMPTS-LOG.md` 2026-04-08 条；2026-04-17（PRD 与 PROMPTS 交叉引用收口）。

### REQ-UI-001 — NativeWind 组件库与 legacy UI/交互复用

- **描述**：以 **aim.link** 原项目（优先 `saas-mobile-app`，参考 `旧版 Aim.link 桌面 Web`）为**交互与视觉范式来源**，抽取并维护一套 **React Native + NativeWind** 的**共享组件库**；v2 同类场景**默认使用库内组件**，禁止多处复制实现。
- **验收**：新屏复用已登记 primitive；新增模式先在 `docs/COMPONENT-LIBRARY.md` 登记并实现再接入业务。
- **来源**：`PROMPTS-LOG.md` 2026-04-08 条。

### REQ-AUTH-001 — 邮件注册确认与 Google 登录（Web）

- **描述**：在 **`apps/web`** 实现 Web **`/signin`**，视觉与交互参照 legacy **`saas-weblogin`** 的 **`login.new`**（Git：**`origin/master-oversea`**）：**`aimlink-auth-shell`** 白底全屏壳 + **`aimlink-login-panel`** BEM 样式块（灰顶区 **`aimlink-login-panel-brand-mark`** 内 **`login-new-top-mark.svg`** — 与 legacy **`src/assets/home/antLoge.svg`** 字节一致；主标题 **`Sign in`**、侧向 Email/Password 标签、`Or Sign in with` / Google；注册流 `Continue with Google`、`Or`、右侧渐变插图等），样式 ported 自 `login.new/components/login/index.scss`；**v2** 侧类名与资源已统一为 **`aimlink-*`** 等业务向命名（见 **REQ-ENG-001**）。实现组件 **`AuthLoginPanel`**，配套 **`login-panel.scss`**、**`login-form-native.scss`**。**认证**由 **Supabase**（8–16 位密码、邮件确认、Google OAuth、reset 邮件）实现，不调用 legacy `standalone/*`。**PKCE** 回调路径 **`/auth/callback`** 对 `?code=` 显式换票；**已登录**访问 **`/signin`** 跳转 **`/app`**；**未确认邮箱**支持 **`auth.resend`（signup）**；首登在无 workspace 成员关系时创建 **默认 workspace** 并写回 **`user_profiles.default_workspace_id`**（见 `lib/auth-helpers.ts`）。
- **验收**：界面与 legacy **`home.email`** 长营销 **`/signin`** 区分明显；本地 `VITE_SUPABASE_*`、Redirect URLs、Email 确认、Google Provider 按 `apps/web/README.md`。**`/signin`** 上 **`Input` / `Input.Password`** 与 **`login-form-native.scss`** 不得出现**双边框**（边框仅保留在 **`.ant-input-affix-wrapper`** 一层）。登录态 **Email / Password** 侧向标签与对应输入框同一行 **`flex` 对齐**（**`aimlink-login-panel-user-field`**），**`Input.Password`** 的 **affix** 内文字与后缀图标垂直居中。**`/signin`** 灰顶图使用 **`src/assets/home/login-new-top-mark.svg`**（由 **`saas-weblogin`** **`home/antLoge.svg`** 同步）；**不**再使用已删除的 **`brand-mark.svg`**。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（Web 认证）；2026-04-08（完善注册登录流程）；2026-04-17（`/signin` 密码框双边框）；2026-04-17（Log in → Sign in 文案）；2026-04-17（Sign in 标题：取消分词样式、统一加粗）；2026-04-17（登录面板与样式文件命名规范：AuthLoginPanel + login-panel）；2026-04-17（PRD 与 PROMPTS 交叉引用收口）；2026-04-17（复查登录面板重命名与工程正文清理）；2026-04-17（/signin 密码标签与输入框同行对齐）；2026-04-17（/signin 顶栏：aim.link 字标，不用蚂蚁分工窄字标）；2026-04-17（Logo：对齐 overseas 分支资源路径）。

### REQ-DB-001 — Supabase 核心域模型（空间 / 项目 / 任务 / 待办 / 通知 / OAuth 桥）

- **描述**：在 **`supabase/migrations`** 落地与产品能力域对齐的表结构；**表名与字段名为业务语义英文命名**（如 `workspaces`、`workspace_memberships`、`work_tasks`、`uploaded_assets`、`personal_inbox_items`、`user_alert_feed` 等），不绑定历史/Vouchap 字面命名。覆盖：**多租户**、**项目与准入**（`project_access_grants`）、**任务蓝本与工作流**、**协作评论与附件**、**个人收件箱**、**提醒与出队/活动流占位**、**外部 IdP 关联**（`linked_oauth_profiles`）。配套 **RLS** 与 **`docs/DATABASE-SCHEMA.md`**。
- **验收**：迁移可在 Supabase 项目执行无语法错误；`docs/DATABASE-SCHEMA.md` 与当前迁移一致；Storage 与 Realtime 按运维步骤补齐。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（数据库域）；2026-04-08 命名修订条。

### REQ-PROJ-001 — Web：创建项目、项目成员与责任人（对齐 legacy 流程）

- **描述**：在 **`apps/web`** 实现与 **旧版 Aim.link 桌面 Web** 产品顺序一致的闭环：**创建项目** → **将已有 workspace 成员加入项目**（`project_access_grants`）→ **设置项目负责人**（`projects.primary_responsible_user_id`，对应 legacy **项目负责人**）→ **创建任务并指派负责人**（`work_tasks.assignee_user_id`，对应 legacy **任务负责人**）。每个 workspace 通过迁移/触发器具备默认 **`general`** 任务蓝本（**Open → Done**），新建项目时客户端将蓝本关联到 **`project_task_blueprints`**。**不**在首版实现「通过邮箱邀请新 Auth 用户进 workspace」（需后续 Edge / Admin API）。
- **验收**：`supabase db push` 含 `20260409140000_workspace_default_blueprint_project_lead.sql`；登录后 **`/app/projects`** 可建项、加人、设 lead、建任务并选 assignee；`apps/web/README.md` 流程说明一致。
- **来源**：`PROMPTS-LOG.md` 2026-04-09（项目与责任人全流程）。

### REQ-WEB-UI-001 — Web 主壳与项目列表对标 旧版 Aim.link 桌面 Web（首阶段）

- **描述**：登录后 **`apps/web`** 与 **`旧版 Aim.link 桌面 Web`** 的 **DOM/CSS 可追溯对齐**：根壳为 **`.ant4-pc.aimlink-web-app-chrome`**，加载 **legacy 同源 tokens**（**`aimlink-web-theme-scope.scss`**）。**顶栏**使用与 **`layouts/header/index.jsx`** 一致的 **`ant4-header` / `ant4-header-left` / `ant4-header-nav` / `ant4-header-right`**（**`AppNavHeader`** + **`aimlink-web-app-shell.scss`**，背景 **`--nav-bg`**）。**项目列表页**在 **`ant4-project`** 下增加 **`ant4-drawer-static` + `ant4-project-left` + `ant4-sidebar-*`**（对应 **LeftDrawer + SideMenu + Archived**，**`ProjectLeftRail`**；侧栏筛选逻辑可后接）。**OperateBar 第二行**为 **`ant4-operator-bar` / `ant4-operator-bar-left` / `ant4-operator-bar-right` / `ant4-operator-bar-item`**（**`ProjectOperatorBlock`**；排序/分组/视图/搜索/筛选/More 现为占位 **`ant4-disabled`**）。列表主区仍为 **`ant4-project-wrapper` → `ant4-project-filter` → `ant4-project-list`**（**`aimlink-web-project-port.scss`** 注释对齐 **`project/index.scss` + `list.view`**）。**`aimlink-web-shell-layout.scss`** 保留 **详情页 `aimlink-web-page` / `aimlink-web-card-section`** 与 **`aimlink-web-content` / `aimlink-web-app-shell-main`** 填充规则；**已移除**浅灰独立 **`Sider`**（主导航迁入顶栏，与 desktop web 一致）。占位 **Tasks / Statistics** 仍在顶栏。
- **验收**：代码审查可见 **`.ant4-*` 与 legacy 项目页对应关系**；列表行为：新建、点击进入详情；文案 **English**；`npm run typecheck` + `npm run build` 通过。登录后 **`AppNavHeader`** 为全局顶栏：在 **`/app/*`** 内切换子路由时，通过 **`React.memo`**、**`WorkspaceProvider` 的 `useMemo` value** 与 **`useCallback` 稳定**传给顶栏的回调，避免顶栏随 **`Outlet`** 子页无意义重绘；**`BrowserRouter`** 下 **`useNavigate()`** 返回的函数随 **`pathname`** 变化而变引用，**`AppLayout`** 须以 **`navigateRef` + 稳定 `NavigateFunction`**（**`stableNavigate`**）向 **`AppNavHeader`** 注入 **`appNavigate`**，且 **`AppNavHeader` 内不得再调用 `useNavigate()`**，否则仍会订阅路由并整栏重绘；路由切换时仅 **`#main-content`** 滚动复位，**不**对 **`window`** 做整页 **`scrollTo`**。登录后浏览器页签：**`installAppFavicon()`**（**`src/assets/app/logo192.png`** + **`favicon.ico`** 经 Vite **`?url`**，与 **`旧版 Aim.link 桌面 Web/public`** 同源资源；**`main.tsx`** 入口注入 **`link`**）、**`document.title`** 与 **`旧版 Aim.link 桌面 Web/public/index.html`** 默认 **`Aim.link: Let's manage your team's work, projects and tasks!`** 一致（**`SignInPage`** 仍 **`Sign in — aim.link`**）。**Typography**：**`aimlink-web-theme-scope.scss`** 与 **`aimlink-auth-shell`**（**`login-new-shell.scss`**）中 **`.ant4-pc` / 登录壳** 的 **`--font-size-*` / `--line-height-*`** 以 **旧版 Aim.link 桌面 Web** **`theme.scss`** 为**像素基准**，再乘以 **`--aimlink-ui-scale`**（缺省 **1**；**`min-width: 1920px` 且 `min-height: 700px`** 时为 **1.25**，对应 **1920×1080** 屏上 **125%** 浏览器缩放的观感）；**`padding-*` / `margin-*` / `gap-*` / `border-radius-*`** 同步按 **`calc(基准 * var(--aimlink-ui-scale))`**；**`.ant4-pc.aimlink-web-app-chrome`** 正文基线为 **`font-size: var(--font-size-sm)`**。**`/signin`** 灰顶 **`login-new-top-mark`** 的 **`img`** 按 **`login.new`** 与灰条高度（**`antLogeStyle` 50/65px**）**`max-height: 100%`** 缩放；注册右侧 **`&-right`** 背景仅 **`login-panel.scss`** 中 **`#FF903E`**（**不**再叠渐变 **`inline`** 背景）。**顶栏品牌图**使用 **`src/assets/web-shell/logo-header.svg`**（与 **旧版 Aim.link 桌面 Web** **`src/assets/img/logo.header.svg`** 字节一致，对应 **`layouts/header/components/header.left.jsx`** **`LOGO`**）。**`ant4-header-left`** 宽度与 **`padding-right`**、**`ant4-header-left-brand`** 水平 **`padding`** 须容纳 **24px** 高矢量宽边比，**`::after`** 竖线不与 **logo** 重叠。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（登录后主壳对齐 desktop web shell）；2026-04-08（显性复用 ant4 结构条）；2026-04-17（登录后顶栏不因路由切换重绘）；2026-04-17（顶栏左上角：原版 logo 图，无 aim.link 纯文字）；2026-04-17（Web 页面文字整体放大一档）；2026-04-17（Logo：对齐 overseas 分支资源路径）；2026-04-17（字号与切图比例：对齐原项目 UI 尺寸）；2026-04-17（顶栏 logo 区溢出与竖线重叠）；2026-04-17（1920×1080 下 125% 缩放观感：`--aimlink-ui-scale`）；2026-04-17（顶栏切换模块仍重绘：`navigateRef` + `appNavigate`）；2026-04-17（登录后页签 favicon 与标题对齐 desktop web）。

---

## 4. 变更记录

| 日期 | 摘要 | 提示词 / 关联 |
|------|------|----------------|
| 2026-04-08 | 新增 REQ-PM-001、REQ-UI-001；确立独立 PRD + 提示词日志机制；确立 NativeWind 组件库策略 | `PROMPTS-LOG.md` 2026-04-08 |
| 2026-04-08 | 新增 REQ-AUTH-001；实现 `apps/web` 登录/注册/Forgot/Google + `/auth/callback`、对照 `saas-weblogin` UI | `PROMPTS-LOG.md` Web 认证条 |
| 2026-04-08 | `apps/web` 迁入 `home.email` + `login` 全套 SCSS、`src/assets/home` 与 `img` 资源；`MarketingLanding` + `LoginPanel` 结构对齐 legacy | `PROMPTS-LOG.md` 完全复用条 |
| 2026-04-08 | 纠正为 **`login.new`** 单页方案：配套 SCSS + 登录面板组件，删除 `home.email` 营销页与旧版登录卡片 | `PROMPTS-LOG.md` 2026-04-08（Web 登录改版） |
| 2026-04-08 | 新增 **REQ-DB-001**；初版 `supabase/migrations` 核心表 + RLS + `docs/DATABASE-SCHEMA.md`、`supabase/README.md` | `PROMPTS-LOG.md` 数据库域条 |
| 2026-04-08 | **REQ-DB-001**：迁移更名为业务语义表/列（`20260408210000_aimlink_domain_schema.sql`），移除旧迁移文件名 | `PROMPTS-LOG.md` 数据库命名条 |
| 2026-04-08 | **REQ-AUTH-001** 补充：PKCE `exchangeCodeForSession`、已登录 `/signin` 重定向、`resend` 确认邮件、首登默认 workspace、`/app` 会话订阅 | `PROMPTS-LOG.md` 完善注册登录条 |
| 2026-04-09 | 新增 **REQ-PROJ-001**；Web **`AppLayout`** + **`/app/projects`** 项目列表/详情；迁移默认蓝本 + **`primary_responsible_user_id`** | `PROMPTS-LOG.md` 项目与责任人条 |
| 2026-04-08 | 新增 **REQ-WEB-UI-001**；**`aimlink-web-shell-layout.scss`** + **`AppLayout`** 侧栏顶栏 + **`ProjectListPage`** 折叠列表行 + **`ProjectDetailPage`** 卡片区块；**`root.tsx`** 全局引入 应用壳样式 | `PROMPTS-LOG.md` 登录后 UI 对齐 desktop web shell |
| 2026-04-08 | 新增 **REQ-ENG-001** 与 **`.cursor/rules/naming-conventions.mdc`**：代码命名以业务与可维护性为先，不迁就 legacy 标识符 | `PROMPTS-LOG.md` 命名规则条 |
| 2026-04-08 | **REQ-AUTH-001** 与 **`apps/web`**：登录 SCSS/TS 去掉 legacy 历史类名前缀，统一为 **`aimlink-auth-shell`**、**`aimlink-login-panel`**、**`brand-mark.svg`**；**`naming-conventions.mdc`** 增补历史前缀迁移说明 | `PROMPTS-LOG.md` 2026-04-08（去掉遗留品牌类 CSS/资源前缀；antd 除外） |
| 2026-04-08 | **REQ-WEB-UI-001** 加强：**`aimlink-web-theme-scope.scss`** + **`aimlink-web-project-port.scss`**；**`ProjectListPage`** 使用 **`ant4-project` / `ant4-project-list` / `ant4-operator`** 与 legacy 同源类名；**`AppLayout`** 内 **`ant4-pc`** 包裹 **`Outlet`** | `PROMPTS-LOG.md` 显性复用 desktop web 条 |
| 2026-04-08 | **REQ-WEB-UI-001**：**desktop web 深色顶栏**（**`AppNavHeader`** + **`aimlink-web-app-shell.scss`**）、**项目左轨**（**`ProjectLeftRail`**）、**`ant4-operator-bar`**（**`ProjectOperatorBlock`**）；**`AppLayout`** 去独立浅色 **`Sider`** | `PROMPTS-LOG.md` 结构优先对齐条 |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：Web **To-do** 对齐 desktop web shell — 快捷录入行（legacy **`info35`** 英文占位）、**More** 批量完成菜单、行多选与批量条；**Task** 列表批量条文案（`Batch selected N tasks`）、**Time** 视图固定分区顺序与空态、**Board** 固定列宽与卡片字号 | `PROMPTS-LOG.md` 2026-04-16（继续行动） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**Activity**（筛选空项、空态、时间格式、Open task 样式）、**Project map**（首项展开、树线与缩进、Open 链接、树节点打开任务抽屉）、**顶栏/侧栏**（品牌区、搜索焦点、侧栏滚动与 badge、分组间距）、**项目卡片**（hover 阴影、设置钮热区）、**窄视口（1024px 以下）** 主区边距；新增 **`app-chrome/README`**、**`DEPLOYMENT-CHECKLIST`**、**`ANTD-OVERRIDES`**、**`VISUAL-REGRESSION-PLAN`** | `PROMPTS-LOG.md` 2026-04-16（batch3 收尾） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情**任务区对照 **`project.details/taskAndFile`** — 左栏 **Task lists**（All tasks + 各 list **完成/总数**）、右栏 **搜索 + New task + Filter/More 占位**；**Task list** 行 **~76px**、表头与 **Responsible/Confirmer/Due** 列网格对齐；次级导航顺序与文案 **Task list / Mind map**；**`aimlink-web-project-detail-task-shell.scss`** | `PROMPTS-LOG.md` 2026-04-16（项目详情任务列表） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — **Task list** 顶行 **快捷录入**（legacy 风格英文占位、Enter 创建）；工具条 **第二行** Sort / No grouping / 当前视图标签 / Save view（占位）；**Kanban** **272px** 列横向滚动 + 列内 **No tasks** | `PROMPTS-LOG.md` 2026-04-16（项目详情任务区：快捷行 + 操作条 + Kanban） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — **List:** 顶行（下拉 **All lists**、**New task**、**Search** Popover、Filter/More 占位）在 **次级导航之上**；导航顺序 **WBS / Gantt / Process map / Table / Kanban / Task list / Overview / Mind map / Files**；**Overview** Tab（摘要 + lead + participants）；列表/表格列名 **Task title / Executor / Reviewer / Deadline** | `PROMPTS-LOG.md` 2026-04-16（项目详情页与截图对齐） |
| 2026-04-16 | **REQ-WEB-UI-001** 执行方式：**项目详情** desktop web 对照拆分为 **`docs/PROJECT-DETAIL-PARITY-CHECKLIST.md`**（**152** 条 `PD-xxx`，按模块顺序实施，避免跨页半吊子） | `PROMPTS-LOG.md` 2026-04-16（项目详情复刻清单） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** **`?view=`** 与 Tab 同步；切换 Tab 主内容区滚动复位；次级导航横向滚动 + **tab** 语义；**More** 下拉占位；**`docs/PROJECT-DETAIL-PARITY-SCOPE.md`** | `PROMPTS-LOG.md` 2026-04-16（按清单自动推进） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** 清单项批量收口 — **notFound** 分 **missing / wrong_workspace**、加载壳、**max-width** 与标题字重、顶行窄屏、列表 **More** 与表格标题 **Tooltip**、**Remove file** 确认、**`PARITY-CHECKLIST`/`SCOPE`** 更新 | `PROMPTS-LOG.md` 2026-04-16（按清单继续） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情**实现 **`?task=` 深链同步**（URL 与任务抽屉双向更新，关闭清理参数）与大任务量列表基线优化（单次 parent→children 建图 + DFS）；`SCOPE` 补充 URL 与性能说明，清单勾选 **PD-172/PD-183** | `PROMPTS-LOG.md` 2026-04-16（`?task=` 深链与大列表性能） |
| 2026-04-16 | **REQ-WEB-UI-001** 阶段治理：将当前不在发布范围的 Future 条目统一标注 **`N/A v2 current phase`**（PD-056/057/058、094/095/096、107、117、124、136、146、163），并在 `SCOPE` 明确不阻塞本阶段发布 | `PROMPTS-LOG.md` 2026-04-16（Future 项标记 N/A） |
| 2026-04-16 | **REQ-WEB-UI-001** 基线资产化：落地 `docs/assets/project-detail/`（截图命名规范、采集规则、capture notes 模板），并在 `SCOPE` 的 PD-001 段落回链运行说明 | `PROMPTS-LOG.md` 2026-04-16（PD-001 资产目录落地） |
| 2026-04-16 | **REQ-WEB-UI-001** 基线占位图：在 `docs/assets/project-detail/` 入库 **6×1280×800** 英文占位 PNG（可覆盖为真实截图），并更新 README/notes/SCOPE 说明 | `PROMPTS-LOG.md` 2026-04-16（gogogo：PD-001 占位截图） |
| 2026-04-16 | **REQ-WEB-UI-001** 基线替换执行：新增 `docs/assets/project-detail/replacement-checklist.md`（浏览器参数、数据前置、6 视图采集步骤、提交前复核），并回链到 README 与 SCOPE | `PROMPTS-LOG.md` 2026-04-16（gogogo：真实截图替换清单） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — 抽屉关闭**焦点归还**（**`TaskDrawerContext`**）、**Supabase 错误 toast** 统一 **`toErrorMessage`**、顶行 **Tab 顺序**（Filter 可聚焦占位）、**Popover/Dropdown** 挂载详情根 + **z-index** 分层、**Modal** **`keyboard`**、**`:focus-visible`** / 列表标题主色链接、**窄屏任务壳堆叠**、**SCOPE** 补充滚动/重试/截图基线 | `PROMPTS-LOG.md` 2026-04-16（按清单继续：a11y 与文档） |
| 2026-04-16 | **REQ-WEB-UI-001** 延续：**项目详情** — **PD-238**（快捷录入 **ref**、打开任务前 **blur**、标题双击忽略第二次 **`openTask`**）、**PD-239**（**`listHeight`** 统一）；**`PROJECT-DETAIL-RLS-MANUAL-TEST.md`** + **SCOPE**（**PD-251/261**）+ **README** 链；清单 **PD-250～252** 以手测矩阵与当前 **Remove file** 行为交付 | `PROMPTS-LOG.md` 2026-04-16（PD-238/239 与 RLS 文档） |
| 2026-04-17 | **REQ-AUTH-001** 验收补充：**`/signin`** 密码等 **`Input.Password`** 与 **`login-form-native.scss`** 样式不叠双边框；实现为 affix 内层 **`.ant-input`** 去边框 | `PROMPTS-LOG.md` 2026-04-17（/signin 密码框双边框） |
| 2026-04-17 | **REQ-AUTH-001** 文案：**`/signin`** 主标题与相关按钮/说明由 **Log in** 统一为 **Sign in**（含 *Back to Sign in*、注册底栏等） | `PROMPTS-LOG.md` 2026-04-17（Log in → Sign in 文案） |
| 2026-04-17 | **REQ-AUTH-001** 视觉：**`/signin`** 主标题 **Sign in** 取消分词双字重；**`header-title`** 统一加粗（**`font-weight: 700`**） | `PROMPTS-LOG.md` 2026-04-17（Sign in 标题：取消分词样式、统一加粗） |
| 2026-04-17 | **REQ-AUTH-001** / 工程命名：登录面板 **`AuthLoginPanel`** + **`login-panel.scss`** / **`login-form-native.scss`**（替代原带 legacy 区域标记的文件名与组件名）；README 与 REQ 描述统一为业务向措辞 | `PROMPTS-LOG.md` 2026-04-17（登录面板与样式文件命名规范：AuthLoginPanel + login-panel） |
| 2026-04-17 | **REQ-ENG-001** / 文档与样式：**工程正文**（代码、规则、PRD 产品描述）**不再复述**旧版登录等 **legacy 历史类名/资源前缀字面**；**`PROMPTS-LOG`** 史料条实现摘要去字面；**`aimlink-web-task-port.scss`** 死样式清理；**`naming-conventions.mdc`** 泛化表述；变更记录链回 **`PROMPTS-LOG`** 对应小节 | `PROMPTS-LOG.md` 2026-04-17（去除旧项目历史前缀字面命名） |
| 2026-04-17 | **REQ-PM-001** / **REQ-AUTH-001** / **REQ-ENG-001**：**变更记录**「提示词 / 关联」列与 **`PROMPTS-LOG.md`** 当日 **`###` 小节标题**逐字对齐；**REQ-ENG-001**、**REQ-AUTH-001** 的「**来源**」补全至 **2026-04-17** 相关小节；**`VISUAL-REGRESSION-PLAN.md`** 登录对照项改为 **`AuthLoginPanel`** | `PROMPTS-LOG.md` 2026-04-17（PRD 与 PROMPTS 交叉引用收口） |
| 2026-04-17 | **REQ-AUTH-001** 复查：登录面板已 **`AuthLoginPanel`** + **`login-panel.scss`** / **`login-form-native.scss`**；**`apps/web`** 与 **`docs`**（**不含** **`PROMPTS-LOG.md`** 归档）对旧区域型登录文件/组件名 **grep** 无匹配；**`PROMPTS-LOG`** 内 **2026-04-08** 等条仍保留当时用户原话与实现快照 | `PROMPTS-LOG.md` 2026-04-17（复查登录面板重命名与工程正文清理） |
| 2026-04-17 | **REQ-AUTH-001**：**`/signin`** 登录态 **Password** 文字标签与密码框（含 **affix** 后缀）同一行垂直对齐；**Email** 行同步为 **`user-field` flex** 布局，去掉 **`Password`** 标签上 **`left/top`** 内联绝对定位 | `PROMPTS-LOG.md` 2026-04-17（/signin 密码标签与输入框同行对齐） |
| 2026-04-17 | **REQ-WEB-UI-001**：登录后顶栏全局化表现 — **`AppNavHeader`** **`memo`**；**`AppLayout`** 内 **`signOut` / 通知刷新** 等 **`useCallback`**；**`WorkspaceContext` value** **`useMemo`**；切换 **`/app`** 子路由时去掉 **`window.scrollTo`**，仅复位 **`#main-content`** | `PROMPTS-LOG.md` 2026-04-17（登录后顶栏不因路由切换重绘） |
| 2026-04-17 | **REQ-WEB-UI-001**：**`AppNavHeader`** 左上角品牌由纯文案 **`aim.link`** 改为顶栏矢量（**`ant4-header-left-brand-logo`**；资源后与 **`旧版 Aim.link 桌面 Web`** **`img/logo.header.svg`** 对齐） | `PROMPTS-LOG.md` 2026-04-17（顶栏左上角：原版 logo 图，无 aim.link 纯文字） |
| 2026-04-17 | **REQ-WEB-UI-001**：曾将 **`aimlink-web-theme-scope`** 字阶整体 **+1px**（见 **`PROMPTS-LOG`**「Web 页面文字整体放大一档」）；**已撤回** — 字阶恢复 **`旧版 Aim.link 桌面 Web`** **`theme.scss`**，见同日「**字号与切图比例**」变更记录 | `PROMPTS-LOG.md` 2026-04-17（Web 页面文字整体放大一档）；`PROMPTS-LOG.md` 2026-04-17（字号与切图比例：对齐原项目 UI 尺寸） |
| 2026-04-17 | **REQ-AUTH-001** / **REQ-WEB-UI-001**：品牌图与 **overseas** 对标路径一致 — **`login-new-top-mark.svg`**（**`saas-weblogin`** **`home/antLoge.svg`**）、**`src/assets/web-shell/logo-header.svg`**（与旧版 **`img/logo.header.svg`** 字节一致）；删除 **`brand-mark.svg`**、未再引用的 **`home/logo.svg`** | `PROMPTS-LOG.md` 2026-04-17（Logo：对齐 overseas 分支资源路径） |
| 2026-04-17 | **REQ-WEB-UI-001** / **REQ-AUTH-001**：**字号与切图比例** — **`aimlink-web-theme-scope`** / **`login-new-shell`** 字阶恢复为 **`旧版 Aim.link 桌面 Web`** **`theme.scss`**；**`login-panel`** 灰顶 **`img`** 按灰条高度缩放；**`header-title` / 验证码格** 等关键字号改回 **`login.new`** 固定 **px**；**`AuthLoginPanel`** 去掉注册右侧 **`inline`** 渐变，仅保留 **`#FF903E`** 壳样式 | `PROMPTS-LOG.md` 2026-04-17（字号与切图比例：对齐原项目 UI 尺寸） |
| 2026-04-17 | **REQ-WEB-UI-001**：顶栏 **`ant4-header-left`** 加宽（**152px**）+ **`padding-right`**；**`ant4-header-left-brand`** 去负边距、收紧水平 **`padding`**；**`brand-logo`** **`max-width: 100%`**；**`::after`** / **brand** **z-index** 分层 — 修复 **`logo-header.svg`** 右缘与竖分割线重叠 | `PROMPTS-LOG.md` 2026-04-17（顶栏 logo 区溢出与竖线重叠） |
| 2026-04-17 | **REQ-WEB-UI-001** / **REQ-AUTH-001**：**`--aimlink-ui-scale`**（**1920×700+** 视口 **1.25**，否则 **1**）— 字阶/间距/圆角 **`calc`**；顶栏 **logo** 高与 **`ant4-header-left`** 宽随 scale；**`/signin`** **`login-panel`** 注册插图、验证码格、标题 **`calc`**；**`AuthLoginPanel`** 内联标题/灰条高/表单列宽等 **`calc(...* var(--aimlink-ui-scale))`** | `PROMPTS-LOG.md` 2026-04-17（1920×1080 下 125% 缩放观感：`--aimlink-ui-scale`） |
| 2026-04-17 | **REQ-WEB-UI-001**：顶栏 **`AppNavHeader`** — **`AppLayout`** 用 **`navigateRef` + `stableNavigate`** 稳定 **`signOut` / `switchWorkspace`** 与 **`appNavigate` prop**；**`AppNavHeader`** 移除 **`useNavigate()`**（避免 **`BrowserRouter`** 下随 **`pathname`** 整栏重绘），**More** 菜单 **`useMemo`** | `PROMPTS-LOG.md` 2026-04-17（顶栏切换模块仍重绘） |
| 2026-04-17 | **REQ-WEB-UI-001** / **REQ-AUTH-001**：登录后浏览器页签 — **`src/assets/app`** 与 **`旧版 Aim.link 桌面 Web/public`** 同源 **favicon / logo192** + **`installAppFavicon()`**；**`document.title`** 对齐 **`Aim.link: Let's manage your team's work, projects and tasks!`**（**`/signin`** 仍为 **`Sign in — aim.link`**） | `PROMPTS-LOG.md` 2026-04-17（登录后页签 logo 与标题） |
| 2026-04-17 | **REQ-WEB-UI-001** / **REQ-AUTH-001**：页签图标 — 改 **`src/assets/app`** + **`installAppFavicon()`**（**`logo192.png`** + **`favicon.ico`** 经 Vite **`?url`**，去 **`index.html`** 静态 **`/favicon.ico`**） | `PROMPTS-LOG.md` 2026-04-17（favicon 未正确匹配） |
| 2026-04-17 | **REQ-ENG-001** / **REQ-WEB-UI-001**：工程正文与文档去除 **`saas-pc4*`** / **`pc4.0`** / **`Pc40*`** 等旧仓库字面；项目详情对照文档更名为 **`PROJECT-DETAIL-PARITY-CHECKLIST.md`** / **`PROJECT-DETAIL-PARITY-SCOPE.md`**；清单 CSV 产品列统一为 **`archived-desktop-web`** | `PROMPTS-LOG.md` 2026-04-17（文档与代码去除 pc4.0 / saas-pc4 等旧仓库字面） |

---

## 5. 非目标（明确排除）

- 不维护、不迁移 **Vouchap** 文档体系至本文件。
