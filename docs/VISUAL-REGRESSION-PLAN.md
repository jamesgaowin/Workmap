# Visual regression plan (Web vs archived Aim.link desktop app)

## Goal

Catch unintended UI drift after refactors by comparing **v2** screens to **legacy** at the same viewport widths (1280px primary, 1024px secondary).

## Surfaces (phase 1)

1. Login (`AuthLoginPanel`) vs `login.new`
2. Project list + left rail + operator bar
3. Project detail (task list tab, overview sections)
4. Task center (list / board / time)
5. Todo
6. Messages
7. Search
8. Activity timeline + project map tab
9. Settings shell + one inner page

## Method options

- **Manual**: side-by-side browser windows, same zoom; screenshot pairs stored in a private folder (not committed).
- **Semi-automated**: Playwright `toHaveScreenshot` with a small threshold per route once baselines are approved.
- **Token diff**: when only SCSS variables change, spot-check chrome + one dense data page.

## Cadence

Run phase 1 after any change to `saas-desktop web-*.scss`, `aimlink-web-shell-layout.scss`, or `AppNavHeader` / rails / operator blocks.
