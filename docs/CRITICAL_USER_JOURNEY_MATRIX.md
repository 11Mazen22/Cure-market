# CRITICAL USER JOURNEY MATRIX

**Assessment date:** 2026-10-17; session-3 continuation updates 2026-10-18 (corrections + fix-pending statuses); **session-5 updates 2026-10-19** (returns/prescriptions consoles + reset-script staleness; statuses unchanged) · **session-6 update 2026-10-19** (reset r3 + branch filter + staging fixtures/tests prepared; **statuses unchanged — 0/17 executed**, staging still absent) · **session-8 update 2026-10-19** (`UJ-08` deployed-revision evidence closed — hash-anchored `track-order` v14 capture + review + 6/6 regression tests; `B-04` drift matrix completed; **still 0/17 executed** — no staging); **session-9 update 2026-10-19** (runnable `STAGING_JOURNEY_RUNBOOK.md` added; `UJ-08` tests 6→10 and `config.toml` `verify_jwt=false` pin; **still 0/17 executed** — no staging) · **session-10 update 2026-10-19** (automation prepared: `scripts/journeys/run-journeys.mjs` + `scripts/staging/staging-smoke.mjs`, fail-closed on the production ref; `UJ-08` tests 10→14; **still 0/17 executed** — no staging) · **session-13 update 2026-10-19** (direct-production completion: `B-01` resolved — production dump + 19/19 restore rehearsal PASS; `SEC-012`/`SEC-014` applied + verified; branch inventory phase 1 applied; safe **read-only production probes** executed for `UJ-01/02/03/06/08/13` (partial, no write journeys); cancellation RPC verified in a rolled-back production transaction; deployed `process-return` found non-serving (platform, `B-07`); formal harness remains staging-only — effective executed count **0/17**)
**Workspace:** `I:\White-template-Implementation-Isolated` · **Live DB:** `gntpxffonjvnvadjclpl` (read-only)
**Methodology note:** This repository has **no E2E framework** (no Playwright/Cypress in any
`package.json`) and **no staging database**. Executing write-journeys directly against
`gntpxffonjvnvadjclpl` would mutate live pharmacy business data and is prohibited by the program
contract. Therefore every journey below is graded on the highest evidence tiers actually available:
static code verification, live read-only DB catalog checks, unit/integration tests, and
build/typecheck results — with runtime execution honestly marked `NOT RUN` where it has not been
executed. Upgrade path: provision a staging instance — full plan in `STAGING_ENVIRONMENT_PLAN.md`
(seed from the verified dump once `B-01` closes; see also `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`
§4.3), then replay these journeys there.

Status vocabulary: **PASS** (executed + observed) · **FAIL** (executed + broken) · **BLOCKED**
(cannot execute in this environment) · **NOT RUN** (never executed; static evidence only).

---

## 1. Journey matrix

