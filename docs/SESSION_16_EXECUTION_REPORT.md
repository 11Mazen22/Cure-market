# SESSION 16 — EXECUTION REPORT

**Date:** 2026-10-20
**Workspace:** `I:\White-template-Implementation-Isolated`
**Production project:** `gntpxffonjvnvadjclpl` (operator-authorized test environment)
**Release status:** `NOT READY — BLOCKERS REMAIN` (unchanged)

## 1. Scope

Session 16 addressed the operator-reported failures around authentication and
the website AI assistant, then completed a controlled production pass for the
remaining synthetic-data journeys and cleaned every test record created during
the session.

No repository push, merge, history rewrite, Vercel deploy, or billable resource
was created. The production project remains the authorized test environment for
synthetic accounts and records only.

## 2. Authentication

### Diagnosis

- The operator account has both email/password and Google identities and is
  confirmed. The failed password attempts were a wrong/forgotten password; the
  Google OAuth sign-in immediately afterwards succeeded.
- Supabase Auth settings: signups enabled; email, Google, and phone providers
  enabled; `mailer_autoconfirm = false`.
- SMTP is configured through Resend (`smtp.resend.com:465`, sender
  `United Pharmacy`, admin `team@unitedpharmacy.net`), email rate limit 25/hour,
  OTP length 8.
- A stale 2026-10-19 GoTrue `500` mentioned a NULL `confirmation_token`; no
  current `auth.users` rows have NULL token columns.
- A signup probe was slow once (200 after 11.4 s; auth log 504 at 10 s); a later
  signup completed in 1.29 s, so the timeout was transient.
- A duplicate signup on a confirmed account returns HTTP 200 with
  `identities: []` and sends no new email (Supabase anti-enumeration). The old
  UI mistakenly reported this as a successful signup.

### Fixes

- `supabase/config.toml` now declares the production auth site URL
  (`https://unitedpharmacy.net`) and an explicit redirect allow-list for
  production, localhost/127.0.0.1 ports 3000/5173/8081, `shopper://**`, and
  `exp://**`.
- `supabase config push` succeeded (2 properties updated; 23 remote properties,
  including SMTP, unchanged).
- Redirect allow-listing was verified with an invalid-token callback: both
  `http://localhost:3000/auth/callback` and
  `https://unitedpharmacy.net/auth/callback` returned `303` with
  `#error=access_denied&error_code=otp_expired...`, proving the redirects are
  honored.
- Client changes (web):
  - duplicate-account detection and an honest "account already exists" state;
  - credential probe with a timeout, plus an email-not-confirmed path;
  - resend-confirmation support;
  - forgot-password no longer reports success when delivery fails;
  - `/auth/callback` parses hash-fragment auth errors.
- The operator confirmed that sign-in/sign-up now work. No automated browser E2E
  was run in this session because the desktop browser was disconnected.

Evidence: `docs/evidence/session-16/` (auth probes are described in this report;
no tokens or passwords were written to disk).

## 3. AI assistant

### Root cause

The `ai-gateway` Edge Function was not deployed, so the browser received a 404
and surfaced it as a connection failure. The gateway source was present and
healthy.

### Execution

- Deployed `ai-gateway` with
  `supabase functions deploy ai-gateway --project-ref gntpxffonjvnvadjclpl --use-api --yes`.
- Health before the provider key: `200 {ok:false, configured:false,
  routableModels:14}`; chat failed closed with `503 not_configured`.
- The operator supplied a Fanar key in a local secrets file. The key was written
  to Supabase function secrets directly from a temporary env file; it was never
  printed, committed, or passed as a CLI argument.
- Health after the key: `200 {ok:true, configured:true, routableModels:14}`.
- Two live storefront chat turns returned HTTP 200 through the gateway:
  - product-discovery prompt -> `Fanar-S-1-7B`, tool `search_catalog` OK
    (7,197 ms);
  - synthetic-product prompt -> HTTP 200, tool `search_catalog` OK
    (2,207 ms), and the removed synthetic item was not offered.
- A third turn used the exact browser request shape, including the merchant
  display context (`nameAr`, `nameEn`, currency symbols); it returned HTTP 200
  ("Hello! I'm at Cure Market.") with the same model and tool path. CORS
  preflight and POST from `http://127.0.0.1:5173` both returned 200 with
  `Access-Control-Allow-Origin: *`.
