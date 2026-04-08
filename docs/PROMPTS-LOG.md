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
