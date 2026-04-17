# Project detail golden screenshots (PD-001)

This folder stores baseline images used for Project Detail parity reviews.

## Required files

- `task-list.png`
- `table.png`
- `kanban.png`
- `mind.png`
- `files.png`
- `overview.png`

**Status**: The six files above are checked in as **1280×800 placeholder PNGs** (English labels). Replace them with real captures when you run the baseline pass; keep the same filenames.

## Capture rules

- Resolution: **1280x800**
- Browser zoom: **100%**
- Theme: default app theme
- Data: use a stable seed project (same title/lists/tasks between runs)
- Before capture: finish loading, close all popovers/tooltips/dropdowns

## Naming for reruns

When refreshing baseline, keep the canonical names above and add a sidecar note in `capture-notes.md` with:

- capture date
- legacy ref branch/commit
- v2 branch/commit
- known tolerated diffs (font rasterization, scrollbar width)

## Replace placeholders with real captures

- Follow `replacement-checklist.md` for step-by-step tab capture flow.
