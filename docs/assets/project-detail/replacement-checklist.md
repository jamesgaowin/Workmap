# Project detail screenshot replacement checklist

Use this checklist when replacing placeholder images with real captures.

## 0) Browser/session setup

- Browser window content area: **1280x800**
- Zoom: **100%**
- Device pixel ratio: default (no emulation)
- App theme: default
- Close all popovers/tooltips/dropdowns before capture
- Wait until loading spinners disappear

## 1) Stable data preconditions

- Use the same project for all captures
- Keep at least:
  - 2+ task lists
  - 8+ tasks with mixed assignee/reviewer/state/due date
  - 2+ files
  - non-empty summary

## 2) Capture targets (replace files in-place)

1. `task-list.png`
   - Open `Task list` tab
   - Ensure left rail + control row + list rows are visible
   - Avoid scrolling to a random deep position

2. `table.png`
   - Open `Table` tab
   - Keep key columns visible (Task title / Executor / Reviewer / State / Deadline)

3. `kanban.png`
   - Open `Kanban` tab
   - Keep at least 3 columns visible if possible

4. `mind.png`
   - Open `Mind map` tab
   - Expand default tree state only (no ad-hoc manual expansion)

5. `files.png`
   - Open `Files` tab
   - Show file rows and actions in a clean idle state

6. `overview.png`
   - Open `Overview` tab
   - Keep summary + lead + participants section visible

## 3) Update notes

- Append one entry to `capture-notes.md`
- Record:
  - date
  - legacy ref branch/commit
  - v2 branch/commit
  - known tolerated diffs

## 4) Quick review before commit

- Filenames unchanged
- Resolution still 1280x800
- English UI copy
- No debug overlays/devtools in screenshot
