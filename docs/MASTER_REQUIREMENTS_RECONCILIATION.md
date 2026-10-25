# MASTER REQUIREMENTS RECONCILIATION

**Assessment date:** 2026-10-19 (session 5) · **session-6 delta 2026-10-19 (no matrix rows re-graded upward)**
**Requirements source:** `C:\Users\mazen\Downloads\# MASTER PROMPT — ARGON NOATA-GRAD.txt`
(1,570 lines — §1–§2 safety rules, Phases 0–15, Gates A–H, execution plan, AI addendum,
architecture override).
**Workspace:** `I:\White-template-Implementation-Isolated` (isolated; all reference workspaces untouched).
**Live DB:** `gntpxffonjvnvadjclpl` — **read-only** throughout (this session: SELECT-only evidence queries
via Supabase MCP plus `get_advisors`; no DDL/DML executed).

**Session-6 delta (2026-10-19, no matrix rows re-graded upward):**

| Area | Session-6 movement | Status |
| :--- | :--- | :--- |
| Reset review (`R-15`) | Live read-only FK audit (79/79 resolve); only two gaps into Block A fixed in script revision r3; TRUNCATE-trigger + cron audits clean; gates upgraded (env-scoped + recovery SHA + owner approval); deletion-manifest NOTICE emission added. Still **never executed/syntax-validated** → gate-closed. | **UNVERIFIED (unchanged)** |
| Backup (`B-01`) | Archive multiset re-verified exact (22/22); `scripts/backup/verify-backup-artifacts.ps1` added (PASS); `scripts/backup/new-verified-backup.ps1` prepared. No dump/restore possible on this host. | **BLOCKED (unchanged)** |
| Staging (`B-02`) | No staging project found; synthetic fixtures + env-guarded branch test prepared; mock-side-effect guidance recorded. | **BLOCKED (unchanged)** |
| Branch/inventory | Phase-1 branch attribution prepared as an additive migration (columns + triggers + staff summary RPC); admin orders branch filter shipped (typecheck/build/lint PASS; 4 new tests). Live apply pending staging + approval. | **PREPARED → staging-gated** |
| Credentials (`R-10`/`SEC-019`) | Session-7 fingerprint-only census: this workspace clean (sanctioned `anon` keys only) + repo secrets gate in `lint`; read-only copies 13 / 13 / 7 strict findings (public/non-usable classes; `authenticated` string reclassified as one forged test JWT); one legacy project domain no longer resolves; removal/history/revocation still operator-side. | **BLOCKED — operator action** |
| Prescriptions / returns | Code + live read-only policy checks complete (signed URLs 300 s; owner-folder storage policies; returns action parity 10 server / 8 staff). | **VERIFIED (static + live-read)** |
| Security (`SEC-012`/`SEC-014`) / AI gateway | No deploys; gateway tests re-run 117/117; prepared migrations unchanged. | **PREPARED / NOT DEPLOYED (unchanged)** |
| 17 journeys | Staging still absent → none executed. | **NOT RUN (unchanged)** |

**Session-9 delta (2026-10-19, no matrix rows re-graded):**

| Area | Session-9 movement | Status |
| :--- | :--- | :--- |
| `B-05` `track-order` | Regression suite **6 → 10** (driver-card first-name-only derivation, fresh ping, stale-ping suppression, guest/no-driver query discipline); `config.toml` pins `verify_jwt=false`; deployed-vs-local divergence characterized and contract-checked against web+native clients. | **SOURCE + TEST COMPLETE — RUNTIME PENDING** |
| `B-04` drift | Deployed `cancel-order` v3 fully characterized (service-role direct-write, no idempotency, unchecked release loop, driver any-status cancel); local RPC-delegating revision authoritative for a future authorized deploy; **no deploy**. | **REMEDIATED — VERIFICATION PENDING** |
| `B-01` backup | Counts-only parity baseline + `verify-restore-parity.ps1` committed; dump/restore still blocked (no `pg_dump`/Docker/DB password here). | **BLOCKED (unchanged)** |
| `B-02`/`B-03`/`R-15`/`R-16` | Staging re-verified absent; SEC-012/014 + branch staging test scaffolds; reset script r4 target fingerprint; branch test hardening. | **BLOCKED / PREPARED (unchanged)** |
| Journeys | Runnable `STAGING_JOURNEY_RUNBOOK.md` added; **0/17 executed**. | **NOT RUN (unchanged)** |

**Session-10 delta (2026-10-19, no matrix rows re-graded):**