| ID | Journey | Actor | Entry points | Backing implementation (verified by inspection) | Live DB objects (read-only checks) | Test coverage | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `UJ-01` | Browse home / catalog / categories | Visitor | Web `/`, `/products`, `/categories`, `/categories/:id`, `/offers`; Native home/catalog | `apps/shopper-web/src/app/pages/**`; catalog context + hooks; native screens under `apps/shopper-native/src` | `get_catalog_light` anon-executable read-only RPC; products = 8283 rows | none automated (unit tests do not cover catalog fetch) | **PARTIAL — session-13 read-only production probes PASS** (products / `Branch` / `available_inventory` HTTP 200 via PostgREST; catalog rendering itself not exercised; formation harness still staging-only) |
| `UJ-02` | Search products (text + fuzzy + popular) | Visitor | Web `/products?q=…`; Native search screen | search hooks; SEO `shouldNoindexRoute` handles query URLs | `search_products`, `search_products_fuzzy`, `get_popular_searches` anon-executable; no dynamic SQL in bodies; **session 13:** `search_effective_products` + `get_category_counts` HTTP 200 (5295 Medications) | none automated | **PARTIAL — session-13 read-only production probes PASS** (RPC results correct; UI not exercised; formal harness staging-only) |
| `UJ-03` | Product detail + stock visibility | Visitor | Web `/products/:id`; Native product screen | product detail pages; `validate_inventory` anon RPC for stock checks | `validate_inventory` anon-executable read-only | none automated | **PARTIAL — session-13 read-only production probe PASS** (`available_inventory` anon HTTP 200 after the SEC-014 follow-up grant; product screen not exercised; formal harness staging-only) |
| `UJ-04` | Register / login / password reset | Customer | Web `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/callback`; Native auth screens | auth context; protected routes (`ProtectedRoute`) | `handle_new_user` trigger creates profiles; `auth.users` FKs: 0 blocking (38 CASCADE / 42 SET NULL); profiles = 23 | none automated | **NOT RUN** |
| `UJ-05` | Cart management | Customer | Web `/cart`; Native cart | client-side cart context (no server state until checkout) | — | none automated | **NOT RUN** |
| `UJ-06` | Checkout & order placement | Customer | Web `/checkout`; Native checkout | checkout flow + `create-order` edge function; `reserve_inventory` RPC (now rejects unauthenticated calls) | orders = 30; `reserve_inventory` hardened (SEC-003 fix confirmed live); **session 13:** `create-order` anon POST rejected 401 live, and `execute_order_cancellation` verified in a rolled-back production transaction (owner cancel → status `cancelled`, idempotent replay `replay=true`, refund `PENDING`; cross-user attempt denied) | none automated | **NOT RUN** (write-journey vs live data; safe read-only probes PASS) |
| `UJ-07` | Payment (manual transfer / COD) | Customer | Checkout step | `enableManualPayments` flag; payment callback `process_payment_callback` is service-role-only | function ACL verified service-only | none automated | **NOT RUN** |
| `UJ-08` | Order tracking (public) | Customer | Web `/track/:orderId`; Native tracking | `track-order` edge function — `verify_jwt=false` by design; **session-3 source review: PASS** (owner-JWT or 128-bit QR-token scoping; guest path returns status only); **session-8: deployed v14 sources captured hash-anchored + re-reviewed (B-04 pass)** | edge functions list live; `orders.qr_token`/geo columns confirmed | `track-order.test.cjs` **14/14 PASS** (owner/QR scoping, guest status-only, 404 ambiguity + protocol edges: preflight, 405, malformed JSON, `order_id` validation) | **PARTIAL — session-13 read-only production probes PASS** (guest `track-order` GET → 405, OPTIONS → 200; deployed-revision evidence closed session 8); runtime tracking UI still staging-only |
| `UJ-09` | Return request | Customer → Staff | Web `/returns`; **NEW session 5: admin console `/admin/returns`** (queue buckets, item inspection, timeline, refunds); `process-return` edge function | `process-return` v8 ACTIVE, `verify_jwt=true`; body enforces `auth.getUser()` + staff role check (re-confirmed live); console actions gated by `returnsWorkflow.ts` role/status rules | deployed v8; `return_*` tables staff-RLS (live) | **NEW:** web logic suite `returnsWorkflow.test.ts` **12/12 PASS** | **NOT RUN** (static hardening verified; console runtime pending staging). **Session 11:** live read-only probe shows the deployed `get_return_eligibility` errors `42703` (stale pre-fix body) — returns pipeline broken live (`B-06`, repair migration prepared); harness now has a fixture-backed positive path. **Session 13:** deployed `process-return` no longer serves (platform artifact-load failure, `B-07`); the RPC/DB layer (repaired session 12) remains the working path |
| `UJ-10` | Prescription upload & pharmacist review | Customer → Pharmacist | **NEW session 5: customer web `/prescriptions`** (upload + UI consent + status + signed-URL preview + delete pending); web `/admin/prescriptions` (PharmacistAndAbove); Native prescription screens | storage policy `TO authenticated`; `enablePrescriptions` flag; server guard trigger enforces review invariants (approved requires the object in the bucket; rejected requires a reason ≥3 chars) — verified in `20261017200000` §§404–457 | prescriptions = 7; review history = 10; storage policy re-verified | **NEW:** `domain-prescriptions` suite **15/15 PASS** (validation/reference/workflow) | **NOT RUN** (end-to-end pending staging) |
| `UJ-11` | Special-order (enquiry form) | Customer (signed-in) | Web `/special-orders` | **CORRECTED (session 3):** the `special_order_requests` INSERT policy is **authenticated-only** (`WITH CHECK (auth.uid() IS NOT NULL AND (user_id IS NULL OR user_id = auth.uid()))`) — there is **no anonymous insert path**; the earlier `WITH CHECK (true)` claim was inaccurate (see `REMAINING_BLOCKERS_AND_RISKS.md` AR-04 correction) | policy verified live; client path `specialOrdersApi.ts` requires a session | none automated | **NOT RUN** |
| `UJ-12` | Loyalty points / referrals | Customer | Web `/profile`; Native profile | `earn_loyalty_points`, `apply_campaign_bonus`, `create_referral_reward` all gate on `is_admin()` where required (verified live); anon EXECUTE absent | function bodies verified | none automated | **NOT RUN** |
| `UJ-13` | Coupon application at checkout | Customer | Checkout promo field | `validate-coupon` edge function + `validate_coupon` RPC (unaffected); **fix APPLIED + verified (session 13, remote `20261019194843`):** authenticated-wide coupon read policy dropped (`SEC-012` → `supabase/migrations/20261018120000_…`, plan in `SECURITY_REMEDIATION_PLAN.md` §3) | policy verified live; migration applied + canonical row reconciled | none automated | **PARTIAL — session-13 read-only probe PASS** (`validate-coupon` anon rejected 401; full checkout coupon e2e staging-only) |
| `UJ-14` | Admin/ops console (orders, products, staff, promotions, prescriptions; **NEW session 5: returns, audit log, branches**) | Staff/Admin | Web `/admin/**` with role components (`AdminOnly`, `ManagerAndAbove`, `PharmacistAndAbove`) | role helpers (`is_admin`, `is_manager`, `has_permission`) hardened + 38 RLS policies retargeted `TO authenticated` (verified live); new pages read via staff RLS; audit page reads `admin_audit_log` (96 rows live) | policies + function bodies verified | none automated (new pages build/typecheck-gated) | **NOT RUN** |
| `UJ-15` | Driver application & delivery updates | Driver | Web `/driver`; Native driver screens | `enableDriverApplication` flag; driver RPCs authenticated-only; location cleanup cron inactive | cron 6,7,9,10,11 inactive verified | none automated | **NOT RUN** |
| `UJ-16` | Notifications (in-app + push) | Customer | Web `/notifications`; Native notifications | `broadcast_notification` manager-gated; `notification_unread_count` self-or-manager; `notification-worker` **local-only (not deployed) — drift `SEC-016`** | notifications = 924; function bodies verified | none automated | **NOT RUN** |
| `UJ-17` | White-label provisioning of a new merchant instance | Operator | env vars / `app.json extra.merchant` / `merchant.config.example.json` | `resolveMerchantBrandConfig` + loaders (code-verified; docs rewritten this audit); **hardened `check-white-label.mjs` gate passes (exit `0`, 40 strict surfaces)**; session-3 continuation closed `slug`/EAS/Firebase/dev-script stragglers | — | `apps/shopper-native/src/__tests__/whiteLabel.test.ts` — **PASS as part of 12/12 suites / 162/162 tests** (re-run 2026-10-18 continuation) | **NOT RUN (E2E provisioning not executed; unit layer verified)** |
| `UJ-18` | Reset to clean merchant state + demo seed | Operator | **Session 5:** original script found **STALE** (24 legacy objects absent live — `RESET_DATA_MANIFEST.md` §4); superseded by the reconciled manifest + `supabase/seed/merchant_clean_reset_v2_prepared.sql` (hard-gated; **never executed**) | v2: session-variable gate, TRUNCATE without CASCADE, blocks A/B/C per merchant decision | exact pre-reset counts recorded 2026-10-19 (`RESET_DATA_MANIFEST.md` §2) | none | **BLOCKED** — backup gate closed (`B-01`) + staging dry-run (`B-02`) required before any execution |
| `UJ-19` | Database backup & restore | Operator | `pg_dump -Fc` / `pg_restore` | runbook written | — | none | **RESOLVED (session 13)** — production `pg_dump -Fc` + clean restore + 19/19 parity rehearsal PASS (SHA-256-anchored evidence bundle; `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`) |

