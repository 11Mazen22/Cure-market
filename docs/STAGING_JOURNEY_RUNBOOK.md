# STAGING JOURNEY RUNBOOK (UJ-01 … UJ-19)

**Status: PREPARED — NOTHING EXECUTED.** Created 2026-10-19 (session 9). The authoritative journey
definitions and acceptance criteria remain in `CRITICAL_USER_JOURNEY_MATRIX.md`; this runbook is the
runnable procedure for replaying them on a real staging environment. **Do not mark any journey PASS
until it has been executed end-to-end against staging and evidence is stored.** Session-10 automation
(§0): `staging-smoke.mjs` + `run-journeys.mjs` are prepared, syntax-checked, and fail-closed on the
production ref — still NOT executed (no staging exists; B-02 open).

Prerequisites (all must hold — see `STAGING_ENVIRONMENT_PLAN.md`):

1. A staging Supabase project verified as **separate** from production `gntpxffonjvnvadjclpl`
   (dashboard ref + connection recorded out-of-band).
2. Database seeded from the verified `B-01` dump; `supabase/seed/staging_fixtures.sql` applied.
3. The edge functions under test deployed to staging: `create-order`, `track-order`, `validate-coupon`,
   `process-return`, `cancel-order` (deploy with the tested revisions; record versions).
4. Side effects disabled: no live payment gateway keys, SMS/email providers off or sandboxed,
   AI provider keys removed (or the gateway stubbed), notification workers not sending externally.
   Manual payments/COD only.
5. The applicable prepared migrations applied **on staging only** and their tests passing:
   `20261018120000` (SEC-012) + `supabase/tests/sec012_coupon_scoping_staging.sql`,
   `20261018120100` (SEC-014) + `supabase/tests/sec014_anon_least_privilege_staging.sql`,
   optionally `20261019120000` + `supabase/tests/branch_scoped_inventory_staging.sql`.
6. Synthetic accounts + fixtures (below) created; no real customer, prescription, or payment data.

## 0. Automation (sessions 10–11) — prepared, not yet run

Two zero-dependency Node scripts implement the machine-executable parts of this runbook. Both refuse to
run against the production project ref and never print secrets.

| Script | Purpose | Usage |
| :--- | :--- | :--- |
| `scripts/staging/staging-smoke.mjs` | Read-only acceptance probe: REST/auth reachability, catalog RPC, anonymous least-privilege (`orders` / `coupons` / `profiles` / `notifications` closed), `validate_coupon` error hygiene — the SEC-012/SEC-014 expectations | `node scripts/staging/staging-smoke.mjs` (`--dry-run` = no-network plan) |
| `scripts/journeys/run-journeys.mjs` | API-level executor for UJ-01…UJ-16 (UJ-17 is local): per-journey assertions with `PASS` / `FAIL` / `BLOCKED` / `SKIP`; write journeys (checkout, returns, broadcast) stay `BLOCKED` unless `--mutations` is passed on confirmed staging | `node scripts/journeys/run-journeys.mjs [--selftest] [--only UJ-01,UJ-13] [--mutations] [--json]` |

Honesty rules: a journey counts as executed only from a real staging run; the scripts never fake a
`PASS`; journeys whose positive flow needs UI interaction or state that cannot be created read-only are
reported `BLOCKED` with the remaining manual step from §2. Environment variables (`STAGING_*`) are
described at the top of each script and must point at isolated staging only. Keep
`CRITICAL_USER_JOURNEY_MATRIX.md` at 0/17 until executions are recorded.

**Session-11 upgrades:** the harness now executes fixture-backed positive paths for UJ-09 (return
eligibility probe + optional `request_return` under `--mutations`), UJ-11 (authenticated
special-order insert) and UJ-15 (driver accept), driven by `STAGING_FIXTURE_ORDER_ID` /
`STAGING_FIXTURE_ASSIGNMENT_ID`; checkout assertions are price/zone-aware; `--selftest` validates
the harness offline (17/17 registry + runner integrity, exit 0). `scripts/staging/bootstrap-staging.ps1`
prepares the project itself (guards + `-DryRun` verified). Additionally, a **live read-only probe
(session 11) found the deployed `get_return_eligibility` broken (`42703`, stale pre-fix body)** —
`B-06` — so UJ-09 execution must expect this defect on any environment that has not had repair
migration `20261019140000` applied (`REMAINING_BLOCKERS_AND_RISKS.md`).

## 1. Synthetic fixtures