| Area | Session-10 movement | Status |
| :--- | :--- | :--- |
| Repo integrity (`R-01` follow-through) | Session-9 work recovered intact after the session-9 environment reset discarded the commit attempt; committed locally as `11207d7` (remote unchanged at `d3eaeab`; ahead 2; no push). `0b3d8b9` proven nonexistent. | **VERIFIED (local)** |
| `B-05` `track-order` | Suite **10 → 14** (OPTIONS preflight, 405, malformed JSON, `order_id` validation edges); all 14 PASS. | **SOURCE + TEST COMPLETE — RUNTIME PENDING** |
| `B-04` drift | Evidence package re-hashed **16/16 OK** via new `scripts/security/verify-drift-evidence.ps1`; matrix tally unchanged. | **REMEDIATED — VERIFICATION PENDING** |
| `B-01` backup | New `scripts/backup/capture-parity-baseline.ps1` (dump-time counts baseline via psql; fail-closed exit 2 verified without client tools) pairs with `verify-restore-parity.ps1`. Dump/restore still blocked on this host. | **BLOCKED (unchanged)** |
| `R-15` reset | Revision **r5**: fail-closed CRON DEPENDENCY GUARD + hardcoded-identity audit (jobs 6/7 → one admin identity, preserved by Block D; re-point before delete/demote). No gate/TRUNCATE changes. | **PREPARED (unchanged visibility)** |
| `R-16` branch/inventory | No new code this session; branch staging test + phase-1 migration unchanged (session-9 hardening stands). | **PREPARED → staging-gated** |
| `B-02`/`B-03`/journeys | Staging re-verified absent (single `main` branch, `MIGRATIONS_FAILED`); automation prepared: `staging-smoke.mjs` + `run-journeys.mjs` (production-ref deny guard; writes behind `--mutations`; not executed). | **BLOCKED / NOT RUN (unchanged)** |
| Security scans | Working tree + git history + built assets clean (7 benign infos); advisors identical to baseline. | **VERIFIED (re-scan)** |

**Session-20 delta (2026-10-25 — Unified Master Implementation & Complete Amedra Blueprint Parity):**

| Area | Session-20 movement | Status |
| :--- | :--- | :--- |
| Amedra 27-route / 254-pattern / 20-scenario / 21-API / 8-dialog / 12-test / 7-finding reconciliation | Complete traceability matrix written in `docs/AMEDRA_PARITY_AND_TRACEABILITY_MATRIX.md` mapping every reference item (`R01`–`R27`, `D-01`–`D-08`, `S-01`–`S-20`, `AUTH-01`–`POS-GUARD-01`, `F-01`–`F-07`) to Cure Market components, RPCs, Edge Functions, RLS gates, and tests with zero Amedra brand/data contamination. | **VERIFIED (T3/T4)** |
| Dedicated POS & Cashier Counter (`R02` / `/admin/pos`) | Shipped `PosWorkspace.tsx` + `posEngine.ts` + `tests/posEngine.test.ts` (`10/10` unit tests): shift linking (`open_cash_shift`), barcode lookup, Pack vs Strip pricing & integer pack deduction, `POS-GUARD-01` empty-basket discount block, `POS-RX-GATE-01` prescription gate, live FEFO lot preview (`allocate_batches_fefo`), insurance co-pay split (`record_insurance_claim`), Hold/Resume baskets, audited stock/cash execution (`adjust_inventory`, `post_cash_entry`), and Thermal/A4 receipt printing. | **PASS (T3 unit + T4 build)** |
| Barcode Label Printing (`R14` / `/admin/labels`) | Shipped `BarcodeLabelsManager.tsx`: product queue, uniform vs stock-count quantity modes, `38×25mm`/`50×25mm`/`40×30mm`/custom `mm` presets, content toggles (Brand, Name, Price, Barcode, Batch Lot & Expiry), `CODE128`/`EAN13` SVG generator, and print sheet. | **PASS (T4 build)** |
| Shortage Notebook & Demand Recovery (`R11` / `UJ-11` — `/special-orders` & `/admin/special-orders`) | Wired customer `SpecialOrders.tsx` directly to `submitSpecialOrder` (`public.special_order_requests`), fixed admin `SpecialOrdersManager.tsx` table query, added Walk-in/Phone Quick-Add drawer, status workflow (`submitted` → `reviewing` → `fulfilled`/`cancelled`), and live catalog stock matching (`متوفر الآن بالمخزون`) with one-click WhatsApp customer recovery. | **PASS (T1 DB probe + T4 build)** |
| Financial Cockpit Sales Mix & Report Exports (`R20`–`R22` / `/admin/finance`) | Added `getSalesMix` (`get_sales_mix` RPC), By-Product (`حسب الصنف`) table, and CSV/JSON/Print report export (`buildFinancialReportCsv` preserves `NOT_AVAILABLE` for `null` metrics and includes all `data_gaps`; verified in `financialApi.test.ts`). | **PASS (T3 unit + T4 build)** |
| Persistent Contextual AI Business Operator (`R01`, `R24` / all `/admin/*` routes) | Shipped `AdminContextualAiDrawer.tsx` mounted in `AdminLayout.tsx` across all 19 admin routes with 5 modes (`Ask`, `Analyze`, `Prepare`, `Execute`, `Report`), 6 explicit stages, route-aware live probes, and `409 confirmation_required` approval gates while keeping all 12 deployed Edge Functions (`B-04`) byte-identical. | **PASS (T3 123/123 + T4 build)** |
| Storefront Pharmacy Solutions (`R26` / `/solutions` & `/pharmacy-solutions`) | Shipped white-label `PharmacySolutions.tsx` and linked in `App.tsx`, `layout.tsx`, and `SiteFooter.tsx`. | **PASS (T4 lint + build)** |

