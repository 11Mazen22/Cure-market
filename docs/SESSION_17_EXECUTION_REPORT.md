# SESSION 17 EXECUTION REPORT

**Date:** 2026-10-20 (session 17)
**Workspace:** `I:\White-template-Implementation-Isolated` (branch `main`, local HEAD `a44eea9`, working tree carried the session-16 changes)
**Production project:** `gntpxffonjvnvadjclpl` (`https://gntpxffonjvnvadjclpl.supabase.co`)
**Live site:** `https://unitedpharmacy.net` (Hostinger hPanel — **not** deployed in this session)
**Brand decision in force:** the customer-facing brand is **Cure Market only**. No United Pharmacy
name, Arabic name, slogan or asset may appear on any surface.

**Overall outcome:** the two functional defects that were still open (mobile AI assistant missing,
mobile hero showing a second, wrong wordmark) are fixed and re-verified in a real browser;
`B-08` is **closed** with a fresh end-to-end checkout; the Cron backlog is audited and the safe jobs
are re-enabled; the branch/email/asset branding leak is closed; the production branch rows that the
customer sees at checkout are re-branded. **No gate upgrade** — `B-02` (no staging), `UJ-18`,
`R-10`/`SEC-019` and `AR-03` remain, and no push or deployment was performed.

---

## 1. Mobile assistant and mobile hero (defects found and fixed)

### 1.1 Root cause of the missing mobile AI launcher

`apps/shopper-web/src/app/layout.tsx` returns **two different shells**. Above the desktop
breakpoint the full shell renders `<AiAssistantFloat />`; below it, `isShopperShell` short-circuits
into `ShopperMobileLayout`, which never mounted the assistant. The launcher was therefore absent
from the entire mobile DOM — not hidden by CSS, not blocked by a media query.

**Fix**

- `AiAssistantFloat` now accepts optional `launcherBottom` / `panelBottom` overrides
  (`apps/shopper-web/src/app/components/AiAssistantFloat.tsx`), applied as inline styles so the
  positioning is independent of Tailwind ordering.
- `ShopperMobileLayout` mounts `<AiAssistantFloat />` with a bottom offset that clears the fixed
  mobile bottom navigation (`calc(5.6rem + env(safe-area-inset-bottom, 0px))` for the launcher and
  `calc(9.2rem + …)` for the open panel) and renders the merchant name from the white-label
  merchant config.

### 1.2 Root cause of the mobile hero defect

The hero artwork shipped a **different wordmark baked into the raster image**, and the mobile hero
overlays its own live "CURE MARKET" badge on top of it — that is what produced the duplicated,
mismatched wordmark on `390x844`. The same illustrations were reused on the auth layout and the
About gallery, and the two full-wordmark brand images (`assets/brand/logo.png`,
`assets/brand/hero-logo.png`) carried that same wordmark; the native splash/logo copies did too.

**Fix**

- The wordmark region was cropped out of every affected illustration
  (`apps/shopper-web/src/assets/pharmacy-home-wide.jpg`, `pharmacy-home-portrait.jpg`,
  `pharmacy-interior*.jpg`) after a backup copy was written outside the repository.
- The four unused full-wordmark assets were deleted (`assets/brand/logo.png`,
  `assets/brand/hero-logo.png`, `apps/shopper-native/assets/splash-logo.png`,
  `apps/shopper-native/app/assets/logo.png`); the storefront now uses the clean brand mark plus
  live brand text (`apps/shopper-web/src/app/data.ts`, `apps/shopper-web/src/app/pages/About.tsx`).
- The OpenGraph logo now resolves to the mark instead of the old wordmark.

### 1.3 Browser verification (desktop 1440x900 and mobile 390x844, real Chrome)

`docs/evidence/session-17/BROWSER_E2E.json`, screenshots `e2e-*-home.png`, `e2e-*-ai.png`,
`e2e-*-products.png`.

| Check | Desktop | Mobile |
| :--- | :--- | :--- |
| Home HTTP + title | 200, `Cure Market` | 200, `Cure Market` |
| AI launcher present | yes (`1290,828`, 125x48) | yes (`322,706`, 52x48) |
| AI round trip | 200, `Fanar-S-1-7B`, `search_catalog` ok | 200, same |
| AI answer names the brand | `The store name is "Cure Market".` | same |
| Products page | 200, cards rendered | 200, cards rendered |
| Register page | 200, e-mail + password fields | 200, same |
| Legacy brand strings in DOM/HTML | 0 | 0 |
| Console errors / failed requests | 0 / 0 | 0 / 0 |

Evidence: `docs/evidence/session-17/BROWSER_E2E.json`,
`docs/evidence/session-17/AI_BROWSER_CHAT_MOBILE.json`.

---

## 2. `B-08` — PostgREST schema cache (CLOSED)

**Original claim:** "~230 role-scoped functions were absent from PostgREST's cache, including
`reserve_inventory`; checkout failed until a schema reload healed it."

**What the evidence actually shows**

