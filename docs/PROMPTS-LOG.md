# 用户提示词归档（aim.link v2）

> **用途**：按时间保留用户原话或忠实摘录，与 `docs/PRD.md` 的 REQ 双向可追溯。  
> **维护**：每轮有实质内容的用户输入由助手追加；不修改 Vouchap 仓库文档。

---

## 记录

### 2026-04-08

**用户原意 / 摘录**  
1. 先定几条规则：所有提交的提示词需要存起来，并**即时更新为独立的 PRD 文档**（**不动 vouchap 的 prd 文档**）。  
2. **充分利用和复用** aim.link 原项目中的 **UI 方案与交互方案**，抽取设计一套 **React Native 组件库**，使用 **NativeWind** 实现；v2 中**同类功能应全面组件化**，避免重复开发。

**关联 PRD**  
- `docs/PRD.md` — REQ-PM-001、REQ-UI-001；变更记录 2026-04-08。

---

### 2026-04-08（Web 认证）

**用户原意 / 摘录**  
- 首先，**复用** aim.link 中的 **saas-weblogin**，实现**邮件注册确认**和 **Gmail 单点登录**（Google SSO）。

**关联 PRD**  
- `docs/PRD.md` — REQ-AUTH-001；变更记录 2026-04-08（Web 认证）。

---

### 2026-04-08（Web 视觉完全对齐 saas-weblogin）

**用户原意 / 摘录**  
- 模拟跑起来了，但界面跟 **saas-weblogin** 还没有复用，应**完全复用**。

**关联 PRD**  
- `docs/PRD.md` — REQ-AUTH-001 补充；`apps/web/README.md`。

---

### 2026-04-08（改用 overseas 登录界面）

**用户原意 / 摘录**  
- 搞错了，应该用**原应用的 overseas 分支**的登录界面。

**关联 PRD**  
- `docs/PRD.md` — REQ-AUTH-001 说明同步；对标 `saas-weblogin` 的 `origin/master-oversea` + `login.new` 配套 SCSS，移除 domestic `home.email` 长页方案。

---

### 2026-04-08（登录 UI 对齐 login.new 结构）

**用户原意 / 摘录**  
- 样式选用正确了，但还**未跟原设计的最新代码一致**。

**实现摘要（代码）**  
- **实现前**：v2 使用原生 input + 自写按钮，`divider` / Google / Sign up 包在 `user-form` 内，注册页多包了 legacy 不存在的 `${prefixCls}-loge`，与 `login.new/components/login/index.jsx` 的 DOM 顺序不一致。  
- **实现后**：`apps/web` 增加 **antd 4.21.7**、**@ant-design/icons**、**classnames**；`main.tsx` 引入 `antd/dist/antd.css`；`SignInPage` 使用 **ConfigProvider(en_US)**，根节点 `minWidth: 970px`（与 legacy `login.new/index.tsx` 一致）。`OverseasLoginPanel` 改为 **外层 Spin + 内层 100vh 容器**、**Form + Input.Password + Button(ghost/submit)**，**login** 的 **Or Sign in with / platform / Don’t have an account** 移至 **`user-form` 同级**（与 legacy 一致）；**register** 头区为 *Welcome to aim.link* + 副文案 + Google + Or，**去掉注册态顶栏 loge**；**forgot** 为标题 + *We’ll email you…* 两段；右栏 bottom 使用 **antd Divider**；底部 Back / Log in 使用与 legacy 相同的 `btn-back-bottom` / `bottom-resend` 结构。  
- **验证**：`npm run typecheck` 与 `npm run build` 通过。  
- **残留**：构建体积因全量 antd css 增大；后续可按需改按需样式或拆 chunk。

**关联**  
- `apps/web/src/pages/OverseasLoginPanel.tsx`、`SignInPage.tsx`、`main.tsx`、`package.json`。

---

### 2026-04-08（Supabase 六域能力表结构）

**用户原意 / 摘录**  
从产品能力域理解，搭建满足以下范围的 Supabase 数据库表：  
1）多组织/企业（复用 Vouchap 多 space）；2）项目全生命周期；3）任务全生命周期（含 AntFile、TaskResultFile 等）；4）待办与工作台（middle-platform-todo + App 入口）；5）实时与通知（websocket + message）；6）登录与账号（saas-weblogin + middle-platform-oauth）。

**实现前**  
仓库无 `supabase/migrations`；需与 Vouchap 的 `spaces` / `user_spaces` 命名与 RLS 习惯对齐，并一次覆盖六域，避免后期大范围改名。

**实现后**  
- 新增 `supabase/migrations/20260408120000_aimlink_workspace_project_task_platform.sql`：`profiles`、`spaces`、`user_spaces`、`oauth_external_accounts`；`custom_field_*`；`project_*`、`task_types`、`task_status_*`、`tasks` 及依赖/历史/活动/评论/提及；`ant_files`、`task_file_links`；`todo_items`；`notifications`、`mp_message_outbox`、`mp_realtime_outbox`；辅助函数与 RLS（`user_is_space_member`、`user_can_access_project`）；触发器：`auth.users` → `profiles`、新建 `spaces` → 拥有者成员、新建 `projects` → 创建者在 `project_members` 为 `owner`。  
- 文档：`docs/DATABASE-SCHEMA.md`、`supabase/README.md`；PRD **REQ-DB-001**。  
- **验证**：本地未起 Postgres 时未跑 `db reset`；请在链接项目后执行 `supabase db push` 或 SQL Editor 执行迁移。  
- **残留**：Storage bucket 策略、Realtime publication、消息/websocket Worker 消费 `mp_*` 表需后续实现。

**关联**  
- `supabase/migrations/`、`docs/DATABASE-SCHEMA.md`、`docs/PRD.md` REQ-DB-001。

---

### 2026-04-08（数据库表/字段业务命名）

**用户原意**  
表名和表中的字段名，需根据业务理解重新命名，不需依赖之前的命名。

**实现**  
- 删除旧迁移 `20260408120000_aimlink_workspace_project_task_platform.sql`，新增 **`20260408210000_aimlink_domain_schema.sql`**：统一改为业务语义英文（如 `workspaces`、`workspace_memberships`、`work_tasks`、`project_access_grants`、`task_blueprints`、`uploaded_assets`、`task_asset_bindings`、`personal_inbox_items`、`user_alert_feed`、`outbound_message_jobs`、`workspace_activity_feed`、`linked_oauth_profiles` 等）；RLS 函数更名为 `is_workspace_participant`、`may_open_project`，触发器与策略全部对齐。  
- 更新 `docs/DATABASE-SCHEMA.md`、`supabase/README.md`、`docs/PRD.md` REQ-DB-001 / 变更记录。  
- **注意**：若远端已执行过旧迁移，需 **清空或重置数据库** 后再执行新迁移。  
**关联**：`supabase/migrations/20260408210000_aimlink_domain_schema.sql`。

---

### 2026-04-08（已执行旧迁移后如何上新 schema）

**用户原意**  
`20260408120000_aimlink_workspace_project_task_platform.sql` 已经执行过了，现在再执行新的 SQL 么？

**结论**  
不能直接只跑新库创建脚本：会与旧表并存，且 `auth.users` 可能同时存在两套 profile 触发器。应在 **同一条迁移链** 上先执行清理脚本再执行新 schema：`20260408200000_drop_legacy_*` → `20260408210000_aimlink_domain_schema.sql`；或开发环境 **重置项目** 后 `db push`。**旧表数据会随 DROP 丢失**，生产需另做数据迁移方案。

**关联**：`supabase/migrations/20260408200000_drop_legacy_aimlink_schema_20260408120000.sql`。

---

### 2026-04-08（迁移 SQL 尾部污染修复）

**用户原意**  
在 Supabase 执行迁移报错：`syntax error at or near "</"`（约 LINE 1057），涉及 `</redacted_thinking>` 等。

**结论**  
迁移文件末尾误混入助手内部标记与中文说明，非合法 SQL。已截断至最后一条 `GRANT` 语句，文件以 `GRANT ... service_role;` 结束。

**关联**  
- `supabase/migrations/20260408120000_aimlink_workspace_project_task_platform.sql`

---

### 2026-04-08（完善 Web 注册 / 登录流程）

**用户原意 / 摘录**  
已 push；继续完善**注册与登录**流程（端到端：回调、重置密码、未确认邮箱等）。

**实现摘要（代码）**  
- **实现前**：回调页仅依赖 `getSession` 与短时 `onAuthStateChange`；`/signin` 不拦截已登录；重置页密码长度与登录页不一致；未确认邮箱无重发入口；首登无默认 workspace。  
- **实现后**：新增 `apps/web/src/lib/auth-helpers.ts`（`authCallbackUrl`、`resetPasswordUrl`、`resendSignupConfirmation`、`ensureDefaultWorkspace` + 并发去重）。`AuthCallbackPage` 对 `?code=` 调用 `exchangeCodeForSession`，并处理 `error`/`error_description`；成功后 `ensureDefaultWorkspace` 再进 `/app`。`SignInPage` 已登录跳转 `/app`。`AppHomePage` 订阅 `onAuthStateChange`（登出回 `/signin`）并多次安全调用 `ensureDefaultWorkspace`。`OverseasLoginPanel`：密码规则统一 **8–16**、忘记密码 `redirectTo` 复用 `resetPasswordUrl`、登录「未确认」与注册完成页支持 **Resend confirmation email**。`ResetPasswordPage` 校验 **8–16** 并与 placeholder 一致。README 补充上述行为说明。  
- **验证**：`apps/web` 下 `npm run typecheck`、`npm run build` 通过。  
- **残留**：若 `user_profiles` 行迟到（极端竞态），`ensureDefaultWorkspace` 可能仅打日志；可将 profile 等待策略或 Edge 兜底留作后续。

**关联**  
- `apps/web/src/lib/auth-helpers.ts`、`AuthCallbackPage.tsx`、`SignInPage.tsx`、`AppHomePage.tsx`（已由后续 **`AppLayout`** 替代）、`OverseasLoginPanel.tsx`、`ResetPasswordPage.tsx`、`apps/web/README.md`。

---

### 2026-04-09（项目创建、成员、项目负责人与任务责任人）

**用户原意 / 摘录**  
根据**原项目流程**，完整实现**创建项目**，项目内**加人**并**指派责任人**的全流程。

**实现摘要（代码）**  
- **实现前**：`apps/web` 仅占位 `AppHomePage`；无项目 UI；任务依赖 workspace 级 `task_blueprints` 与 `project_task_blueprints` 关联，缺省蓝本未自动就绪。  
- **实现后**：  
  - **迁移** `supabase/migrations/20260409140000_workspace_default_blueprint_project_lead.sql`：`projects.primary_responsible_user_id`；新建 workspace 触发器写入 **general** 蓝本 + **Open/Done** 状态与规则；DO 块回填历史 workspace。  
  - **Web**：删除 `AppHomePage`，新增 `AppLayout`（会话、workspace 加载、`ensureDefaultWorkspace`）、`WorkspaceContext`、`ProjectListPage`（新建项目并关联 general 蓝本）、`ProjectDetailPage`（Participants 从 `workspace_memberships` 选用户写入 `project_access_grants`；Project lead 下拉写 `primary_responsible_user_id`；Tasks 创建 `work_tasks` 可选 `assignee_user_id`）。辅助逻辑 `lib/project-workflow.ts`。路由 **`/app` → `/app/projects`** 与子路由 **`/app/projects/:projectId`**。  
  - **文档**：`apps/web/README.md`、`docs/DATABASE-SCHEMA.md`、`docs/PRD.md` REQ-PROJ-001。  
- **验证**：`npm run typecheck`、`npm run build`（`apps/web`）通过。  
- **残留**：跨用户演示需多名用户已存在于同一 workspace（Dashboard 手工 `workspace_memberships` 或后续邀请能力）；任务编辑/状态流转 UI 未做。

**关联**  
- `supabase/migrations/20260409140000_workspace_default_blueprint_project_lead.sql`、`apps/web/src/components/AppLayout.tsx`、`context/WorkspaceContext.tsx`、`pages/ProjectListPage.tsx`、`pages/ProjectDetailPage.tsx`、`lib/project-workflow.ts`、`App.tsx`。

---

### 2026-04-09（Cloudflare Pages 根目录构建 ENOENT package.json）

**用户原意 / 摘录**  
Cloudflare 构建日志：在 **`/opt/buildhome/repo`** 执行 **`npm run build`** 报错 **`ENOENT`**，找不到根目录 **`package.json`**（实际项目在 **`apps/web`**）。

**实现摘要（代码）**  
- **实现前**：仅 **`apps/web/package.json`**，Pages 默认在仓库根执行安装/构建即失败。  
- **实现后**：仓库根新增 **`package.json`**（**npm workspaces**，`apps/web` 为 `@aimlink/web`），根脚本 **`npm run build`** 代理 **`npm run build -w @aimlink/web`**；根 **`package-lock.json`** 由 **`npm install`** 生成；删除子包内旧 **`apps/web/package-lock.json`** 以免与 workspace 锁文件重复。新增 **`wrangler.toml`** 设置 **`pages_build_output_dir = "apps/web/dist"`**；根 **`README.md`**、**`apps/web/README.md`** 写明 Pages 构建命令与输出目录。  
- **验证**：在仓库根执行 **`npm run build`** 成功，产物在 **`apps/web/dist`**。  
- **残留**：若 Dashboard 仍配置 **Root directory = apps/web**，可继续用子目录方案，与根 workspace 二选一即可。

**关联**  
- `package.json`（根）、`package-lock.json`（根）、`wrangler.toml`、`README.md`、`apps/web/README.md`。

---

### 2026-04-09（Cloudflare 构建 Rollup 缺少 linux-x64-gnu）

**用户原意 / 摘录**  
构建已通过根目录 **`npm run build`**，但在 **`vite build`** 阶段报错：**Cannot find module `@rollup/rollup-linux-x64-gnu`**，指向 npm optional dependencies / workspaces 问题。

**实现摘要（代码）**  
- **实现前**：Rollup 的原生包仅作为 rollup 的 optionalDependency，**`npm ci`** 在 Linux + workspace 布局下未装入可解析路径。  
- **实现后**：在 **`apps/web/package.json`** 增加 **`optionalDependencies["@rollup/rollup-linux-x64-gnu"] = "4.60.1"`**（与 lockfile 中 rollup 版本一致），根目录 **`npm install`** 更新 **`package-lock.json`**，使 Linux CI 必定解析到该包；**`README.md`** 增加一句说明。  
- **验证**：本地 **`npm run build`** 通过。  
- **残留**：若将来升级 Vite/Rollup，需同步 bump 该 optional 版本号；若 CF 改用 musl 镜像，可再补 **`@rollup/rollup-linux-x64-musl`**。

**关联**  
- `apps/web/package.json`、`package-lock.json`、`README.md`。

---

### 2026-04-09（Cloudflare 部署成功但白屏）

**用户原意 / 摘录**  
构建已通过，但**访问白屏**。

**实现摘要（代码）**  
- **实现前**：生产构建若未注入 **`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`**，仍加载含空配置的 Supabase 与整棵 React 树，易在运行时静默失败；子路径亦可能未回退 **`index.html`**。  
- **实现后**：**`main.tsx`** 在生产且缺少上述变量时**不**动态加载应用，仅展示英文 **Configuration required** 说明（需在 Pages **构建时**配置环境变量）；否则 **`import('./root')`** 再挂载。**`ErrorBoundary`** 包裹 **`App`**。**`public/_redirects`**：`/* /index.html 200` 供 SPA 路由。文档：**根 `README.md`**、**`apps/web/README.md`** 写明 Cloudflare 环境变量与构建时注入。  
- **验证**：本地 **`npm run build`** / **`npm run typecheck`**；**`dist/_redirects`** 存在。  
- **残留**：若白屏由 Cloudflare **Rocket Loader / Auto Minify** 破坏 JS，需在 Dashboard 关闭；用户需在 Pages 为 **Production 与 Preview** 同时配置变量并**重新部署**。

**关联**  
- `apps/web/src/main.tsx`、`root.tsx`、`components/ErrorBoundary.tsx`、`public/_redirects`、`README.md`、`apps/web/README.md`。

---

### 2026-04-09（Cloudflare 已填 VITE_* 仍显示 Configuration required）

**用户原意 / 摘录**  
- 在再次构建前已在 Cloudflare 填入 **`VITE_SUPABASE_URL`** 与 **`VITE_SUPABASE_ANON_KEY`**，部署后仍出现 **Configuration required** 提示。

**实现摘要（代码）**  
- **实现前**：部分 Pages / monorepo 构建环境下，Vite 默认从 `process.env` 注入 `import.meta.env` 的行为不可靠，导致 Dashboard 已配置变量但产物仍为“空”。  
- **实现后**：**`apps/web/vite.config.ts`** 用 **`loadEnv` + `define`** 显式写入 **`import.meta.env.VITE_SUPABASE_URL`** / **`VITE_SUPABASE_ANON_KEY`**，并支持 **`SUPABASE_URL`** / **`SUPABASE_ANON_KEY`** 作为后备名；根目录 **`scripts/log-build-env.mjs`** + **`package.json` build** 在构建前打印各名是否设置（不打印值）；**`README.md`** 补充排查与 Root directory 注意；**`main.tsx`** 配置页增加构建日志与后备变量说明。  
- **验证**：本地 **`npm run typecheck`**、**npm run build**；远端以 Cloudflare 构建日志中 **`[aimlink build env]`** 是否 **`yes`** 为准。  
- **残留**：若日志始终为 **`no`**，需核对变量所属 **Production/Preview**、是否绑定到正确 **Pages 项目**、以及是否仅绑在 Worker 而非静态构建进程。

**关联**  
- `apps/web/vite.config.ts`、`scripts/log-build-env.mjs`、`package.json`、`README.md`、`apps/web/src/main.tsx`。

---

### 2026-04-09（CF 构建日志：anon yes / URL no；_redirects infinite loop）

**用户原意 / 摘录**  
- 粘贴 Cloudflare Pages 完整构建日志：`[aimlink build env]` 显示 **`VITE_SUPABASE_URL: no`**、**`VITE_SUPABASE_ANON_KEY: yes`**；**`_redirects`** 规则 **`/* /index.html 200`** 被判定 **Infinite loop**、**Parsed 0 valid redirect rules**。

**实现摘要（代码）**  
- **诊断**：缺 **`VITE_SUPABASE_URL`**（或 **`SUPABASE_URL`**）为根因，配置页要求 URL 与 anon key **同时**非空；**`wrangler.toml` Build environment variables: (none)** 仅表示文件内未声明 vars，与 Dashboard 注入不矛盾（anon 已为 yes 可证）。  
- **实现后**：删除 **`apps/web/public/_redirects`**（Pages 无根级 **`404.html`** 时默认 SPA，无需 Netlify 式 rewrite）；**`README.md`** 增加一句说明；**`log-build-env.mjs`** 在 anon 有而 URL 无时打印一行 **hint**（仍不打印密钥）。  
- **验证**：用户需在 Dashboard 为 **Production（及所用 Preview）** 增补 **`VITE_SUPABASE_URL`**（形如 `https://<ref>.supabase.co`）后 **Redeploy**；下次构建日志应 **`VITE_SUPABASE_URL: yes`**。  
- **残留**：若变量名误用（如仅设 `NEXT_PUBLIC_*`）仍会 **no**。

**关联**  
- `apps/web/public/_redirects`（已移除）、`scripts/log-build-env.mjs`、`README.md`。

---