**Method.** Every master-prompt requirement area was reconciled against (a) the actual repository,
(b) the canonical docs set, and (c) all execution reports (sessions 1–4 + this session). Statuses are
grounded in the highest evidence tier actually available; nothing is marked PASS without executable or
live-read evidence.

**Status vocabulary** (extends the journey-matrix vocabulary; nothing is rounded up):

| Status | Meaning |
| :--- | :--- |
| **PASS** | Implemented and verified with executable evidence (tests/gates/build) or live read-only observation. |
| **NOT RUN** | Implemented; runtime execution pending staging (no E2E environment exists — `B-02`). |
| **PARTIAL** | Meaningful subset implemented; enumerated gaps remain. |
| **BLOCKED** | Cannot proceed until an operator/environment gate closes (`B-01`, `B-02`, authorization). |
| **FAIL** | Verified broken, absent, or stale with no completed replacement. |
| **UNVERIFIED** | Claimed by some artifact but not independently re-derived. |

**Evidence tiers used below:** **T1** executed runtime · **T2** live read-only DB observation ·
**T3** automated tests · **T4** static code inspection · **T5** documents/runbooks only.

---

## Session-5 delta (what changed in this reconciliation pass)

| # | Change | Evidence |
| :--- | :--- | :--- |
| D1 | Web customer prescription journey added (`/prescriptions`: upload + consent + validation + status tracking + signed-URL preview + delete + realtime) | `apps/shopper-web/src/app/pages/Prescriptions.tsx`, `services/prescriptionsApi.ts`; build chunk `Prescriptions-*.js`; T4 |
| D2 | Shared upload-validation + reference-number domain module with tests | `packages/domain-prescriptions/src/upload.ts`, `workflow.ts`, `tests/prescriptions.test.ts` — 15/15 T3 |
| D3 | Admin **Returns & Refunds console** added (queue, item-level inspection, timeline, refund actions via `process-return`) | `apps/shopper-web/src/app/admin/ReturnsManager.tsx`, `services/adminReturnsApi.ts`, `services/returnsWorkflow.ts`; build chunk `ReturnsManager-*.js`; 12/12 logic tests T3 |
| D4 | Admin **Audit log** page added (platform-wide, action filter; `fetchAuditLog` extended) | `apps/shopper-web/src/app/admin/AuditLogPage.tsx`; T4 |
| D5 | Admin **Branches & Zones** overview added (read-only network view) | `apps/shopper-web/src/app/admin/BranchesManager.tsx`; T4 |
| D6 | Four missing canonical docs written: prescription workflow design, branch & inventory architecture, reset data manifest, post-reset validation (+ this matrix + analytics metric definitions) | `docs/` set — now complete |
| D7 | Reset seed script proven **stale** vs live schema (references `returns`, `branches`, `payments`, … which do not exist); `UJ-18` re-graded accordingly | Live table inventory T2: `order_item_Deductions`, `returns`, `branches`, `payments`, … all absent; see `RESET_DATA_MANIFEST.md` |
| D8 | Live validation evidence refreshed (advisors, table inventory, exact counts) | Supabase MCP `get_advisors` + `execute_sql` read-only, 2026-10-19; see `RESET_DATA_MANIFEST.md` §2 |

