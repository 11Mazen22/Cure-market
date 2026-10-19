# SESSION 14 EXECUTION REPORT — Runtime Recovery and End-to-End Completion

**Dates:** 2026-10-19 → 2026-10-20 (UTC session window ~21:30–22:15)
**Mode:** direct production development (operator authorization: schema/RPC/RLS repairs, Edge Function
diagnosis + minimal corrective deploy, diagnostics, reversible configuration; everything else
inspection-first)
**Live project:** `gntpxffonjvnvadjclpl` — verified live (`https://gntpxffonjvnvadjclpl.supabase.co`)
**Workspace:** `I:\White-template-Implementation-Isolated` — HEAD `01e5635` at session start (matches
the reported state), clean tree, branch ahead 6, remote `White-ecommerce-project-clean` `main` at
`d3eaeab` (unchanged).
**Not performed (by instruction):** Git pushes, Vercel/Git-connected deploys, deletion of real
accounts/repositories/backups/user records, database-wide reset or bulk delete, GitHub visibility
changes, unrelated credential rotation, use of `supabase-red-garden`, secrets or customer data in
output. No password or key value was written to any file, argument, or log.

---

## 1. Outcome summary

| Area | Result |
| :--- | :--- |
| `B-07` — Edge Function artifacts do not initialise | **ROOT CAUSE ESTABLISHED (platform side)** — every artifact built after ~2026-10-06 hangs in init (no handler logs) until the ~150 s `WallClockTime` kill → 504. Reproduced with a zero-dependency, new-record canary. No working deploy path from this workspace; **requires Supabase support + operator dashboard/CLI** (blockers doc). |
| `B-02` — staging | **BLOCKED (unchanged)** — no staging project exists (the only second project is the unrelated Noata project; `supabase-red-garden` is not authorized). Formal 17-journey harness therefore remains staging-only. |
| `B-06` — returns repair | **VERIFIED STANDING** — definition md5 `a4a9f40fc431ba8c3af033f9da332582`; behaviour re-verified in a rolled-back production transaction (eligible / not-delivered / submit / replay / non-owner). |
| `B-03` — SEC-012 / SEC-014 | Verified standing on production (coupon policies staff-only; anon = 12 SELECT-only objects, 0 non-SELECT). |
| `R-16` — branch-scoped inventory phase 1 | Verified live: 4 `branch_id` columns, 4 branch functions, 3 triggers, 6 branch FKs; `branch_inventory_summary()` denies anon/customer and returns **6 branch rows** for a staff (pharmacist) JWT. |
| **New defect found + fixed** | `get_catalog_light()` was broken live for anonymous callers (`42703 column p.code does not exist`, incl. schema hints). Repaired via migration `fix_get_catalog_light_storefront_contract` (remote `20261019214920`); anonymous call now **HTTP 200 with 8,283 products**. Rollback captured. |
| **New test-harness defect found + fixed** | UJ-11 sent an international phone (`+20…`) while `special_order_requests_phone_check` enforces Egyptian local format; harness corrected to `01000000000`, live insert then **201 Created** (cleaned up). |
| **New drift finding** | Deployed `track-order` (v15) is an **older revision** than the repo source: no-auth/no-token returns `404` (repo revision returns `401`), invalid token also `404`. No token/order data is disclosed — verified against a real order id. Redeploy is blocked by `B-07`. |
| Journeys | **Not 17/17, and not claimed as such.** Formal harness: 0/17 (staging-only). Production verification performed in three tiers: live HTTP probes (anon/customer/staff/driver), controlled end-to-end with synthetic fixtures (UJ-10, UJ-11), and rolled-back DB-layer simulations for mutation-heavy flows (UJ-06, UJ-09, UJ-15, UJ-16, cancellation). Per-journey outcomes in §5. |
| Verification battery | typecheck + lint gates PASS; web 16/16; domain 15/15; AI gateway 117/117; track-order 14/14; harness selftest 17/17; drift evidence 16/16; backup storage artifacts 22/22; production build PASS. |
| Cleanup | All synthetic fixtures removed; every residue counter = **0**. |
| Git | Local commit only; remote `main` untouched. |
| **Release status** | **`NOT READY — BLOCKERS REMAIN`** (unchanged). |

---

## 2. Identity gate (before any change)