### 2026-04-09（配置页文案 / PUBLIC_* 后备）

**用户原意 / 摘录**  
- 再次看到 **Configuration required** 全文（含 Troubleshooting 段落）。

**实现摘要（代码）**  
- **实现前**：页面仅写「二者缺一」；根据先前 CF 日志常见为 **仅缺 URL**。  
- **实现后**：**`main.tsx`** 按实际缺项列出 **Project URL** 与 **anon key** 分别说明；**`vite.config.ts`** 增加 **`PUBLIC_SUPABASE_*`** 与文件内同名后备；**`log-build-env.mjs`** 打印 **`PUBLIC_*`** 行并增加「URL 有 / key 无」的 **hint**；**`README.md` / `apps/web/README.md`** 补充后备名表。  
- **验证**：**`npm run typecheck`**、**npm run build`**。  
- **残留**：仍为 **构建期** 注入；Dashboard 未设任一名则行为不变。

**关联**  
- `apps/web/src/main.tsx`、`apps/web/vite.config.ts`、`scripts/log-build-env.mjs`、`README.md`、`apps/web/README.md`。

---

### 2026-04-09（生产：No default workspace）

**用户原意 / 摘录**  
- 截图：已进入应用但红字 **No default workspace. Try signing out and back in.**  

**实现摘要（代码）**  
- **根因**：**`ensureDefaultWorkspace`** 在 **`workspace_memberships` 已有行**（或历史数据）但 **`default_workspace_id` 为空** 时直接 **return**，从不回填；另若 **`user_profiles` 无行**，仅 **`update`** 会 0 行成功且无报错，导致仍为无默认工作区。  
- **实现后**：**`auth-helpers.ts`** — 无默认时优先取用户**最早加入**的一条 **`workspace_memberships.workspace_id`** 并 **`setUserDefaultWorkspace`**；若无成员资格再 **insert workspace**；**`setUserDefaultWorkspace`** 在 profile 不存在时 **insert**，存在则 **update**；创建/更新失败 **throw** 以便 **`AppLayout`** 显示具体错误而非笼统提示。  
- **验证**：**`npm run typecheck`**。  
- **残留**：若 RLS/DB 拒绝写入，用户会看到 Supabase 错误信息；需对照策略与迁移。

**关联**  
- `apps/web/src/lib/auth-helpers.ts`、`apps/web/src/components/AppLayout.tsx`。

---

### 2026-04-09（Auth 回调页卡在 Completing sign-in）

**用户原意 / 摘录**  
- **Completing sign-in…** 停留不动。

**实现摘要（代码）**  
- **根因**：**`AuthCallbackPage`** 的 **`finish()`** 无 **`try/catch`**；**`ensureDefaultWorkspace`** 或 **`exchangeCodeForSession`** 抛错时 Promise 拒绝，**`error` 状态不更新**，界面一直显示加载文案。  
- **实现后**：**`try/catch`** 统一 **`setError`**；校验 **`exchangeCodeForSession`** 返回的 **`error`**；成功跳转前 **`replaceState`** 去掉 query 中的 **`code`**，减轻刷新重复兑换；**`onAuthStateChange`** 分支在 **`getSession`** 仍为空时显式错误而非静默。  
- **验证**：**`npm run typecheck`**。  
- **残留**：若仍卡住且无红字，需看浏览器 Network 是否挂起（再考虑超时 UI）。

**关联**  
- `apps/web/src/pages/AuthCallbackPage.tsx`。

---

### 2026-04-09（PKCE code verifier not found in storage）

**用户原意 / 摘录**  
- 报错：**PKCE code verifier not found in storage**（含 SSR / 换浏览器等提示原文）。

**实现摘要（代码）**  
- **根因**：默认 **`@supabase/supabase-js` `createClient`** 将 PKCE verifier 放在 **localStorage**；OAuth 跨站返回后部分环境（分区存储、清理、`www`/裸域不一致等）读不到 verifier。  
- **实现后**：在 **`apps/web/package.json`** 增加 **`@supabase/ssr`**；**`lib/supabase.ts`** 在 URL/key 齐全时使用 **`createBrowserClient`**（cookie 存储 + PKCE）；无 env 时仍用 **`createClient`** 避免模块初始化抛错。**`apps/web/README.md`** 补充同源与 cookie 说明。  
- **验证**：**`npm run typecheck`**、**npm run build`**。  
- **残留**：若用户在另一设备打开邮件链接仍会失败（符合 PKCE 设计）；需同名 **Redirect URLs** 与 **Site URL**。

**关联**  
- `apps/web/src/lib/supabase.ts`、`apps/web/package.json`、`package-lock.json`、`apps/web/README.md`。

---

### 2026-04-10（再次出现 PKCE code verifier not found）

**用户原意 / 摘录**  
- 仍报错 **PKCE code verifier not found in storage**（官方提示含 SSR）。

**实现摘要（代码）**  
- **根因**：**`@supabase/auth-js`** 在 **`detectSessionInUrl`** 下，**`initialize()`** 的 **`_getSessionFromURL`** 已对 **`?code=`** 调用 **`_exchangeCodeForSession` 并删除 verifier cookie**；**`AuthCallbackPage`** 又 **`await exchangeCodeForSession(code)`**（且该方法 **`await initializePromise`**，即在第一次兑换**之后**再执行）→ **第二次兑换**读不到 verifier → 与用户看到的错误一致。与是否已用 **`@supabase/ssr`** 无关。  
- **实现后**：**`AuthCallbackPage`** 移除手动的 **`exchangeCodeForSession`**，改为 **`await supabase.auth.initialize()`** 检查错误后 **`getSession()`**；**`apps/web/README.md`** PKCE 条补充「勿二次 exchange」。  
- **验证**：**`npm run typecheck`**。  
- **残留**：若确为跨浏览器/清空存储，仍会用 **`initialize` 的错误** 展示。

**关联**  
- `apps/web/src/pages/AuthCallbackPage.tsx`、`apps/web/README.md`。

---

### 2026-04-10（workspaces RLS：new row violates policy）

**用户原意 / 摘录**  
- **`new row violates row-level security policy for table "workspaces"`**。

**实现摘要（代码）**  
- **根因**：客户端对 **`workspaces`** 的 **`INSERT`** 依赖策略 **`WITH CHECK (created_by_user_id = auth.uid())`**；若请求侧 **`auth.uid()`** 为空或会话与传入 **`userId` 不一致**，校验失败。另：**`SECURITY DEFINER` RPC** 为 Supabase 推荐的“代用户建租户”方式，避免仅靠匿名 REST 直插。  
- **实现后**：新增迁移 **`20260410120000_create_personal_workspace_rpc.sql`** — 函数 **`public.create_personal_workspace()`**（**`SECURITY DEFINER`**，仅用 **`auth.uid()`** 写入 **`created_by_user_id`**），**`GRANT EXECUTE … TO authenticated`**；**`auth-helpers.ts`** 在 **`ensureDefaultWorkspace`** 开头校验 **`getSession()`** 与 **`userId`**，创建空间改为 **`rpc('create_personal_workspace')`**。  
- **验证**：**`npm run typecheck`**；远端需在 Supabase **执行该迁移**（CLI / Dashboard SQL）后重试注册或首次进 **`/app`**。  
- **残留**：若仍报错，在 SQL Editor 查 **`auth.uid()`** 与策略是否被手工改过。

**关联**  
- `supabase/migrations/20260410120000_create_personal_workspace_rpc.sql`、`apps/web/src/lib/auth-helpers.ts`。

---

### 2026-04-10（Could not find create_personal_workspace in schema cache）

**用户原意 / 摘录**  
- **`Could not find the function public.create_personal_workspace without parameters in the schema cache`**。

**实现摘要（代码）**  
- **根因**：Supabase **PostgREST** 仅暴露已存在于数据库的 RPC；远程项目**未执行**迁移 **`20260410120000_create_personal_workspace_rpc.sql`**（或刚执行、缓存未刷新）时出现该文案。  
- **实现后**：**`auth-helpers.ts`** 在识别 RPC 缺失（**PGRST202** / 文案含 **Could not find the function** / **schema cache**）时**回退**为客户端 **`workspaces` insert**（与迁移前行为一致）；否则仍走 RPC。**`supabase/README.md`** 写明必跑迁移与 Dashboard SQL 路径。  
- **验证**：**`npm run typecheck`**。  
- **残留**：仍应在生产库执行该迁移；回退在部分 RLS/会话边界下可能再次失败，以 RPC 为准。

**关联**  
- `apps/web/src/lib/auth-helpers.ts`、`supabase/README.md`。

---

### 2026-04-11（workspaces RLS：RPC 仍报 violates policy）

**用户原意 / 摘录**  
- **`new row violates row-level security policy for table "workspaces"`**（再次出现）。

**实现摘要（代码）**  
- **根因**：**`SECURITY DEFINER`** 仅切换 **`current_user`**；RLS 仍按 **会话用户** 的策略校验，RPC 内 **`INSERT INTO workspaces`** 可能仍不满足 **`workspaces_insert`**，与直连接口行为一致。  
- **实现后**：新迁移 **`20260411140000_create_personal_workspace_bypass_rls.sql`**（及 **`20260410120000`** 增补）在 RPC 内 **`SET LOCAL row_security = off`** 后再插入，**`created_by_user_id`** 仍强制 **`auth.uid()`**；**`supabase/README.md`** 说明两 migration 职责；**`auth-helpers`** 对 RPC 返回文案含 **row-level security** 时提示执行 **`20260411140000`**；回退 **`insert`** 前 **`refreshSession` + `getUser`** 并用 **`jwtUser.user.id`** 写入。  
- **验证**：**`npm run typecheck`**；远端执行 SQL 后重试。  
- **残留**：回退路径仍受 RLS 约束，根本办法仍是跑齐迁移。

**关联**  
- `supabase/migrations/20260410120000_create_personal_workspace_rpc.sql`、`supabase/migrations/20260411140000_create_personal_workspace_bypass_rls.sql`、`apps/web/src/lib/auth-helpers.ts`、`supabase/README.md`。

---

### 2026-04-10（生产域名 appv2.aim.link → Cloudflare Pages）

**用户原意 / 摘录**  
- 已将应用域名 **`appv2.aim.link`** 解析到 **Cloudflare Pages**。

**实现摘要（代码）**  
- **无代码变更需求**：**`auth-helpers`** 中 **`authCallbackUrl` / `resetPasswordUrl`** 使用 **`window.location.origin`**，随自定义域名自动正确。  
- **实现后**：**`apps/web/README.md`** 增加 **Production (Cloudflare Pages)** 小节，列出 Supabase **Site URL**、**Redirect URLs**（`/auth/callback`、`/auth/reset-password`）及 Google 仍指向 **Supabase** 回调的提醒。  
- **验证**：在 Supabase Dashboard 保存 URL 后，于 **`https://appv2.aim.link`** 实测 OAuth / 邮件链。  
- **残留**：若另有 **`*.pages.dev`** 预览域，需在 Supabase **Preview** .redirect 中一并配置（如使用）。

**关联**  
- `apps/web/README.md`。

---

### 2026-04-08（登录后主壳 / 项目 UI 对齐 旧版 Aim.link 桌面 Web）

**用户原意 / 摘录**  
- 登录已成功，但 **UI 和交互与 desktop web shell 完全不一样**，需**充分复用原项目的交互和 UI 方案**。

**实现摘要（代码）**  
- **实现前**：主区偏 Tailwind 默认布局；项目列表以 Table 为主，与 **`旧版 Aim.link 桌面 Web`** 侧栏 + 折叠列表 + 大行点击交互不一致；详情区为圆角 shadow 卡片；**`aimlink-web-shell-layout.scss`** 已存在但未在入口全局加载；**`AppLayout`** 未收敛为 desktop web shell 侧栏范式。  
- **实现后**：**`root.tsx`** 在 **`antd.css`** 之后 **`import '@/styles/aimlink-web-shell-layout.scss'`**；**`AppLayout`** 改为 **Light Sider（≈220px）+ `Menu`（Projects + disabled 占位 Tasks/Statistics）+ 顶栏用户 Dropdown**，主内容 **`aimlink-web-content`**；**`ProjectListPage`** 改为 **`desktop web shell-project` 工具条（New project）+ `Collapse` 分组（All projects + count badge）+ `desktop web shell-list-item` 行（76px 行高、点击进入详情）**；**`ProjectDetailPage`** 使用 **`aimlink-web-page` / `aimlink-web-card-section` / `aimlink-web-page-head`**，说明文案改为**全英文**；**`AppLayout`** 移除重复 scss import。  
- **验证**：**`npm run typecheck`**、**`npm run build`** 通过。  
- **残留**：**`旧版 Aim.link 桌面 Web`** 任务看板、统计、设置等体量巨大，**非本轮 1:1**；后续按模块继续对齐并迭代 REQ。

**关联 PRD**  
- `docs/PRD.md` — **REQ-WEB-UI-001**、变更记录 2026-04-08。

**关联**  
- `apps/web/src/root.tsx`、`apps/web/src/styles/aimlink-web-shell-layout.scss`、`apps/web/src/components/AppLayout.tsx`、`apps/web/src/pages/ProjectListPage.tsx`、`apps/web/src/pages/ProjectDetailPage.tsx`。

---

### 2026-04-08（命名：不迁就原项目，以业务与可维护性为准）

**用户原意 / 摘录**  
- 加一条规则：**代码中的变量等对象的命名，不需迁就原项目的命名**，按照业务理解按**最易于后续维护**的原则来命名。

**实现摘要**  
- **实现后**：新增 **`.cursor/rules/naming-conventions.mdc`**（`alwaysApply: true`）；**`docs/PRD.md`** 增加 **REQ-ENG-001** 与技术栈表中命名约定一行；变更记录追加。

**关联 PRD**  
- `docs/PRD.md` — **REQ-ENG-001**。

**关联**  
- `.cursor/rules/naming-conventions.mdc`。

---

### 2026-04-08（去掉遗留品牌类 CSS/资源前缀；antd 除外）

**用户原意 / 摘录**  
- Legacy 源码里曾出现带 **`ant-`** 的历史品牌向命名；**如非引用 Ant Design**，其他命名中的 **`ant`** 前缀应更换为业务向名称，按**可维护性**修改。

**实现摘要（代码）**  
- **实现前**：**`apps/web`** 登录相关仍带 legacy **品牌向 BEM / 资源文件名**（非 **`aimlink-*`**）、TS 中 **`antIcon`** 等；**`aimlink-web-shell-layout.scss`** 注释含 legacy **`ant4-*`** 字面。  
- **实现后**：壳类名 **`aimlink-auth-shell`**；面板 **`$prefix: aimlink-login-panel`**，登录区 BEM 根统一为 **`aimlink-login-panel`**；顶栏图 **`brand-mark.svg`** + **`brandMarkSvg` / `brandMarkStyle`**；**`loginPanelPrefix`**、**`spinIndicator`**；BEM 块 **`…-brand-mark`**；登录面板 / **SignInPage** / **README** / **PRD REQ-AUTH-001** / **COMPONENT-LIBRARY** 同步；**`.cursor/rules/naming-conventions.mdc`** 增补「历史类名迁移」说明；**保留** SCSS 中 **`.ant-input` / `.ant-btn`** 等 **Ant Design** 选择器。  
- **验证**：**`npm run typecheck`**、**`npm run build`** 通过。  
- **残留**：仓库内历史 **`PROMPTS-LOG`** 旧条仍可出现 legacy 名字作史料；以 **PRD / 当前代码** 为准。

**关联 PRD**  
- `docs/PRD.md` — **REQ-AUTH-001** 修订、变更记录；**REQ-ENG-001**、**naming-conventions.mdc**。

**关联**  
- `apps/web/src/assets/home/brand-mark.svg`、`apps/web/src/pages/AuthLoginPanel.tsx`、`SignInPage.tsx`、`src/styles/login-*.scss`、`login-form-native.scss`、`aimlink-web-shell-layout.scss`。

---

### 2026-04-08（界面与功能与交代复用差距大；显性对齐 旧版 Aim.link 桌面 Web DOM/CSS）

**用户原意 / 摘录**  
- **软件界面和功能**，跟之前交代复用的**差距巨大**，完全是**另行设计**的，**毫无复用痕迹**。

**实现摘要（代码）**  
- **根因说明**：此前 **`desktop web shell-*`** 为「观感近似」的自写 BEM，**类名与 legacy 不一致**，审查时无法对照 **`旧版 Aim.link 桌面 Web`**；且 **未迁入** desktop web **CSS 变量**（`--color-G*`、`--padding-*` 等），故视觉上仍像新设计。  
- **实现后**：新增 **`apps/web/src/styles/aimlink-web-theme-scope.scss`**（自 **`旧版 Aim.link 桌面 Web/src/assets/styles/theme.scss`** 复制 **`.ant4-pc`** 变量块）；新增 **`aimlink-web-project-port.scss`**（自 **`project/index.scss`**、**`list.view/index.scss`** 移植 **`ant4-project` / `ant4-project-list` / `ant4-operator`** 等规则，注释标明源路径）；**`root.tsx`** 于 **`antd.css`** 之后加载上述两份 + 保留 **`aimlink-web-shell-layout.scss`** 壳层；**`AppLayout`** 用 **`<div className="ant4-pc aimlink-web-app-shell-main">`** 包裹 **`Outlet`**；**`ProjectListPage`** 改为与 legacy **不分组列表**（`isNoGroup`）一致的 **DOM**：**`ant4-project` → `ant4-project-wrapper` → `ant4-project-filter`（`ant4-operator` 顶栏 + 新建）→ `ant4-project-list` → `ant4-project-list-item`（76px 行）**；**`aimlink-web-content`** 改为 flex 填满主列。  
- **功能边界**：仍为 v2 **最小闭环**（列表/详情/成员/任务），**未**实现 legacy **OperateBar** 全量（排序/分组/视图切换/筛选/导出等）——后续按 REQ 分期接 **`ant4-operator-bar`** 等。  
- **验证**：**`npm run typecheck`**、**`npm run build`** 通过。  

**关联 PRD**  
- `docs/PRD.md` — **REQ-WEB-UI-001** 修订、变更记录。

**关联**  
- `apps/web/src/styles/aimlink-web-theme-scope.scss`、`aimlink-web-project-port.scss`、`root.tsx`、`AppLayout.tsx`、`ProjectListPage.tsx`、`aimlink-web-shell-layout.scss`、`README.md`。

---

### 2026-04-08（结构优先：顶栏 + 项目左栏 + OperateBar 第二行）

**用户原意 / 摘录**  
- 结构和样式应**尽可能复用**，尤其是**通用组件**；部分功能模块会舍弃；**优先对齐**与 desktop web 一致的**结构**。

**Assistant（实现前）**  
- 计划：在 **`apps/web`** 用与 **`旧版 Aim.link 桌面 Web`** 同源的 **`ant4-*`** 类名补齐 **全局深色顶栏**（`layouts/header`）、**项目页左侧轨**（`LeftDrawer` + `SideMenu` + Archived 静态 DOM）、**`operate.bar` 第二行**（`ant4-operator-bar`）；交互与数据可后置，侧栏筛选、工具栏操作暂占位或 **`ant4-disabled`**。去掉易与项目左栏重复的浅色 **`Ant Layout Sider`**。