Verification for D1–D5: `npm run lint` (typecheck + no-console + white-label) **exit 0**; `npm run build`
**exit 0**; `npm run test:domain-prescriptions` **15/15**; `npm run test:shopper-web` **12/12** (T3).

---

## §1–§2 — Project context and non-negotiable safety rules

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Operate only in the authorized isolated workspace; preserve reference workspaces | **PASS** | `docs/WORKSPACE_AND_PRESERVATION_PLAN.md`; all session-5 writes confined to `I:\White-template-Implementation-Isolated` | Keep archiving after edits (R-01) |
| Never mutate live business data; remote restrictions (no deploys, no destructive SQL) | **PASS** | Live DB used SELECT-only in every session incl. this one (T2); production deploy of `ai-gateway` still NOT RUN; no RLS/grant changes applied | Await operator authorization for the two prepared migrations (`B-03`) |
| Credential/privacy protection (no secrets in docs/logs; Fanar key server-side only) | **PASS** | `supabase/functions/.env.local` holds `FANAR_API_KEY`; never printed/committed; no new secrets in session-5 artifacts | — |
| Evidence and honesty (no invented results; explicit status per claim) | **PASS** | This matrix + `FINAL_INDEPENDENT_AUDIT.md` §3 corrections; status vocabulary enforced | — |

## §3 — Phase Zero: full discovery and baseline

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Full project discovery, inventory, and baseline | **PASS** | `docs/FINAL_INDEPENDENT_AUDIT.md`, `docs/DATABASE_MIGRATION_RECONCILIATION.md`, `docs/PROJECT_MASTER_STATUS.md`; session-5 four-agent recon + live counts | Keep baseline current per session |

## §4 — Phase One: architecture and database redesign

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Pharmacy + branch model (branches, delivery zones, branch snapshot on orders) | **PARTIAL** | `Branch` (6 live rows) + `DeliveryZone` (24 live rows) T2; `orders.branch_id/zone_*` migrations `20260826953000…`; `resolve_delivery_zone` family incl. workload-aware + surge fixes; branch assignment `profiles.branch_id` + `set_pharmacist_branch` | Branch-scoped inventory model not implemented — design + staged plan in `BRANCH_AND_INVENTORY_ARCHITECTURE.md` |
| Single pharmacy vs multi-tenant separation | **PARTIAL** | Single merchant instance per deployment (white-label provisioned); multi-branch within one pharmacy | Multi-pharmacy tenancy not required for v1; documented |
| Migration strategy executed safely (no live writes from workspace) | **PASS** | 153 local migration files / 158 applied remote migrations (T2 `list_migrations`); remote-only drift reconciled in `20261017200000_reconcile_remote_only_migrations.sql` | `R-13` replay-safe-from-zero remains a known constraint |
| Known schema drift honestly tracked | **PASS** | `prescriptions` base table DDL absent from repo (created in Studio per `PROJECT_HANDBOOK.md`) — recorded in every status doc since audit | Fold base DDL into a future baseline-repair migration (prepared only) |

## §5 — Phase Two: greenfield data reset program

| Step | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| 1. Inventory the data | **PARTIAL → improved** | `RESET_DATA_MANIFEST.md` §2 (99 live public tables inventoried; exact counts 2026-10-19) | Repeat counts at execution time |
| 2. Classify the data | **PARTIAL** | Classification table in `RESET_DATA_MANIFEST.md` §3 (business / configuration / preserved / audit) | Operator sign-off on preserve list |
| 3. Produce and test the reset procedure | **FAIL (existing script) → PARTIAL (reconciled manifest)** | `supabase/seed/merchant_clean_reset_and_demo_seed.sql` references **legacy schema** (`returns`, `branches`, `payments`, `notification_logs`, …) that no longer exists (T2) — any run aborts on the first missing table; reconciled delete/preserve lists now written in `RESET_DATA_MANIFEST.md` §4 | Write + dry-run the reconciled v2 reset script on staging (not yet done) |
| 4. Secure the post-reset bootstrap | **PARTIAL (prepared)** | `POST_RESET_VALIDATION.md` (read-only verification SQL, expected values, smoke checklist); hard recovery gate variable retained | Execute after a future reset |
| 5. Execute only after final approval | **BLOCKED** | `B-01` (no dump + verified restore) and `B-02` (no staging); gate unchanged | Operator: satisfy `B-01` → staging dry-run → approval |