| Check | Value |
| :--- | :--- |
| Workspace | `I:\White-template-Implementation-Isolated` |
| Git HEAD at start | `01e5635` (matches session-13 report/final state) |
| Branch | `main`, clean tree, ahead 6 of remote |
| Remote | `White-ecommerce-project-clean` → `main` `d3eaeab` (unchanged all session) |
| Live project | `gntpxffonjvnvadjclpl` (confirmed via management API + live REST) |
| Second MCP project | `jdkfqdzgphzqbbzmerzr` = **Noata** (`noata-ai`, `noata-ai-v2`) — unrelated, untouched |

No identifier mismatch was found, so the authorized work proceeded.

---

## 3. `B-07` — diagnosis (platform-side artifact initialisation)

### 3.1 Evidence collected this session

| Observation | Result |
| :--- | :--- |
| `cancel-order` v8 (`e38fa087-9006-4d32-bd77-df7073406226`) | Every request hangs with **no handler log**; killed at ~150 s; client receives 504. |
| `process-return` v9 (`a06c0be7-653c-4b12-a937-fe6be3395c14`) | Same signature. |
| Historical failing request | `function_edge_logs`: `cancel-order` v5 OPTIONS `ms=150174 sc=504`. |
| New canary `session14-canary` (`e21115ec-0685-4103-b0cc-210b728b4bbd`, v1) | Fresh function record, new slug, **zero dependencies**, `verify_jwt=false`, ezbr `62aa6dbb…fd9a99`. Boot logged at 21:33:46/21:34:15 UTC with `boot_time 18 ms`, region `eu-central-2` — then no handler execution; GET attempts curl `000` after 25 s; `WallClockTime` kill. |
| Older artifacts (same project/region) | `capture-railway-openwebui-backup` 410 in 0.81 s; `resolve-permissions` 204 in 0.88 s; `track-order` 200 in 0.28 s; `create-order` 200 in 0.31 s — all serve normally. |

### 3.2 Exclusions

The failure is **not** function content, dependencies, imports, JWT settings, secrets, region, or
function-record state: an empty canary with a new record and no imports fails identically, while
pre-2026-10-06 artifacts in the same region serve in <1.3 s. Boundary window: last known-good artifact
2026-10-06 19:19 (`capture-railway` v5); first known-bad 2026-10-17 17:35 (`process-return` v9);
canary built 2026-10-20 is also bad.

### 3.3 Deploy-path check

- Supabase CLI **v2.121.0** is installed, but no personal access token exists on this host
  (`C:\Users\mazen\.supabase` holds only telemetry/traces) and no dashboard session is available.
- Management-API raw-file deploys (MCP) are the only automated path; **all** of them produce hanging
  artifacts. A blind redeploy would take working endpoints (e.g. `create-order`, `cancel-order`) out of
  service, so no further deploys were attempted.
- The canary is retained as a harmless, documented health probe (new-record DELETE is not exposed by
  the available tooling; removal is listed in the blockers doc).

### 3.4 Conclusion

> **Correction (Session 15, 2026-10-20):** this conclusion was incomplete. The failure was an
> **application-compatibility regression in the new Edge Runtime**, not a platform outage and
> not specific to the MCP upload path. New artifacts only dispatch requests to an explicitly
> registered handler (`Deno.serve`/std `serve`); a bare `export default` boots but never runs.
> Paired canaries proved it. `cancel-order` v10, `process-return` v11, and `track-order` v16 now
> register `Deno.serve` and serve. See `SESSION_15_EXECUTION_REPORT.md`.

`B-07` is a **platform control-plane / artifact-runtime regression**: newly built artifacts are marked
`ACTIVE` but never reach the user handler. Correction requires Supabase support (project
`gntpxffonjvnvadjclpl`, region `eu-central-2`) and an operator-side deploy path. This workspace cannot
repair it; all application-level work that does not depend on deploying new function artifacts was
completed (see §5).

---

## 4. Defect found and repaired — `get_catalog_light()` storefront contract

### 4.1 Defect

Anonymous `POST /rest/v1/rpc/get_catalog_light` returned **HTTP 400**:

```
42703: column p.code does not exist
HINT: Perhaps you meant to reference the column "p.Code".
```