## 2a. Session-14 production execution results (2026-10-19/20)

The formal harness remains staging-only and was **not** run against production
(`--selftest` only proves the harness registers 17/17). Session 14 replicated each journey at the
strongest tier that is safe on production: live HTTP probes with real GoTrue sessions for deterministic
synthetic users, controlled end-to-end tests with full cleanup (UJ-10, UJ-11), and rolled-back
transaction simulations for write-heavy flows (UJ-06, UJ-09, UJ-15, UJ-16, cancellation). Full detail:
`SESSION_14_EXECUTION_REPORT.md` §5–§6.

| ID | Session-14 production result (layer verified) | Status |
| :--- | :--- | :--- |
| `UJ-01` | `get_catalog_light` anon 200 / 8,283 products after repair (was 400 / 42703); `search_products` 200 | **PASS (API)** |
| `UJ-02` | `search_products` 200; injection payload neutral 200 | **PASS (API)** |
| `UJ-03` | `validate_inventory` anon 200 `{ok:false,available:20}` for oversized request | **PASS (API)** |
| `UJ-04` | 4/4 real password-grant sign-ins (customer/pharmacist/driver/manager); ghost user 400 | **PASS (auth)** |
| `UJ-05` | client-side only; no UI run | **NOT TESTED** |
| `UJ-06` | HTTP negatives 401/400/422/409 + OPTIONS 200; DB happy path (reserve/replay/commit/stock 20→19/notify/outbox/oversize guard) rolled back | **PARTIAL** — HTTP happy path staged (staff fan-out) |
| `UJ-07` | manual payment proof + staff verification, UI-dependent | **NOT TESTED** |
| `UJ-08` | real order no-token 404, bad token 404, no token/order fields; deployed revision older than repo’s 401 guard | **PARTIAL / contract drift** (no data exposure; redeploy blocked by `B-07`) |
| `UJ-09` | anon 401; DB layer eligible / not-delivered / submit / replay / non-owner-denied in rolled-back tx | **PARTIAL** (staging fixture needed for HTTP) |
| `UJ-10` | controlled end-to-end: private upload, forced `pending_review`, customer approval 403, pharmacist approval audited, cleanup 0 | **PASS** |
| `UJ-11` | anon 401; customer insert 201 (valid local phone), cleaned up; harness fixture fixed | **PASS** |
| `UJ-12` | anon 401; customer 200 loyalty payload | **PASS (API)** |
| `UJ-13` | anon coupons 401; `validate_coupon` 401 with no internal leakage | **PASS (API)** |
| `UJ-14` | anon 401; pharmacist dashboard 200; customer 403 `42501` | **PASS (authz)** |
| `UJ-15` | anon 401; driver DB simulation accepted + order transition + customer denied; fake id controlled 400 | **PARTIAL** (staging fixture needed for HTTP) |
| `UJ-16` | anon 401; pharmacist 42501; manager broadcast DB layer 31 notifications, rolled back | **PARTIAL** (HTTP fan-out staged) |
| `UJ-17` | strict white-label gate PASS (40/40 surfaces); unit layer green | **PASS (gate)** |
| `UJ-18` | unchanged; gate-closed by design | **BLOCKED** |
| `UJ-19` | dump hash, restore rehearsal, storage archive 22/22 re-verified | **RESOLVED** |