## §6 — Phase Three: complete Supabase integration

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Integration + security audit of the live project | **PASS** | `SECURITY_REMEDIATION_REPORT.md`; live re-verification in `FINAL_INDEPENDENT_AUDIT.md`; session-5 `get_advisors` refresh (security lints: 11 INFO `rls_enabled_no_policy`, 5 WARN `extension_in_public`, 5 WARN anon-SDEF, 96 WARN authenticated-SDEF, 1 WARN leaked-password — all classified, see §15) | — |
| Fix anon write/grant gaps | **PASS (key surfaces) / FIX PREPARED (`SEC-014`)** | `20260902140000_close_anon_write_and_auth_gaps.sql` applied; `SEC-014` least-privilege migration prepared, unapplied (`B-03`) | Apply after backup + staging + approval |
| Coupon read scoping (`SEC-012`) | **FIX PREPARED — NOT APPLIED** | `supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql` | Same approval path |
| Client integration correctness (site + native use Supabase directly with RLS) | **PASS (T4) / NOT RUN (T1)** | Services under `apps/shopper-web/src/services/**`, `apps/shopper-native/src/**`; no service-role keys client-side | Journeys need staging |
| Data synchronization (catalog/stock/orders) | **PARTIAL** | Catalog via anon-readable RPCs; stock via `reserve_inventory`/`validate_inventory`; realtime used on notifications/returns/prescriptions | Branch-scoped sync absent; see Phase 5 |

## §7 — Phase Four: prescription system (روشتات)

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Patient-facing: upload, status tracking, reference number, privacy consent | **PARTIAL → improved** | **New this session:** web `/prescriptions` (`Prescriptions.tsx`, `prescriptionsApi.ts`) with explicit consent checkbox, local validation (type/size via `validatePrescriptionUpload`), derived submission reference (`RX-XXXXXXXX`, `formatPrescriptionReference`), status chips, rejection reason, signed-URL preview (5 min), delete own pending record, realtime updates; native flow already existed (`apps/shopper-native/src/features/prescriptions/**`) | Consent is UI-level only (no dedicated column); web refill request not offered (native-only); runtime NOT RUN |
| Pharmacist workflow: review queue, approve/reject with reasons, audit trail, refill handling, controlled-med gating | **PASS (T3/T4) / NOT RUN (T1)** | `PrescriptionsManager.tsx` + `PrescriptionReviewDialog.tsx`; migrations `20260705120000` (review workflow), `20260809120000` (review RPC), `20261017200000` (workflow guard trigger); `prescription_review_history` (live T2); refill statuses `pending…cancelled`; `is_controlled`/`dea_schedule` columns | — |
| Patient notifications on status change | **PASS (codes) / NOT RUN (T1)** | Staff-submission notification RPC `notify_staff_prescription_submitted`; notification pipeline (`notifications` 924 rows live T2) | Reviewer-decision notification path not exercised end-to-end |
| OCR / AI assistance for prescriptions | **NOT IMPLEMENTED (deliberate)** | Native tool-calling disabled (`AI_ENABLE_NATIVE_TOOLS=false`); gateway provides text assistance only; no OCR module exists | Documented as post-v1 candidate; no fabrication |
| Prescription data protection (private bucket, path integrity, audit) | **PASS (T3/T4)** | Bucket `prescriptions` private; policies hardened (`20260817100000`, `20260923121822` image integrity); admin `auditPrescriptionStorageIntegrity`; customers never read `admin_notes` (web service selects explicit safe columns) | Retention/erasure policy still doc-only (see design doc §7) |
| Testing requirements | **PARTIAL → improved** | New T3: 15 domain tests (validation edge cases, reference formatting, workflow mapping, path traversal denial); native suites (13 suites / 173 tests, prior session); admin/state-machine tests pending | Cross-user access denial + transition tests live in native suite already; staging E2E pending |

