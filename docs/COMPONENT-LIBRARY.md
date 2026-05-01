# aim.link (v2) — React Native 组件库（NativeWind）

> **目标**：从 legacy **aim.link** 抽取稳定 UI 与交互模式，在 v2 中以**一套组件库**交付，减少重复实现。  
> **参照代码路径**（用户本机，供对照）：`aim.link/saas-mobile-app`、`legacy Aim.link desktop Web tree`。

---

## 1. 技术约定

- **框架**：React Native（Expo）。
- **样式**：**NativeWind v4**（Tailwind 类名 + 主题扩展）；禁止在业务屏堆叠无命名的重复 `StyleSheet` 大块。
- **文案**：用户可见字符串默认 **English**（见 PRD 迭代中的 i18n REQ，若后续增加）。
- **图标**：与 legacy 对齐时可用 `@expo/vector-icons` 或统一 SVG 策略（在 `packages/ui` 落地时再定一项 REQ）。

---

## 2. 从 legacy 抽取时的关注面

| 类型 | 移动端参考 | PC 参考（抽象为移动） |
|------|------------|------------------------|
| 导航与壳 | `saas-mobile-app` Navigation / Tab | 主站信息架构、`saas-weblogin` 流程 |
| 列表与卡片 | Home / Projects / Tasks 列表行 | `旧版 Aim.link 桌面端` 表格与卡片密度 |
| 表单与筛选 | 任务/项目相关屏 | Ant Design 表单逻辑 → 移动 bottom sheet / 全屏表单 |
| 空态与加载 | 各 list 占位 | 一致文案与操作引导 |
| 主色与强调 | Tab active `#1890ff` 等 | 统一进 Tailwind `theme.extend.colors` |

抽取时记录：**legacy 文件路径 + 截图或简短描述 → v2 组件名**，在本文档「组件清单」中追加。

---

## 3. 仓库内规划（待脚手架阶段落实）

建议 monorepo 路径（可在首次 `expo init` 时调整）：

```
packages/ui/          # 设计系统 + primitives + compounds
apps/mobile/          # 仅组合与数据
```

- **Primitives**：`Text`、`Button`、`IconButton`、`Screen`、`ListRow`、`Divider`、`Input`、`Chip` 等。
- **Compounds**：`AppHeader`、`TaskListItem`、`ProjectCard`、`EmptyState`、`FAB`、筛选条等。
- **Tokens**：`tailwind.config` + 少量 `theme` TS 常量（如有）。

---

## 4. 组件清单（初版占位）

| 组件 / 模式 | 状态 | Legacy 参照（填路径） |
|-------------|------|------------------------|
| Web `/signin` auth | **`apps/web`** **`AuthLoginPanel`** + **`login-panel.scss`** / **`login-form-native.scss`**（BEM 根 **`aimlink-login-panel`**，壳 **`aimlink-auth-shell`**） | `saas-weblogin` `login.new`（Git `origin/master-oversea`）；legacy 前缀已替换 |
| Web Work Map / Draft maps | **`ProjectMapPage`**（列表 + 新建）+ **`ProjectMapDraftEditorPage`**（**`/app/project-map/drafts/:id`**，`mind_map_document` v1 大纲保存）+ **`mind-map-document.ts`** + **`aimlink-web-project-map-port.scss`** | **Project-map** **`MindMapEditor.tsx`** 导出树结构 / Text 缩进规则；数据 **`workspace_project_maps`** |
| Web task discussion @mention | **`TaskDiscussionComposer`**（**`apps/web/src/components/TaskDiscussionComposer.tsx`**）+ **`MentionPicker`**（**`headerTitle` / `className`**）；锚点逻辑 **`task-discussion-mentions.ts`** | **`MindMapEditorPage`** 节点标签 `@` 与 **`TokenPickers`** |
| Web task type workflow visual | **`TaskWorkflowVisualEditor`**（**`apps/web/src/components/settings/TaskWorkflowVisualEditor.tsx`**）+ **`aimlink-web-task-workflow-visual.scss`**；**`@xyflow/react`** 画布；布局 **`preferences.workflow_visual.positions`**；交互参照 [简道云流程设计](https://hc.jiandaoyun.com/zh_cn/doc/9049) / [节点属性](https://hc.jiandaoyun.com/doc/12424) | 设置 **`TaskTypesSettingsPage`** · Auto 模式 |
| Tab shell | planned | `saas-mobile-app/App.js` |
| Web primary operation `Button` | **`apps/web`**：左栏 **`aimlink-sidebar-hero-cta`**（**+ New Task / + Work Map / + New Project**）为蓝本；**`aimlink-web-action-buttons.scss`** 统一全局 **`type="primary"`**（排除 **`aimlink-auth-shell`** 登录提交）；token 见 **`aimlink-web-theme-scope.scss`** `:root` + **`.aimlink-pc`** | 桌面壳主操作视觉一致 |
| Web **任务 DataTable**（项目详情 + Todo List） | **`apps/web/src/components/tasks/`**：**`build-task-data-table-columns`**、**`TaskTableTitleLink`**、**`task-table-utils`**；表体 **`vouchap-web/DataTable`**；样式壳 **`aimlink-project-detail-data-table-wrap`**（全局 **`aimlink-web-project-detail-task-shell.scss`**） | 与 **`ProjectDetailPage`** / **`TasksPage`** 列表同构 |
| List row (task/project) | planned | `saas-mobile-app/src/screens/*` |
| … | … | … |

*实现每增加一个可复用块，在本表追加一行。*

---

## 5. 与 PRD 的关系

- 组件库**结构或原则**变更：更新本文档，并在 `docs/PRD.md`「变更记录」中记一行。
- 新增**跨功能的 UI 标准**（如全局触摸目标高度）：在 PRD 中增加子 REQ 或链接至本节。
