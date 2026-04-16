# Ant Design 4 overrides (Web)

Central places where v2 intentionally deviates from raw `antd/dist/antd.css` for **pc4.0 parity**.

## Token scope

- **`apps/web/src/styles/saas-pc4-theme-scope.scss`** — CSS variables consumed under **`.ant4-pc`** (colors, radii, nav chrome)

## Global polish

- **`apps/web/src/styles/saas-pc4-global-polish.scss`** — imported after port SCSS in `root.tsx`
  - `focus-visible` / header skip link
  - Main-column link color + underline on hover (excludes header brand and `.ant-btn`)
  - Modal density, tag/chip sizing, table header/hover, shared `border-radius: 2px` for buttons and inputs

## Port bundles (by surface)

| File | Scope |
|------|--------|
| `saas-pc4-app-shell.scss` | Header, static left drawer, sidebar rows, operator bar |
| `saas-pc4-project-port.scss` | Project list / detail / cards / tables |
| `saas-pc4-task-port.scss` | Task center |
| `saas-pc4-todo-port.scss` | Todo |
| `saas-pc4-news-port.scss` | Messages |
| `saas-pc4-dynamic-port.scss` | Activity + tabs shell |
| `saas-pc4-settings-port.scss` | Settings |

## Chunk size / CSS

- Full `antd.css` remains loaded in `main.tsx` for stability; optional future work: on-demand styles or route-level SCSS splits (`batch3-94`).

## Toasts (convention)

- Prefer **`Action failed: {detail}`** for API errors and **`Done.`** / **`Saved.`** / **`Created.`** for success when touching many call sites in one pass. Incremental refactors should align new code to this pattern.