## §8 — Phase Five: multi-branch pharmacy operations

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Pharmacy/branch administration (hours, status, staff, zones) | **PARTIAL → improved** | **New:** admin `/admin/branches` read-only overview (branches, zones, staff, 30-day order counts) with honest note on write path; staff branch assignment already via `set_pharmacist_branch` (StaffManager) | Branch create/edit/hours UI pending backend decision (Prisma ops vs Supabase) — see architecture doc |
| Catalog & inventory per branch, concurrency-safe stock | **PARTIAL** | Global stock model (`products.Stock` + `inventory_state`/`inventory_reservations` + `stock_movements` ledger, 661 rows live); `reserve_inventory` concurrency-safe (SEC-003 verified) | **Branch-scoped inventory absent** — target design + staged plan in `BRANCH_AND_INVENTORY_ARCHITECTURE.md` §4 |
| Fulfillment: branch selection at checkout, branch snapshot, zone fees (base/free-above/surge), workload-aware | **PASS (T2/T4) / NOT RUN (T1)** | `resolve_delivery_zone` workload-aware RPC + surge cast fixes (`20260829030000`, `20261010120000`); `orders` zone/branch snapshot columns; 24 live zones | — |
| Branch order queues | **PARTIAL** | `orders.branch_id` + branch-aware pharmacist RLS policy; OrdersManager has no branch filter/queue view | Add branch dimension to admin orders (follow-up; code-level, no migration needed) |
| Branch-level reporting | **PARTIAL → improved** | Branches page shows per-branch 30-day order counts (real data) | Dashboard/report RPCs are not branch-parameterized; see analytics doc |
| Branch-scoped access control | **PARTIAL** | Pharmacist policy branch-aware; `profiles.branch_id`; staff assignment RPC | Sub-branch isolation of managers not implemented |

## §9 — Phase Six: full website and native application completion

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Website (catalog, search, cart, checkout, payments-as-flagged, orders, tracking, returns, special orders, prescriptions, notifications, profile, support/policies) | **PARTIAL → improved** | Route table `apps/shopper-web/src/app/App.tsx`; **new** `/prescriptions`; returns `/returns`; existing journey coverage in `CRITICAL_USER_JOURNEY_MATRIX.md` | All write journeys NOT RUN (staging, `B-02`); web test runner still absent for components (logic tests added via Node) |
| Native application parity (shopper, pharmacist, driver; prescriptions; AI assistant) | **PASS (T3/T4)** | `apps/shopper-native` — 13 suites / 173 tests (prior session); pharmacist return inspection + prescription review; assistant complete | E2E on device NOT RUN |
| Technical quality gates | **PASS** | Session 5: `npm run lint` exit 0 (typecheck + no-console + white-label 40 strict surfaces); `npm run build` exit 0 | — |
| Non-primary apps (`apps/admin`, `apps/courier-mobile` empty; `cashier-mobile`, `customer-mobile`, `ops-dashboard` stubs) | **FAIL (by scope)** | Directory inspection (recon) | Intentionally out of v1 scope — recorded, not hidden |

## §10 — Phase Seven: administration panel

| Module | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Overview/analytics | **PARTIAL** | `DashboardOverview.tsx` (KPIs, trend, status breakdown) | Branch dimension absent; metric definitions now documented (`ANALYTICS_METRIC_DEFINITIONS.md`) |
| Orders & fulfillment | **PASS (T4)** | `OrdersManager.tsx`, `OrderDetailDrawer.tsx` | Branch filter follow-up |
| Returns & refunds | **PARTIAL → improved** | **New:** `/admin/returns` — queue buckets, search, detail drawer, item inspection (four dispositions), timeline, refund records, action gating by role/status, confirmations, audit logging; engine `process-return` unchanged | Driver-side pickup remains native; runtime NOT RUN |
| Prescriptions review | **PASS (T4)** | `PrescriptionsManager.tsx` + review dialog | — |
| Catalog & inventory | **PARTIAL** | `ProductManager.tsx`, `FastProductEntry.tsx`, barcode scanner | Stock-movement viewer UI absent (ledger readable by admins) |
| Staff/roles/users | **PASS (T4)** | `StaffManager.tsx`, `UsersManager.tsx`, suspension/delete dialogs | — |
| Promotions | **PASS (T4)** | `PromotionsManager.tsx` + copilot workspace | Coupon-batch admin UI absent |
| Notifications | **PARTIAL** | `NotificationsManager.tsx` (send/broadcast) | Delivery-status view impossible client-side: `notification_outbox`/`_attempts` are RLS-enabled with **zero client policies** (service-role only, confirmed live) — would need a staff-scoped RPC migration |
| AI operations | **PASS (T4)** | `AiOperationsPage.tsx` (session 4) | — |
| Audit events | **PARTIAL → improved** | **New:** `/admin/audit` platform-wide log with action filter (`AuditLogPage.tsx`; `fetchAuditLog` extended) | — |
| Pharmacies & branches | **PARTIAL → improved** | **New:** `/admin/branches` read-only overview | Branch CRUD pending backend decision |
| Integration health / system health | **NOT RUN** | `integration_events` table exists (0 rows live) | No operator surface yet; scoped as a follow-up |
| Reports/exports | **PARTIAL** | CSV/export helpers exist inside some managers | No central reports module |

