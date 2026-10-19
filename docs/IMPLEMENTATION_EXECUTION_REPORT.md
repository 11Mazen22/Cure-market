# ANTIGRAVITY ARGON — MASTER IMPLEMENTATION EXECUTION REPORT

**Execution Date:** 2026-10-17  
**Implementation Workspace:** `I:\White-template-Implementation-Isolated`  
**Primary Repository (Preserved Read-Only):** `I:\White-template`  
**Argon Redesign Source (Preserved Read-Only):** `I:\White-template-App-Redesign-Isolated`  
**Master Audit Reference (Preserved Read-Only):** `I:\White-template-Master-Audit-Isolated`  
**Authorized Supabase Project:** `gntpxffonjvnvadjclpl` (`Motahheda Pharmacy`)

---

## 1. Executive Summary

This report documents the end-to-end execution of the **Antigravity Argon Master Remediation & Commercial Readiness Run** across the White-Template commerce platform (`I:\White-template-Implementation-Isolated`) and the authorized live Supabase project (`gntpxffonjvnvadjclpl`).

Every phase in the execution contract was executed with strict workspace isolation, zero Git operations, zero exposure of secrets or PII, and strict adherence to the database recovery gate:

1. **Phase 0 — Sanitized Implementation Baseline & Argon Integration**:
   - Created a sanitized implementation workspace at `I:\White-template-Implementation-Isolated`; the sanitization scope covers `.env*`, `.mcp.json`, `credentials.json`, `google-services.json`, `.temp`, non-redactable debug scripts, `node_modules`, and build/verification caches (`21` sensitive/generated path patterns in total).
   - Recorded a 1,504-file SHA-256 baseline manifest at `docs/baseline_file_hashes_2026-10-17.json`; the sanitization sweep continued after the manifest was captured, so the removed leftovers appear as intended `missing` entries in `docs/change_inventory_2026-10-17.json` (§4.5).
   - Backed up pre-merge files to `%LOCALAPPDATA%\WhiteTemplate-Backups\20261017-pre-argon-merge\` and integrated all **47 files** (`4` added, `43` modified) from `I:\White-template-App-Redesign-Isolated` with `47/47` SHA-256 verification.
2. **Phase 1 — Backup & Recovery Verification Gate (`D3`)**:
   - Verified the local Supabase Storage archive at `%LOCALAPPDATA%\WhiteTemplate-Backups\20261017-151911\` across all 4 buckets: **`22 / 22` files (`6,178,281` bytes), `0` missing files, `0` size mismatches, `22/22` SHA-256 hash matches**.
   - Confirmed that a full PostgreSQL database dump (`pg_dump`) and test restore (`pg_restore`) remain blocked on the host workstation because Docker Desktop is not installed and the temporary CLI login role (`cli_login_postgres`) lacks `SELECT` privileges on 37 legacy tables where `PUBLIC` grants were previously revoked.
   - **Enforced the Hard Recovery Gate**: Because a verified database dump and test restore are not yet available, **no destructive business data deletion was executed on the live project**. Instead, a recovery-gated, transaction-safe reset and neutral demo seed package was authored at `supabase/seed/merchant_clean_reset_and_demo_seed.sql`.
3. **Phase 2 — Live Database & Edge Function Security Remediation (`E1–E6`)**:
   - Applied migration `20261017201000_complete_security_definer_rls_and_acl_hardening.sql` to `gntpxffonjvnvadjclpl`:
     - Hardened `pg_default_acl` in `public` for role `postgres` so newly created functions no longer grant `EXECUTE` to `PUBLIC`/`anon` (`{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`).
     - Reduced `anon`-executable `SECURITY DEFINER` RPCs in `public` from **`63` → `5`** (preserving only the 5 anonymous storefront catalog/search RPCs: `get_catalog_light`, `get_popular_searches`, `search_products`, `search_products_fuzzy`, and `validate_inventory`).
     - Retargeted **38 `public` RLS policies** and **6 `storage.objects` policies** from `{public}` to `TO authenticated` so revoking `anon` on role-helper functions (`is_manager`, `is_admin`, `is_driver`, `current_app_role`, `has_permission`) does not break anonymous storefront reads on `products`, `promotions`, or `promotion_products`.
     - Fixed internal authorization vulnerabilities in `public.broadcast_notification` (`SEC-002` — replaced user-mutable `user_metadata->>'role'` check with `public.is_manager(auth.uid())`), `public.notification_unread_count` (`SEC-004`), `public.reserve_inventory` (`SEC-003`), and all 5 role-helper functions (preventing cross-user UUID enumeration).
     - Pinned `SET search_path = public, pg_temp` on the 2 remaining non-extension functions (`set_updated_at`, `update_updated_at_column`), reducing mutable `search_path` functions in `public` (excluding `pg_trgm`) from **`2` → `0`**.
   - Updated `supabase/config.toml` (`[functions.process-return] verify_jwt = true`) and deployed `process-return` (Version `8`, `ACTIVE`, `verify_jwt = true`) to `gntpxffonjvnvadjclpl`.
4. **Phase 3 — Database Migration Reconciliation (`D1`)**:
   - Extracted the complete verbatim SQL statements for 6 of the 7 remote-only migrations directly from `supabase_migrations.schema_migrations.statements` on `gntpxffonjvnvadjclpl` (`51,339` bytes of original DDL) and reconstructed the 7th (`20261013000000_retire_prescription_order_gating`) from live catalog inspection.
   - Consolidated all 7 remote-only migrations into an idempotent, replay-safe forward migration (`supabase/migrations/20261017200000_reconcile_remote_only_migrations.sql`) applied and recorded in `supabase_migrations.schema_migrations`.
5. **Phase 4 — Auth User Lifecycle Foreign Keys (`D2` / `DB-002`)**:
   - Applied migration `20261017202000_remediate_auth_users_blocking_fks.sql` to `gntpxffonjvnvadjclpl`, converting all **13 blocking (`NO ACTION` / `RESTRICT`) foreign keys** referencing `auth.users(id)` to explicit `ON DELETE SET NULL` (10 audit/order/staff columns, dropping `NOT NULL` where required on `audit_logs.actor_id` and `prescriptions.user_id`) or `ON DELETE CASCADE` (3 user-owned tables: `prescription_drafts`, `saved_items`, `user_sessions`).
   - Live verification confirmed **`0` blocking foreign keys** remain on `auth.users(id)` (`38` `CASCADE`, `42` `SET NULL`).
6. **Phase 5 — White-Label Configuration Model B (`W1–W3`)**:
   - Unified White-Label configuration across `@pharmacy/design-tokens`, `apps/shopper-native/src/config/merchantConfig.ts`, `apps/shopper-web/src/config/merchantConfig.ts`, and `merchant.config.example.json`.
7. **Phase 6 & 7 — Argon Native Verification, Web Console Gate & API Hardening**:
   - Verified `packages/design-tokens` (`tsc --noEmit` exit `0`), `packages/ui-native` (`tsc --noEmit` exit `0`), and `apps/shopper-native` (`tsc --noEmit` exit `0`; Jest **12 suites / 162 tests passed**).
   - Replaced all **33 `console.*` calls across 17 files** in `apps/shopper-web/src/` with a structured, PII-redacting logger (`apps/shopper-web/src/lib/logger.ts`). Verified `node scripts/check-no-console.mjs` exits `0`, `tsc -p tsconfig.json --noEmit` exits `0`, and `vite build` succeeds (`4,052` modules transformed).
   - Hardened `apps/api/src/modules/branches/branches.service.ts` and `branches.controller.ts` with strict Zod allowlists (`CreateBranchSchema`, `UpdateBranchSchema`) and clamped pagination (`skip >= 0`, `1 <= take <= 100`), remediating `SEC-011`.

---

## 2. Summary of Applied Live Database & Edge Function Changes

| Target | Artifact / Migration Version | Status on `gntpxffonjvnvadjclpl` | Verified Outcome |
| :--- | :--- | :--- | :--- |
| `supabase_migrations.schema_migrations` | `20261017200000_reconcile_remote_only_migrations.sql` | **APPLIED & RECORDED** | Reconciles all 7 remote-only migrations (`20261001091651` through `20261013000000`) into source control |
| `public` ACLs, RPCs, RLS & `storage.objects` | `20261017201000_complete_security_definer_rls_and_acl_hardening.sql` | **APPLIED & RECORDED** | `anon` `SECURITY DEFINER` RPCs: `63 → 5`; mutable `search_path`: `2 → 0`; `postgres` default function ACL hardened; 38 `public` + 6 `storage` policies retargeted `TO authenticated` |
| `auth.users(id)` Foreign Keys | `20261017202000_remediate_auth_users_blocking_fks.sql` | **APPLIED & RECORDED** | Blocking (`NO ACTION` / `RESTRICT`) FKs on `auth.users(id)`: `13 → 0` (`38` `CASCADE`, `42` `SET NULL`) |
| Edge Function `process-return` | `supabase/config.toml` + `supabase functions deploy process-return` | **DEPLOYED (v8, ACTIVE)** | `verify_jwt: true` confirmed via `supabase functions list` |
| `cron.job` (`6, 7, 9, 10, 11`) | Paused in Phase C1.5 | **VERIFIED INACTIVE** | All 5 legacy Edge Function / webhook Cron jobs remain `active = false` |

---

## 3. Complete Inventory of Files Created or Modified in `I:\White-template-Implementation-Isolated`

### 3.1 Database Migrations, Config & Seed Files (5 files)
- `supabase/config.toml` (Modified — added `[functions.process-return] verify_jwt = true`)
- `supabase/migrations/20261017200000_reconcile_remote_only_migrations.sql` (Added — 51,339 bytes)
- `supabase/migrations/20261017201000_complete_security_definer_rls_and_acl_hardening.sql` (Added)
- `supabase/migrations/20261017202000_remediate_auth_users_blocking_fks.sql` (Added)
- `supabase/seed/merchant_clean_reset_and_demo_seed.sql` (Added — recovery-gated clean merchant reset & demo catalog seed)

### 3.2 White-Label Configuration & Web/API Remediation (22 files)
- `merchant.config.example.json` (Added — canonical Model B merchant configuration template)
- `apps/shopper-web/src/config/merchantConfig.ts` (Added — unified web White-Label configuration loader)
- `apps/shopper-web/src/lib/logger.ts` (Added — structured, PII-redacting logger for `shopper-web`)
- `apps/shopper-web/src/app/providers/AuthProvider.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/components/ErrorBoundary.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/api/adminSupabaseApi.ts` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/api/googleSheetsApi.ts` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/components/FastProductEntry.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/components/NotificationsManager.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/components/OrdersManager.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/components/PrescriptionsManager.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/components/StaffManager.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/components/UsersManager.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/admin/hooks/useAdminMutations.ts` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/catalog/hooks/useSearchTracking.ts` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/features/orders/components/SpecialOrderDialog.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/lib/notificationSound.ts` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/pages/Checkout.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/pages/Login.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/shopper-web/src/pages/Profile.tsx` (Modified — migrated `console.*` to `logger`)
- `apps/api/src/modules/branches/branches.service.ts` (Modified — `SEC-011` Zod allowlist & pagination bounds)
- `apps/api/src/modules/branches/branches.controller.ts` (Modified — pagination query parsing & error propagation)
- `apps/api/src/modules/branches/branches.service.spec.ts` (Added — unit tests for `SEC-011`)

### 3.3 Integrated Argon Shopper Redesign Files (47 files: 4 added, 43 modified)
- Full 47-file manifest and SHA-256 verification documented in `docs/APP_REDESIGN_INTEGRATION_REPORT.md`.

### 3.4 Execution & Verification Documentation (8 files)
- `docs/baseline_file_hashes_2026-10-17.json`
- `docs/IMPLEMENTATION_EXECUTION_REPORT.md`
- `docs/SECURITY_REMEDIATION_REPORT.md`
- `docs/BACKUP_AND_RECOVERY_VERIFICATION.md`
- `docs/DATABASE_MIGRATION_RECONCILIATION.md`
- `docs/WHITE_LABEL_MERCHANT_SETUP.md`
- `docs/APP_REDESIGN_INTEGRATION_REPORT.md`
- `docs/RELEASE_READINESS_CHECKLIST.md`

---

## 4. Session 2 (2026-10-18) — Post-Audit Verification, White-Label Batch 2 & Full Gate Re-Runs

This section records the second execution block: after the independent re-audit published its
findings, the workspace was restored to a fully runnable state (dependencies had been sanitized
away), the white-label neutralization was completed, and every quality gate in the workspace was
re-executed on the final tree. **No live database, ACL, policy, cron, or edge-function change was
made in this block — live access remained read-only SELECT/catalog queries only** (§4.6).

### 4.1 Environment & dependency restoration

| Step | Command / Detail | Result |
| :--- | :--- | :--- |
| Root install | `npm ci` at repository root (I: drive) | `added 1628 packages in 39m`; npm `allow-scripts` policy skipped 4 postinstall scripts (`R-05`) |
| API install | `npm ci` in `apps/api` | `added 849 packages in 30m`; `allow-scripts` skipped 9 scripts incl. `prisma`/`@prisma/client` (`R-05`) |
| Prisma client | `npx prisma generate` in `apps/api` | generated client present at `apps/api/node_modules/.prisma/client` (prerequisite for the Jest run) |

During the initial reinstall a **concurrent-install race was detected** (a duplicate npm invocation
running against the same tree). The duplicate was terminated before either process could interleave
writes into `node_modules`; installs were then run strictly sequentially (root → `apps/api`). All
downstream gates (§4.2) pass on the resulting trees — no residual install corruption was observed.

Note: the template's own `.npmrc` (unchanged vs baseline) sets `cache=./tmp-npm-cache`, so `npm ci`
creates generated cache directories inside the workspace; see §4.5.

### 4.2 Full gate re-runs (final tree)

| Gate | Command | Result |
| :--- | :--- | :--- |
| design-tokens typecheck | `npx tsc -p packages/design-tokens/tsconfig.json --noEmit` | exit `0` |
| ui-native typecheck | `npx tsc -p packages/ui-native/tsconfig.json --noEmit` | exit `0` |
| shopper-native typecheck | `npx tsc -p apps/shopper-native/tsconfig.json --noEmit` | exit `0` (final tree) |
| shopper-web typecheck | `npx tsc -p apps/shopper-web/tsconfig.json --noEmit` | exit `0` (final tree; follows the `seo.ts` unused-const fix, `A-03`) |
| api typecheck | `npx tsc -p tsconfig.json --noEmit` in `apps/api` | exit `0` (executed **after** the §4.3 prompt edit) |
| console gate | `node scripts/check-no-console.mjs` | exit `0` — "No console statements found in src." |
| white-label gate | `node scripts/check-white-label.mjs` | exit `0` — 30 strict surfaces PASS; `app.json extra.merchant` PASS; build-identity INFO; 2 backlog WARNs (native locales) |
| shopper-native tests | `npx jest --runInBand` in `apps/shopper-native` | **`12/12` suites, `162/162` tests, exit `0`** — 156.6 s, re-run **after** all batch-2 native edits |
| api tests | `npx jest --detectOpenHandles --forceExit` in `apps/api` | **`7/7` suites, `38/38` tests, exit `0`** — 1269.249 s |
| web production build | `npx vite build` in `apps/shopper-web` | exit `0` — ✓ built in 6m 46s (87 emitted assets + `index.html`) |

**Evidence logs (workstation temp, not shipped):** `npm-ci-root.log`, `npm-ci-api.log`,
`vite-build.log`, `api-jest.log`, `jest-native2.log`.

**Timing nuance (reported honestly):** the API Jest run was executed *before* the single-line
`promotion-copilot.service.ts` prompt neutralization (§4.3). No spec covers the `promotion-copilot`
module (the API suite comprises 7 spec files), so the post-edit regression evidence for that change
is the `apps/api` typecheck (exit `0`, re-run afterwards). The shopper-native Jest run was executed
*after* all native edits, so it is the authoritative regression evidence for batch 2.

The root `package.json` `lint` script aggregates `typecheck` + `check-no-console` +
`check-white-label` (definition verified; all constituent gates green above).

### 4.3 White-label batch 2 (79 replacements / 23 files)

Applied with a temporary exact-literal operations runner (per-operation occurrence-count assertions;
all-or-nothing per file, EOL-normalized) — tooling kept outside the repository. Files touched:

- **Web (17):** `styles/theme.css`, `services/shopperOrdersApi.ts`, `services/branchesApi.ts`,
  `app/orders.ts`, `app/data.ts`, `app/catalog.ts`, `app/components/FilterSidebar.tsx`,
  `app/components/AppBootstrapOverlay.tsx`, `app/i18n/translationData.ts`,
  `app/pages/SuspensionLearnMore.tsx`, `app/pages/SuspendedPage.tsx`, `app/pages/ProductDetails.tsx`,
  `app/pages/SpecialOrders.tsx`, `app/pages/About.tsx`, `app/pages/AboutMobile.tsx`,
  `app/auth/AuthLayout.tsx`, `app/admin/AdminLayout.tsx`.
- **Native (3):** `features/delivery/branches/data.ts` (branch names config-driven; phones →
  `01000000000` / `201000000000`), `data/branchAddresses.ts`, `features/auth/api.ts`
  (`APP_LINK_BASE` fallback → `https://example.com`, `WL-013`).
- **Design-tokens (3):** `src/semantic.ts`, `src/legacy.ts`, `src/index.ts` (comments only).

Plus a single-line prompt neutralization in
`apps/api/src/modules/promotion-copilot/promotion-copilot.service.ts` (edited directly, not via the
batch runner). A docs batch updated `docs/REMAINING_BLOCKERS_AND_RISKS.md` (4 replacements). Full
findings table: `WL-001…WL-014` in `WHITE_LABEL_MERCHANT_SETUP.md` §10.

Gate expansion: `scripts/check-white-label.mjs` now enforces **30 strict files** (demo surfaces +
design-token comments; `data.ts` promoted from SOFT): strict patterns include
`/united\s*pharmacies/i`, `/صيدليات المتحدة/`, `/unitedpharmacy\.net/i`, `/gntpxffonjvnvadjclpl/`.
SOFT (WARN-only): native `i18n/locales/ar.json` + `en.json` — the only remaining copy surface
(`WL-007` residual). Internal functional identifiers (`united-pharmacies-*` keys, `UNITED10`
promo codes, MMKV keys) are intentionally not matched and are recorded as accepted (`WL-014`).

**Superseded 2026-10-18 (session 3):** the native locales were rebranded and the internal identifiers
were renamed — see §4.8.

### 4.4 Security redaction sweep (`SEC-019`)

- All bearer-JWT and user-PII occurrences in `apps/api/test_*.js` were replaced with redaction
  placeholders (`<redacted-jwt>`, `<redacted-uuid>`, `// <redacted-user-email>`) — 13 markers
  across 8 files; the files' remaining content (non-secret project URL) is retained so the scripts
  stay traceable as evidence.
- Post-edit scan of `apps/api/test_*.js`: `eyJ` (JWT prefix) → **0 hits**; the only email-shaped
  string is the synthetic `test_…@example.com`; the six `gntpxffonjvnvadjclpl.supabase.co` URLs
  are the non-secret authorized project endpoint.
- Non-redactable debug leftovers (`check_users.js`, `test_supabase*.js` — 7 files) are absent from
  the final tree; they appear as intended `missing` entries in §4.5.
- Token rotation remains an **operator action** (`R-10`); the original repositories' push history
  is `UNVERIFIED` (`SEC-019`).

### 4.5 Baseline-vs-current change inventory (`docs/change_inventory_2026-10-17.json`)

Recomputed by hashing every file listed in `docs/baseline_file_hashes_2026-10-17.json`:

**`baselineCount=1504 · unchanged=1298 · modified=104 · missing=102 · added=3010`**

- **Modified (104):** shopper-native 44 · shopper-web 41 · api 11 (branches service/controller,
  promotion-copilot, 8 redacted `test_*.js`) · design-tokens 3 · ui-native 2 ·
  `supabase/config.toml` 1 · root `package.json` 1 (`lint` addition) ·
  `docs/SECURITY_REMEDIATION_REPORT_2026-10-17.md` 1 (superseded note).
- **Missing (102) — intended sanitization removals only:** `apps/shopper-native/dist-verify/*` 69 ·
  `supabase/.temp/*` (+ native mirror) 15 · debug leftovers (`check_users.js`, `test_supabase*.js`)
  7 · verification outputs (`tsc-*`, `expo_output.txt`, `hermes-error.txt`, `listfiles.err`,
  `showconfig.txt`) 8 · sensitive files (`credentials.json`, `google-services.json`, `assets.7z`)
  3. The baseline manifest was captured before the final sanitization sweep, so these appear as
  `missing`; their absence is the intended sanitized state.
- **Added (3010) — dominated by generated artifacts:** `tmp-npm-cache/**` 2972 (root + app-level
  caches created by `npm ci` per the template `.npmrc` `cache=./tmp-npm-cache`; `.npmrc` itself is
  unchanged vs baseline) · `graphify-out` cache 11 · docs 14 · `supabase/` 5 ·
  `scripts/check-white-label.mjs` 1 · new sources 7 (`merchant.config.example.json`,
  `branches.service.spec.ts`, native `merchantConfig.ts` + `whiteLabel.test.ts`, web
  `merchantConfig.ts` + `logger.ts`, design-tokens `whiteLabel.ts`).

### 4.6 Live database re-check (read-only, 2026-10-18)

SELECT-only catalog re-queries (no writes) reproducing the audit rows `A-04…A-13`:

| Check | Result |
| :--- | :--- |
| Non-extension `public` functions with unpinned/mutable `search_path` | **0** |
| `storage.objects` policies targeting `{public}` | **1** — `product-images: public read` |
| `anon`-executable `SECURITY DEFINER` functions in `public` | **5** — public catalog/search RPCs only |
| Gate function bodies | `broadcast_notification` + `notification_unread_count` contain the `is_manager` gate; `reserve_inventory` contains the `auth.uid()` guard |

No drift vs the 2026-10-17 audit. Release gates remain **DENIED** (`COMMERCIAL_RELEASE_GATE.md`,
re-affirmed 2026-10-18); blockers `B-01…B-05` and risks `R-01`, `R-10` are unchanged and documented
in `REMAINING_BLOCKERS_AND_RISKS.md`.

### 4.7 Local test enablement (2026-10-18, post-session-2)

Symptom: the web storefront aborted at boot with the error-boundary page
“Supabase authentication is not configured. Add VITE_SUPABASE_URL and
VITE_SUPABASE_ANON_KEY.” The sanitized workspace has no `.env*` files, and
`apps/shopper-web/src/lib/supabaseClient.ts` fails closed when either variable
is missing (by design).

Action (local only — no source, remote, or deployment changes):

| File (gitignored) | Contents |
| :--- | :--- |
| `apps/shopper-web/.env.local` | `VITE_SUPABASE_URL` + public anon key for the authorized project; `VITE_API_BASE=http://localhost:4000`; `VITE_SITE_URL=http://localhost:5173`; optional integrations blank |
| `apps/shopper-native/.env.local` | `EXPO_PUBLIC_SUPABASE_URL` + public anon key; push off; `EXPO_PUBLIC_APP_LINK_BASE` neutral placeholder |

The anon/publishable key is a public client key (RLS-restricted), not a
production secret; the `service_role` key and database credentials remain
absent. Both files are covered by `.gitignore` and are not part of the template
export or the change inventory.

Verification:

| Check | Command | Result |
| :--- | :--- | :--- |
| Vite env resolution | `node -e "import('vite').then(v=>{const e=v.loadEnv('development',process.cwd(),'');console.log(!!e.VITE_SUPABASE_URL,(e.VITE_SUPABASE_ANON_KEY||'').length)})"` (in `apps/shopper-web`) | URL set; anon key present (len 208); site/API base correct — **PASS** |
| Production rebuild | `npm run build` (in `apps/shopper-web`) | **exit 0**, 54.83 s, 4059 modules, 87 assets |
| Env inlining | `Select-String dist/assets/*.js -Pattern '<project-ref>.supabase.co'` | 1 hit — `assets/index-CgtwjwQB.js` — **PASS** |
| White-label gate | `node scripts/check-white-label.mjs` | **exit 0** — 31 PASS lines, 0 FAIL, 2 known SOFT WARNs (native locale copy, `WL-007`) |

Impact: the web app can be smoke-tested locally against the live project. Any UI
submission writes real data, so testing stays read-mostly until staging
(`B-02`) exists. No gate verdicts, audit findings, blockers, or risks change;
`docs/local-development.md` records the local env exception and the live-data
warning.

### 4.8 Full white-label rebrand — Cure Market (2026-10-18, session 3)

User directive: remove the live merchant's identity (United Motahheda / United Pharmacies) from the
template completely — imagery, names, domains, and app identity — and replace it with a different
pharmacy brand. No production, deployment, or database changes were made; this is template source
only.

**New identity** (the canonical neutral default already in `@pharmacy/design-tokens`):
`Cure Market` / `كيور ماركت` — teal `#0E7E74`, deep `#085B54`, accent `#D97706`; support
`support@example.com`; site `https://example.com`.

**Assets replaced** (generated from vector sources with headless Edge + ffmpeg; identical
dimensions, or 2× with identical aspect for the two lockup/mark files):

| Asset | Dimensions |
| :--- | :--- |
| `assets/brand/logo.png` + `apps/shopper-native/app/assets/logo.png` | 542×830 (2× of 271×415) |
| `assets/brand/mark.png` | 512×512 (2× of 256×256) |
| `assets/brand/hero-logo.png` | 1280×720 |
| `assets/brand/hero-icon.png` | 319×266 |
| `assets/brand/about-icon.png` | 227×174 |
| `assets/web/favicon-16x16.png`, `favicon-32x32.png`, `favicon.ico` | 16×16, 32×32, 32×32 |
| `assets/web/apple-touch-icon.png` | 180×180 |
| `assets/web/android-chrome-192x192.png` / `-512x512.png` | 192×192 / 512×512 |
| `apps/shopper-native/assets/app-icon.png` | 1024×1024 |
| `apps/shopper-native/assets/adaptive-icon-foreground.png` | 1024×1024 (transparent glyph; adaptive background `#0E7E74`) |
| `apps/shopper-native/assets/brand-mark.png` | 196×196 (transparent glyph for `AppLogo`) |
| `apps/shopper-native/assets/splash-logo.png` | 1280×720 |
| `apps/shopper-native/assets/splash-mark.png` | 1284×2778 |
| `apps/shopper-native/assets/splash-video.mp4` | 720×1280, 3.3 s, H.264 (~33 KB) |
| `apps/shopper-web/src/assets/pharmacy-*.jpg` (6 files) | exact original dimensions (1024×576, 700×420, 760×360, 500×576, 2048×1155, 476×846) |

Store photography was replaced with branded vector illustrations (no photo generator is available in
this environment); a merchant can drop in real photography at the same dimensions later.

**Identity / text / config changes:**

- `apps/shopper-native/app.json` + stale root `app.json`: `expo.name` → `Cure Market`; slug →
  `cure-market`; iOS bundle / Android package → `com.curemarket.app`; App Link hosts →
  `www.example.com`; adaptive-icon background → `#0E7E74`; removed `owner: united-baqy` and
  `extra.eas.projectId`.
- `assets/web/site.webmanifest`: `Cure Market` / `CM` / theme `#0E7E74`; `assetlinks.json`:
  `com.curemarket.app` + release-cert placeholder.
- Native locales (`ar.json` / `en.json`): all live brand names, support email, and promo code
  replaced; Arabic grammar corrections (`كيور ماركت هو منصة…`, `كيف يجمع كيور ماركت…`,
  `لن يكون كيور ماركت مسؤولاً…`, `خدماته`).
- Promo: `UNITED10` → `WELCOME10` (web `pricing.ts`/`config.ts`, native `pricing.ts`/
  `useApplyCoupon.ts`, locales). The live DB coupon row and applied migration comments are untouched.
- API: CORS allow-list in `main.ts` and `location-broadcast.gateway.ts` is now env-driven
  (`CORS_ORIGINS`, comma-separated) with localhost defaults — no merchant domain in source.
- `supabase/functions/email-webhook/index.ts`: sender, logo URL, subjects, body text, and colors
  rebranded (source only — **not deployed**; the live function still sends the old brand until an
  authorized redeploy).
- `apps/api/prisma/seed.ts` + `database/seed_branches_and_zones.sql`: branch names → `كيور ماركت` /
  `Cure Market`; root `SUPABASE_FUZZY_SEARCH.sql`, `database/performance_indexes.sql`, and
  `database/supabase_indexes.sql` header comments rebranded.
- Web sitemap generator default URL → `https://example.com` (was the live domain).
- Internal identifiers renamed: `united-*` / `united-pharmacies-*` storage keys → `curemarket-*`;
  i18n event `united:i18n-warning` → `curemarket:i18n-warning`; MMKV/query-cache keys renamed.
  This resets persisted carts/sessions on existing installs — acceptable for a fresh template; do
  not roll this onto an existing live deployment without a state-migration plan.
- Root package name `pharmacy-motahheda-monorepo` → `cure-market-monorepo`; root docs
  (README, project handbook, roadmap, performance guide, native mission/blueprint) retitled.
- Removed stale brand-bearing artifacts: `apps/shopper-native/build.json` (old EAS record),
  `driver_home.png` (old UI screenshot), `graphify-out/` cache, `apps/shopper-web/result.txt`,
  `docs/apple-touch-icon.png` (stray old logo, unreferenced), root `fix-rx.js`, and 26 one-off
  `apps/api` debug scripts referencing the old workspace/branches. All are recoverable from the
  preserved original workspaces.

**Verification (all run in `I:\White-template-Implementation-Isolated`):**

| Check | Command | Result |
| :--- | :--- | :--- |
| White-label gate | `node scripts/check-white-label.mjs` | **exit 0** — 31 PASS, 0 FAIL, no backlog WARN |
| Residual scan (shipped tree) | UTF-8 workspace walk (apps, packages, supabase, scripts, root) | 5 hits — 3 gate pattern definitions (intentional), 1 gitignored CLI state file, 1 applied-migration comment |
| Web typecheck | `npm run typecheck` | **exit 0** |
| Native typecheck | `npx tsc --noEmit` in `apps/shopper-native` | **exit 0** |
| API typecheck | `npx tsc -p tsconfig.json --noEmit` in `apps/api` | **exit 0** |
| Console gate | `node scripts/check-no-console.mjs` | **exit 0** |
| Web build | `npm run build` in `apps/shopper-web` | **exit 0** — 4 m 5 s; dist text scan 79 files, 0 legacy-identity/project-ref hits; new hashed assets present |
| Native tests | `npx jest --ci --runInBand` in `apps/shopper-native` | **exit 0** — 12/12 suites, 162/162 tests |
| API tests | `npx jest --ci --runInBand --forceExit` in `apps/api` | **exit 0** — 7/7 suites, 38/38 tests (450.8 s; ts-jest ESM compile is slow on this host) |
| Expo config | `npx expo config --type public --json` | `Cure Market` / `cure-market` / `com.curemarket.app`; adaptive `#0E7E74`; `extra` contains only `merchant` |
| Dev-server smoke | Vite on `:5182` + `Invoke-WebRequest` | HTML `200`, title `Cure Market — Online Store`; `/src/main.tsx` `200` (12,754 B); no stderr |

**Intentionally retained internal references (not shipped):**

| Location | Content | Rationale |
| :--- | :--- | :--- |
| `scripts/check-white-label.mjs` | forbidden-pattern definitions | the gate must keep detecting the live identity |
| `supabase/.temp/linked-project.json` | live project ref/name | gitignored Supabase CLI link state |
| `supabase/migrations/20260728090000_coupons.sql` | `UNITED10` comment | applied migration; editing changes checksums |
| `supabase/recovery_baseline/**` | legacy data/PII archive | evidence; must not be modified |
| `docs/**` (12 files) | historical audit findings | audit evidence; not app surfaces |
| Live Supabase edge functions | old-brand email templates | require authorized redeploy (`B-04`) |

**Unchanged:** no DB writes, migrations, deploys, or pushes. `B-01`…`B-05`, `R-01`, and `R-10`
remain open; all gates stay **DENIED**. Local `.env.local` files remain gitignored and unchanged.

### 4.9 Session-3 continuation (2026-10-18) — straggler closure, gate hardening, security prep

Continuation of §4.8 after follow-up verification found additional non-shipped identity stragglers and
gaps the gate did not yet cover. Same constraints: no live change, no deploy, no push.

**Identity stragglers closed:**

- `apps/shopper-native/app.json`: slug `united-pharmacy` → `cure-market`; EAS `owner` and
  `extra.eas.projectId` removed; `extra` now carries only the neutral `merchant` block.
- `apps/shopper-native/google-services.json`: replaced with a **neutral placeholder**
  (`REPLACE_WITH_*` values, `com.curemarket.app`); the old Firebase project values/API key are gone.
  Merchants must generate their own Firebase config (`WHITE_LABEL_MERCHANT_SETUP.md` §5.2).
- Dev tooling: `setup-emulator.ps1` (brand header, `Pixel_7_API34` AVD name, legacy absolute
  `I:\United-Motaheda\…` path → `$PSScriptRoot`), `start-with-emulator.bat` header.
- `Code.gs` (root Apps Script): 6 brand strings → Cure Market.
- `assets/web/.well-known/assetlinks.json` → `com.curemarket.app`; `email-webhook` source +
  `notification-worker/README.md`, native `MISSIONS.ar.md` / `PRODUCT_BLUEPRINT.md`,
  `20260517_pharmacy_schema.sql` comment; internal `caremarket*` → `curemarket*` across ~27 files.

**Gate hardening:** `scripts/check-white-label.mjs` now detects singular/plural/slug/package/
`Motaheda` variants, the `app.json` special case is removed (whole-file strict), and the strict list
now includes `google-services.json`, dev scripts, root `app.json`, `assetlinks.json`, `Code.gs`,
`email-webhook/index.ts` — **40 strict surfaces; exit 0; 0 FAIL; 0 backlog.**

**Security preparation (no live change):**

- `supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql` +
  `…120100_sec014_anon_least_privilege.sql` — unapplied; evidence/rollback/allow-list/test matrix in
  `SECURITY_REMEDIATION_PLAN.md`; apply requires `B-01` + staging dry-run + authorization (`B-03`).
- `SEC-019`/`R-10` cross-workspace census; original-repo push history confirmed (remote refs);
  removal/history checklist in `SECURITY_CONTAINMENT_STATUS.md` §9.
- `B-05` `track-order` static review: **PASS** (owner-JWT or 128-bit QR-token scoping).
- `AR-04` corrected (no anonymous `special_order_requests` insert path).
- Drift: `coupon_batches` policies exist only live; fresh replay from zero fails (`R-13`).

**Verification (re-runs after the continuation edits):**

| Check | Command | Result |
| :--- | :--- | :--- |
| White-label gate (hardened) | `node scripts/check-white-label.mjs` | **exit 0** — 40 strict surfaces, 0 FAIL, 0 backlog |
| Console gate | `node scripts/check-no-console.mjs` | **exit 0** |
| Native tests (re-run) | `npx jest --ci` in `apps/shopper-native` | **exit 0** — 12/12 suites, 162/162 tests (192.1 s) |
| Web typecheck (re-run) | `npx tsc --noEmit` in `apps/shopper-web` | **exit 0** |
| Web build (re-run) | `npm run build` in `apps/shopper-web` | **exit 0** — 2 m 2 s; new hashed assets |
| Straggler scan (source scope) | `brand-stragglers.mjs` (counts only) | only intentional residuals (gate patterns; applied-migration comment) |
| Token census (4 workspaces) | `token-counts-4ws.mjs` (counts only) | this workspace: anon keys only in `.env.local`; originals: legacy scripts (containment report) |

**New docs (session 3):** `SECURITY_CONTAINMENT_STATUS.md`, `SECURITY_REMEDIATION_PLAN.md`,
`STAGING_ENVIRONMENT_PLAN.md`, `WORKSPACE_AND_PRESERVATION_PLAN.md`, `SESSION_3_EXECUTION_REPORT.md`.