- Live-site check: `https://unitedpharmacy.net` serves
  `/assets/index-EF4HLdoq.js`, whose bundle references project
  `gntpxffonjvnvadjclpl`, the `ai-gateway` function, and the `not_configured`
  error mapping. The deployed storefront therefore calls the gateway that was
  fixed. The bundle does **not** contain the newest resend-confirmation UI
  strings, so the latest client auth changes still require an authorized
  deployment.
- The client already distinguishes `not_configured` from network/HTTP failures,
  so a future missing key renders an honest "not enabled" message rather than a
  misleading connection error.

Evidence: `docs/evidence/session-16/AI_GATEWAY_LIVE_SMOKE.json`.

## 4. Production execution and cleanup

### Executed

- DB-level checkout: reservation `d42cf306-f578-4daf-a59a-081b1ebaf6e2`,
  order `f0f3fd4c-b469-4aa0-80de-b6cac64fee81`.
- `create-order` HTTP idempotent replay returned 200 with
  `idempotent_replay: true` for the existing order. A fresh reservation was not
  created, so the non-replay checkout happy path remains untested.
- `UJ-14`: admin dashboard allow / customer deny verified.
- Tenant isolation and `branch_inventory_summary` authorization verified.
- `UJ-16`: customer broadcast deny verified with a warm PostgREST cache.
- Prescription evidence rule verified: approval without a storage object fails
  SQLSTATE `23503` (`prescription_evidence_required`).
- PostgREST cache was cold at the start of the phase (`reserve_inventory`
  invisible), then healed through the management API reload.

### Cleanup

All session-16 synthetic records were removed:

- 7 auth users, 7 profiles;
- 6 prescriptions, 6 prescription review-history rows;
- 1 order, 1 inventory reservation;
- 1 product, 1 coupon;
- 2 stock movements, 1 inventory-state row;
- 4 prescription storage objects (metadata; the Storage API reported
  `NoSuchKey`, and the orphaned metadata rows were then removed);
- no notification, outbox, inbox, audit, coupon-redemption, order-item,
  order-history, return, or delivery rows were left behind.

Verification queries returned zero for every synthetic identifier. No
pre-existing business data was deleted.

Evidence: `docs/evidence/session-16/CLEANUP_VERIFICATION.json`.

## 5. Build, test, and organization pass

| Check | Result |
| --- | --- |
| Web `npm run typecheck` | PASS (exit 0) |
| Web `npm run lint` | PASS (typecheck, console guard, edge-handler guard, secret scan informational, white-label strict surfaces 40/40) |
| Web `npm run build` | PASS (3m 40s final run after the branding consistency change) |
| Native `tsc --noEmit` | PASS (exit 0) |
| API `npm run build` | PASS (webpack, 301 s) |
| Web tests | PASS (16/16) |
| Domain prescription tests | PASS (15/15) |
| AI gateway tests | PASS (117/117) |
| AI live smoke | PASS (HTTP 200, configured true; CORS preflight + POST 200) |

Organization changes:

- Rewrote the root `README.md` with the actual app inventory, setup, run,
  verification, AI, and documentation entry points.
- Added `.env.example` templates for web, native, and API.
- Replaced the API README stub with real setup/runtime notes.
- Removed the duplicate `apps/shopper-native/.npmrc` (the root config already
  sets `legacy-peer-deps`), removed the local `tmp-npm-cache` cache setting, and
  deleted the regenerated cache and empty `ollama/` / `apps/admin/` directories.
- Unified web store identity: `env.ts` now resolves the store name, tagline,
  logo, support contacts, and currency from the shared merchant config, so
  `VITE_MERCHANT_*` also drives the document title and admin sidebar. Legacy
  `VITE_STORE_*` values still override.

## 6. What remains

- **B-02:** no staging environment; the formal end-to-end journey harness is
  still not executable against a non-production database.
- **UJ-18:** destructive reset stays gate-closed.
- **R-10 / SEC-019:** operator-side repository/history/credential cleanup.
- **AR-03:** leaked-password protection was approved but not enabled; the
  management-API path is not available from this workspace.
- **PostgREST schema cache:** intermittently loses role-scoped functions at cold
  start; manual management-API reload heals it in ~5 s. This is an availability
  risk, not a data-loss or auth-bypass finding.
- **API runtime:** the NestJS service builds, but no Postgres credentials are
  provisioned in this workspace.
- **Browser E2E:** not run (desktop browser disconnected); the operator
  confirmed auth, and AI was verified at the HTTP gateway layer.
- **Deployed website:** no Vercel/Git-connected deploy was triggered. The live
  site will pick up the gateway behavior immediately; client-side changes need
  an authorized deployment.

Release status remains **`NOT READY — BLOCKERS REMAIN`**.