The function body (remote-only definition) referenced lowercase columns (`p.code`, `p.barcode`,
`p.name`, `p.price`, `p.category_id`, joined `public.inventory`) that do not exist on the legacy
`public.products` table, which exposes historical mixed-case columns (`"Code"`, `"Barcode"`, `"Name"`,
`"Name_Ar"`, `"Name_En"`, `"Price"`, `"Stock"`, `"Category"`, `"Category_Name"`,
`"Category_Name_En"`). Impact: the anonymous catalog contract used by the journey harness and the
staging smoke runbook was broken, and the error leaked schema hints to unauthenticated callers.
Public storefront traffic uses other working surfaces (`search_products`, direct table reads), so this
was an availability/contract defect, not a customer-data exposure.

### 4.2 Repair

Migration `supabase/migrations/20261019220000_fix_get_catalog_light_storefront_contract.sql`
(remote apply-time version **`20261019214920`**, name `fix_get_catalog_light_storefront_contract`):

- Re-implements the same declared response contract using the column patterns already proven by the
  live, working `search_products()` RPC.
- Keeps `SECURITY DEFINER`, pins `search_path = public`, active products only, stock mirrored from
  `products."Stock"`.
- Restores the established ACL: `REVOKE ALL … FROM PUBLIC; GRANT EXECUTE … TO anon, authenticated,
  service_role`.

Verification after apply:

| Check | Result |
| :--- | :--- |
| Anonymous HTTP call | **200**, 8,283 products (matches the known catalog size) |
| Sample row | `code=G10`, `price=10`, `in_stock=true` |
| Body | read-only `SELECT`; no dynamic SQL |
| Security advisors | unchanged (5 anon-executable SECURITY DEFINER RPCs remain an accepted storefront surface, `AR-01`) |
| Rollback | `docs/evidence/session-14/ROLLBACK_get_catalog_light.sql` (pre-repair definition, byte-captured) |

---

## 5. Journey execution — production, honestly classified

**Method.** The canonical harness (`scripts/journeys/run-journeys.mjs`) refuses production by design, so
it was not pointed at production and its selftest result is **not** reported as journey execution. Each
journey was instead replicated at the strongest tier that is safe on production:

1. **Live HTTP** with the publishable key and real GoTrue sessions for deterministic synthetic users.
2. **Controlled end-to-end** where all writes are synthetic and fully cleaned up (UJ-10, UJ-11).
3. **Rolled-back transaction simulations** using the same RPCs/tables for flows whose HTTP happy path
   would fan out customer/staff notifications or require persistent production fixtures (UJ-06, UJ-09,
   UJ-15, UJ-16, cancellation).
4. Anything requiring a UI, storage-proof uploads with staff review, or a persistent multi-actor
   fixture is marked **NOT TESTED / BLOCKED** against `B-02`.

**Synthetic fixtures (all deleted at the end):** customer `54c0ffee-…-0001`, pharmacist `…-0002`,
driver `…-0003`, manager `…-0004` (`@probe.invalid`). Real GoTrue password grants succeeded for each
(UJ-04 evidence). No real customer data was read or written; cross-user reads were probed with real
record ids and returned zero rows.