**Production aggregate (UJ-01..17):** **11 PASS** at the stated layer - 4 PARTIAL (DB/RPC or contract verified, HTTP happy path staged) - 2 NOT TESTED (UI-only). Additionally UJ-18 is BLOCKED by design and UJ-19 is RESOLVED. **Not 17/17.**

## 2b. Session-15 production execution results (2026-10-20)

Session 15 resolved the runtime blocker and the tracking contract drift. Only the rows that
changed (or whose evidence changed) are listed; everything else in section 2a stands.

| ID | Session-15 result | Status |
| :--- | :--- | :--- |
| `UJ-08` | Hardened `track-order` v16 deployed: no auth **401**, short token **401**, well-formed invalid token **404**, malformed JSON **400**, OPTIONS **200**; guest QR **200** with `destination:{}` and no driver/location/token; owner **200** with full tracking. `verify_jwt=false` preserved for guest QR. Regression suite **14/14**. | **PASS** |
| `UJ-09` | `process-return` v11 now executes (403 `Forbidden`, 400 `Invalid action`, OPTIONS 200); return RPC lifecycle was verified session 14. Full staff approve -> refund HTTP lifecycle still needs a delivered-order fixture. | **PARTIAL** (unchanged tier; runtime no longer blocks it) |
| `UJ-06` | Unchanged: negatives + DB chain verified; checkout HTTP happy path still staging-only (notification fan-out). | **PARTIAL** |
| `UJ-15` | Unchanged: driver RPC lifecycle verified; persistent HTTP fixture needs staging. | **PARTIAL** |
| `UJ-16` | Unchanged: broadcast authorization + DB fan-out verified; HTTP fan-out needs staging. | **PARTIAL** |
| `UJ-17` | White-label gate plus new edge-handler registration guard pass. | **PASS (gate)** |