| Fixture | How to create | Notes |
| :--- | :--- | :--- |
| Customer A / B | Supabase Admin API (email `stg-customer-a@example.test`, confirmed, password in a password manager); record A's uuid for `wt.fixture_customer_id` | B is used for tenant/ownership denial checks |
| Pharmacist | Admin API + `update profiles set role='pharmacist', branch_id='maadi' where id=…` | Branch-assigned for R-16 checks |
| Manager, Admin | Admin API + role update | Staff console paths |
| Driver | Admin API + `role='driver'`, `status='Active'`; record the uuid for `wt.fixture_driver_id` | Assignment/fulfilment |
| Products | `staging_fixtures.sql` (`STAGING-SYNTH-%`) | At least one in stock, one out of stock |
| Coupon | `staging_fixtures.sql` §6 inserts the synthetic coupon `STAGING10` (idempotent), or insert one manually | Code recorded in the run log only (staging-only value) |
| Delivered order | `staging_fixtures.sql` §8 with `wt.fixture_customer_id`/`wt.fixture_driver_id` set (prints the `UJ-09 fixture order id`) **or** place + fulfil a COD order through UJ-06/UJ-15 | Needed for returns/refund journeys; feed the printed id into `STAGING_FIXTURE_ORDER_ID` |
| Driver assignment | `staging_fixtures.sql` §8 (prints the `UJ-15 fixture assignment id`) | Feed into `STAGING_FIXTURE_ASSIGNMENT_ID` for the UJ-15 accept path |
| Prescription file | Generate a synthetic 1-page PDF with the word "STAGING" | **Never a real prescription or PHI** |

## 2. Execution procedures

Record for every journey: environment ref, timestamp, operator, steps, observed result, console/network
errors, evidence path, cleanup. Never capture tokens, keys, full PII, or prescription content.

### Customer journeys

| ID | Steps | Expected | Negative / denial check | Cleanup |
| :--- | :--- | :--- | :--- | :--- |
| `UJ-01` | Visit `/`, `/products`, `/categories`, `/categories/:id`, `/offers`; paginate; open one product from each surface | Catalog renders with staging products; no console errors; `get_catalog_light`/category RPCs return 200 | `/categories/does-not-exist` → empty state, no crash | none |
| `UJ-02` | Search `paracetamol`, an Arabic term, and a nonsense string; trigger fuzzy/popular suggestions | Result lists + no-results state are correct; suggestions come from staging data | Search `' OR 1=1--` and `%` → empty/neutral result, no SQL error surfaced | none |
| `UJ-03` | Open a product page; check stock badge; add to cart | Stock reflects `validate_inventory`; out-of-stock product cannot be added | Call `validate_inventory` with quantity > stock → false/denied | remove cart line |
| `UJ-04` | Login as Customer A; logout; login with wrong password; request password reset; open a protected route while logged out | Session established/cleared correctly; reset flow issues a link (email captured/sandboxed); protected route redirects to login | Wrong password rejected without leaking which factor failed; stale session cannot access protected route | none |
| `UJ-05` | Add 2 products, change quantity, remove one, refresh | Cart persists per cart contract; totals correct | Empty cart checkout → blocked with clear message | empty cart |
| `UJ-06` | Checkout as Customer A with COD; submit; repeat submit (double-click) | Order row + items + reservation created; single order for a double submit (or explicit duplicate handling); status `pending` | Attempt to check out an out-of-stock cart line → blocked; unauthenticated checkout call → denied | cancel/keep synthetic order for UJ-09/UJ-15 |
| `UJ-07` | Choose manual transfer; upload a synthetic receipt image; view order | `payment_status` pending; receipt stored in the staging bucket; no gateway network call | Invoke `process_payment_callback` (or equivalent) anonymously → denied; no service-role key in client | remove receipt object after evidence |
| `UJ-08` | (a) As Customer A open `/track/:orderId`; (b) open guest link with the order's QR token; (c) assign a driver in UJ-15 and post a fresh ping, then a stale ping | (a) full snapshot incl. driver card when assigned; (b) status-only guest payload; (c) fresh ping → `location`; stale >90 s → `location: null` | Wrong/absent token → 404/401; guest payload contains no address/geo/full name/QR token; verify with browser network tab | none |
| `UJ-09` | Customer A requests a return on the delivered synthetic order; staff approves; staff rejects another; inspect refund row | Return request + items + timeline rows; refund only for the approved path; state machine matches `returnsWorkflow` rules | Customer calls `process-return` directly → 403; customer cannot change return status via REST | leave synthetic rows for evidence, or remove with reset v2 on staging |
| `UJ-10` | Customer A uploads the synthetic PDF; pharmacist approves it; second upload rejected without reason; check signed URL | Prescription row + object; status transitions enforced; signed URL preview works for staff | Direct UPDATE to `approved` without an object → trigger error; customer cannot read another customer's prescription | delete synthetic object + row |
| `UJ-11` | Signed-in Customer A submits a special-order enquiry; staff sees it in admin | Row created with `user_id` = A; console shows it | Anon REST INSERT into `special_order_requests` → denied (policy is authenticated-only) | delete row |
| `UJ-12` | Complete an eligible order; check loyalty balance; apply a referral reward | Points/ledger rows per business rules; balance visible to the customer | Customer calls an admin-only loyalty RPC → denied | reset synthetic loyalty rows |
| `UJ-13` | Apply the active staging coupon at checkout; apply an invalid code; then enumerate as Customer B | Valid coupon discounts correctly; invalid code shows a safe error; enumeration returns nothing | As Customer B: `GET /rest/v1/coupons?select=code,discount` → `[]`; `GET /rest/v1/coupon_batches?select=*` → `[]` (after SEC-012). Before applying SEC-012 this check is expected to FAIL (documents the finding) | none |