**Assistant（实现后）**  
- **新增**：**`aimlink-web-app-shell.scss`**（顶栏、静态 `ant4-drawer`、侧栏、`ant4-operator-bar`）；**`AppNavHeader`**、**`ProjectLeftRail`**、**`ProjectOperatorBlock`**；**`root.tsx`** 引入 app-shell 样式。  
- **修改**：**`AppLayout`** → **`ant4-pc aimlink-web-app-chrome`** + **顶栏** + **`main.aimlink-web-content`**，**移除 Sider**；**`ProjectListPage`** → **`ProjectLeftRail` + `ProjectOperatorBlock`** + 原列表；**`aimlink-web-shell-layout.scss`** 删除已弃用侧栏/浅顶栏规则。  
- **验证**：**`npm run typecheck`**、**`npm run build`** 通过。  
- **残留**：列表数据**未**按侧栏 **Participating / Owned / …** 过滤；**Archived** 计数为 **0**；**顶栏 Tasks/Statistics** 仍为禁用占位。

**关联 PRD**  
- `docs/PRD.md` — **REQ-WEB-UI-001** 描述与变更记录。

**关联**  
- `apps/web/src/components/app-chrome/*`、`aimlink-web-app-shell.scss`、`AppLayout.tsx`、`ProjectListPage.tsx`、`aimlink-web-shell-layout.scss`、`root.tsx`。

---

### 2026-04-08（仅 projects？其它入口；新建项目失败）

**用户原意 / 摘录**  
- 是否只做了一个 **projects** 页面？**其它页面**都还**进不了**。（截图：新建项目报错 **Could not create project.**）

**Assistant（实现后）**  
- **路由现状说明**：`/app` 下除 **`/app/projects`**、**`/app/projects/:projectId`（项目详情）** 外，顶栏 **Tasks / Statistics** 原为禁用占位，视觉上像「进不了」。  
- **代码改动**：① **`ensureDefaultWorkspace`**：若 **`default_workspace_id`** 存在但 **`workspaces` 行对当前用户不可见**（非成员或数据不一致），则**清空默认 workspace** 并走后续创建/会员绑定逻辑，避免 **RLS 下 `projects` insert** 失败。② **`toErrorMessage` + `createProjectWithBlueprint`**：把 PostgREST 错误转成 **`Error`**，前端提示显示**真实 `message`**（如 row-level security），而非笼统一句。③ 新增 **`/app/tasks`**、**`/app/statistics`** 与 **`WorkspacePlaceholderPage`**（英文说明 + 返回 Projects），顶栏改为 **NavLink** 可进入。  
- **验证**：**`npm run typecheck`** 通过。  
- **若仍失败**：请对照 **`supabase/README.md`** 确认远端已应用 **`create_personal_workspace`** 与 **RLS migration**，浏览器**强刷**或重新登录后再试新建。

**关联**  
- `apps/web/src/lib/auth-helpers.ts`、`supabase-error.ts`、`project-workflow.ts`、`ProjectListPage.tsx`、`App.tsx`、`AppNavHeader.tsx`、`WorkspacePlaceholderPage.tsx`、`aimlink-web-shell-layout.scss`。

---

### 2026-04-15（保留模块 UI 须复刻 旧版 Aim.link 桌面 Web）

**用户原意 / 摘录**  
- **明确指示**：保留的模块和功能应进行 **UI 复刻**，**不能凭想象另行设计**；应对齐原 **旧版 Aim.link 桌面 Web** 的界面结构与样式来源。

**Assistant（实现后）**  
- **溯源**：新增 `docs/UI-SOURCE-MAP.md`，列出 v2 页面与 `legacy Aim.link desktop Web tree` 源文件及已迁入的 SCSS 端口文件名。  
- **样式端口**（在 `root.tsx` 全局引入）：`aimlink-web-todo-port.scss`、`aimlink-web-task-port.scss`、`aimlink-web-dynamic-port.scss`、`aimlink-web-news-port.scss`（内容来自 legacy 对应 `index.scss` / 列表 SCSS 节选）。  
- **DOM / class 对齐**：`TodoPage` → `ant4-todo-container` / `ant4-todo` / `ant4-todo-header` / `ant4-todo-scroll` / `ant4-todo-item*`，侧栏 `TodoLeftRail`（菜单键与 `todo/data.js` 一致，英文文案）；`TasksPage` → `ant4-task` / `ant4-task-wrapper` / `ant4-task-filter` / `ant4-task-list` / `view-list`；`ActivityPage` → `ant4-dynamic-tab-main` 双 Tab（「Project tasks」/「Project map」，第二 Tab 挂载现有 `ProjectMapPage`）；`MessagesPage` → `news-content` / `news-right-content` / `news-box-item` 等 + `MessagesLeftRail`（Unread / @Mentions / All）。  
- **验证**：`npm run typecheck`、`npm run build` 通过。  
- **说明**：部分 legacy 能力（待办分组、任务中心 OperateBar/时间视图、消息无限滚动等）尚未 1:1 复刻，仅结构与样式层级对齐；未接线的侧栏项在 To-do 中有明确英文提示。

**关联**  
- `apps/web/src/pages/TodoPage.tsx`、`TasksPage.tsx`、`ActivityPage.tsx`、`MessagesPage.tsx`、`components/app-chrome/TodoLeftRail.tsx`、`MessagesLeftRail.tsx`、`styles/saas-desktop web-*-port.scss`、`docs/UI-SOURCE-MAP.md`。

---

### 2026-04-15（保留项：自排优先级 — 交互补全与落库）

**用户原意 / 摘录**  
- 助手**自己排优先级逐项完成**；用户标注**保留**的功能/页面须与原项目一致的 **UI + 交互**，**功能完整可用**，**数据正常落库**。

**Assistant（实现后）**  
- **P1 任务中心**：新增 `TaskOperateBlock`（`ant4-operator` 壳，对齐 operate.bar）、`TaskCreateCenterModal`（选项目创建任务并写入 `work_tasks`）、**List / Board / Time** 三视图；Time 视图按 `due_on` 分桶（与 legacy 时间维度一致思路）；表头增加 Due；搜索为客户端过滤。  
- **P2 待办**：加载 `reminds_at`；按提醒时间分组的 **可折叠** `ant4-todo-group-title`（类 legacy 分组）；行内展示提醒时间。  
- **P3 消息**：点击单条未读 **写入 `seen_at`** 并刷新未读计数（沿用 `refreshWorkspaces`）。  
- **P4 任务日期落库**：`TaskDetailDrawer`、项目内新建任务支持 **`due_on` / `planned_start_on`**；`createWorkTask` 支持 `dueOn`；**迁移** `20260415193000_sync_inbox_reminds_from_task_due.sql`：任务 `due_on` 变更时同步关联 `personal_inbox_items.reminds_at`，保证待办分组与任务截止一致。  
- **公共**：`lib/date-buckets.ts` 统一日期分桶；`aimlink-web-task-port.scss` 补充 time lane 与 `view-list` 滚动。  
- **验证**：`npm run typecheck`、`npm run build` 通过；需对远端执行 **`db push` / migration** 以启用 inbox 同步触发器。  
- **仍非 1:1 / 未覆盖的保留 CSV 项**（下一批）：登录子路径全量、设置里 **功能权限/管理员/KA** 等复杂模块、任务中心 **批量编辑/导出/工时**、项目列表 **自定义视图**、消息 **分页/复杂 @ 规则** 等。

**关联**  
- `TaskOperateBlock.tsx`、`TaskCreateCenterModal.tsx`、`TasksPage.tsx`、`TodoPage.tsx`、`MessagesPage.tsx`、`TaskDetailDrawer.tsx`、`ProjectDetailPage.tsx`、`project-workflow.ts`、`date-buckets.ts`、`20260415193000_sync_inbox_reminds_from_task_due.sql`、`UI-SOURCE-MAP.md`。

---

### 2026-04-15（继续缩小差距：引导落库、功能权限、批量状态、分页与回收站清理）

**用户原意 / 摘录**  
- **有差距就继续干，别停下**（承接上一轮「下一批」清单）。

**Assistant（实现后）**  
- **新手引导**：`OnboardingPage` 将完成时间写入 `user_profiles.preferences.v2.onboardingCompletedAt`；`AppLayout` 未完成的用户重定向至 `/app/onboarding`（完成后刷新偏好）。  
- **功能权限**：`workspaces.preferences.v2.featureNav` 布尔开关；**Feature permissions** 设置页（owner/admin）；`AppNavHeader` 按开关隐藏主导航；访问被禁用模块时跳转到第一个仍启用的模块（设置/搜索/消息不受开关影响）。  
- **任务中心**：列表多选 + **同 `blueprint_id` 校验**下的批量 **`workflow_state_id` 更新**。  
- **消息**：首屏 50 条 + **Load more**（`range` 追加）。  
- **搜索**：任务匹配 **标题 / 正文**，并合并 **项目标题命中** 的项目下任务；项目匹配 **标题 / summary**。  
- **项目列表**：表格/卡片/列表视图提供 **快捷项目设置**（标题、摘要、归档/恢复）；避免嵌套 `button` 破坏可访问性。  
- **回收站**：管理员对软删记录 **Purge**（`DELETE`）；迁移 **`20260416120000_projects_purge_delete_rls.sql`**：项目 **硬删** 仅允许 **`deleted_at IS NOT NULL` 且 workspace admin**（与软删流程一致）。  
- **验证**：`npm run typecheck`、`npm run build` 通过；需 **`db push`** 应用新项目删除策略。

**关联**  
- `user-preferences.ts`、`workspace-preferences.ts`、`AppLayout.tsx`、`WorkspaceContext.tsx`、`OnboardingPage.tsx`、`FeaturePermissionsSettingsPage.tsx`、`TasksPage.tsx`、`MessagesPage.tsx`、`SearchPage.tsx`、`ProjectListPage.tsx`、`RecycleBinSettingsPage.tsx`、`AppNavHeader.tsx`、`20260416120000_projects_purge_delete_rls.sql`。

---

### 2026-04-15（热修：项目创建 RLS + 取消强制新手引导）

**用户原意 / 摘录**  
- `new row violates row-level security policy for table "projects"`，项目创建不可用；**登录也登录不了**。

**Assistant（实现后）**  
- **根因**：`projects` 插入成功后，`after_project_insert_owner_grant` 在 **`project_access_grants`** 上为创建人写入 owner 行；`project_grants_insert` 原策略要求 workspace **owner/admin**（或已有 owner/lead grant），**普通 member** 不满足 → 触发器 INSERT 失败 → **整单回滚**，客户端多报在 `projects` 上。  
- **库修复**：迁移 **`20260416140000_project_insert_triggers_bypass_rls.sql`** —— 与 `create_personal_workspace` 一致，在 **`after_project_insert_owner_grant`** / **`after_project_insert_default_list`** 内 **`SET LOCAL row_security = off`**；并扩展 **`project_grants_insert`**，允许「项目创建者本人 + `access_level = owner`」的引导行。  
- **登录**：去掉 **`AppLayout` 强制跳转 `/app/onboarding`**（新手引导仍可从头像菜单 **New user tour** 进入，避免引导/偏好边缘情况阻塞进主应用）。  
- **验证**：本地 `npm run typecheck`；远端需 **`supabase db push`** 或 SQL Editor 执行该迁移。

**关联**  
- `20260416140000_project_insert_triggers_bypass_rls.sql`、`AppLayout.tsx`。

---

### 2026-04-15（热修：Failed to load workspace — user_profiles.preferences 缺列）

**用户原意 / 摘录**  
- 提示 **Failed to load workspace.**

**Assistant（实现后）**  
- **根因**：前端 `bootSession` / `refreshUserPreferences` 查询 **`user_profiles.preferences`**，但历史迁移里 **`user_profiles` 表从未 ADD 该列**，PostgREST 报错后 `bootSession` 失败；`catch` 对非 `Error` 对象只显示泛化文案。  
- **库**：新增 **`20260416150000_user_profiles_preferences.sql`**（`preferences jsonb NOT NULL DEFAULT '{}'`）。  
- **端**：`AppLayout` 对缺列错误 **降级为只查 `default_workspace_id`** 并视 `preferences` 为 `{}`；错误展示统一 **`toErrorMessage`**。  
- **验证**：`npm run typecheck`；远端需执行该迁移以便 onboarding 等 **UPDATE preferences** 持久化。

**关联**  
- `20260416150000_user_profiles_preferences.sql`、`AppLayout.tsx`、`supabase-error.ts`。

---

### 2026-04-15（热修：项目创建仍报 projects RLS — create_workspace_project RPC）

**用户原意 / 摘录**  
- 仍出现 **new row violates row-level security policy for table "projects"**。

**Assistant（实现后）**  
- **措施**：新增 **`create_workspace_project(uuid, text, text)`**（`SECURITY DEFINER` + 校验 `is_workspace_participant` + **`SET LOCAL row_security = off`** 后 `INSERT projects`），与 **`create_personal_workspace`** 同思路，避免客户端直插 + 触发器链在部分环境下仍触 RLS 回滚。  
- **`createProjectWithBlueprint`**：优先 **`rpc('create_workspace_project', …)`**；若函数未部署（PGRST202 等）则回退为原 **`insert`**。  
- **远端**：执行迁移 **`20260416160000_create_workspace_project_rpc.sql`**（建议与 **`20260416140000_project_insert_triggers_bypass_rls.sql`** 一并应用）。  
- **验证**：`npm run typecheck`。

**关联**  
- `20260416160000_create_workspace_project_rpc.sql`、`project-workflow.ts`。

---

### 2026-04-16（继续复刻：设置侧结构与 KA/管理员交互）

**用户原意 / 摘录**  
- “UI和交互，复刻复刻复刻～”

**Assistant（实现后）**  
- **设置结构补齐**：新增独立页面 **Administrators** 与 **KA people**，对齐保留项「管理员」「KA 人员管理」的入口形态（从设置侧栏和头像菜单均可进入）。  
- **管理员交互**：`AdministratorsSettingsPage` 提供专门的 admin 授权/取消授权表格，不再完全混在 Members 页里。  
- **KA 人员交互**：`KaPeopleSettingsPage` 支持「部门-成员」绑定、列表展示、一键解绑（基于 `org_units` + `org_unit_members`）。  
- **路由与菜单**：`App.tsx` 挂接 `/app/settings/admins`、`/app/settings/ka-people`；`SettingsLayout` 与 `AppNavHeader` 的 Settings 子菜单同步新增入口。  
- **验证**：`npm run typecheck` 通过。

**关联**  
- `AdministratorsSettingsPage.tsx`、`KaPeopleSettingsPage.tsx`、`App.tsx`、`SettingsLayout.tsx`、`AppNavHeader.tsx`。

---

### 2026-04-16（继续复刻：设置区整体样式壳层对齐）

**用户原意 / 摘录**  
- 继续复刻，直到各页面样式与 desktop web shell 对应页面一致；助手需自回顾对比测试。

**Assistant（实现后）**  
- 新增 `aimlink-web-settings-port.scss`，将设置区统一为 `ant4-setting` 壳层：左侧固定导航、右侧内容区、菜单项高度与边框层级，优先对齐 desktop web 结构视觉。  
- `SettingsLayout` 从通用 `Layout + pl-6` 改为 `ant4-setting` / `ant4-setting-left` / `ant4-setting-main` / `ant4-setting-page-shell`。  
- 所有设置页根节点统一追加 `ant4-settings-page`（保留 `aimlink-web-page`），使标题、段落间距、页面宽度策略在设置区统一生效。  
- **自测**：`npm run typecheck` + `npm run build` 均通过；构建仅保留既有 sass legacy api deprecation 与 chunk size 警告（非本次新增）。  

**关联**  
- `aimlink-web-settings-port.scss`、`root.tsx`、`SettingsLayout.tsx`、`TeamSettingsPage.tsx`、`MembersSettingsPage.tsx`、`ProjectAccessSettingsPage.tsx`、`OrgStructureSettingsPage.tsx`、`TagsSettingsPage.tsx`、`FeaturePermissionsSettingsPage.tsx`、`RecycleBinSettingsPage.tsx`、`AdministratorsSettingsPage.tsx`、`KaPeopleSettingsPage.tsx`。

---

### 2026-04-16（继续：Todo / Task 批量与视图细对齐 desktop web shell）

**用户原意 / 摘录**  
- 「继续，行动呀！」（延续 batch3：Todo 批量与快捷行、Task 批量条/时间视图/看板）

**Assistant（实现前）**  
- 对照 **旧版 Aim.link 桌面 Web** `QuickTask` 占位（`locales.commonComponent.task.info35` en-US）、`BatchEdit` 批量文案（`TASK_BATCH_OPERABLE_TITLE`）、任务时间分区顺序（`DATE_BUCKET_ORDER`）；在 v2 可落地范围内补齐 **personal_inbox** 快捷插入与多选完成、任务中心样式与结构。

**Assistant（实现后）**  
- **Todo**（`TodoPage.tsx` + `aimlink-web-todo-port.scss`）：**More** 下拉（选中完成、全选当前列表、清除、全部完成确认）；行首 **Checkbox** + 顶部批量条；**快捷录入** 使用 legacy 英文占位，**Enter** 写入 `personal_inbox_items`（`manual`）；默认展开 **Overdue / Today**，其余分组默认收起；空列表文案 **Empty**；滚动区 **scrollbar-gutter** + 细滚动条。  
- **Task**（`TasksPage.tsx` + `aimlink-web-task-port.scss`）：批量条类名 **`ant4-task-bulk-bar`**，主文案 **Batch selected N task(s)**，蓝本不一致提示与 **Apply**；**Board** 改为横向固定 **272px** 列、卡片按钮 **12px/18px** 行高；**Time** 视图在有过滤结果时 **固定五段顺序**、每段显示 **(count)**，空段 **No tasks**，整表无数据 **No tasks for this filter.**  
- **验证**：`npm run build -w @aimlink/web` 通过。  

**关联**  
- `apps/web/src/pages/TodoPage.tsx`、`TasksPage.tsx`；`apps/web/src/styles/aimlink-web-todo-port.scss`、`aimlink-web-task-port.scss`；`docs/PRD.md` 变更记录。

---

### 2026-04-16（继续：不用确认，收尾 batch3 样式与文档）

**用户原意 / 摘录**  
- 「继续，不用问我，全部搞定你的 todo」（batch3 项目/消息/搜索/活动/地图/导航/全局样式与文档等待办）

**Assistant（实现前）**  
- 对照上一轮摘要：补齐 **Activity**、**Project map**、**顶栏/侧栏** 与 **项目卡片** 余量；**ProjectMap** 切换 workspace 时折叠状态复位；树节点与 Mind map 一致可打开任务抽屉；补 **运维/样式溯源** 短文；跑 **`typecheck` + `build`**。