| ID | Journey | Live result | Classification |
| :--- | :--- | :--- | :--- |
| `UJ-01` | Browse catalog | `get_catalog_light` anon **200 / 8,283 products** after repair; `search_products` 200 | **PASS** (API layer; UI not exercised) |
| `UJ-02` | Search + injection probe | `search_products` 200 with results; injection payload `' or 1=1 --` neutral 200 | **PASS** (API layer) |
| `UJ-03` | Product stock visibility | `validate_inventory` anon 200 `{ok:false,total:20,reserved:0,available:20,committed:0}` for 9,999,999 requested | **PASS** (API layer) |
| `UJ-04` | Auth / sign-in | 4/4 real GoTrue password grants 200 (customer/pharmacist/driver/manager); ghost user → 400 invalid credentials (no oracle) | **PASS** (auth service) |
| `UJ-05` | Cart | client-side only; no server state | **NOT TESTED** |
| `UJ-06` | Checkout | HTTP negatives: no auth **401**, empty cart **400 `Cart is empty`**, no coordinates **422 `location_required`**, manipulated price **409 `cart_changed`**, OPTIONS 200. DB-layer happy path (rolled back): reserve → replay same reservation → order+item → commit → inventory `committed 1` → stock 20→19 → 2 stock movements → notification + outbox insertable → over-reservation `22023 insufficient_stock`. | **PARTIAL** — HTTP happy path deliberately **not executed** (would enqueue real staff push/outbox notifications); requires staging |
| `UJ-07` | Manual payment proof | storage proof + staff verification flow, UI-dependent | **NOT TESTED** |
| `UJ-08` | Guest tracking | Real order id, no token → **404** `Order not found`; invalid token → **404**; no `qr_token` in response. Deployed source lacks the repo's `401 Authentication or valid QR token required` guard → older deployed revision. | **PARTIAL / contract deviation** (no data disclosure; redeploy blocked by `B-07`) |
| `UJ-09` | Returns | anon insert + eligibility **401**. Rolled-back owner simulation: eligible `true`; pending order → `ORDER_NOT_DELIVERED`; submit success; replay same request id ("Idempotency recovery"); non-owner → `ORDER_NOT_FOUND`; 1 return line. | **PARTIAL** — DB/RPC layer PASS; HTTP customer flow requires a delivered production fixture (staging) |
| `UJ-10` | Prescription upload + pharmacist review | **Controlled end-to-end PASS**: owner upload to private bucket 200; anon 400; other authenticated user 400; pharmacist 200. Customer insert → forced `pending_review`, image integrity `available`; customer self-approval → **403 `staff_review_required`**; pharmacist approval → 200 reviewed_by=pharmacist; audit history = pending (customer) + approved (pharmacist); cleanup residue 0. Anon table read 401. | **PASS** (controlled production verification) |
| `UJ-11` | Special-order enquiry | anon insert **401**; customer insert **201** with local phone (harness fixture corrected); row deleted; residue 0 | **PASS** (controlled production verification) |
| `UJ-12` | Loyalty | anon **401**; customer **200** `{frozen:false,balance:0,tier_id:null,…}` | **PASS** (API layer) |
| `UJ-13` | Coupons | anon `coupons` read **401**; `validate_coupon` anonymous **401**, no schema/internal error leakage | **PASS** (API layer; checkout coupon e2e staging-only) |
| `UJ-14` | Admin/ops console | anon dashboard **401**; pharmacist **200**; customer **403 `42501 insufficient_privilege`** | **PASS** (authorization layer) |
| `UJ-15` | Driver delivery updates | anon **401**; driver on fake assignment **400 `22023`** controlled. Rolled-back simulation: driver accepts → `assignment.accepted`, order `driver_accepted`, dispatch `assigned`, 1 status-history row; customer attempting acceptance → `22023` denied. | **PARTIAL** — DB/RPC layer PASS; HTTP persistent fixture requires staging |
| `UJ-16` | Notifications | anon **401**; pharmacist broadcast **42501** (manager/admin gate). Rolled-back manager broadcast → 31 notifications (all auth users), 0 outbox; rolled back. | **PARTIAL** — DB-layer PASS; HTTP broadcast deliberately not executed (real fan-out) |
| `UJ-17` | White-label provisioning | strict white-label gate passes in `lint`; unit suite green | **PASS** (static/gate layer; E2E provisioning not executed) |
| `UJ-18` | Reset to clean merchant state | unchanged | **BLOCKED** (`B-01`/`B-02` gates by design) |
| `UJ-19` | Backup & restore | session-13 evidence re-verified (dump hash, artifacts, ACL) | **RESOLVED** |

**Aggregate (production, this session, UJ-01…17):** 10 PASS at the claimed layer, 5 PARTIAL (DB/RPC
verified, HTTP end-to-end blocked by notification fan-out or missing fixtures), 2 NOT TESTED (UI-only);
plus UJ-18 BLOCKED by design and UJ-19 already RESOLVED. **This is not 17/17 and is not reported as
such.**

---

## 6. Rolled-back business-logic simulations (mutation-heavy flows)

All simulations ran inside `BEGIN … ROLLBACK` transactions with synthetic rows; post-run residue was
verified to be zero for every table touched.