## §11 — Phase Eight: analytics / business intelligence

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Trustworthy KPIs + trends | **PARTIAL** | `adminDashboardApi.ts` → `get_orders_dashboard` RPC (`total_orders`, `total_sales`, `orders_by_day`), `fetchDirectorySummary` (recently-active 7d), low-stock count (`products.Stock` 1..5), barcode coverage; `DashboardTrendChart.tsx` | Metric definitions were implicit — now explicit in `ANALYTICS_METRIC_DEFINITIONS.md`; no branch/time-slicing parameters |
| Reporting domains (sales, fulfillment, inventory, customers, prescriptions, returns) | **PARTIAL** | Sources exist per domain (tables + RPCs listed in the metrics doc) | No consolidated report module; returns/refunds analytics absent from dashboard |
| AI-assisted analytics summaries | **NOT IMPLEMENTED** | Gateway exists but no analytics-summary workflow wired | Deliberate deferral; gateway could host it later |

## §12 — Phase Nine: AI platform (Fanar, Auto routing, gateway)

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Backend gateway, provider adapter, Auto routing, registry, admin ops, native assistant | **PASS (provisional acceptance, session 4)** | `supabase/functions/ai-gateway/**` (13 modules); `npm run test:ai-gateway` 117/117 (T3); `npm run smoke:ai-fanar` 6/6 PASS (T1, session 4); `/admin/ai` page; native assistant 13/13 suites | Not repeated this session (per standing instruction); production deploy NOT RUN |
| 23 models registered / 14 routable; unauthorized models visible with reason | **PASS** | `registry.ts` + live probe evidence `docs/evidence/ai/fanar-live-probe-2026-10-18.json` | 4 models not probed (TTS/STT/DeepResearch) — documented; tools/agentic models 422/403 provider-side |
| Reliability/cost controls (§12.5) | **PARTIAL** | Timeouts, retries, rate limiting, circuit breaker, quota awareness in gateway (T3) | Durable quota/conversation ledger **not written/applied** — docs+admin copy corrected honestly |

## §13 — Phase Ten: notifications and background processing

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Notification pipeline (outbox, delivery attempts, idempotency) | **PASS (T2/T4)** | `20260713090000_notification_delivery_pipeline.sql`; live: `notification_outbox` 892 / attempts 988 / notifications 924 | — |
| Worker deployment + scheduling | **BLOCKED** | `notification-worker` exists locally, not deployed (`B-04`); no `cron.schedule` registered (verified) | Deploy + schedule after drift reconciliation authorization |
| In-app notification center (web + native) | **PASS (T4)** | `/notifications` page + native; realtime subscription | — |
| Delivery-status operator view | **BLOCKED (by design)** | Outbox tables have RLS enabled with no client policies (T2) | Needs staff-scoped RPC migration + UI (prepared-work item) |
| Background jobs (reservations expiry etc.) | **PARTIAL** | `20260904160000_schedule_expire_stale_reservations.sql`; cron 6,7,9,10,11 **inactive** (prior live check) | Operator decision on which crons to enable post-restore |

## §14 — Phase Eleven: testing, security verification, regression control

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Automated test coverage | **PARTIAL → improved** | Session 5 additions: domain 15/15, web logic 12/12; existing: gateway 117/117, native 173 tests; **still no E2E** (no framework, no staging) | E2E only after `B-02` |
| Security regression scenarios (authz, cross-user access, anon surfaces) | **PASS (T2/T3 where executable)** | `SECURITY_REMEDIATION_REPORT.md` scenario matrix; live policy/function re-verification; advisors refresh this session | Two prepared migrations still awaiting approval (`B-03`) |
| Regression control without git | **PARTIAL (process risk R-01)** | Workspace archives per session (`WORKSPACE_AND_PRESERVATION_PLAN.md` §3) | A git repo would materially improve this; operator decision |

## §15 — Phase Twelve: performance, observability, operations

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Performance hygiene | **PARTIAL — advisories inventory** | Live `get_advisors` (2026-10-19): performance = 55 unindexed FKs, **126 `auth_rls_initplan`**, 134 unused indexes, 177 multiple-permissive-policies | Prioritized fix list is a prepared-work item; requires migrations (gated) |
| Observability | **PARTIAL** | AI ops page shows gateway health/usage (in-memory per container); no APM/log drains | Durable metering pending |
| Operations documentation | **PASS** | Runbooks: backup/restore, staging, security containment, workspace preservation | — |