**Assistant（实现后）**  
- **`ProjectMapPage`**：`workspaceId` 变化时重置展开状态；**受控 Collapse**；**Tree** `showLine` + `blockNode` + `onSelect` → **`openTask`**；**Open** 链接类名 **`ant4-map-project-open`**。  
- **`ActivityPage`**：**Select** `notFoundContent`；空态分 **workspace / project**；时间 **medium + short**（无秒）；**Open task** 类名 **`ant4-activity-open-task`**。  
- **样式**：`aimlink-web-dynamic-port.scss`（空选项、行内链接）；`aimlink-web-app-shell.scss`（品牌点击区、顶栏选中/悬停、**`ant4-header-search`** 焦点、侧栏 **scroll + fade**、分组间距、**badge** 胶囊）；`aimlink-web-project-port.scss`（卡片 hover 阴影减弱、**`ant4-project-card-settings`** 点击区）；`aimlink-web-shell-layout.scss`（地图 Open/树缩进、**&lt;1024px** 边距）；**`ProjectListPage`** 设置钮统一 class；**`AppNavHeader`** 搜索框 **`ant4-header-search`**；**`ProjectOperatorBlock`** 搜索行 **`ant4-operator-bar-item--search`** 间距（与同文件 SCSS）；**`TaskOperateBlock`**：`scopeDescription` 写入 header **`title`**，任务搜索行间距与 **`aria-label`**，消除 **TS6133**。  
- **文档**：`apps/web/src/components/app-chrome/README.md`、`docs/DEPLOYMENT-CHECKLIST.md`、`docs/ANTD-OVERRIDES.md`、`docs/VISUAL-REGRESSION-PLAN.md`。  
- **验证**：`npm run typecheck`、`npm run build` 通过；构建仍有 Sass legacy API 与 chunk 大于 500kB **既有** 警告。  
- **残留**：全站 **`message.error` / success** 可逐文件改为 **`ANTD-OVERRIDES.md`** 中的 toast 句式；无 CI 时 pipeline、**ESLint** 未接入（已加 **`apps/web/.prettierrc`** 约定）。

**关联**  
- `ProjectMapPage.tsx`、`ActivityPage.tsx`、`AppNavHeader.tsx`、`ProjectListPage.tsx`、`TaskOperateBlock.tsx`；`aimlink-web-app-shell.scss`、`aimlink-web-dynamic-port.scss`、`aimlink-web-project-port.scss`、`aimlink-web-shell-layout.scss`；`docs/PRD.md` 变更记录。

---

### 2026-04-16（逐页对照：项目详情任务区 vs 旧版 Aim.link 桌面 Web `project.details/taskAndFile`）

**用户原意 / 摘录**  
- 「继续继续，你需要一个页面一个页面对比着来。项目内任务列表等还差得远呢」

**Assistant（实现前）**  
- 对照 legacy **`pages/project.details/taskAndFile`**：**左侧 240px 清单**（All tasks + 各 list + **完成/总数** 计数）、**右侧** 顶条（搜索、新建、Filter/More 占位）+ **listing/table/board** 内容区；**列表行** 对齐 **`TaskListItem`** 约 **76px** 行高、底边 **G40**、表头与列（Task / Responsible / Confirmer / Due）。

**Assistant（实现后）**  
- 新增 **`aimlink-web-project-detail-task-shell.scss`**（**`ant4-project-details-task-*`**），**`root.tsx`** 引入。  
- **`ProjectDetailPage`**：**Task list / Table / Kanban** 三态使用 **分栏壳**（左清单 + 右工具条 + Tabs 内容）；**Mind map / Files** 全宽无左栏。侧栏 **All tasks** 与 **`project_lists`** 切换 **`listFilter`**；计数取蓝本 **最后一档 workflow state** 为「完成」。工具条 **本地搜索**（标题 `includes`）作用于 **list/table/kanban/mind** 数据源 **`filteredTasksForView`**。  
- **任务列表**：表头与行改为 **grid** 列对齐；**Responsible / Confirmer / Due** 独立列；**Due** 使用 **`formatDueCell`**（medium date）；子任务 **`marginLeft` 16px/级**；空列表文案 **No tasks in this list.**；**次级导航** 顺序：**Task list → Table → Kanban → Mind map → Files**，占位 **WBS/Gantt/Process** 置后。  
- **验证**：`npm run typecheck`、`npm run build` 通过。  
- **残留**：无 legacy **OperateBar** 全量（排序/分组/批量 **BatchEdit**、拖拽 **dnd**）；完成态判定依赖「末态 = Done」启发式；下一步可对照 **`components/work/list.view`** 做快捷行、多选、虚拟列表。

**关联**  
- `ProjectDetailPage.tsx`、`aimlink-web-project-detail-task-shell.scss`、`aimlink-web-project-port.scss`、`root.tsx`；`docs/PRD.md` 变更记录。

---

### 2026-04-16（项目详情任务区：快捷行 + 第二操作条 + Kanban 列）

**用户原意 / 摘录**  
- 「继续，为何总一直没搞定呢？你都能看代码上的结构和具体UI细节的」（延续：对照 desktop web shell 把项目内任务区做完整，避免半成品）

**Assistant（实现前）**  
- 上一轮已具备 `submitQuickTask` / 占位常量，但 **UI 未接线**；**Board** 仍用未导入的 **`Row`/`Col`** 会阻塞构建；需补齐：**列表顶快捷录入**、**工具条第二行**（Sort / No grouping / 当前视图 / Save view，占位 disabled + `title`）、**Kanban** 与任务中心一致的 **272px 横向滚动列** 与列内 **No tasks** 空态。

**Assistant（实现后）**  
- **`ProjectDetailPage`**：**List** 表头上方 **`Input`**（`PROJECT_TASK_QUICK_PLACEHOLDER`、`Enter` → `submitQuickTask`、提交中 **`Spin` suffix**）；**`taskToolbar`** 包 **`ant4-project-details-task-toolbar-wrap`**，新增 **`ant4-project-details-task-operate`** 左右分组；**Board** 改为 **`ant4-project-detail-kanban-track`** + 固定 **`272px`** 列，无 workflow 时整区文案、列内无任务 **No tasks**。  
- **样式**：**`aimlink-web-project-detail-task-shell.scss`**（wrap / operate）；**`aimlink-web-project-port.scss`**（**`ant4-project-tasklist-quick`**、kanban track/col/empty）。  
- **验证**：`npm run typecheck`、`npm run build -w @aimlink/web` 通过。  
- **残留**：排序/分组/保存视图仍为占位；无 legacy 级 **BatchEdit / dnd**；快捷任务未做「当前筛选 list」以外的父任务等高级选项。

**关联**  
- `apps/web/src/pages/ProjectDetailPage.tsx`；`apps/web/src/styles/aimlink-web-project-detail-task-shell.scss`、`aimlink-web-project-port.scss`；`docs/PRD.md` 变更记录。

---

### 2026-04-16（项目详情页与截图 / desktop web 主流程对齐）

**用户原意 / 摘录**  
- 「项目详情页是差距最大的」（附 legacy 风格截图：顶行 **List:** 下拉 + **New task** + **Search/Filter/More**；次级导航 **WBS → Gantt → Process → Table → Kanban → Task list → Overview → Files**；列表表头 **Task title / Executor / Reviewer / Deadline**）

**Assistant（实现前）**  
- 当前页为「先次级导航、任务区内再搜索」且导航顺序与截图不一致；**Overview** 未独立为 Tab；列表列名与截图英文不一致。

