# App chrome (`app-chrome`)

React components that keep **`aimlink-*`** layout class names aligned with the archived Aim.link desktop app, so **`aimlink-web-*.scss`** can port styles with minimal rewrites.

## Layout roles

| Component | Legacy reference | Notes |
|-----------|------------------|--------|
| `AppNavHeader` | `layouts/header` | Primary nav, workspace switcher, alerts, header search shortcut |
| `ProjectLeftRail` | Left drawer + project side menu | **`aimlink-sidebar-hero`** + **New Project** (`aimlink-sidebar-hero-cta`); filter keys: participating / owned / managed / starred / all / archived |
| `MessagesLeftRail` | Same drawer pattern | Unread / mentions / all |
| `TasksLeftRail` | Todo (**`TasksPage`**) left drawer | **`aimlink-sidebar-hero`** + **New Task**；**My Todo** + nested **Pending Execute / Review / Assign** + workspace views |
| `ProjectOperatorBlock` | `operate.bar` header + second row | Title + view/search placeholders (**New Project** in left rail) |
| `TaskOperateBlock` | Task center operator row | Bar items (**New Task** in `TasksLeftRail` hero) |

## Dependencies

- **Router**: `react-router-dom` (`NavLink`, `Link`, `useNavigate`)
- **Ant Design 4**: `Dropdown`, `Menu`, `Input`, `Badge`, etc.
- **Workspace**: `@/context/WorkspaceContext` for IDs where needed by parents (rails are mostly presentational)

## Styling

Scoped SCSS lives beside pages under `apps/web/src/styles/` (e.g. `aimlink-web-app-shell.scss`). The app root imports them from `root.tsx` in a fixed order: theme scope → port bundles → `aimlink-web-global-polish.scss` → `aimlink-web-ui-data-tag.scss` → `aimlink-web-action-buttons.scss` (global `Button type="primary"` parity with left-rail **`aimlink-sidebar-hero-cta`**; sign-in shell excluded).