| Flow | Verified behaviour | Result |
| :--- | :--- | :--- |
| Checkout inventory chain | `reserve_inventory` reserved (available 20→19); idempotent replay returns same reservation (`replay=true`); `commit_inventory` → reservation `committed`, inventory `committed 1`, `product_effective_prices.stock` 20→19, 2 stock movements; oversize → `22023 insufficient_stock|available=19|requested=999999` | PASS |
| Customer cancellation | Owner cancel → `success`, order `cancelled`, refund **PENDING 420**, financial action `REFUND`; replay same cancellation id; committed inventory released (committed 1→0, 3 movements); notification created; non-owner → `42501 unauthorized`; second cancel → `22023 order_already_cancelled` | PASS |
| Returns | Eligibility `true` for delivered order within window; pending order → `ORDER_NOT_DELIVERED`; submit creates request + 1 line; replay → same request id; non-owner → `ORDER_NOT_FOUND` | PASS |
| Driver acceptance | `driver_accept_assignment` → assignment `accepted`, order `driver_accepted`, dispatch `assigned`, status history written; customer attempt denied `22023` | PASS |
| Notification broadcast | Manager-gated; inserts one notification per auth user (31); no outbox rows; pharmacist denied `42501` | PASS (DB layer) |

Additional live verifications: cross-tenant reads with a synthetic customer token returned **0 rows**
for a real order and its items; own notifications returned 0 rows; notifications table was never
readable anonymously.

---

## 7. Security posture snapshot (post-session)

| Item | State |
| :--- | :--- |
| Anon `public` privileges | 12 SELECT-only objects, 0 non-SELECT (SEC-014 standing) |
| Coupon enumeration | staff-only policies (SEC-012 standing) |
| Prescription private access | verified live: anon 400, other authenticated user 400, owner 200, pharmacist 200 |
| Prescription clinical gate | customer inserts forced to `pending_review`; customer approval denied `403 staff_review_required`; pharmacist approval audited (actor recorded) |
| AI/clinical autonomy | no AI path approves prescriptions; review is staff-driven |
| Advisors (security) | unchanged baseline: 11 `rls_enabled_no_policy` INFO, 5 `extension_in_public` WARN, 5 anon `SECURITY DEFINER` WARN (accepted storefront RPCs, `AR-01`; now including the repaired `get_catalog_light`), 97 authenticated `SECURITY DEFINER` WARN, 1 `auth_leaked_password_protection` WARN (`AR-03`) |
| Secrets | none in output/files/args; synthetic passwords existed only in memory and are now unusable (users deleted) |

---

## 8. Backup / recovery evidence re-confirmed (read-only)

- Dump: `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261019-223318-live\gntpxffonjvnvadjclpl.dump`
  (19,570,145 bytes), SHA-256 **`FB769B292483BEA16839C1F9C647293E7D6D544317639D0425A067E1255C2CE1`**
  (matches the session-13 evidence).
- Bundle contents: parity baseline, pre-apply schema dump, TOC, three rehearsal evidence JSONs, empty
  restore-error logs.
- Folder ACL: owner `ASLANOR\mazen`, inheritance disabled, 3 explicit access rules (operator-only).
- Credential file: `_secret\prod-db-password.txt` present (12 bytes) outside the repository; content
  never read into output.
- Storage archive verification: **22/22** files match the manifest (SHA-256 + byte length; buckets
  `noata-ai-migration-backups=2`, `prescriptions=5`, `receipts=15`).

---

## 9. Verification battery

| Gate | Result |
| :--- | :--- |
| `npm run typecheck` | PASS |
| `check-no-console` | PASS (`No console statements found in src`) |
| `check-no-secrets` | PASS (strict scan; see lint output) |
| `check-white-label` | PASS |
| shopper-web tests | **16/16** |
| domain-prescriptions tests | **15/15** |
| AI gateway tests | **117/117** |
| `track-order` tests | **14/14** |
| journey harness selftest | **17/17 registered** (selftest only; not production execution) |
| drift evidence verifier | **16/16 verified** (0 mismatch/missing/malformed) |
| backup artifact verifier | **22/22 exact match** |
| production build (`npm run build`) | PASS |

Operational note: the `I:` volume is pathologically slow (~46.8k files under `apps`, 3k under
`tmp-npm-cache`), so lint/secrets and build runs take several minutes; this is environmental, not a
product regression.

---

## 10. Cleanup and residue