1. PostgREST's schema cache loads `101 Relations, 132 Relationships, 140 Functions`; the OpenAPI
   document exposes **241 paths / 139 RPC paths**, and `reserve_inventory`, `commit_inventory`,
   `review_prescription`, `create_checkout_order`, `get_catalog_light` and
   `branch_inventory_summary` are all present.
2. The `PGRST202` responses were produced by probes that sent **non-existent parameter names**
   (`p_branch_id`, `p_session_id`, `p_kind`, `p_ttl_secs`) and an invalid reservation kind
   (`checkout`). PostgREST answered correctly: *no function matches that signature*. With the real
   signature the same RPC returns `400` (business validation) or `403` (missing pharmacist
   context) — i.e. the function was always reachable.
3. No `PGRST202` entry exists in the PostgREST logs, and no cache-heal was needed after a direct
   `notify pgrst, 'reload schema'`.
4. A **fresh end-to-end checkout** through the deployed `create-order` Edge Function succeeded:
   `reserve_inventory` → `create-order` HTTP 200 → order created, server-computed total
   `19.75` (subtotal `1` + delivery fee `18.75`), **0 conflicts**, no `PGRST202`.

**Conclusion:** `B-08` is closed. The prior failure mode was a malformed probe/request, not a
missing role-scoped function. No cron-based cache-heal is required; a post-deploy RPC surface
smoke check stays in the release battery.

Evidence: `docs/evidence/session-17/B08_RPC_CACHE_VERIFICATION.json`,
`docs/evidence/session-17/CHECKOUT_FRESH.json`, `docs/evidence/session-17/CLEANUP_VERIFICATION.json`
(12/12 tables at 0 rows).

---

## 3. Cron job backlog (audited, safe jobs re-enabled)

All five inactive jobs stopped at the same moment (2026-10-17 ~12:03 UTC). **No migration in the
repository disables them**; the reset-rehearsal script tells an operator to pause business jobs
before a destructive reset, so the pause is operator-driven. The hardcoded JWT subject used by the
two tick jobs still resolves to an existing admin profile, so the jobs would run.

| Job | Schedule | Decision | Verification |
| :--- | :--- | :--- | :--- |
| 6 `expire-stale-reservations` | `*/15 * * * *` | **re-enabled** | ran 2026-10-20 17:45 UTC, `succeeded` |
| 7 `auto-dispatch-tick` | `20 seconds` | **left disabled on purpose** | see below |
| 9 `cleanup-stale-driver-locations` | `30 3 * * *` | **re-enabled** | function executed: 8 stale rows removed (17 → 9) |
| 10 `audit-prescription-storage-integrity` | `17 3 * * *` | **re-enabled** | function executed: `{missing_references: 3, orphan_objects: 3}` |
| 11 `generate-embeddings-tick` | `*/2 * * * *` | **re-enabled** | 9 successful runs 17:44–17:50 UTC |

Why job 7 stays off: it auto-assigns **real** pending orders to **real** driver accounts and can
emit real driver notifications. This workspace runs production as a synthetic-only test
environment, so enabling it would cross the "no real customer/third-party contact" boundary. It is
a go-live action, not a release action. No order is currently waiting for dispatch, so nothing is
being silently lost while it stays off.

Job 11 is safe to run because embeddings are computed **locally inside the Edge Runtime**
(`gte-small`), so there is no external AI provider and no per-call cost.

**Side finding (reported, not "fixed"):** the integrity audit shows 3 of 7 prescriptions reference
storage objects that no longer exist (all `submission_source='scan'`, dated 2026-09-04) and 3 orphan
objects remain in the private `prescriptions` bucket. The images are not recoverable by re-pointing
(no object anywhere matches those prescriptions). **No prescription row and no storage object was
deleted or modified.** Private access control was re-verified: the bucket is private, customer
policies are owner-scoped, staff read-all policies are present.

Evidence: `docs/evidence/session-17/CRON_JOB_AUDIT.json`.

---

## 4. Branding closure (Cure Market only)

| Surface | Result |
| :--- | :--- |
| Web / native / packages / edge-function source | 0 legacy brand strings |
| Production DB (every public text column, dynamic scan) | only `public."Branch".nameAr/nameEn` (6 rows each) |
| Rendered DOM (desktop + mobile, 4 pages) | 0 legacy brand strings |

Actions taken

- `supabase/migrations/20261020180000_rebrand_branches_to_cure_market.sql` — display names only
  (no id, address, coordinates, zone mapping, order or staff change); applied to production and
  verified. Reason: the shopper checkout renders `Branch.nameAr/nameEn` **to the customer**, so the
  legacy brand was customer-facing.
- `supabase/functions/email-webhook/index.ts` — account-verification and password-reset templates
  re-branded to `كيور ماركت` (8 occurrences).
- `apps/api/prisma/seed.ts`, `database/seed_branches_and_zones.sql`, `SUPABASE_FUZZY_SEARCH.sql`,
  `database/*indexes.sql`, `PROJECT_HANDBOOK.md`, `PERFORMANCE_OPTIMIZATION_GUIDE.md`,
  `ENGINEERING_ROADMAP.md` — repository-level brand strings aligned.