**Assistant（实现后）**  
- **`ProjectDetailPage`**：在标题区下方、**次级导航之上**增加 **`ant4-project-detail-control`**（**List:** + `Select` **All lists**、**New task**、`Popover`+**Search**（antd4 `visible`/`onVisibleChange`）、**Filter**/**More** 占位）；任务区内工具条仅保留第二行 **Sort / No grouping / …**（`--operate-only` 去顶部分割线）。  
- **次级导航顺序**与截图一致；新增 **Overview** Tab（Summary 卡片 + Project lead + Participants）；非 Overview 时仍在主内容下展示 lead/participants（与「任务 Tab + 下方卡片」一致）；Overview 时去掉底部重复。  
- **列表 / 表格**列标题改为 **Task title、Executor、Reviewer、Deadline**；新建任务表单标签 **Executor (assignee)** / **Reviewer (confirmer)**。  
- **样式**：`aimlink-web-project-port.scss`（control、overview tab）；`aimlink-web-project-detail-task-shell.scss`（operate-only）。  
- **验证**：`npm run typecheck`、`npm run build -w @aimlink/web` 通过。

**关联**  
- `apps/web/src/pages/ProjectDetailPage.tsx`；`aimlink-web-project-port.scss`、`aimlink-web-project-detail-task-shell.scss`；`docs/PRD.md` 变更记录。

---

### 2026-04-16（A 方案进度感受：是否必须逐页截图）

**用户原意 / 摘录**  
- 「现在 A 方案你做得太慢太不到位。是需要细致到一个页面一个页面具体截图要求么？」

**Assistant（实现后 / 结论）**  
- **不必**每页一张图，但 A 方案要有 **可验收参照**（全屏/局部截图、或 legacy 路径 + 3～10 条硬指标、或 v2 与期望差异圈图），否则只能「猜对齐」易显慢、不到位。  
- 建议 **按页锁定交付**：每页列出本轮必对齐项，做完自检再扩下一页；优先攻坚页（如项目详情 Task list）可一轮收敛。  
- **无代码变更**；本条目为流程约定说明。

---

### 2026-04-16（项目详情页：按模块拆分的上百条复刻清单）

**用户原意 / 摘录**  
- 「让你列上百个 todo 的时候要有条理，按每个页面具体复刻来拆；就项目详情页内 UI/交互排 todo，上百项；不要东一下西一下，每页半吊子。」

**Assistant（实现后）**  
- 新增 **`docs/PROJECT-DETAIL-PARITY-CHECKLIST.md`**：**152** 条可勾选 **`PD-xxx`** 项，按 **PD-0 参照验收 → PD-7 壳与导航 → PD-8 List 单列收齐 → PD-9～PD-13 各 Tab → PD-14～PD-20 数据/模态/a11y → PD-21～PD-25 回归与交接** 排序；要求 **每 PR 聚焦一节**、避免半吊子跨跳。  
- **无业务代码变更**。

---

### 2026-04-16（按清单自动推进：URL view、滚动、a11y、More 菜单）

**用户原意 / 摘录**  
- 「可不可以不用我说一声，你自己就按清单顺序改代码？gogogo」

**Assistant（实现前）**  
- 从 **PD-0～PD-7、PD-8 局部、Mind、PD-22～PD-25** 中选取可独立落地的项：**`?view=`** 与 Tab 同步、切换 Tab 滚动复位、次级导航横向滚动与 **role="tab"** / **aria-current**、WBS/Gantt/Process **disabled + title**、**Filter** 禁用 + **Tooltip**、**More** **Dropdown** 占位菜单、列表标题 **Tooltip** + **ellipsis**、Mind **Tree showLine**、**PD-002/003** 写入 **`PROJECT-DETAIL-PARITY-SCOPE.md`**、**README** 链到清单与 scope。

**Assistant（实现后）**  
- **`ProjectDetailPage`**：`useSearchParams`；**`detailTab`** 由 **`view`** 推导；**`setDetailTabSynced`** 更新 URL（默认 **Task list** 时 **删除** `view`）；**`taskRightContentRef` / `standaloneTabsRef`** 在 **`detailTab`/`projectId`** 变化时 **scrollTop=0**；顶行 **More** 为 **antd Dropdown+Menu**（条目 disabled）；**Filter** 外包 **Tooltip**；次级导航 **`--scroll`**、**`role="tablist"`**；**Mind** **`showLine`**。  
- **样式**：**`aimlink-web-project-port.scss`**（subnav 横向滚动条、control tooltip 包裹、**back-link focus-visible**、**summary** 在 **`.ant4-project-detail`** 内 **max-width/line-height**、task title **ellipsis**）。  
- **文档**：**`docs/PROJECT-DETAIL-PARITY-SCOPE.md`**；**`apps/web/README.md`** 链到清单与 scope；清单中已勾 **PD-002/003/020/022/025/035/036/042～045/086/121/245/246/260**。  
- **验证**：`npm run typecheck`、`npm run build -w @aimlink/web` 通过。

**关联**  
- `ProjectDetailPage.tsx`、`aimlink-web-project-port.scss`、`README.md`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROJECT-DETAIL-PARITY-CHECKLIST.md`。

---

### 2026-04-16（按清单继续：PD-1～PD-23 大批收口）

**用户原意 / 摘录**  
- 「按清单继续」

**Assistant（实现前）**  
- 在 **不新增用户逐步口令** 的前提下，按 **`PROJECT-DETAIL-PARITY-CHECKLIST.md`** 顺序补齐：访问失败分流、加载壳、页面宽度与标题字重、顶行响应式、表格标题 **Tooltip**、列表行 **More** 下拉占位、**Files Remove** 确认、**SCOPE** 中 **PD-001** 截图占位说明；并对照代码将 **PD-1～PD-20、PD-22～PD-23** 中已满足项在清单中勾为完成。

**Assistant（实现后）**  
- **`ProjectDetailPage`**：`notFoundKind`（**missing** vs **wrong_workspace**）+ 英文说明与 **`← Back to projects`**；加载态 **`ant4-project-detail--loading`** + **`Spin` tip** + **`aria-busy`**；**`taskRowMoreMenu`** + 列表行 **Dropdown**；**`confirmRemoveFile`**（**`Modal.confirm`**）；表格 **Task title** 列 **Tooltip** + **`ant4-project-detail-table-title-link`** 省略。  
- **`aimlink-web-project-port.scss`**：详情 **`max-width: 1440px`** 居中；**h1** **font-weight 600**；**Project settings** 描边按钮；**control** 间距与 **≤640px** 纵向堆叠；**`--loading` / `--denied`**；表格标题链接省略。  
- **`PROJECT-DETAIL-PARITY-SCOPE.md`**：**Golden screenshots** 目录约定（**PD-001**）。  
- **`PROJECT-DETAIL-PARITY-CHECKLIST.md`**：大量 **`[x]`** 更新；**Summary** 增加 **Open** 示例列表（含 **PD-038** 等仍开放项）。  
- **验证**：`npm run typecheck`、`npm run build -w @aimlink/web` 通过。

**关联**  
- `ProjectDetailPage.tsx`、`aimlink-web-project-port.scss`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROJECT-DETAIL-PARITY-CHECKLIST.md`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-16（按清单继续：a11y / 错误文案 / 弹层与文档）

**用户原意 / 摘录**  
- 「按清单继续」

**Assistant（实现前）**  
- 对照 **`PROJECT-DETAIL-PARITY-CHECKLIST.md`** 仍为 **`[ ]`** 的非 Future 项：优先 **PD-038、PD-171、PD-180～192、PD-200～202、PD-220～221、PD-230～231、PD-236**；在 **`ProjectDetailPage` / `TaskDrawerContext` / `TaskDetailDrawer` / SCSS / SCOPE** 落地，并更新清单勾选与 **PRD 变更记录**。

**Assistant（实现后）**  
- **`TaskDrawerContext`**：打开抽屉时记录 **`document.activeElement`**，**`openTask(null)`** 关闭后用 **`queueMicrotask` 恢复焦点**（**PD-171**）。  
- **`ProjectDetailPage`**：**`toErrorMessage`** 统一 Supabase **`message.error`** 句式（**PD-180**）；顶行 **`role="toolbar"`**；**Filter** 改为可聚焦的 **coming soon** 按钮（**PD-038** Tab 链含 Filter）；**Select / Popover / Dropdown** 使用 **`getPopupContainer` → `.ant4-project-detail`**（**PD-236**）；三个 **Modal** 显式 **`keyboard` + `maskClosable`**（**PD-192**）。  
- **`TaskDetailDrawer`**：错误 toast 走 **`toErrorMessage`**。  
- **样式**：**`aimlink-web-project-port.scss`** — 详情根 **`isolation`**、弹层 **z-index 150**、Tabs **`min-width:0`**、Kanban **`max-width:100%`**、子导航与列表/表格标题 **`:focus-visible`**、任务列表标题链 **主色 + hover 下划线**、状态 tag **`--color-T20`**（**PD-190 / 191 / 202 / 230 / 231**）；**`aimlink-web-project-detail-task-shell.scss`** — **≤1023px** 任务壳 **纵向堆叠**（**PD-201**）。  
- **`PROJECT-DETAIL-PARITY-SCOPE.md`**：新增 **PD-200 / PD-181 / PD-201～202 / PD-220～221** 说明段落。  
- **`PROJECT-DETAIL-PARITY-CHECKLIST.md`**：上述项标为 **`[x]`**，更新 **Summary Open** 列表。  
- **验证**：`npm run typecheck`、`npm run build -w @aimlink/web` 通过。

**关联**  
- `TaskDrawerContext.tsx`、`TaskDetailDrawer.tsx`、`ProjectDetailPage.tsx`、`aimlink-web-project-port.scss`、`aimlink-web-project-detail-task-shell.scss`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROJECT-DETAIL-PARITY-CHECKLIST.md`、`PRD.md`。

---

### 2026-04-16（按清单继续：PD-238/239 与 RLS 手测文档）

**用户原意 / 摘录**  
- 「按清单继续」

**Assistant（实现前）**  
- 清单剩余非 **Future** 项：**PD-238、PD-239、PD-250～252、PD-261**；以 **`ProjectDetailPage`** 交互修正 + **`docs`** 交付为主，不扩大功能范围（参与者移除仍无 UI）。

**Assistant（实现后）**  
- **PD-238**：**`quickTaskInputRef`**；从列表标题 / 表格标题 / Kanban / **Caret** / **Mind Tree** 打开任务前 **`blur`** 快捷录入；标题类 **`onClick`** 对 **`e.detail >= 2`** 忽略第二次点击，避免双击与快捷行焦点叠加的误触。  
- **PD-239**：常量 **`PROJECT_DETAIL_SELECT_LIST_HEIGHT = 240`**，顶行 **List**、**Project lead**、各 **Modal** 内 **Select** 均设 **`listHeight`**。  
- **PD-250～252、PD-261**：新增 **`docs/PROJECT-DETAIL-RLS-MANUAL-TEST.md`**（双账号矩阵；**PD-252** 注明参与者移除 **N/A**）；**`PROJECT-DETAIL-PARITY-SCOPE.md`** 补充 **PD-251** 签名 URL 说明、**PD-261** legacy↔v2 对照表并链到 RLS 文档；**`apps/web/README.md`** 链到 RLS 文档；清单勾选 **PD-238、239、250～252、261**，更新 **Summary**。  
- **验证**：`npm run typecheck`、`npm run build -w @aimlink/web` 通过。

**关联**  
- `ProjectDetailPage.tsx`、`PROJECT-DETAIL-RLS-MANUAL-TEST.md`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROJECT-DETAIL-PARITY-CHECKLIST.md`、`apps/web/README.md`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-16（按清单继续：`?task=` 深链与大列表性能）

**用户原意 / 摘录**  
- 「按你这个计划继续，一轮完成继续下一轮，一小时后再通知我」

**Assistant（实现前）**  
- 本轮先实现清单剩余项中的 **PD-172**（`?task=` 深链同步）与 **PD-183**（大列表可用性改进）；在 `ProjectDetailPage` 增加 URL↔Drawer 双向同步，并把任务树平铺算法从重复扫描改为单次建图 + DFS；同步更新 checklist/scope/PRD 记录。

**Assistant（实现后）**  
- **PD-172**：`ProjectDetailPage` 读取 `?task=`，页面可用时自动打开抽屉；抽屉关闭会清理 `task` 参数；页面内打开任务时同步写入 `task`。  
- **PD-183**：`listViewRows` 由 `filter` 多次扫描改为 `childrenMap` 单次聚合后 DFS，降低大任务量时的构建成本。  
- **文档**：`PROJECT-DETAIL-PARITY-SCOPE.md` 增加 `?task=` 约定与大列表策略；`PROJECT-DETAIL-PARITY-CHECKLIST.md` 勾选 **PD-172/PD-183** 并收紧 Open 示例。  
- **验证**：`npm run typecheck`、`npm run build -w @aimlink/web` 通过。

**关联**  
- `ProjectDetailPage.tsx`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROJECT-DETAIL-PARITY-CHECKLIST.md`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-16（按清单继续：Future 项标记为 N/A v2）

**用户原意 / 摘录**  
- 「按你这个计划继续，一轮完成继续下一轮」

**Assistant（实现前）**  
- 在已完成可实现项后，继续做一轮清单治理：将当前阶段明确不做的 Future 行统一标注为 **N/A v2 current phase**，并与 `PROJECT-DETAIL-PARITY-SCOPE.md` 的 out-of-scope 规则对齐，避免误判为“遗漏实现”。

**Assistant（实现后）**  
- `PROJECT-DETAIL-PARITY-CHECKLIST.md`：将 **PD-056/057/058、094/095/096、107、117、124、136、146、163** 的描述统一改为 **`(Future, N/A v2 current phase)`**。  
- `PROJECT-DETAIL-PARITY-CHECKLIST.md`：Summary Open 示例改为 **N/A v2 current phase rows**。  
- `PROJECT-DETAIL-PARITY-SCOPE.md`：补充说明“带该标记的行不阻塞本阶段发布”。  

**关联**  
- `PROJECT-DETAIL-PARITY-CHECKLIST.md`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-16（按清单继续：PD-001 资产目录落地）

**用户原意 / 摘录**  
- 「在继续么？才几分钟你又停了～」

**Assistant（实现前）**  
- 继续按节奏推进，不停在说明层；本轮先把 **PD-001** 从“口头约定”变成可执行资产：创建截图目录、命名约束、拍摄规范与记录模板，并回链到 scope。

**Assistant（实现后）**  
- 新增 `docs/assets/project-detail/README.md`：基线文件名、1280×800 采集规则、更新约束。  
- 新增 `docs/assets/project-detail/capture-notes.md`：每次刷新基线的结构化记录模板。  
- 更新 `PROJECT-DETAIL-PARITY-SCOPE.md`：将 PD-001 段落改为“目录已跟踪”，并链接 runbook 与 notes。  

**关联**  
- `docs/assets/project-detail/README.md`、`docs/assets/project-detail/capture-notes.md`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-16（gogogo：PD-001 占位截图入库）

**用户原意 / 摘录**  
- 「gogogo」

**Assistant（实现前）**  
- 按上一轮承诺：在 **`docs/assets/project-detail/`** 落地 **6 个规范文件名**的 **1280×800** 占位 PNG，便于 PR/评审直接替换为真实基线，不阻塞流程。

**Assistant（实现后）**  
- 使用 **Pillow** 生成 **`task-list.png` / `table.png` / `kanban.png` / `mind.png` / `files.png` / `overview.png`**（英文标签 + 替换说明）。  
- 更新 **`docs/assets/project-detail/README.md`**、**`capture-notes.md`** 首条占位记录；**`PROJECT-DETAIL-PARITY-SCOPE.md`** 标明当前为占位图、可替换。  
- **验证**：占位文件已写入目录（二进制）；文档可读。

**关联**  
- `docs/assets/project-detail/*.png`、`docs/assets/project-detail/README.md`、`docs/assets/project-detail/capture-notes.md`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-16（gogogo：真实截图替换清单）

**用户原意 / 摘录**  
- 「gogogo」

**Assistant（实现前）**  
- 继续把 PD-001 的交付从“有占位图”推进到“可稳定替换”：补一份逐 tab、逐参数的替换操作清单，减少团队执行偏差。

**Assistant（实现后）**  
- 新增 `docs/assets/project-detail/replacement-checklist.md`：包含浏览器参数、数据前置、6 张图逐项采集步骤、notes 更新与提交前复核。  
- `docs/assets/project-detail/README.md` 增加到该清单的链接。  
- `PROJECT-DETAIL-PARITY-SCOPE.md` 的 PD-001 runbook 增加该清单引用。  

**关联**  
- `docs/assets/project-detail/replacement-checklist.md`、`docs/assets/project-detail/README.md`、`PROJECT-DETAIL-PARITY-SCOPE.md`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-17（/signin 密码框双边框）

**用户原意 / 摘录**  
- 优化 **`https://appv2.aim.link/signin`** 页面中的密码输入框，现在显示**套了两层框**。

**Assistant（实现前）**  
- 定位为 **`apps/web`** **`/signin`**：**`login-form-native.scss`** 对 **`input[type='password']`** 画了边框，而 **`Input.Password`** 外层 **`.ant-input-affix-wrapper`** 已有 Ant Design 边框，叠加成双框；拟在相同样式域内对 **affix 内层 input** 去边框并去掉多余 **`margin-bottom`**，焦点环交给外层（Ant 默认 **`ant-input-affix-wrapper-focused`**）。

**Assistant（实现后）**  
- 在 **`apps/web/src/styles/login-form-native.scss`** 增加 **`.ant-input-affix-wrapper .ant-input`** 的 **`border`/`box-shadow`/`margin-bottom`** 重置及 **`focus`** 时不再叠内层描边。  
- **验证建议**：本地打开 **`/signin`**，查看 Password 与注册页两处 **`Input.Password`** 仅单层外框；**`npm run build`**（`apps/web`）通过。

**关联**  
- `apps/web/src/styles/login-form-native.scss`、`PROMPTS-LOG.md`、`PRD.md`。

---

### 2026-04-17（Log in → Sign in 文案）

**用户原意 / 摘录**  
- 文案 **log in** 改为 **Sign in**。

**Assistant（实现前）**  
- 在 **`apps/web`** 登录面板组件（**`AuthLoginPanel`**）中检索 **Log in / Log In / log in** 等用户可见字符串，与 **`/signin`** 路由、**`index.html`** 标题对齐为 **Sign in**；同步 **REQ-AUTH-001** 描述中的旧措辞。

**Assistant（实现后）**  
- **`AuthLoginPanel.tsx`**：主标题 **Sign in**；**Forgot / register-done / forgot-sent** 的 **Back to** 链接、注册页底栏 **Sign in**、确认邮件段落中的 **sign in** 已替换。（主标题字重与分词样式见同日期 **Sign in 标题** 条。）  
- **`SignInPage.tsx`** 文件头注释、`docs/PRD.md` 中 **`Log In`** 字样已改为 **Sign in**。  
- **验证**：`grep` 无残留 **Back to log in** / **Log in**（按钮）；`npm run build`（`apps/web`）。

**关联**  
- `apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/pages/SignInPage.tsx`、`docs/PRD.md`、`PROMPTS-LOG.md`。

---

### 2026-04-17（Sign in 标题：取消分词样式、统一加粗）

**用户原意 / 摘录**  
- **sign in** 两个单词不需用两种文字样式，统一一样的**加粗**文字即可。

**Assistant（实现前）**  
- 登录主标题原为 **`Sign` + `header-title-span` 包裹的 `in`**（SCSS 中 **`in`** 为 **`font-weight: normal`** 并带左间距），与需求不符；拟改为整句 **`Sign in`**，**`aimlink-login-panel-header-title`** 统一 **`font-weight: 700`**，删除已无用的 **`-header-title-span`** 规则。

**Assistant（实现后）**  
- **`AuthLoginPanel.tsx`**：主标题改为纯文案 **`Sign in`**。  
- **`login-panel.scss`**：**`&-header-title`** 改为 **`font-weight: 700`**，移除 **`&-title-span`**。  
- **验证**：`npm run build`（`apps/web`）。

**关联**  
- `apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/styles/login-panel.scss`、`PROMPTS-LOG.md`。

---

### 2026-04-17（登录面板与样式文件命名规范：AuthLoginPanel + login-panel）

**用户原意 / 摘录**  
- 文件名 **`OverseasLoginPanel`** 规范一下，不需要 **overseas** 这样的原项目标记；查看其他地方是否还有 **overseas**，也都规范地去掉。

**Assistant（实现前）**  
- 检索 **`aim.link-v2`** 下 **`Overseas` / `overseas`** 的工程与文档引用；将 **`OverseasLoginPanel`** 更名为业务向 **`AuthLoginPanel`**；**`login-overseas-panel.scss`** → **`login-panel.scss`**；**`overseas-form-native.scss`** → **`login-form-native.scss`**；更新 **`SignInPage`** 与 **README / PRD / COMPONENT-LIBRARY** 措辞，**不**改写历史提示词条目标题中的用户原话「overseas 分支」。

**Assistant（实现后）**  
- **文件重命名**：**`OverseasLoginPanel.tsx`** → **`AuthLoginPanel.tsx`**；**`login-overseas-panel.scss`** → **`login-panel.scss`**；**`overseas-form-native.scss`** → **`login-form-native.scss`**。  
- **导出**：**`AuthLoginPanel`**、**`AuthLoginPanelProps`**。  
- **文档**：**`docs/PRD.md`** REQ-AUTH-001 与变更记录、**`docs/COMPONENT-LIBRARY.md`**、**`docs/PROMPTS-LOG.md`** 同轮相关条目路径与说明已对齐；**`apps/web/README.md`**、**`login-new-shell.scss`** 注释去掉 **overseas** 产品向说法。  
- **验证**：**`grep`** **`apps/web/src`** 无 **`overseas`/`Overseas`/`login-overseas`/`overseas-form`**；**`npm run build`**（**`apps/web`**）。

**关联**  
- `apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/pages/SignInPage.tsx`、`apps/web/src/styles/login-panel.scss`、`apps/web/src/styles/login-form-native.scss`、`apps/web/src/styles/login-new-shell.scss`、`apps/web/README.md`、`docs/PRD.md`、`docs/COMPONENT-LIBRARY.md`、`PROMPTS-LOG.md`。

---

### 2026-04-17（去除旧项目历史前缀字面命名）

**用户原意 / 摘录**  
- 原文要点：旧版工程里与旧品牌绑定的 **legacy 登录区历史类名/资源前缀**，在 **aim.link-v2** 的代码与文档正文中应去除（与此前去掉 **overseas** 等区域标记的命名规范一致）。

**Assistant（实现前）**  
- 全库检索该历史前缀的**常见拼写变体**；清理 **`docs`**、**`.cursor/rules`** 中的复述；删除 **`apps/web`** 内无引用的死 SCSS 选择器；**`PROMPTS-LOG`** 史料条中**实现摘要**改为中性「legacy BEM / 资源名」表述，避免在工程正文保留历史前缀字面。

**Assistant（实现后）**  
- **`grep`**：**`aim.link-v2`** 下对相关 legacy 历史前缀的检索已无匹配项。  
- **`docs/PROMPTS-LOG.md`**：修正 **`login.new`** 关联行去历史类名字面；**2026-04-08** 命名迁移条目标题与「实现前/后」去字面；**用户摘录**行改为不含旧品牌名的技术表述。  
- **`docs/PRD.md`**：变更记录 **2026-04-08** 第三列链至上述 **`PROMPTS-LOG`** 小节标题；新增本日变更行。  
- **验证**：**`npm run build`**、**`npm run typecheck`**（**`apps/web`**）。

**关联**  
- `apps/web/src/styles/aimlink-web-task-port.scss`、`.cursor/rules/naming-conventions.mdc`、`docs/PRD.md`、`docs/PROMPTS-LOG.md`。

---

### 2026-04-17（PRD 与 PROMPTS 交叉引用收口）

**用户原意 / 摘录**  
- 前一提示中**未完成的 `PRD.md` 及其他待办**继续做完。

**Assistant（实现前）**  
- 对照 **`docs/PROMPTS-LOG.md`** 中 **2026-04-17** 各条 **`###` 标题**，核对 **`docs/PRD.md`**「变更记录」第三列是否**逐字一致**；**REQ-AUTH-001**、**REQ-ENG-001** 的「**来源**」是否已链到当轮相关小节；检索非归档文档是否仍引用已重命名的登录组件。

**Assistant（实现后）**  
- **`docs/PRD.md`**：**变更记录** 2026-04-17 中 **Log in → Sign in**、**Sign in 标题**、**AuthLoginPanel 重命名** 三行的 **`PROMPTS-LOG`** 链已改为与 **`###` 标题**一致；**REQ-PM-001**、**REQ-ENG-001**、**REQ-AUTH-001**「**来源**」补全 **2026-04-17** 小节列表（含本条）；新增变更记录一行概括收口范围。  
- **`docs/VISUAL-REGRESSION-PLAN.md`**：登录对照项由旧组件名改为 **`AuthLoginPanel`**。  
- **验证**：人工对照 **`PROMPTS-LOG`** 与 **`PRD`** 标题字符串；**`grep`** **`docs/*.md`**（除 **`PROMPTS-LOG`** 史料正文）无 **`OverseasLoginPanel`**。

**关联**  
- `docs/PRD.md`、`docs/PROMPTS-LOG.md`、`docs/VISUAL-REGRESSION-PLAN.md`。

---

### 2026-04-17（复查登录面板重命名与工程正文清理）

**用户原意 / 摘录**  
- 此前要求：将 **`OverseasLoginPanel`** 等文件名里的原项目区域标记规范化；并检查仓库其他位置是否仍有同类 legacy 命名，一律去掉。追问：**这条是否已做完？**

**Assistant（实现前）**  
- 在 **`aim.link-v2`** 下 **`grep`** **`apps/web`** 与 **`docs`**（排除 **`PROMPTS-LOG.md`** 以区分「工程正文」与「提示词史料」）；核对 **`AuthLoginPanel.tsx`** 与 **`login-*.scss`** 是否仍为当前唯一登录实现路径。

**Assistant（实现后 / 本轮结论）**  
- **结论**：针对**代码与工程文档**（**`apps/web`**、**`docs/PRD.md`**、**`docs/COMPONENT-LIBRARY.md`**、**`docs/VISUAL-REGRESSION-PLAN.md`** 等，**不含** **`PROMPTS-LOG.md`**），该条需求**已落实**：无 **`OverseasLoginPanel`** / **`login-overseas-*`** / **`overseas-form-*`** 等残留；登录 UI 为 **`AuthLoginPanel`** + **`login-panel.scss`** + **`login-form-native.scss`**。  
- **`docs/PROMPTS-LOG.md`**：**2026-04-08** 等历史条目仍含当时用户原话与「实现后」快照中的旧组件路径字符串，属**归档史料**；与「工程正文零 legacy 区域标记」并存。若后续要求**全仓库字符串**也不可检索到旧名，需另开一轮**改写史料正文**（与「忠实摘录」策略权衡）。  
- **关联**：**`docs/PRD.md`** 变更记录已追加**复查**行。

**关联**  
- `apps/web/src/pages/AuthLoginPanel.tsx`、`docs/PRD.md`、`docs/PROMPTS-LOG.md`。

---

### 2026-04-17（本地启动 Web 开发服务器）

**用户原意 / 摘录**  
- 把 **aim.link-v2** 项目的**模拟服务器**跑起来。

**Assistant（实现后 / 本轮结论）**  
- 在仓库根执行 **`npm run dev`**（等价 **`npm run dev -w @aimlink/web`**），由 **Vite** 启动 **`apps/web`**；默认 **http://localhost:5173/**。  
- **说明**：终端里若误用 **`npx run dev`** 会失败，应使用 **`npm run dev`**。需局域网访问时可给 Vite 配 **`server.host`** 或使用 **`vite --host`**。

**关联**  
- `package.json`、`apps/web/package.json`、`apps/web/vite.config.ts`。

---

### 2026-04-17（/signin 密码标签与输入框同行对齐）

**用户原意 / 摘录**  
- **`/signin`** 页面密码输入框与 **tag**（侧向 **Password** 文案）需**垂直对齐一行**。

**Assistant（实现前）**  
- 登录态 **Password** 使用 **`aimlink-login-panel-user-label`** + 内联 **`left`/`top`**，与 **`Input.Password`** 的 **`ant-input-affix-wrapper`** 高度不一致，易产生错位；拟改为 **`aimlink-login-panel-user-field`** 行容器（**`flex` + `align-items: center`**），**Email** 同步同一模式以保持左缘与间距一致。

**Assistant（实现后）**  
- **`AuthLoginPanel.tsx`**：**Email**、**Password** 各包一层 **`…-user-field`**；去掉 **Password** 标签内联定位。  
- **`login-panel.scss`**：新增 **`&-user-field`**，**`&-user-label`** 改为固定右对齐列宽（**72px**），不再 **`position: absolute`**。  
- **`login-form-native.scss`**：**`.ant-input-affix-wrapper`** 增加 **`display: flex` / `align-items: center` / `min-height: 42px`**，使输入区与可见性后缀图标垂直居中。  
- **验证**：**`npm run typecheck`**、**`npm run build`**（**`apps/web`**）；本地 **`/signin`** 目视 **Email/Password** 行。

**关联**  
- `apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/styles/login-panel.scss`、`apps/web/src/styles/login-form-native.scss`、`docs/PRD.md`。

---

### 2026-04-17（登录后顶栏不因路由切换重绘）

**用户原意 / 摘录**  
- 登录后各页面**顶行是全局的**，切换页面时**不应连顶行一起刷新**。

**Assistant（实现前）**  
- **`AppLayout`** 虽将 **`AppNavHeader`** 置于 **`Outlet`** 之外，但路由变化导致父组件重渲染时：传给顶栏的**内联回调**每次都是新引用、**`WorkspaceProvider` value** 每次都是新对象，顶栏与整树仍会**不必要重绘**；**`window.scrollTo(0,0)`** 也可能带来整页滚动层面的「整壳一起动」观感。拟 **`memo(AppNavHeader)`**、**`useCallback` 稳定回调**、**`useMemo` 合并 workspace context**、滚动复位仅限 **`#main-content`**。

**Assistant（实现后）**  
- **`AppNavHeader.tsx`**：**`React.memo`** 包裹导出组件。  
- **`AppLayout.tsx`**：**`signOut`**、**`refreshWorkspaceFlags` / `refreshUserPreferences`** 的 context 包装、**`onHeaderAlertsOpened`**、**`onHeaderRefreshRecentAlerts`** 均 **`useCallback`**；**`workspaceContextValue`** **`useMemo`**；**`useLayoutEffect`** 仅对 **`main-content`** **`scrollTop = 0`**。  
- **验证**：**`npm run typecheck`**、**`npm run build`**；在 **`/app`** 各子路由间切换，顶栏搜索框等本地状态不因路由切换而丢失（在 workspace 数据未变的前提下）。

**关联**  
- `apps/web/src/components/AppLayout.tsx`、`apps/web/src/components/app-chrome/AppNavHeader.tsx`、`docs/PRD.md`。

---

### 2026-04-17（顶栏左上角：原版 logo 图，无 aim.link 纯文字）

**用户原意 / 摘录**  
- 左上角 **logo** 采用**原版一样的图片**，不必文字 **aim.link**。

**Assistant（实现后）**  
- **`AppNavHeader`**：引入 **`@/assets/home/logo.svg`**（与 legacy 同源矢量），**`<Link>`** 内改为 **`<img className="ant4-header-left-brand-logo">`**，**`aria-label`** 仍标在链接上；**`img alt=""`**（装饰性，由链接承担名称）。  
- **`aimlink-web-app-shell.scss`**：新增 **`.ant4-header-left-brand-logo`**（高度 **26px**、**`max-width`**、**`object-fit: contain`**）及 **hover** 轻微透明度。  
- **验证**：**`npm run typecheck`**。

**关联**  
- `apps/web/src/components/app-chrome/AppNavHeader.tsx`、`apps/web/src/styles/aimlink-web-app-shell.scss`、`apps/web/src/assets/home/logo.svg`。

---

### 2026-04-17（Web 页面文字整体放大一档）

**用户原意 / 摘录**  
- 页面文字**整体偏小了一号**，应该**放大**。

**Assistant（实现前）**  
- 以 **`aimlink-web-theme-scope.scss`** 下 **`.ant4-pc`** 的 **`--font-size-*` / `--line-height-*`** 为主杠杆整体 **+1px**；**`.ant4-pc.aimlink-web-app-chrome`** 设 **`font-size: var(--font-size-sm)`** 作为应用正文基线；将 **`aimlink-web-app-shell`**、**`desktop web shell-app`**、各 **`saas-desktop web-*-port`** 及登录壳 **`aimlink-auth-shell`** 上仍写死的 **12/13/14px** 等改为 **token / `calc` 相对 xs**，避免只大 Ant 默认、局部仍贴 legacy 小字。

**Assistant（实现后）**  
- **`aimlink-web-theme-scope.scss`**：**xs～xxl** 与配套 **line-height** 各 **+1px**；文件头注释标明 v2 相对 legacy 的字号策略。  
- **`login-new-shell.scss`**：在 **`.aimlink-auth-shell`** 声明与主壳一致的 **font-size CSS 变量**（登录页无 **`.ant4-pc`**）。  
- **`aimlink-web-app-shell.scss`**：**chrome** 基线字号、顶栏搜索高度随 **xs** 微调、侧栏/操作条等硬编码改为 **token**。  
- **`aimlink-web-shell-layout.scss`**、**`aimlink-web-project-port` / `task-port` / `project-detail-task-shell` / `dynamic-port` / `news-port` / `todo-port`**、**`login-panel` / `login-form-native`**、**`aimlink-web-global-polish`**（**`.ant-tag`**）：统一走 **token** 或 **`calc(var(--font-size-xs) ± n)`**。  
- **验证**：**`npm run typecheck`**、**`npm run build`**（**`aim.link-v2`** 根目录）。

**关联**  
- `apps/web/src/styles/aimlink-web-theme-scope.scss`、`login-new-shell.scss`、`aimlink-web-app-shell.scss`、`aimlink-web-shell-layout.scss`、`saas-desktop web-*-port.scss`、`login-panel.scss`、`login-form-native.scss`、`aimlink-web-global-polish.scss`、`docs/PRD.md`。

---

### 2026-04-17（/signin 顶栏：aim.link 字标，不用蚂蚁分工窄字标）

**用户原意 / 摘录**  
- 是 **aim.link** 的 **logo**，不是**蚂蚁分工**。

**Assistant（实现前）**  
- **`/signin`** 顶栏此前使用 **`brand-mark.svg`**，与 legacy **`saas-weblogin`** 的 **`antLoge.svg`** 为同一矢量（灰顶窄条 + 中文产品字形）。产品对外品牌应为 **aim.link** 橙色字标，与已接入的 **`AppNavHeader`**（**`logo.svg`**）一致；删除 **`brand-mark.svg`**，在 **`AuthLoginPanel`** 灰顶容器（BEM 仍 **`…-brand-mark`**）内嵌 **`logo.svg`**，并补 **`…-brand-logo`** 尺寸样式。

**Assistant（实现后）**  
- **`AuthLoginPanel.tsx`**：改为 **`import signinTopLogoUrl from '@/assets/home/logo.svg'`**，**`<img className="…-brand-logo">`**。  
- **`login-panel.scss`**：**`&-brand-logo`**（**`height: 34px`**、**`max-width`**、**`object-fit: contain`**）。  
- **删除** **`apps/web/src/assets/home/brand-mark.svg`**；**`README.md`** 资源举例更新。  
- **`docs/PRD.md`**（**REQ-AUTH-001**）、**变更记录**；**`.cursor/rules/naming-conventions.mdc`** 示例用语微调。  
- **验证**：**`npm run typecheck`**。

**关联**  
- `apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/styles/login-panel.scss`、`apps/web/README.md`、`docs/PRD.md`、`.cursor/rules/naming-conventions.mdc`。

---

### 2026-04-17（Logo：对齐 overseas 分支资源路径）

**用户原意 / 摘录**  
- **logo** 图片仍不对，应该用原项目 **overseas** 分支的资源。

**Assistant（实现前）**  
- 本机 **`/Users/macbook/aim.link`** 下的 **`saas-weblogin`** / **`旧版 Aim.link 桌面 Web`** 为 legacy 目录树（**无 `.git`**，无法在此环境 **`git checkout origin/master-oversea`**）；按 PRD 已约定的 **overseas** 对标路径，从该树 **逐字节 `cp`**：**`login.new`** 灰顶 **`antLoge.svg`**、PC 顶栏 **`logo.header.svg`**（与 **`header.left.jsx`** **`LOGO`** 一致），替换此前误用的 **`home/logo.svg`** 单一橙色字标。

**Assistant（实现后）**  
- 新增 **`apps/web/src/assets/web-shell/logo-header.svg`** ← **`旧版 Aim.link 桌面 Web/src/assets/img/logo.header.svg`**；**`AppNavHeader`** 改引用之；**`aimlink-web-app-shell.scss`** 顶栏图高度与 **`index.scss`**（**`24px`**）对齐。  
- 新增 **`apps/web/src/assets/home/login-new-top-mark.svg`** ← **`saas-weblogin/src/assets/home/antLoge.svg`**；**`AuthLoginPanel`** 灰顶引用之；**`login-panel.scss`** 注释与 **`&-brand-logo`** 尺寸微调。  
- **删除**不再引用的 **`apps/web/src/assets/home/logo.svg`**；**`README.md`**、**`docs/PRD.md`**（**REQ-AUTH-001** / **REQ-WEB-UI-001** / 变更记录）、**`naming-conventions.mdc`** 同步。  
- **验证**：**`npm run typecheck`**。若远程 **`origin/master-oversea`** 与本地树不一致，需在本地 **pull** 后重新 **`cp`** 上述两源文件并提交。

**关联**  
- `apps/web/src/assets/web-shell/logo-header.svg`、`apps/web/src/assets/home/login-new-top-mark.svg`、`AppNavHeader.tsx`、`AuthLoginPanel.tsx`、`aimlink-web-app-shell.scss`、`login-panel.scss`、`README.md`、`docs/PRD.md`、`.cursor/rules/naming-conventions.mdc`。

---

### 2026-04-17（字号与切图比例：对齐原项目 UI 尺寸）

**用户原意 / 摘录**  
- 只是放大字号可能是不对的，是整体切图的比例不对，需要根据原项目的 **UI** 尺寸。

**Assistant（实现前）**  
- 对照 **`旧版 Aim.link 桌面 Web`** **`src/assets/styles/theme.scss`** 与 **`saas-weblogin`** **`login.new/components/login/index.scss`**：**v2** 曾将 **`--font-size-*` / `--line-height-*`** 整体 **+1px**，且 **`/signin`** 灰顶 **`img`** 写死 **36px** 高、注册右侧 **`inline`** 渐变背景，均会偏离 legacy 下「字阶 + 固定布局/插图尺寸」的视觉比例。

**Assistant（实现后）**  
- **`aimlink-web-theme-scope.scss`**、**`login-new-shell.scss`**：字阶与行高恢复为 **legacy** **`theme.scss`** 同款 **12～24px** 档。  
- **`login-panel.scss`**：**`&-brand-logo`** 改为 **`max-height: 100%`**（灰条高度仍由 **`AuthLoginPanel`** **`brandMarkStyle`** 与 legacy **`antLogeStyle`** 一致：**50/65px**）；**`&-header-title`**、**`&-codeInput`**、**`&-user-form-forget-success-title`** 等关键处改回与 **`login.new`** 相同的 **40px / 26px** 等固定值。  
- **`AuthLoginPanel.tsx`**：**`rightStyle`** 去掉 **`linear-gradient`**，右侧橙色底仅由 SCSS **`&-right`**（**`#FF903E`**）提供，与 legacy 一致。  
- **`docs/PRD.md`**：**REQ-WEB-UI-001** 验收与变更记录同步。  
- **验证**：**`npm run typecheck`**、**`npm run build`**。

**关联**  
- `apps/web/src/styles/aimlink-web-theme-scope.scss`、`apps/web/src/styles/login-new-shell.scss`、`apps/web/src/styles/login-panel.scss`、`apps/web/src/pages/AuthLoginPanel.tsx`、`docs/PRD.md`。

---

### 2026-04-17（顶栏 logo 区溢出与竖线重叠）

**用户原意 / 摘录**  
- **logo** 资源现在对了，但是区域溢出了，其右侧的分割线重叠在 **logo** 上。

**Assistant（实现前）**  
- **`logo-header.svg`** 宽边比大，**24px** 高时自然宽度约 **109px**；**`AppNavHeader`** 将图包在 **`Link.ant4-header-left-brand`** 内（**`margin-left` + 水平 `padding`**），而 **`.ant4-header-left`** 固定 **130px** 小于 **padding + 图** 总宽，内容溢出到 **`::after`** **1px** 竖线处。

**Assistant（实现后）**  
- **`aimlink-web-app-shell.scss`**：**`.ant4-header-left`** 改为 **`width: 152px`**、**`box-sizing: border-box`**、**`padding-right: var(--padding-sm)`**；**`::after`** 设 **`z-index: 0`**。**`.ant4-header-left-brand`**：**`margin-left: 0`**、**`padding: 4px 4px`**、去负 **`margin-right`**、**`max-width: 100%`** / **`min-width: 0`**、**`z-index: 1`**。**`.ant4-header-left-brand-logo`**：**`max-width: 100%`**（替代过窄的 **132px** 上限）。**`docs/PRD.md`** 验收与变更记录一句跟进。  
- **验证**：**`npm run typecheck`**。

**关联**  
- `apps/web/src/styles/aimlink-web-app-shell.scss`、`docs/PRD.md`。

---

### 2026-04-17（1920×1080 下 125% 缩放观感：`--aimlink-ui-scale`）

**用户原意 / 摘录**  
- 字号和切图比例的问题继续优化。目前页面元素在 **1920×1080** 的屏幕上网页比例为 **125%** 是相对好的。

**Assistant（实现前）**  
- 在 **100%** 浏览器缩放下复现 **125%** 的观感，不宜要求用户手调缩放；采用 **单因子 `—aimlink-ui-scale`**（大桌面 **1.25**，否则 **1**），对 **legacy 基准 px** 做 **`calc(基准 * var(--aimlink-ui-scale))`**，与既有 **`旧版 Aim.link 桌面 Web`** 字阶对齐策略兼容。

**Assistant（实现后）**  
- **`aimlink-web-theme-scope.scss`**：**`.ant4-pc`** 上 **`@media (min-width: 1920px) and (min-height: 700px)`** 设 **`--aimlink-ui-scale: 1.25`**；**`--font-size-*` / `--line-height-*` / `--padding-*` / `--margin-*` / `--gap-*` / `--border-radius-*`** 均 **`calc(legacy * var(--aimlink-ui-scale))`**。  
- **`login-new-shell.scss`**：**`aimlink-auth-shell`** 同步 **`--aimlink-ui-scale`** 与字阶变量（**`/signin`** 不在 **`.ant4-pc`** 内）。  
- **`aimlink-web-app-shell.scss`**：顶栏 **`min-height` / `padding`**、**`ant4-header-left`** 宽度、**`brand-logo`** 高、**`nav-menu`** 行高随 scale。  
- **`login-panel.scss`**：**`brand-mark`** **`min-width`**、**`right img`** 高、**`codeInput`** 与 **`header-title`** 等 **`calc`**。  
- **`AuthLoginPanel.tsx`**：灰条高、主标题/次标题字号、表单主列宽、**`LoadingOutlined`** 等内联尺寸用 **`calc(...* var(--aimlink-ui-scale, 1))`**。  
- **`docs/PRD.md`**：**REQ-WEB-UI-001** 验收与变更记录。  
- **验证**：**`npm run typecheck`**、**`npm run build`**。

**关联**  
- `apps/web/src/styles/aimlink-web-theme-scope.scss`、`apps/web/src/styles/login-new-shell.scss`、`apps/web/src/styles/aimlink-web-app-shell.scss`、`apps/web/src/styles/login-panel.scss`、`apps/web/src/pages/AuthLoginPanel.tsx`、`docs/PRD.md`。

---

### 2026-04-17（顶栏切换模块仍重绘）

**用户原意 / 摘录**  
- 顶栏切换模块（Todo / Task / Project 等）时，**顶栏本身仍然会刷新重绘**。

**Assistant（实现前）**  
- **`BrowserRouter`** 下 **`react-router`** 的 **`useNavigate()`** 实现依赖 **`pathname`**，返回的 **`navigate` 函数引用**随路由变化而变，导致 **`AppLayout`** 里依赖 **`navigate`** 的 **`useCallback`（如 `signOut`、`switchWorkspace`）** 每次导航都变，**`AppNavHeader` 的 `memo` 被击穿**。另 **`AppNavHeader` 内部 `useNavigate()`** 会订阅位置上下文，**即使父级 props 稳定也会整栏重绘**。

**Assistant（实现后）**  
- **`AppLayout.tsx`**：增加 **`navigateRef`**；**`signOut` / `switchWorkspace` / 会话监听 / featureNav 纠偏** 一律经 **`navigateRef.current`**；**`useCallback` 依赖**去掉 **`navigate`**；新增 **`stableNavigate`**（**`NavigateFunction`** 语义，支持 **`number` delta**）传入顶栏。  
- **`AppNavHeader.tsx`**：新增 **`appNavigate`** prop，**移除 `useNavigate()`**；**More** 下拉 **`useMemo`**。  
- **`docs/PRD.md`**：**REQ-WEB-UI-001** 验收与来源、变更记录。  
- **验证**：**`npm run typecheck`**；在 DevTools **React Profiler** 下切换 **`/app/todo` ↔ `/app/tasks`**，**`AppNavHeader`** 应在 **props 未变**时不提交整组件更新（主导高亮仍由 **`NavLink`** 消费路由上下文更新）。

**关联**  
- `apps/web/src/components/AppLayout.tsx`、`apps/web/src/components/app-chrome/AppNavHeader.tsx`、`docs/PRD.md`。

---

### 2026-04-17（登录后页签 logo 与标题）

**用户原意 / 摘录**  
- 登录后的页面，**浏览器页签需跟原版一致**，**logo** 和**网页标题**。

**Assistant（实现前）**  
- 对照 **`旧版 Aim.link 桌面 Web/public/index.html`**：**`<title>Aim.link: Let's manage your team's work, projects and tasks!`</title>**、**`/favicon.ico`**；v2 的 **`apps/web/index.html`** 仅有 **`Sign in — aim.link`** 且无 **favicon** 链；登录后未写 **`document.title`**。

**Assistant（实现后）**  
- **`apps/web/public/favicon.ico`**：从 **`旧版 Aim.link 桌面 Web/public/favicon.ico`** 拷贝。  
- **`apps/web/index.html`**：增加 **`link rel="icon"`**、**`apple-touch-icon`** 指向 **`/favicon.ico`**。  
- **`src/lib/document-meta.ts`**：导出 **`LEGACY_APP_DOCUMENT_TITLE`**、**`SIGN_IN_DOCUMENT_TITLE`**。  
- **`AppLayout`**：**`session`** 存在时 **`document.title = LEGACY_APP_DOCUMENT_TITLE`**。  
- **`SignInPage`**：挂载时 **`SIGN_IN_DOCUMENT_TITLE`**。  
- **`OrganizationPage`**：已登录列表展示时同步 legacy 标题。  
- **`apps/web/README.md`**、**`docs/PRD.md`**。  
- **验证**：**`npm run typecheck`**；本地 **`npm run dev`** 打开 **`/app/*`** 看页签图标与标题。

**关联**  
- `apps/web/public/favicon.ico`、`apps/web/index.html`、`apps/web/src/lib/document-meta.ts`、`apps/web/src/components/AppLayout.tsx`、`apps/web/src/pages/SignInPage.tsx`、`apps/web/src/pages/OrganizationPage.tsx`、`apps/web/README.md`、`docs/PRD.md`。

---

### 2026-04-17（favicon 未正确匹配）

**用户原意 / 摘录**  
- **favicon 未正确匹配**。

**Assistant（实现前）**  
- 仅用 **`public/favicon.ico`** + **`index.html`** 静态 **`<link href="/favicon.ico">`**：部署 **`base`≠`/`** 时根路径易错；**`.ico` 实为 PNG** 时部分浏览器对 **`type`** 挑剔；与 **`manifest`** 中 **`logo192.png`** 的展示策略不一致。

**Assistant（实现后）**  
- 将 **`旧版 Aim.link 桌面 Web/public/favicon.ico`**、**`logo192.png`** 拷入 **`apps/web/src/assets/app/`**，经 **`import … ?url`** 由 Vite 处理（小 **ico** 可内联为 **data URL**）。  
- **`installAppFavicon()`**：移除旧 **`link[rel=icon|shortcut icon|apple-touch-icon]`**，再插入 **PNG 192**、**x-icon**、**apple-touch-icon**。  
- **`main.tsx`** 入口首行调用 **`installAppFavicon()`**；**`index.html`** 去掉静态 icon 链。  
- 删除 **`public/favicon.ico`**（空 **`public/`** 目录已删）。**`LEGACY_APP_DOCUMENT_TITLE`** 恢复为 **`旧版 Aim.link 桌面 Web`** 默认长标题。  
- **`apps/web/README.md`**。  
- **验证**：**`npm run typecheck`**、**`npm run build`**。

**关联**  
- `apps/web/src/assets/app/favicon.ico`、`apps/web/src/assets/app/logo192.png`、`apps/web/src/lib/document-meta.ts`、`apps/web/src/main.tsx`、`apps/web/index.html`、`apps/web/README.md`、`docs/PROMPTS-LOG.md`。

---

### 2026-04-17（文档与代码去除 pc4.0 / saas-pc4 等旧仓库字面）

**用户原意 / 摘录**  
- 看你的文档和代码中还有大量出现 **pc4.0** 字样，应去除。

**Assistant（实现前）**  
- 延续上轮：`root.tsx` 已指向 **`aimlink-web-*.scss`**；仓库内仍有 **`saas-pc4*`**、**`Pc40*`**、**`pc40-*`** 及 **`PROJECT-DETAIL-PC4-*`** 文件名与 CSV 列值等残留，需统一为业务向表述并修正批量替换产生的病句。

**Assistant（实现后）**  
- **文档重命名**：`docs/PROJECT-DETAIL-PC4-PARITY-CHECKLIST.md` → **`PROJECT-DETAIL-PARITY-CHECKLIST.md`**；`PROJECT-DETAIL-PC4-SCOPE.md` → **`PROJECT-DETAIL-PARITY-SCOPE.md`**；全文引用已替换。  
- **批量清理**：`saas-pc4-*` 样式文件名引用 → **`aimlink-web-*`**；**`Pc40NavHeader`** → **`AppNavHeader`**；**`pc40-*`** 类名/路径字面 → **`aimlink-web-*`** / **`app-chrome`** / **`assets/web-shell`**；**`saas-pc4.0`** / **PC4** 等 → **「旧版 Aim.link 桌面 Web」**（PRD/PROMPTS）或 **archived Aim.link desktop**（英文技术文档）/ **`archived-desktop-web`**（CSV 产品列）。  
- **手工收口**：`aimlink-web-theme-scope.scss` 头注释、`document-meta.ts` 注释、`app-chrome/README.md` 全文重写、**`naming-conventions.mdc`** / **`ui-component-library.mdc`**、**`PRD.md`** 变更记录第 116 行 logo 路径等。  
- **验证**：**`npm run typecheck`**、**`npm run build`**（`apps/web`）。

**关联**  
- `apps/web/src/root.tsx`、`apps/web/src/lib/document-meta.ts`、`apps/web/README.md`、`apps/web/src/components/app-chrome/README.md`、`docs/PRD.md`、`docs/PROMPTS-LOG.md`、`docs/PROJECT-DETAIL-PARITY-*.md`、`.cursor/rules/*.mdc`、`*feature-inventory*.csv`、`docs/aim-link-saas-pages-inventory.csv` 等。

---

### 2026-04-17（登录前页面不跟 UI scale 1.25）

**用户原意 / 摘录**  
- 登录后的应用页面现在比例大体可以，但登录前的页面放得过大，应维持刚才加大 125% 之前的尺寸。

**Assistant（实现前）**  
- **`login-new-shell.scss`** 与 **`aimlink-web-theme-scope.scss`** 曾在大屏共用 **`--aimlink-ui-scale: 1.25`**，导致 **`/signin`** 在 **1920×700+** 也被放大；拟将 **`aimlink-auth-shell`** 上 scale **固定为 1**，登录后 **`.ant4-pc`** 仍保留 **1 / 1.25** 媒体查询。

**Assistant（实现后）**  
- **`login-new-shell.scss`**：移除大屏 **`@media`** 中对 **`--aimlink-ui-scale`** 的覆盖，**恒为 1**；头注释说明与登录后壳分离。  
- **`aimlink-web-theme-scope.scss`**：头注释改为「仅 **`.ant4-pc`** 大屏 **1.25**；**`/signin`** 固定 **1**」。  
- **`docs/PRD.md`**：**REQ-AUTH-001** 验收、**REQ-WEB-UI-001** Typography、来源与变更记录表追加一行。  
- **验证**：**`npm run typecheck`**、**`npm run build`**（`apps/web`）。

**关联**  
- `apps/web/src/styles/login-new-shell.scss`、`apps/web/src/styles/aimlink-web-theme-scope.scss`、`docs/PRD.md`。

---

### 2026-04-17（本地启动 Web 开发/测试服务）

**用户原意 / 摘录**  
- **aim.link-v2 测试服务器跑起来**。

**Assistant（实现前）**  
- 在仓库根执行 **`npm run dev`**（workspace 转发至 **`@aimlink/web`** 的 **`vite`**），后台运行以便持续访问。

**Assistant（实现后）**  
- 已在 **`/Users/macbook/aim.link-v2`** 启动 **Vite**：**Local `http://localhost:5173/`**；控制台有 **Sass legacy-js-api** 弃用警告，不影响当前访问。未改代码。  
- **验证**：浏览器打开上述地址；若需局域网设备访问，可改用 **`npm run dev -w @aimlink/web -- --host`**。

**关联**  
- `package.json`、`apps/web/package.json`。

---

### 2026-04-17（/signin：密码标签与输入框对齐不受校验提示影响；Sign up 置于 Don’t 问句之后）

**用户原意 / 摘录**  
1. **password tag** 应始终跟输入框垂直对齐，即使有错误提示时。  
2. 这个页面的 **Sign up** 要放在 **Don’t** 问句之后。

**Assistant（实现前）**  
- **`user-field`** 使用 **`align-items: center`** 时，**Ant Design** 的 **`Form.Item`** 把 **`explain`** 算进同一列高度，侧向 **Password** 标签会被垂直居中到「输入框+错误行」整体中间。  
- 底栏 **`header-tips-resend`** 在 **`login-form-native.scss`** 上带 **`float: left`**，在 **`tips`** 里会让 **Sign up** 视觉上跑到 **Don’t have…** 前面。

**Assistant（实现后）**  
- **`login-panel.scss`**：**`&-user-field`** 改为 **`align-items: flex-start`**；**`&-user-label`** 增加与 **~42px** 控件对齐的 **`padding-top`**。  
- 新增 **`aimlink-login-panel-tips-signup`** + **`tips-signup-lead`**（问句 **`#666`**，避免命中 **`.tips span`** 的链接色）；**`AuthLoginPanel`** 底栏加 **`cn(tips, tips-signup)`** 与问句 **`span`**。  
- **`npm run typecheck`** 通过。  
- **验证**：**`/signin`** 触发密码校验错误后 **Password** 标签仍与输入框对齐；底栏阅读顺序为 **Don’t have an account yet?** → **Sign up**。

**关联**  
- `apps/web/src/styles/login-panel.scss`、`apps/web/src/pages/AuthLoginPanel.tsx`、`docs/PRD.md`。

---

### 2026-04-17（/signin：占位符/预填文字在刷新与点击空白时不应闪动或改字号）

**用户原意 / 摘录**  
- 用户名和密码输入框内的预填文字（占位符），在**刷新页面**和**点击页面空白**时，会**变化大小和闪动**。

**Assistant（实现前）**  
- **Ant Design** 默认 **`.ant-input`** / **`.ant-input-affix-wrapper`** 使用 **`transition: all 0.3s`**；affix 外层默认 **`font-size: 14px`**，登录壳内控件用 **`var(--font-size-md)`**（通常 **16px**）。聚焦/失焦或首屏样式叠加上，**`all`** 会把边框/阴影与排版相关变化一并过渡，占位符易出现**跳变或「呼吸」**。  
- **Chrome autofill** 也可能短暂改写内层字号。

**Assistant（实现后）**  
- **`login-form-native.scss`**：登录表单内 **native inputs** 与 **`.ant-input-affix-wrapper`** / 内层 **`.ant-input`** 将 **`transition`** 收窄为 **`border-color` + `box-shadow`**；affix **wrapper** 显式 **`font-size` / `line-height`** 与内层一致；**`input::placeholder`** 设 **`transition: none`**；**`-webkit-autofill`** 锁定 **`font-size` / `line-height`**。  
- **`npm run typecheck`** 通过。  
- **验证**：**`/signin`** 刷新、输入框聚焦后点击空白失焦，占位符与输入字重/字号保持稳定、无明显 **0.3s** 缩放感。

**关联**  
- `apps/web/src/styles/login-form-native.scss`、`docs/PRD.md`。

---

### 2026-04-17（/signin：对齐与居中贴近原设计稿）

**用户原意 / 摘录**  
- **原设计的对齐和居中方式更美观一点**（附图：标签在输入主列左侧、标签互相对齐；**Forgot** 与输入左缘对齐；主列内 **Next** / 分隔线宽度一致等）。

**Assistant（实现前）**  
- 当时为 **72px + flex** 单行，**Forgot** 与整表单同宽；**`Or Sign in with`** 分隔线沿用 **544px** 在窄版心里偏宽；标签与校验行的关系已用 **flex-start** 处理，但与 legacy **「标签仅相对输入框垂直居中」** 的观感仍有差距。

**Assistant（实现后）**  
- **`AuthLoginPanel`**：登录 **Email / Password** 改为 **`user-labelCell` + `user-control`** 两列结构；**Forgot** 放入 **`user-forgotRow`** 网格第二列，与输入左缘对齐；去掉 **Forgot** 按钮 **`float: left`**，用 **`tips-forgot`** 左对齐。  
- **`login-panel.scss`**：**`user`** 宽 **360→400**，**`--aimlink-login-label-col` / `--aimlink-login-field-gap`**；**`user-field`** 用 **CSS Grid**；**`labelCell`** **`min-height: 42px` + flex** 实现标签仅相对输入行垂直居中；**`user > divider`** 改为 **`width: 100%`** 取消 **544px** 溢出感。  
- **`userStyle`** 登录宽度与 **`user`** 一致 **400px**（仍乘 **`--aimlink-ui-scale`**）。  
- **`npm run typecheck`** 通过。  
- **验证**：**/signin** 目视与稿图：标签列右对齐、主列齐平；校验错误仍在输入列下方，标签不随错误行下沉。

