# Project detail — manual RLS & data hygiene checks (PD-250 / PD-251 / PD-252)

> **Purpose**: Repeatable manual matrix for QA / reviewers. **Supabase RLS** is the source of truth; the Web app must not assume hidden rows are impossible—verify with two accounts when in doubt.  
> **Scope**: Routes under **`/app/projects/:projectId`** (`ProjectDetailPage`).

## Preconditions

- Two **Auth** users: **A** (workspace member with project access) and **B** (workspace member **without** `project_access_grants` for the target project, or different workspace).
- At least one **project**, **lists**, **tasks**, and optional **project_asset_links** + storage object.

## PD-250 — Visibility (RLS)

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 1 | Project row | Log in as **B**; open **Projects** list | Project **not** listed if no grant (or wrong workspace). |
| 2 | Direct URL | As **B**, navigate to **`/app/projects/<id>`** of project without grant | **Not found / no access** path (see `notFoundKind`); no task rows rendered from cross-tenant data. |
| 3 | Tasks tab | As **A**, open project; confirm tasks, lists, states load | Data matches SQL for `project_id` + soft-delete `deleted_at is null`. |
| 4 | Files tab | As **A**, list files; as **B**, same URL | **B** cannot see file rows or download if RLS denies `project_asset_links` / storage. |

## PD-251 — File download URLs

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 1 | Signed URL only | As **A**, **Download** / open file | Browser opens **`createSignedUrl`** result; URL is **HTTPS** to Supabase storage with **expiry** (default **3600s** in `getAssetSignedUrl`). |
| 2 | No public URL in UI | Inspect DOM / network | No **permanent public** bucket URL shown as plain storage path for anonymous use. |
| 3 | Expiry | (Optional) Save URL, wait past expiry, reload | **403** / failed fetch; user must trigger download again. |

## PD-252 — Mutations (authorized role)

| # | Case | Steps | Expected |
|---|------|-------|----------|
| 1 | Remove file | As **A** with access, **Remove** after confirm | Soft-delete on `project_asset_links`; toast success; row disappears after reload. |
| 2 | Remove file denied | As **B** or read-only role (if policy exists) | **Error** toast; row unchanged (RLS blocks `update`). |
| 3 | Remove participant | **N/A** in current UI | No **Remove participant** control yet; when added, extend this matrix with owner vs contributor cases. |

## Evidence

Record **date**, **Supabase project ref** (or branch), **tester**, and **pass/fail** per row in your release notes or PR description.