### Staff / operations journeys

| ID | Steps | Expected | Negative / denial check | Cleanup |
| :--- | :--- | :--- | :--- | :--- |
| `UJ-14` | Log in as manager: `/admin/orders`, `/admin/products`, `/admin/staff`, `/admin/promotions`, `/admin/prescriptions`, `/admin/returns`, `/admin/audit`, `/admin/branches`; perform one safe read/update each | Pages load with role-appropriate data; audit log records the update | Pharmacist navigating an admin-only route → blocked; customer hitting `/admin/**` → redirect | revert the one safe update |
| `UJ-15` | Driver accepts an assignment; posts a location ping; moves order to out-for-delivery → delivered; verify customer tracking updates | Assignment/status transitions valid; ping row written; tracking reflects status | Unassigned driver updating another order → denied; confirm cleanup cron is inactive during the test (`cron.job` 6–11 inactive) | keep delivered order for UJ-09 |
| `UJ-16` | As manager send a broadcast to Customer A; check in-app list + unread count; trigger an order-status notification | In-app notification + outbox rows created; unread count correct | Customer calling `broadcast_notification` → denied | delete notification rows (or reset) |

### White-label / operator journeys

| ID | Steps | Expected | Negative / denial check | Cleanup |
| :--- | :--- | :--- | :--- | :--- |
| `UJ-17` | Run `node scripts/check-white-label.mjs`; set synthetic merchant env (`VITE_*`/`app.json extra.merchant`) in a scratch shell; build web; grep built assets for legacy strings | Gate exit 0; build succeeds; synthetic merchant name/colors appear; no legacy merchant copy | Build with a missing required brand env → loader fails clearly (no silent fallback to legacy) | restore the scratch env; rebuild if needed |
| `UJ-18` | **Only after B-01 + B-02 + written authorization.** Set `wt.target_env='staging'` + `wt.confirm_clean_reset='CONFIRMED-STAGING-DRYRUN'`; capture the TARGET FINGERPRINT NOTICE; run `supabase/seed/merchant_clean_reset_v2_prepared.sql`; run `docs/POST_RESET_VALIDATION.md` | Fingerprint matches staging; deletion manifest NOTICEs match the reviewed manifest; reset commits; post-reset validation passes | Any gate exception → stop; wrong fingerprint → stop and roll back from the dump | rollback = restore the B-01 dump into staging and re-run parity |
| `UJ-19` | Operator: `scripts/backup/new-verified-backup.ps1` → hash; `pg_restore` into an isolated scratch instance; `scripts/backup/verify-restore-parity.ps1` | Dump created; hash recorded in its README; restore completes; parity script exit 0 (or documented drift) | Restore into production is forbidden; missing `psql`/`pg_dump` → stop and record the blocker | keep the verified dump; do not overwrite the only known-good backup |

## 3. Result recording

| Field | Value |
| :--- | :--- |
| Environment | staging project ref + app URL |
| Journey / timestamp / operator | e.g. `UJ-06`, 2026-10-20T10:00Z, name |
| Outcome | `PASS` / `FAIL` / `BLOCKED` / `NOT RUN` (with reason) |
| Steps executed | command or click-path |
| Observed result | status codes, visible result, DB row deltas (staging only) |
| Evidence | screenshot / response excerpt path — **no PII/secrets** |
| Cleanup | done / deferred (with reason) |

After every run: update `CRITICAL_USER_JOURNEY_MATRIX.md` **in place** (statuses + aggregate), and add the
evidence summary to the session report. A journey that only rendered a page without exercising its
allowed/denied paths is `NOT RUN`, not `PASS`.

## 4. Environment teardown / rollback

- Restore the pre-run dump into staging (or run reset v2 on staging after it is validated).
- Remove synthetic auth users, storage objects (receipts, prescriptions), and notification rows.
- Never copy staging data back to production. Record the final staging state in the run log.