**关联**  
- `apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/styles/login-panel.scss`、`docs/PRD.md`。

---

### 2026-04-17（/signin：说明本轮改动对照 + 修复 explain 被 `height:0` 压没）

**用户原意 / 摘录**  
- 质问：截图给了仍改不到位，**刚这三个问题都改成什么了**。

**Assistant（实现前）**  
- 梳理对话里三类诉求与仓库现状；复查 **`login-panel.scss`** 发现 **`.aimlink-login-panel .ant-form-item-explain { height:0 }`** 与 **`&-user`** 内重复规则，**特异性高于**文件末尾 **`24px`** 规则，会把 **`/signin`** 校验说明区压没或异常，导致「密码标签 + 错误提示」观感与稿图不一致。

**Assistant（实现后）**  
- **删除**根 **`.aimlink-login-panel`** 与 **`&-user`** 内对 **`.ant-form-item-explain`** 的 **`height:0`**；**`.aimlink-login-panel-user .ant-form-item-explain`** 改为 **`height/min-height: auto`**，交还 AntD 默认间距。  
- **对照说明**（给用户）：  
  1）**密码标签 + Sign up 顺序**：栅格 **`labelCell`/`control`**、**`tips-signup`** 等仍在 **`AuthLoginPanel` + `login-panel.scss`**；  
  2）**占位符闪动**：**`login-form-native.scss`** 收窄 **`transition`**、统一 **affix** 字号、**autofill**；  
  3）**整体对齐**：**400px** 版心、**Grid**、**`forgotRow`** 第二列、**`divider` 100%**。  
