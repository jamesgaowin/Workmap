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
- `docs/PRD.md` — REQ-AUTH-001 说明同步；对标 `saas-weblogin` 的 `origin/master-oversea` + `login.new`（`antbim-login1`），移除 domestic `home.email` 长页方案。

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
