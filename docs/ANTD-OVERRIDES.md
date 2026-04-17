# Ant Design 4 overrides (Web)

Central places where v2 intentionally deviates from raw `antd/dist/antd.css` for **desktop web shell parity**.

## Token scope

- **`apps/web/src/styles/aimlink-web-theme-scope.scss`** — CSS variables consumed under **`.ant4-pc`** (colors, radii, nav chrome)

## Global polish

- **`apps/web/src/styles/aimlink-web-global-polish.scss`** — imported after port SCSS in `root.tsx`
  - `focus-visible` / header skip link
  - Main-column link color + underline on hover (excludes header brand and `.ant-btn`)
  - Modal density, tag/chip sizing, table header/hover, shared `border-radius: 2px` for buttons and inputs

## Port bundles (by surface)

| File | Scope |
|------|--------|
| `aimlink-web-app-shell.scss` | Header, static left drawer, sidebar rows, operator bar |
| `aimlink-web-project-port.scss` | Project list / detail / cards / tables |
| `aimlink-web-task-port.scss` | Task center |
| `aimlink-web-todo-port.scss` | Todo |
| `aimlink-web-news-port.scss` | Messages |
| `aimlink-web-dynamic-port.scss` | Activity + tabs shell |
| `aimlink-web-settings-port.scss` | Settings |

## Chunk size / CSS

- Full `antd.css` remains loaded in `main.tsx` for stability; optional future work: on-demand styles or route-level SCSS splits (`batch3-94`).

## Toasts (convention)

- Prefer **`Action failed: {detail}`** for API errors and **`Done.`** / **`Saved.`** / **`Created.`** for success when touching many call sites in one pass. Incremental refactors should align new code to this pattern.