- **验证**：刷新 **/signin**，触发密码校验，**explain** 应可见且排版正常。

**关联**  
- `apps/web/src/styles/login-panel.scss`、`docs/PROMPTS-LOG.md`。

---

### 2026-04-17（/signin：1:1 对比用户图 — Forgot 左对齐、输入垂直居中、标题与底栏贴近原版）

**用户原意 / 摘录**  
- **1 图是当前实现，2 图是希望的原版**，问能否对比出来。

**Assistant（实现前）**  
- 对比描述：**Forgot your password?** 在 1 图居中、2 图与**输入左缘**齐；1 图标题 **Sign in**、2 图 **Log In**；1 图邮箱字「贴顶」、2 图垂直更居中；底栏 2 图为 **`yet?Sign up`** 无空隙。  
- 根因：**`tips-forgot`** 样式误嵌在 **`&-user`** 下编译成 **`.aimlink-login-panel-user-tips-forgot`**，与 DOM 的 **`.aimlink-login-panel-tips-forgot`** 不符，**`text-align:left` 未生效**，仍吃 **`.aimlink-login-panel-tips { text-align:center }`**。

**Assistant（实现后）**  
- **`login-panel.scss`**：在 **`&-user`** 内改为 **`.aimlink-login-panel-tips.aimlink-login-panel-tips-forgot`** 覆盖居中；**`tips-signup`** **`column-gap: 0`**。  
- **`login-form-native.scss`** / **`login-panel`**：**42px` line-height`**、**affix 内层 42px**、**padding 垂直 0**，改善输入内文字垂直居中；**autofill** **`line-height: 42px`**。  
- **`AuthLoginPanel`**：主标题 **Log In**；底栏 **`?</span><Button`** 去 JSX 空白。  
- **`document-meta.ts`**、**`index.html`**：**`Log In — aim.link`**。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/styles/login-panel.scss`、`apps/web/src/styles/login-form-native.scss`、`apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/lib/document-meta.ts`、`apps/web/index.html`、`apps/web/src/pages/SignInPage.tsx`。

---

### 2026-04-17（/signin：Email/Password 标签左挂、主列居中；输入同字号左对齐；Don’t 非蓝色与 Sign up 同行）

**用户原意 / 摘录**  
- **email、password** 两个 **tag** **悬挂在左侧**，**其余内容居中对齐**。  
- **输入框内文字**始终**同一字号**，**两行输入**内文字**左端对齐**。  
- **Don’t** 问句**不用蓝色**，且与后面的 **Sign up** **同一行对齐**。

**Assistant（实现前）**  
- 在既有 **`user--loginSplit` / `labelRail` / `loginMain`** 结构上：补全 **`user-label`** 字重色阶；**`loginMain`** 下 **platform / tips-signup** 与表单同 **max-width** 居中；**`login-form-native`** 在 **`user-loginMain`** 内统一 **affix** 与 **email** 的 **padding-left**、**input/placeholder** 字阶；底栏 **`span` 与 `Button` 紧贴**（去换行空白）；**`&-user .ant-input`** 去掉 **`padding-bottom: 6px`** 以免与 **42px** 行高打架。

**Assistant（实现后）**  
- **`login-panel.scss`**：**`&-user &-label`** 样式；**`loginMain > platform` / `tips-signup`** **max-width: 320px**、**align-self: center**；**`.ant-input`** **`padding-bottom: 0`**。  
- **`login-form-native.scss`**：**`.aimlink-login-panel-user-loginMain`** 内 **affix** **`padding-left/right: 11px`**，**email/password/text** 与 **placeholder** **`font-size: var(--font-size-md) !important`**。  
- **`AuthLoginPanel.tsx`**：**`?</span><Button`** 同一行无 JSX 空白。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/styles/login-panel.scss`、`apps/web/src/styles/login-form-native.scss`、`apps/web/src/pages/AuthLoginPanel.tsx`。

---

### 2026-04-17（/signin：标签贴近输入并与行垂直对齐；刷新时输入字号稳定）

**用户原意 / 摘录**  
- 两个 **tag** 应对齐**靠近输入框**，并与输入框**垂直对齐**。  
- 输入框内文字**刷新时仍有字号变化**。

**Assistant（实现前）**  
- 布局：**`loginLayout`** 列间距 **12px** 偏大；**`labelRail`** **`padding-top: 10px`** 与 **`user-form` margin-top 5px + 首项 marginTop 10px** 不一致；标签左对齐离输入列更远。  
- 字号：AntD **`.ant-input-affix-wrapper`** 默认约 **14px**，与内层 **`.ant-input` 16px** 在首帧/样式顺序下易产生「跳变」；需在 **`.aimlink-auth-shell`** 下提高优先级并统一 **wrapper / input / placeholder / autofill**。

**Assistant（实现后）**  
- **`login-panel.scss`**：**`column-gap: 6px`**；**`labelRail`** **`align-items: flex-end`**、**`&-label`** **`text-align: right`**、**`line-height: 42px`**；**`labelRail-row`** 固定 **42px** 高并与第二行 **`margin-top: 20px`** 对齐输入行距；**`loginMain`** 内 **`user-form`** **`margin-top: 0`**，与 **`labelRail` `padding-top: 10px`** 对齐首行 **Form.Item** 的 **10px**。  
- **`login-form-native.scss`**：新增 **`.aimlink-auth-shell .aimlink-login-panel-user-form`** 块 — **affix / input / placeholder / autofill（含 affix 内 input）** **`font-size: var(--font-size-md) !important`**，**`text-size-adjust: 100%`**，**`transition-property`** 限制为 **border-color, box-shadow**；原有 **`user-form`** 规则补充 **`!important`** 与 **affix 内层 font-size**。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/styles/login-panel.scss`、`apps/web/src/styles/login-form-native.scss`。

---

### 2026-04-17（/signin：标签右对齐贴输入并与行对齐；刷新字号；email/密码框内文字左对齐）

**用户原意 / 摘录**  
- 两个 **tag** **右对齐**，**靠近输入框**，并**分别与输入框垂直对齐**。  
- 输入框内文字**刷新仍有字号变化**；**email / 密码**两行**框内文字没有左端对齐**。

**Assistant（实现前）**  
- 字号：`login-form-native` 仅从 **SignInPage** 引入时，打包顺序可能仍晚于部分样式；Ant **affix** 与裸 **`Input`** 水平 **padding** 叠加倍率不一致导致左缘不齐；同规则内写两行 **`font-size`（16px + var）** 实际后者覆盖前者，无意义。  
- 标签：**`loginLayout`** 再缩列间距；**`loginInnerForm`** 统一首两项 **`margin`**，抵消 **`ant-row` gutter** 对纵向对位的影响。

**Assistant（实现后）**  
- **`root.tsx`**：在 **`index.css` 之后**增加 **`import '@/styles/login-form-native.scss'`**，保证全局覆盖 **`antd.css`**；**`SignInPage.tsx`** 去掉重复引入。  
- **`login-panel.scss`**：**`column-gap: 4px`**；**`user-loginMain`** 内 **`.aimlink-login-panel-loginInnerForm`**：第 1/2 个 **`.ant-row.ant-form-item`** 外边距、**`ant-row` margin 置 0**。  
- **`AuthLoginPanel.tsx`**：登录 **`<Form className={…-loginInnerForm}>`**；**email** 使用 **`type="email"`**；去掉首两项 **inline margin**（改由 SCSS）。  
- **`login-form-native.scss`**：**`user-loginMain`** 内 **affix** 统一 **`padding-left/right: 11px`**，**内层 `.ant-input` 水平 padding 0 + flex**；去掉无效的 **双 `font-size`**；文件头注释说明 **`root` 引入顺序**。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/root.tsx`、`apps/web/src/pages/SignInPage.tsx`、`apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/styles/login-panel.scss`、`apps/web/src/styles/login-form-native.scss`。

---

### 2026-04-17（/signin：Password 标签/密码圆点垂直居中；预填失焦后字重字号不变）

**用户原意 / 摘录**  
- **password** 文字**考上了**，与密码输入框**没有垂直居中对齐**。  
- 输入框内**浏览器预填**文字刷新后大小合适，**点击页面空白失焦**后文字会**加粗加大**。

**Assistant（实现前）**  
- 密码行：**`.ant-input-affix-wrapper`** 使用 **`line-height: 1.5715`** 与内层 **`42px`** 行高不一致，**flex 交叉轴**上圆点/字形易偏上。  
- 失焦跳变：Chrome **`:-webkit-autofill`** 下默认字重/字色与 **`login-panel` 中 `.aimlink-login-panel-user .ant-input { font-weight: 500 }`** 在失焦后叠全，观感变**粗、大**；需 **`autofill` / `active` / 非 focus** 与常态统一 **`font-weight: 400`**、**`-webkit-text-fill-color`**、**`font-size` / `line-height`**。  
- 侧栏 **Password** 文案：**`line-height: 42px`** 单行行高在 **42px** 行盒里常显光学偏高，改为 **`inline-flex` + `align-items: center` + `line-height: 1.25`**。

