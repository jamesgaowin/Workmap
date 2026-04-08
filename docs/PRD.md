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

---

## 3. 需求登记（REQ）

### REQ-PM-001 — 提示词归档与独立 PRD

- **描述**：用户在本项目对话中提交的提示词须**持久保存**；从中提炼的需求须**即时反映**到本仓库 `docs/PRD.md`，不修改 Vouchap 仓库内任何 PRD 或溯源文件。
- **验收**：每条实质提示词在 `docs/PROMPTS-LOG.md` 有记录；对应 REQ 或变更在当轮内写入 PRD「变更记录」。
- **来源**：`PROMPTS-LOG.md` 2026-04-08 条。

### REQ-UI-001 — NativeWind 组件库与 legacy UI/交互复用

- **描述**：以 **aim.link** 原项目（优先 `saas-mobile-app`，参考 `saas-pc4.0`）为**交互与视觉范式来源**，抽取并维护一套 **React Native + NativeWind** 的**共享组件库**；v2 同类场景**默认使用库内组件**，禁止多处复制实现。
- **验收**：新屏复用已登记 primitive；新增模式先在 `docs/COMPONENT-LIBRARY.md` 登记并实现再接入业务。
- **来源**：`PROMPTS-LOG.md` 2026-04-08 条。

### REQ-AUTH-001 — 邮件注册确认与 Google 登录（Web）

- **描述**：在 **`apps/web`** 复用 **overseas** 线 **`saas-weblogin`**（**`origin/master-oversea`**）的 **`login.new`**：**`antbim-home`** 白底壳 + **`antbim-login1`**（顶栏 `antLoge`、`Log In`、侧向 Email/Password 标签、`Or Sign in with` / Google；注册流 `Continue with Google`、`Or`、右侧渐变插图等），样式来自 `login.new/components/login/index.scss`。**认证**由 **Supabase**（8–16 位密码、邮件确认、Google OAuth、reset 邮件）实现，不调用 legacy `standalone/*`。
- **验收**：界面与 **domestic `home.email` 长营销页**区分明显；本地 `VITE_SUPABASE_*`、Redirect URLs、Email 确认、Google Provider 按 `apps/web/README.md`。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（Web 认证）。

### REQ-DB-001 — Supabase 核心域模型（空间 / 项目 / 任务 / 待办 / 通知 / OAuth 桥）

- **描述**：在 **`supabase/migrations`** 落地与产品能力域对齐的表结构：**多空间**（`spaces` + `user_spaces`，可与 Vouchap space 概念对齐）、**项目全生命周期**（状态、成员与权限、自定义字段、`project_task_types`）、**任务全生命周期**（层级、依赖、状态机与历史、活动日志、评论与 @、`ant_files` + `task_file_links` 成果物/附件）、**待办/工作台**（`todo_items`）、**实时/消息中台占位**（`notifications`、`mp_message_outbox`、`mp_realtime_outbox`）、**OAuth 外部账号映射**（`oauth_external_accounts`）。配套 **RLS** 与 **`docs/DATABASE-SCHEMA.md`**。
- **验收**：迁移可在 Supabase 项目执行无语法错误；`docs/DATABASE-SCHEMA.md` 与表名、域划分一致；Storage bucket 策略与 `ant_files` 由后续 REQ 或运维步骤补齐。
- **来源**：`PROMPTS-LOG.md` 2026-04-08（数据库域）。

---

## 4. 变更记录

| 日期 | 摘要 | 提示词 / 关联 |
|------|------|----------------|
| 2026-04-08 | 新增 REQ-PM-001、REQ-UI-001；确立独立 PRD + 提示词日志机制；确立 NativeWind 组件库策略 | `PROMPTS-LOG.md` 2026-04-08 |
| 2026-04-08 | 新增 REQ-AUTH-001；实现 `apps/web` 登录/注册/Forgot/Google + `/auth/callback`、对照 `saas-weblogin` UI | `PROMPTS-LOG.md` Web 认证条 |
| 2026-04-08 | `apps/web` 迁入 `home.email` + `login` 全套 SCSS、`src/assets/home` 与 `img` 资源；`MarketingLanding` + `LoginPanel` 结构对齐 legacy | `PROMPTS-LOG.md` 完全复用条 |
| 2026-04-08 | 纠正为 **overseas `login.new`**：`antbim-login1` SCSS + `OverseasLoginPanel`，删除 `home.email` 营销页与 `antbim-login` 卡片 | `PROMPTS-LOG.md` overseas 条 |
| 2026-04-08 | 新增 **REQ-DB-001**；初版 `supabase/migrations` 核心表 + RLS + `docs/DATABASE-SCHEMA.md`、`supabase/README.md` | `PROMPTS-LOG.md` 数据库域条 |

---

## 5. 非目标（明确排除）

- 不维护、不迁移 **Vouchap** 文档体系至本文件。