**Session-15 production aggregate (UJ-01..17):** **11 PASS** - **4 PARTIAL** - **2 NOT TESTED**.
UJ-18 remains BLOCKED by design; UJ-19 remains RESOLVED. **Not 17/17** - staging is still the
gating item.

## 2c. Session-16 production execution results (2026-10-20)

Session 16 fixed the reported auth/AI failures and re-verified selected journeys at the same
production-safe tiers. It did **not** execute the full 17-journey harness; the aggregate is
unchanged.

| ID | Session-16 result | Status |
| :--- | :--- | :--- |
| `UJ-04` | Auth redirect allow-list fixed and pushed (`site_url` + localhost/production callbacks); duplicate-signup anti-enumeration and error states handled in the client; operator confirmed sign-in/sign-up work. No automated browser E2E (browser disconnected). | **PASS (operator-confirmed; auth layer)** |
| `UJ-06` | DB checkout produced reservation `d42cf306...` / order `f0f3fd4c...`; `create-order` HTTP replay returned 200 with `idempotent_replay:true`. A fresh reservation was not created, so the non-replay HTTP happy path remains unexecuted. | **PARTIAL** |
| `UJ-10` | Evidence rule re-verified: approval without a storage object fails SQLSTATE `23503` (`prescription_evidence_required`). | **PASS** (unchanged) |
| `UJ-12` | Unchanged from session 14 (customer loyalty 200). | **PASS (API)** |
| `UJ-14` | Admin dashboard allow / customer deny re-verified. | **PASS (authz)** |
| `UJ-16` | Customer broadcast deny re-verified with a warm cache; HTTP fan-out remains staging-only. | **PARTIAL** |
| `UJ-17` | White-label strict surfaces 40/40 PASS; edge-handler guard 14/14; lint/typecheck PASS. | **PASS (gate)** |

The AI assistant is a platform capability rather than a numbered journey: `ai-gateway` is now
deployed and configured, and two live storefront turns returned HTTP 200 through Fanar with a
successful `search_catalog` tool call. See
`docs/evidence/session-16/AI_GATEWAY_LIVE_SMOKE.json`.