## §16 — Phase Thirteen: white-label onboarding and commercial readiness

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| White-label runtime config (brand, colors, currency, flags, per-surface) | **PASS (T3/T4)** | `packages/design-tokens/**`; loaders; `check-white-label.mjs` exits 0 across 40 strict surfaces (session 5 re-run) | — |
| Merchant setup documentation | **PASS** | `WHITE_LABEL_MERCHANT_SETUP.md` (+ Firebase placeholder procedure `R-11`) | — |
| End-to-end provisioning of a new merchant instance | **NOT RUN** | `CRITICAL_USER_JOURNEY_MATRIX.md` UJ-17 | Replay on staging |

## §17 — Phase Fourteen: documentation and project organization

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Canonical documentation set complete | **PASS** | The 4 previously missing docs now exist: `PRESCRIPTION_WORKFLOW_DESIGN.md`, `BRANCH_AND_INVENTORY_ARCHITECTURE.md`, `RESET_DATA_MANIFEST.md`, `POST_RESET_VALIDATION.md`; plus `ANALYTICS_METRIC_DEFINITIONS.md`, this matrix, `SESSION_5_EXECUTION_REPORT.md` | — |
| Session reports current | **PASS** | `SESSION_5_EXECUTION_REPORT.md` (this session); sessions 1–4 reports on file | — |

## §18 — Phase Fifteen: greenfield reset execution and post-reset validation

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| Reset execution | **BLOCKED** | `B-01`/`B-02`; hard gate inside the seed script; reset script additionally **stale** (D7) | Operator: `B-01` → staging dry-run of a reconciled script → approval |
| Post-reset validation | **PARTIAL (prepared)** | `POST_RESET_VALIDATION.md` — verification SQL, expected values, smoke matrix | Execution after reset |

## §19 — Final release gates A–H

See `COMMERCIAL_RELEASE_GATE.md` §3 for the full mapping table. Summary:

| Gate | Subject | Status |
| :--- | :--- | :--- |
| A | Architecture | **PARTIAL** — branch-scoped inventory gap; prescriptions base-DDL drift documented |
| B | Security & data protection | **FIX-PENDING** — all major remediation verified; two prepared migrations await authorization (`B-03`) |
| C | Recovery | **BLOCKED** — `B-01` |
| D | Application functionality | **NOT RUN** — journeys cannot execute without staging (`B-02`); code-level gates PASS |
| E | Intelligence & analytics | **PARTIAL** — AI platform provisionally PASS (session 4); analytics branch-awareness pending |
| F | Greenfield readiness | **BLOCKED** — reset gate + stale script reconciliation |
| G | Controlled demo | **BLOCKED** — needs isolated demo env (staging) |
| H | Commercial release | **BLOCKED** — depends on A–G |

## §20 + AI addendum / architecture override

| Requirement | Status | Evidence | Gap / next step |
| :--- | :--- | :--- | :--- |
| This session's execution plan (reconcile + continue implementing) | **PASS (for scope)** | This matrix + `SESSION_5_EXECUTION_REPORT.md` | Continue with prioritized follow-ups below |
| AI addendum: real adapter, shared gateway, genuine Auto mode, registry, safety, acceptance tests | **PASS (provisional)** | Session-4 evidence (117/117 tests, 6/6 smoke, probe JSON) | Do not repeat; deploy remains NOT RUN |
| Architecture override (Supabase-centric gateway, credential server-side, Auto mode, app-wide integration) | **PASS (provisional)** | `docs/AI_ROUTING_ARCHITECTURE.md`; gateway code | Durable ledger; SSE adoption in web widget (deferred) |

---

## Prioritized follow-up list (post-session-5)

1. **Operator:** `B-01` dump + verified restore → unblocks C/F/G.
2. **Operator:** staging per `STAGING_ENVIRONMENT_PLAN.md` → execute UJ-01…UJ-17 (D).
3. **Engineering (no migration needed):** branch filter in OrdersManager; central reports/exports; integration-health page from `integration_events`; embed metric definitions link in dashboard.
4. **Engineering (prepared migrations, gated):** reconciled reset script v2 + rehearsal; notification-delivery staff RPC; `SEC-012`/`SEC-014` apply; branch-scoped inventory phase 1; prescriptions base-DDL baseline fold-in.
5. **Engineering (quality):** component-test runner for web; performance advisor burn-down (start with `auth_rls_initplan`); AI durable ledger.
