# App chrome (`app-chrome`)

React components that keep **`ant4-*`** layout class names aligned with the archived Aim.link desktop app, so **`aimlink-web-*.scss`** can port styles with minimal rewrites.

## Layout roles

| Component | Legacy reference | Notes |
|-----------|------------------|--------|
| `AppNavHeader` | `layouts/header` | Primary nav, workspace switcher, alerts, header search shortcut |
| `ProjectLeftRail` | Left drawer + project side menu | Filter keys: participating / owned / managed / starred / all / archived |
| `MessagesLeftRail` | Same drawer pattern | Unread / mentions / all |
| `ProjectOperatorBlock` | `operate.bar` header + second row | Title, New project, view/search placeholders |
| `TaskOperateBlock` | Task center operator row | Mirrors bar item structure |

## Dependencies

- **Router**: `react-router-dom` (`NavLink`, `Link`, `useNavigate`)
- **Ant Design 4**: `Dropdown`, `Menu`, `Input`, `Badge`, etc.
- **Workspace**: `@/context/WorkspaceContext` for IDs where needed by parents (rails are mostly presentational)

## Styling

Scoped SCSS lives beside pages under `apps/web/src/styles/` (e.g. `aimlink-web-app-shell.scss`). The app root imports them from `root.tsx` in a fixed order: theme scope → port bundles → `aimlink-web-global-polish.scss`.