**Assistant（实现后）**  
- **`login-form-native.scss`**：**`.aimlink-auth-shell`** 下 **affix** **`line-height: 42px`**；**`input` / affix 内层** **`font-weight: 400 !important`**、**`-webkit-text-fill-color`**；**`-webkit-autofill` 含 `:active`** 同步字重/字号/行高/字色；全局 **`user-form`** 裸 **`input`** 与 **affix 内层** 字重 **400**；**affix wrapper** 默认 **`line-height: 42px`**（替代 **1.5715**）；**`user-loginMain`** 内 **affix** 强化 **`align-items`**、**`align-self: center`**、**suffix** **`inline-flex` 居中**。  
- **`login-panel.scss`**：**`user-label`** 改为 **`inline-flex` + `align-items: center` + `min-height: 42px`**。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/styles/login-form-native.scss`、`apps/web/src/styles/login-panel.scss`。

---

### 2026-04-17（/signin：根因 — `login-panel` 中 `user .ant-input` 字重 500 在打包后压过 `login-form-native`）

**用户原意 / 摘录**  
- 问题仍在，认为**没有优化到**。

**Assistant（实现前）**  
- 复盘：**`login-form-native.scss`** 在 **`root.tsx`** 先于 **`App` → `SignInPage` → `login-panel.scss`** 进入依赖图时，**`login-panel.scss`** 生成的 **`.aimlink-login-panel-user .ant-input { font-weight: 500 }`** 常在最终 **CSS 顺序里更靠后**，与 **`.aimlink-auth-shell .aimlink-login-panel-user-form …`** 特异度接近时**后者覆盖前者**，导致 **Chrome 预填失焦**后仍回到 **500**，观感**加粗**；与 **`loginInnerForm`** 内曾误嵌套**双层**同名块（已合并）。  
- 密码行垂直：**`loginInnerForm`** 内对 **affix** 固定 **42px 行高 + flex 居中** 与 **内层 `margin: 0`** 在同一文件后部再声明一层。

**Assistant（实现后）**  
- **`login-panel.scss`**：**`&-user .ant-input`** 默认 **`font-weight: 400`**；**`&:not(&--loginSplit) .ant-input`** 单独 **`font-weight: 500`**（注册/忘记密码等**非**登录分栏保留原稿）；在 **`user-loginMain` → `loginInnerForm`** 内追加 **affix / autofill** 的 **`!important`** 与 **`transition: background-color 99999s`**（缓解 WebKit 失焦重绘）。  
- **`npm run build`** 通过。

**关联**  
- `apps/web/src/styles/login-panel.scss`。

---

### 2026-04-17（/signin：canonical 收束与 login-form-native 去重）

**用户原意 / 摘录**  
- 问题仍在，认为**简单页面改不好**，还**改出新问题**；希望按**原版原图**重做也不至于如此。

**Assistant（实现前）**  
- 登录内表单已有 **`signin-field-canonical.scss`**，但 **`login-form-native.scss`** 仍含 **`.aimlink-auth-shell`** 大块与 **`.aimlink-login-panel-user-loginMain`** 的 affix/对齐规则，与 canonical **重复**；打包顺序下仍可能与 **`login-panel`** 产生**叠写**。  
- canonical 仅对 **email** 写了 **`-webkit-autofill`**，**密码 affix 内层** 在 Chrome 下仍可能失焦后与外层规则不一致。

**Assistant（实现后）**  
- **`signin-field-canonical.scss`**：为 **`.ant-input-affix-wrapper input.ant-input`** 补全 **`-webkit-autofill`（含 hover/focus/active）** 与 **透明 inset box-shadow**、**长延迟 background transition**，与 email 路径一致。  
- **`login-form-native.scss`**：删除 **`.aimlink-auth-shell …`** 与 **`.aimlink-login-panel-user-loginMain`** 整块；文件头注明 **登录内表单** 以 canonical 为准；保留 **`.aimlink-login-panel-user-form`** 供注册/忘记密码等。  
- **`npm run typecheck`**、**`npm run build`** 通过。

**关联**  
- `apps/web/src/styles/signin-field-canonical.scss`、`apps/web/src/styles/login-form-native.scss`。

---

### 2026-04-17（/signin：预填失焦仍跳变 — `transition: all` 与 loginMain 兜底）

**用户原意 / 摘录**  
- **保存过密码的账号**自动填充 → **点空白失焦**，Email / Password 是否还会突然**变粗变大**：**问题仍在**；浏览器**没有插件**。

**Assistant（实现前）**  
- 复盘：页面 DOM **未挂** **`aimlink-login-panel`** 根类时，**`.aimlink-login-panel .ant-input { font-weight: 500 }`** 本就不命中；更可疑的是 AntD **`.ant-input` / `.ant-input-affix-wrapper`** 的 **`transition: all 0.3s`**：Chrome 在 **`-webkit-autofill` 伪类失配**（失焦）时会切换一套可用样式，**`all`** 会在 **font-size / line-height** 上插值，观感即**变大、变粗**；需在 **`/signin`** 侧显式收窄 **`transition-property`** 并提高 **`user-loginMain`** 下兜底特异度。

**Assistant（实现后）**  
- **`signin-field-canonical.scss`**：在 **`.aimlink-login-panel-user--loginSplit .aimlink-login-panel-user-loginMain`** 下对 **`.ant-input` / `input.ant-input` / `.ant-input-affix-wrapper`** 强制 **`font-weight: 400 !important`**、**`font-size: 16px` / `line-height: 42px`**（于裸 **`input`**）、**`font-synthesis: none`**、**`-webkit-font-smoothing: antialiased`**，并将 **`transition`** 收窄为 **`border-color, box-shadow`**；**`loginInnerForm`** 内同步用 **`transition-property`** 写法，affix 壳补 **`font-weight: 400`**；**autofill** 块补 **`font-synthesis` / smoothing**。  
- **`login-panel.scss`**：顶层 **`.aimlink-login-panel .ant-input`** **`font-weight`** 由 **500** 改为 **400**（防将来挂载根类时与预填争）。  
- **`npm run typecheck`**、**`npm run build`** 通过。

**关联**  
- `apps/web/src/styles/signin-field-canonical.scss`、`apps/web/src/styles/login-panel.scss`。

---

### 2026-04-17（注册与登录后选择/创建空间并读写库）

**用户原意 / 摘录**  
- **v2** 在**注册和登录后**的**选择和创建空间**的流程没有了，需要**补充**并**实际读写库**。

**Assistant（实现前）**  
- 现状：**`ensureDefaultWorkspace`** 在 **`AuthCallbackPage`**、**`AppLayout`** 中在无会员时直接 **`create_personal_workspace` RPC** 静默建 **`workspaces`**，用户**看不到** legacy **`/organization`** 选/建流程；**`OrganizationPage`** 已有但**未接入**登录后导航。  
- 计划：抽出 **`workspace-gate.ts`**（修复无效 **`default_workspace_id`**、判断是否须打开 **`/organization`**、**`navigateToPostAuthLanding`**）；**`workspace-registry`** 增加 **`createWorkspaceAsOwner`**，**`setDefaultWorkspace`** 在 **`user_profiles` 无行时 insert**；重写 **`OrganizationPage`**（列表、**Create** Modal、**Back** 登出）；**`AppLayout`** 在须门闸时 **`replace` 到 `/organization`** 且**避免**在重定向前 **`setLoading(false)`** 闪错误壳。

**Assistant（实现后）**  
- **新增** **`apps/web/src/lib/workspace-gate.ts`**：**`repairInvalidDefaultWorkspaceProfile`**、**`shouldOpenWorkspaceOrganization`**、**`navigateToPostAuthLanding`**。  
- **`apps/web/src/lib/workspace-registry.ts`**：**`createWorkspaceAsOwner`**；**`setDefaultWorkspace`** 支持 **无 profile 行时 insert**。  
- **`apps/web/src/lib/auth-helpers.ts`**：移除 **`ensureDefaultWorkspace`**（及相关私有逻辑）。  
- **`AuthCallbackPage` / `SignInPage` / `AuthLoginPanel`**：登录成功改调 **`navigateToPostAuthLanding`**。  
- **`AppLayout`**：**`bootSession`** 返回是否已重定向；门闸时 **`/organization`**；**`onAuthStateChange`** 的 **`finally`** 仅在未重定向时 **`setLoading(false)`**。  
- **`OrganizationPage`**：左右分栏 UI、**`workspaces`** 列表点击进入 **`/app`**、**+ Create organization** 写 **`workspaces` + `user_profiles`**、**Back** **`signOut`**。  
- **`npm run typecheck`**、**`npm run build`** 通过；**`docs/PRD.md`** 变更记录与 **REQ-AUTH-001** 描述已同步；**`apps/web/README.md`** 认证说明已更新。

**关联**  
- `apps/web/src/lib/workspace-gate.ts`、`apps/web/src/lib/workspace-registry.ts`、`apps/web/src/pages/OrganizationPage.tsx`、`apps/web/src/components/AppLayout.tsx`、`apps/web/src/pages/AuthCallbackPage.tsx`、`apps/web/src/pages/SignInPage.tsx`、`apps/web/src/pages/AuthLoginPanel.tsx`。

---

### 2026-04-17（Product manual 链接）

**用户原意 / 摘录**  
- **Product manual** 的链接应为 **`https://aim.link/guide/quick-start`**。

**Assistant（实现前）**  
- 在 **`apps/web`** 内定位 **Product manual** / **`HELP_URL`**，将常量改为用户给定 URL；同步 **`docs/PRD.md`**、**`docs/PROMPTS-LOG.md`**。

**Assistant（实现后）**  
- **`apps/web/src/components/app-chrome/AppNavHeader.tsx`**：**`HELP_URL`** 由钉钉文档改为 **`https://aim.link/guide/quick-start`**（顶栏问号与 **More → Product manual** 共用）。  
- **`docs/PRD.md`**：**REQ-WEB-UI-001** 描述/验收/来源与变更记录已更新。  
- **`npm run typecheck`** 验证。

**关联**  
- `apps/web/src/components/app-chrome/AppNavHeader.tsx`。

---

### 2026-04-17（创建新空间 RLS：workspaces）

**用户原意 / 摘录**  
- 创建新空间报错：**`new row violates row-level security policy for table "workspaces"`**。

**Assistant（实现前）**  
- **根因**：**`SECURITY DEFINER`** 触发器仍以**会话角色**受 **RLS**；**`AFTER INSERT ON workspaces`** 会向 **`workspace_memberships`**、**`task_blueprints`** 等写入，在未满足 **`is_workspace_participant`** / 原 **`workspace_memberships_insert`** 时失败并**整单回滚**，客户端常看到 **`workspaces`** 相关 RLS 文案。对策与 **`create_personal_workspace`** 一致：触发器（及可选 RPC）内 **`SET LOCAL row_security = off`**；Web 侧优先 **`create_workspace_as_owner`** **RPC**；放宽 **`workspace_memberships_insert`** 允许创建者本人插入 **owner**。

**Assistant（实现后）**  
- **新增** **`supabase/migrations/20260417180000_workspace_create_triggers_bypass_rls.sql`**：重写 **`after_workspace_insert_owner_membership`**、**`after_workspace_insert_default_task_blueprint`**（开头 **`SET LOCAL row_security = off`**）；**`create_workspace_as_owner(text)`** + **`GRANT EXECUTE` → `authenticated`**；**`workspace_memberships_insert`** 增加 **`workspaces.created_by_user_id = auth.uid()`** 且 **`member_user_id = auth.uid()`** 分支。  
- **`apps/web/src/lib/workspace-registry.ts`**：**`createWorkspaceAsOwner`** 先 **`rpc('create_workspace_as_owner')`**，**PGRST202** / 找不到函数时回退 **`workspaces` insert**。  
- **`supabase/README.md`** 登记该迁移。  
- **`docs/PRD.md`**：**REQ-DB-001** 与变更记录已更新。  
- **`npm run typecheck`** 通过。

**关联**  
- `supabase/migrations/20260417180000_workspace_create_triggers_bypass_rls.sql`、`apps/web/src/lib/workspace-registry.ts`。

---

### 2026-04-17（Choose organization 字标深浅底）

**用户原意 / 摘录**  
- **Choose organization** 页左上角 **logo** 应采用**深色版**（与 **sign in** 页左上角一样）；其余各处：**深底色用浅色 logo**，**浅底色用深色 logo**。

**Assistant（实现前）**  
- **`OrganizationPage`** 误用 **`logo-header.svg`**（为深色 **`--nav-bg`** 顶栏准备的浅色字标），在 **`bg-white`** 上对比度错误；**`/signin`** 已用 **`login-new-top-mark.svg`**。集中导出常量并替换引用。

**Assistant（实现后）**  
- **新增** **`apps/web/src/lib/brand-logos.ts`**：**`AIMLINK_LOGO_DARK_ON_LIGHT`**（**`login-new-top-mark.svg`**）、**`AIMLINK_LOGO_LIGHT_ON_DARK`**（**`logo-header.svg`**），注释写明使用场景。  
- **`OrganizationPage`**、**`AuthLoginPanel`** 改用 **`AIMLINK_LOGO_DARK_ON_LIGHT`**；**`AppNavHeader`** 改用 **`AIMLINK_LOGO_LIGHT_ON_DARK`**。  
- **`docs/PRD.md`**：**REQ-WEB-UI-001** 与变更记录已更新。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/lib/brand-logos.ts`、`apps/web/src/pages/OrganizationPage.tsx`、`apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/components/app-chrome/AppNavHeader.tsx`。

---

### 2026-04-17（注册邮箱验证码 / check email 流程）

**用户原意 / 摘录**  
- Supabase 已配置 **邮箱验证码** 验证新注册用户；需调整 **check email** 流程与页面（不再只强调确认链接）。

**Assistant（实现前）**  
- 注册成功无 session 时进入 **`register-done`**：改为 **Verify your email** + **6 位码** 输入，**`verifyOtp({ email, token, type: 'email' })`**；**`resend`** 仍 **`type: 'signup'`**；登录 **email not confirmed** 分支同样提供 **Verify code**。

**Assistant（实现后）**  
- **`apps/web/src/lib/auth-helpers.ts`**：**`verifySignupEmailOtp`**。  
- **`apps/web/src/pages/AuthLoginPanel.tsx`**：**`registerPendingEmail`**、**`register-done`** 表单、**`onVerifySignupOtp`** / **`onVerifyUnconfirmedLoginOtp`**；重发与成功提示文案对齐 **6-digit code**。  
- **`docs/PRD.md`**：**REQ-AUTH-001** 与变更记录、来源已更新。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/lib/auth-helpers.ts`、`apps/web/src/pages/AuthLoginPanel.tsx`。

---

### 2026-04-17（v2 本地开发 / 模拟服务器）

**用户原意 / 摘录**  
- 把 **aim.link-v2** 的**模拟服务器**启动起来。

**Assistant（实现前）**  
- 仓库无独立 Mock API；本地开发即 **Vite**（**`npm run dev`**，根工作区代理 **`@aimlink/web`**），默认 **`http://localhost:5173/`**。

**Assistant（实现后 / 本轮结论）**  
- 在 **`/Users/macbook/aim.link-v2`** 执行 **`npm run dev`**：**VITE v5.4.x ready**，**Local: `http://localhost:5173/`**（后台进程）。首次需 **`npm install`**（根目录）；**`apps/web/.env`** 见 **`.env.example`**（Supabase 等）。

**关联**  
- 根 **`package.json`** **`dev`**、`apps/web/package.json` **`dev`**（**`vite`**）。

---

### 2026-04-17（Error sending confirmation email）

**用户原意 / 摘录**  
- **`Error sending confirmation email`**

**Assistant（实现前）**  
- 该文案来自 **Supabase GoTrue** 发信失败；前端仅透传 **`signUp` / `resend`** 的 **`error.message`**。拟补充 **`describeAuthError`**（附带 **`code` / HTTP status`**）并在 **`apps/web/README.md`** 写 SMTP / 配额排查。

**Assistant（实现后）**  
- **`apps/web/src/lib/auth-helpers.ts`**：新增 **`describeAuthError`**；**`resendSignupConfirmation`**、**`verifySignupEmailOtp`** 返回信息使用之。  
- **`apps/web/src/pages/AuthLoginPanel.tsx`**：Supabase **`signInWithPassword` / `signUp` / `resetPasswordForEmail` / `signInWithOAuth`** 与重发分支的 **`setErrText`** 使用 **`describeAuthError`**。  
- **`apps/web/README.md`**：新增小节 **「Error sending confirmation email」**（Custom SMTP、日志、Redirect URLs、限流）。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/lib/auth-helpers.ts`、`apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/README.md`。

---

### 2026-04-17（unexpected_failure 确认邮件）

**用户原意 / 摘录**  
- **`Error sending confirmation email (unexpected_failure)`**

**Assistant（实现前）**  
- **`unexpected_failure`** 为 GoTrue 通用 **`error_code`**；根因需在 **Dashboard → Logs → Auth** 查看 **`error`** 等字段（如 **`unencrypted connection`**、**`535`**）。

**Assistant（实现后）**  
- **`apps/web/README.md`**：在「Error sending confirmation email」下增加 **`unexpected_failure`** 子节（日志位置、587/465 TLS、发件人验证、**`error_id`** 与 Support）。无代码变更。

**关联**  
- `apps/web/README.md`。

---

### 2026-04-18（Gmail SMTP 534 App Password）

**用户原意 / 摘录**  
- Auth 日志：**`534 5.7.9 Application-specific password required`**（**`gsmtp`**）。

**Assistant（实现前）**  
- **Gmail + 两步验证**：Supabase Custom SMTP 不能使用 Gmail 登录密码，需 **App Password** 或改用 Resend 等事务邮件。

**Assistant（实现后）**  
- **`apps/web/README.md`**：**`unexpected_failure`** 对照表增加 **Gmail 534** 一行（App Password 步骤与 Google 帮助链接）。无应用代码变更。

**关联**  
- `apps/web/README.md`。

---

### 2026-04-18（邮箱 OTP 8 位与 Supabase 一致）

**用户原意 / 摘录**  
- Supabase 发送的验证码是 **8 位**，需修改验证码验证页**内容与规则**。

**Assistant（实现前）**  
- 将 **`verifySignupEmailOtp`**、表单 **`signupOtpRules`**、**`register-done`** / 登录未确认文案与 **`maxLength`** 由 **6** 改为 **8**；抽常量 **`SIGNUP_EMAIL_OTP_LENGTH`** 便于与 Dashboard 再对齐；更新 **README / PRD / PROMPTS**。

**Assistant（实现后）**  
- **`apps/web/src/lib/auth-helpers.ts`**：新增 **`SIGNUP_EMAIL_OTP_LENGTH = 8`**；**`verifySignupEmailOtp`** 按长度校验。  
- **`apps/web/src/pages/AuthLoginPanel.tsx`**：**`signupOtpRules`**、重发成功提示、说明段落、**`placeholder`**、**`maxLength`** 均用常量。  
- **`apps/web/README.md`**：说明 **6/8** 以项目为准及 **`SIGNUP_EMAIL_OTP_LENGTH`**。  
- **`docs/PRD.md`**：**REQ-AUTH-001** 描述、**来源**、**变更记录**。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/lib/auth-helpers.ts`、`apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/README.md`、`docs/PRD.md`。

---

### 2026-04-18（登录后全屏遮罩 / BFCache）

**用户原意 / 摘录**  
- **生产环境**，登录后进入**遮罩**无法操作；**浏览器回退**后仍一直遮罩。

**Assistant（实现前）**  
- 疑 **`AppLayout`**：`boot` / **`onAuthStateChange`** 在 **`bootSession` 重定向 `/organization`** 时未 **`setLoading(false)`**；**BFCache** 恢复页面会冻结 **`loading === true`**。疑 **`AuthLoginPanel`** 外层 **`Spin spinning={loading}`** 对子节点加**全屏遮罩**，与登录异步竞态时易残留。

**Assistant（实现后）**  
- **`AppLayout.tsx`**：初始 **`boot`** 与 **`onAuthStateChange`** 均在 **`finally`** 中 **`setLoading(false)`**（在 **`!cancelled`** 时）；登出分支补 **`setLoading(false)`**；**`pageshow`** **`persisted`** 且路径 **`/app`** 时重跑 **`boot`**。  
- **`AuthLoginPanel.tsx`**：去掉包住整页的外层 **`Spin`**，仅保留按钮 **`loading`** / **`iconType`**。  
- **`OrganizationPage.tsx`**：无 session 跳转登录前 **`setLoading(false)`**。  
- **`npm run typecheck`** 通过。

**关联**  
- `apps/web/src/components/AppLayout.tsx`、`apps/web/src/pages/AuthLoginPanel.tsx`、`apps/web/src/pages/OrganizationPage.tsx`。

---