Historical session reports that *describe* the removal of the previous merchant identity were left
untouched (they are the record of that work, not a branding surface).

Evidence: `docs/evidence/session-17/BRANDING_AUDIT.json`.

---

## 5. Edge Function inventory (actual deployed revisions)

The revision list used in earlier reports was stale. Actual live state (13 functions, all
`ACTIVE`): `create-order` v23, `resolve-permissions` v18, `admin-privileged-actions` v11,
`driver-location` v14, `track-order` v17 (`verify_jwt=false` by design), `sms-campaign-worker` v10,
`validate-coupon` v9, `search-intelligence` v8, `generate-embeddings` v15 (`verify_jwt=false`,
CRON_SECRET gated), `cancel-order` v11, `process-return` v12,
`capture-railway-openwebui-backup` v6, `ai-gateway` v2.

Not deployed: `email-webhook`, `notification-worker`, `delete-own-account`, `main`.

Evidence: `docs/evidence/session-17/EDGE_FUNCTION_INVENTORY.json`.

---

## 6. Staging (`B-02`) — re-verified, still blocked, no cost incurred

| Option | Status |
| :--- | :--- |
| Local Supabase stack (Docker) | unavailable — no container runtime, no `psql`/`pg_dump` |
| Second project in the customer org | none — the org contains only production |
| Other Supabase projects | `supabase-red-garden` (Vercel org) and `jdkfqdzgphzqbbzmerzr` (the unrelated **Noata** learning platform: `courses`, `lessons`, `skills`) — neither is a Cure Market staging environment |
| Supabase preview branch | **not created** — the tool documentation states a branch can incur hourly compute charges, and the org plan cannot be read with the available tooling, so cost could not be confirmed |
| Production with synthetic fixtures | the active, owner-authorized mitigation — every session-17 production write used synthetic fixtures and was verified to zero residue |

Evidence: `docs/evidence/session-17/STAGING_ASSESSMENT.json`.

---

## 7. `apps/api` database connectivity

- The Supavisor pooler **is reachable** from this host (`aws-0-eu-west-1.pooler.supabase.com`
  on 6543 and 5432); the direct IPv6 host is not, as expected.
- **No database credential exists** in this workspace (the secrets vault holds only synthetic
  app-user fixtures; `apps/api/.env` does not exist).
- `apps/api` builds cleanly (`nest build`, exit 0) and the notification worker stays disabled.
- No role was created: the API's Prisma queries hit RLS-protected tables (profiles, orders, driver
  locations, notification outbox), so a role that can actually serve them needs BYPASSRLS-equivalent
  rights over tables that also contain private prescription data. Creating that from an operator
  session, with the password then living on a workstation, is a security expansion rather than a
  configuration fix, and `apps/api` is optional — no shipped surface depends on it.

Evidence: `docs/evidence/session-17/API_DB_CONNECTIVITY.json`.

---

## 8. Verification battery (all green)

| Check | Result |
| :--- | :--- |
| `npm run lint` (typecheck + no-console + edge-handler + no-secrets + white-label) | PASS |
| `npm run build` (shopper-web vite build) | PASS (2 m 12 s) |
| `npm run test:shopper-web` | 16/16 PASS |
| `npm run test:domain-prescriptions` | 15/15 PASS |
| `npm run test:ai-gateway` | 117/117 PASS |
| `npm run typecheck --workspace @pharmacy/shopper-native` | PASS |
| `apps/api` `nest build` | PASS |

---

## 9. Journey aggregate after this session

`UJ-06` **upgrades PARTIAL → PASS (HTTP layer)**: a fresh synthetic checkout through the deployed
`create-order` Edge Function completed end-to-end (reserve → create → order → notifications →
cleanup to zero). `UJ-01` keeps its PASS status with new **UI-layer** evidence (home + products
rendered with live catalog data on desktop and mobile). `UJ-16` keeps PARTIAL but gains in-app
fan-out evidence (7 in-app notifications created by the real checkout path, all cleaned).

**Aggregate: 12 PASS / 3 PARTIAL (UJ-09, UJ-15, UJ-16) / 2 NOT TESTED (UJ-05 cart UI, UJ-07
payment).** UJ-18 remains BLOCKED by design; UJ-19 remains RESOLVED. The formal staging harness
is still 0/17 — production-with-synthetic-fixtures is a mitigation, not a closure of `B-02`.

---

## 10. Release status

**`NOT READY — BLOCKERS REMAIN`.** No push, no deployment, no production content change beyond
the three explicitly authorized and reversible items: the branch display-name rebrand
(migration + verified), the re-enable of four safe cron jobs, and the storage-integrity audit
run (read-only audit writes).

Open: `B-02` (staging — needs an owner decision on cost), `UJ-18` (destructive reset gate),
`R-10`/`SEC-019` (operator credential/history housekeeping), `AR-03` (leaked-password protection),
`apps/api` database credential (optional service), the 3 lost prescription images and 3 orphan
storage objects (owner decision required before any deletion), and the live-site bundle, which
still predates this session's client fixes.