| Residue check | Count after cleanup |
| :--- | :--- |
| Synthetic auth users (`s14-probe-*`) | 0 |
| Synthetic identities / sessions / refresh tokens | 0 / 0 / 0 |
| Synthetic profiles / driver profiles | 0 / 0 |
| Synthetic notifications / outbox rows | 0 |
| Synthetic orders / order items / cancellations / refunds | 0 |
| Synthetic reservations / stock movements | 0 |
| Synthetic special-order rows | 0 |
| Synthetic prescriptions / review history / storage objects | 0 / 0 / 0 |

The auth service's internal `auth.audit_log_entries` retains standard sign-in events for the deleted
synthetic accounts (GoTrue audit trail); this is expected and contains no customer data.

---

## 11. Git state

- All changes are local: the catalog repair migration, its rollback evidence, the harness phone fix,
  this report, the blockers report, and the documentation updates.
- No commit was pushed; remote `White-ecommerce-project-clean` `main` remains `d3eaeab`.
- Remote-only runtime change: the applied migration `20261019214920` (recorded in the local
  reconciliation document with its canonical file version).

---

## 12. Commerce-platform audit summary

| Subsystem | Verdict | Evidence / remaining gap |
| :--- | :--- | :--- |
| Catalog & search | **Operational (API layer)** | 8,283-product anonymous catalog after repair; `search_products` + injection probe neutral; UI rendering not exercised. |
| Pricing authority | **Server-authoritative** | `create-order` recomputes from `product_effective_prices`; manipulated price → `409 cart_changed`; delivery zone resolved server-side (`422 location_required` without coordinates). |
| Coupons | **Controlled** | Anonymous enumeration closed (SEC-012); `validate_coupon` fails closed without leaking internals; redemption recording exists but checkout coupon e2e needs staging. |
| Inventory | **Operational, branch attribution only** | reserve/commit/release + stock-mirror + movements verified; over-reservation rejected. Stock is still pharmacy-global — branch-scoped *availability* is `R-16` phase 2 (not built). |
| Orders & cancellation | **Operational (RPC layer)** | Validation paths live; cancellation/refund/inventory release verified in a rolled-back transaction; HTTP checkout happy path blocked by notification fan-out (`B-02`). |
| Returns | **Operational (RPC layer)** | Repaired function verified; eligibility/submit/replay/authorization correct. `process-return` artifact remains non-serving (`B-07`); admin console runtime staging-only. |
| Prescriptions | **Operational with strong clinical controls** | Private storage, forced `pending_review`, staff-only approval, audit trail; no AI approval path. UI flow staging-only. |
| Notifications | **Partial** | In-app + outbox writes work; broadcast is manager-gated and fans out to all users; external worker/push delivery not deployed/verified (`SEC-016`). Real fan-out must be exercised in staging only. |
| AI gateway | **Test-complete, deployment unverified** | 117/117 unit tests; no production deployment was performed (out of scope; `B-02`-style verification required). No autonomous clinical decisions. |
| Drivers & delivery | **Operational (RPC layer)** | Accept/decline/transition/authorization verified; location-cleanup cron inactive (verified); runtime tracking and rate limits need staging. |
| Tenancy / RLS | **Enforced** | Cross-user order/item reads return 0 rows; anon reduced to 12 SELECT-only objects; staff surfaces role-gated (`403` for customer dashboard). |
| White-label | **Gate-clean** | 40/40 strict surfaces pass; runtime E2E provisioning not executed. |
| Backups & recovery | **Verified** | SHA-256-anchored dump, clean restore rehearsal (19/19 parity), storage archive 22/22, operator-only ACL. |

**Residual commerce gaps:** `B-07` (new artifacts non-serving), `B-02` (no staging → no end-to-end
checkout/payment/returns/driver/notification execution), branch-scoped availability (phase 2),
notification push worker deployment/drift, AI gateway deployment verification, runtime rate-limit and
abuse testing.

## 13. Release status

**`NOT READY — BLOCKERS REMAIN`.** The session closes real defects and raises runtime confidence, but
commercial readiness still depends on:

1. `B-07` platform repair + operator redeploy of `cancel-order`, `process-return` (and, after the
   platform fix, the hardened `track-order` revision).
2. `B-02` staging environment for the 17-journey harness, notification fan-out tests, and payment /
   driver fixtures.
3. Operator-only housekeeping tracked in the blockers document.

See `docs/SESSION_14_BLOCKERS_AND_REQUIRED_ACTIONS.md`.