**Session-16 aggregate (UJ-01..17):** **11 PASS** - **4 PARTIAL** - **2 NOT TESTED** (unchanged).
UJ-18 BLOCKED by design; UJ-19 RESOLVED. No journey was upgraded on self-reported evidence alone.

## 2d. Session-17 production execution results (2026-10-20)

Session 17 closed `B-08` with a fresh end-to-end checkout and executed the first real browser E2E
(desktop `1440x900` **and** mobile `390x844`). Production remained the authorized test environment
with synthetic fixtures only, and every fixture was verified to zero residue afterwards.

| ID | Session-17 result | Status |
| :--- | :--- | :--- |
| `UJ-01` | Browser E2E rendered home and products with live catalog data (cards present) in both viewports; title `Cure Market`; 0 legacy brand strings in the DOM; 0 console errors, 0 failed requests | **PASS** (API + **UI layer** now exercised) |
| `UJ-06` | Fresh synthetic checkout through the deployed `create-order` Edge Function: `reserve_inventory` with the real signature → HTTP **200** → order created with **server-computed** pricing (subtotal 1 + delivery fee 18.75 = **19.75**) → **0 conflicts** → no `PGRST202` → cleanup to 0 rows in 12/12 tables | **PASS** (HTTP layer - upgraded from PARTIAL) |
| `UJ-16` | The real checkout path created the in-app notification fan-out (1 customer + 6 staff rows) and the outbox rows; all deleted again in the cleanup pass. Push delivery is still not deployed (`notification-worker` local-only, drift `SEC-016`) | **PARTIAL** (unchanged tier, new in-app evidence) |
| `UJ-08` | Unchanged; `track-order` v17 deployed and previously verified 14/14; the tracking UI was not re-exercised this session | **PARTIAL** (unchanged) |
| `UJ-09` / `UJ-15` | Unchanged - DB/contract layer verified earlier; HTTP fixtures still need staging | **PARTIAL** (unchanged) |
| `UJ-05` / `UJ-07` | Not exercised: the cart UI and the payment step were deliberately not driven (no payment path may be touched in this phase) | **NOT TESTED** (unchanged) |
| `UJ-10` | Storage access control re-verified (private bucket, owner-scoped customer policies, staff read-all). The daily integrity audit surfaced **3 lost prescription images** and **3 orphan objects**; no row or object was deleted or modified | **PASS** (unchanged) + new finding |

AI assistant (platform capability, not a numbered journey): the launcher is now present on **mobile**
as well as desktop, and both viewports returned HTTP 200 with `Fanar-S-1-7B` and a successful
`search_catalog` tool call, answering `The store name is "Cure Market".` The same verification was
repeated against the **published** live site (`https://unitedpharmacy.net`, desktop + mobile +
a manually launched real-user Chrome): title `Cure Market`, AI launcher present, one HTTP 200 AI
turn per viewport, 0 legacy brand strings in the DOM.
Evidence: `docs/evidence/session-17/`.

**Session-17 aggregate (UJ-01..17):** **12 PASS** - **3 PARTIAL** (UJ-09, UJ-15, UJ-16) -
**2 NOT TESTED** (UJ-05, UJ-07). UJ-18 BLOCKED by design; UJ-19 RESOLVED. The formal staging
harness remains 0/17 - production-with-synthetic-fixtures is a mitigation, not a closure of `B-02`.
Evidence: `docs/evidence/session-17/`.

## 2e. Session-20 unified implementation & Amedra parity updates (2026-10-25)

Session 20 completed the 27-route / 254-control-pattern / 20-workflow Amedra functional parity reconciliation (`docs/AMEDRA_PARITY_AND_TRACEABILITY_MATRIX.md`) and closed the remaining UI/service workflow gaps without mutating live production rows:

| ID | Session-20 update | Status |
| :--- | :--- | :--- |
| `UJ-11` | Customer `/special-orders` (`SpecialOrders.tsx`) now writes directly to `public.special_order_requests` via `submitSpecialOrder` whenever authenticated, and Admin `/admin/special-orders` (`SpecialOrdersManager.tsx`) now queries `special_order_requests`, supports Walk-in/Phone quick-add, status transitions (`submitted` -> `reviewing` -> `fulfilled`/`cancelled`), and live catalog availability matching (`متوفر الآن بالمخزون`) with WhatsApp customer notification. | **PASS** (DB probe Session 14 + Session 20 full UI/service wiring) |
| `UJ-14` | Admin console expanded to 19 routes with `/admin/pos` (`PosWorkspace.tsx` + `posEngine.ts` + `posEngine.test.ts` `10/10`), `/admin/labels` (`BarcodeLabelsManager.tsx`), `/admin/finance` Sales Mix (`get_sales_mix`) & CSV/JSON/Print export (`financialApi.test.ts`), 8 operational quick-action launchers on `DashboardOverview.tsx`, and the persistent Contextual AI Business Operator drawer (`AdminContextualAiDrawer.tsx`) across all admin screens. | **PASS (authz + T3 unit `33/33` + T4 build)** |
| `UJ-17` | Added white-label `/solutions` (`/pharmacy-solutions`) page (`PharmacySolutions.tsx`); `check-white-label.mjs` and `check-no-secrets.mjs` PASS (`exit 0`). | **PASS (gate)** |

## 2. Aggregate view

| Dimension | Formal staging harness | Session-14 production verification |
| :--- | :--- | :--- |
| Journeys PASS | **0** (the harness itself is verified but not executed against production) | **12** at the stated layer (API/auth/authz/gate + controlled UJ-10/UJ-11 + UJ-08 tracking + UJ-06 HTTP checkout + UJ-01 UI rendering) — see §2a–§2d |
| Journeys PARTIAL | **0** | **3** (UJ-09/15/16 DB or contract layer; HTTP fixtures staged) |
| Journeys NOT TESTED | 17 | **2** UI-only (UJ-05, UJ-07) |
| Journeys BLOCKED | 0 | **1** by design (UJ-18) |
| Journeys RESOLVED | — | UJ-19 (backup/restore, re-verified) |
| Journeys FAIL (executed, broken) | **0** | **0** — no failed journey that was actually executed in a safe tier |
| Journeys with an open security/business finding | — | `B-02` (no staging) keeps the full 17-journey suite and mutation-heavy workflows unproven; `B-07` is **resolved** (runtime handler registration, Session 15) and the deployed `track-order` revision now matches the hardened repo contract. `UJ-18` remains gate-closed until staging + written approval. |

## 3. Release-gate implications

- **No journey may be reported as PASS until executed at least once end-to-end** on a disposable
  staging instance. The journey matrix therefore caps the overall readiness at
  `NOT READY — BLOCKERS REMAIN` even if all static checks pass.
- Execution plan in place (`STAGING_ENVIRONMENT_PLAN.md`): preferred path is a cloud staging project
  seeded from the future verified `B-01` dump — do **not** replay migrations from zero (see `R-13`).
- Runnable procedures: `STAGING_JOURNEY_RUNBOOK.md` (session 9) — per-journey steps, allowed/denied
  checks, fixtures, evidence/cleanup, and the recording template; execute it once staging exists.
  Session-10 automation executes the API-level checks (`scripts/journeys/run-journeys.mjs`, read-only
  by default; writes behind `--mutations`) with the same honesty rules — a journey counts as executed
  only from a real staging run.
- Recommendation before any demo: restore the (future) verified dump into a scratch Supabase
  project, seed demo data, and replay `UJ-01 … UJ-16` there; only then revise statuses.

## 4. Execution evidence to record per journey when run

1. Timestamp + operator + environment (staging ref).
2. Command or click-path used.
3. Observed result (screenshot or response excerpt; **no PII/secrets**).
4. Any console/network error.
5. For write journeys: post-run row-count delta on the staging DB only.
