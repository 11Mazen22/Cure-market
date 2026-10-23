# SESSION 19 EXECUTION REPORT

**Date:** 2026-10-21
**Workspace:** `I:\White-template-Implementation-Isolated` (branch `main`, session-18 commit `9c558da` verified present)
**Production project:** `gntpxffonjvnvadjclpl` · **Live site:** `https://unitedpharmacy.net`
**Mission:** master prompt Workstreams 2 (financial engine), 4 (AI Business Operator), 3 (ERP operations), 1 (admin inventory), 5–7.

**Overall outcome:** the admin panel had **no financial engine at all** — its single money source,
`get_orders_dashboard()`, summed every order ever placed (cancelled included) and leaked the totals to
pharmacists. This session built the authoritative engine in the database, wired the admin panel and the
AI assistant to it, shipped a cashier-shift lifecycle, and turned the AI gateway into an audited
operator with confirmation-gated write tools. **The dashboard's headline revenue figure was wrong by
8.2x** and is now correct.

---

## 1. Workstream 1 — admin inventory (findings, not a plan)

| Admin route | Backend | Money/role notes | Status after this session |
| :--- | :--- | :--- | :--- |
| `/admin` | `get_orders_dashboard` RPC | **revenue was wrong (cancelled counted)**; totals leaked to pharmacists | **rewritten on the engine** |
| `/admin/orders` | `admin_transition_order`, `execute_order_cancellation` | manager+ | transitions spot-checked live via the rx harness (§4c T6, run `s19-d38e8cf8`: customer 403 `insufficient_privilege`; pharmacist canonical hops pending→payment_pending→preparing incl. the `_order_status_path` multi-hop; history rows written; cancellation routed through `execute_order_cancellation`) — full screen re-test not done |
| `/admin/special-orders` | `special_order_requests` | shortage notebook; **0 rows in production** | unchanged |
| `/admin/returns` | `request_return`, `get_return_eligibility` | **0 return_requests in production**; 4 pending refunds live | unchanged (NOT TESTED) |
| `/admin/products`, `/admin/products/fast-entry` | products table + `search_effective_products` | `products.Stock` diverges from `inventory_state.total` for 6 products | unchanged (data gap reported) |
| `/admin/branches` | `branch_inventory_summary` | admin only | unchanged |
| `/admin/promotions` | `admin_save_promotion`, conflict detection | manager+ | unchanged |
| `/admin/prescriptions` | `review_prescription` | pharmacist+ | unchanged (session-18 verified) |
| `/admin/users`, `/admin/staff`, `/admin/audit` | profiles + `admin_audit_log` | admin only | unchanged |
| `/admin/notifications` | `enqueue_notification` | manager+ | unchanged (broadcast risk — not exercised) |
| `/admin/ai` | `ai-gateway` | manager+ | **extended with the AI operator panel** |
| `/admin/finance` | **new** — `get_financial_summary` + cost/expense/shift RPCs | **manager+; money hidden from pharmacists** | **new in this session** |
| `/admin/purchasing` | **new** — `upsert_supplier`, `record_supplier_invoice`, `pay_supplier_invoice`, `receive_stock` | manager+ | **new in this session** |
| `/admin/insurance` | **new** — `record_insurance_claim`, `update_insurance_claim` | manager+ | **new in this session** |

Not built in this session (honest status): **batch inventory / expiry / FEFO** (stock is product-level
and `stock_movements` has no lot or expiry columns), the native-app admin surfaces, and a re-test of
the admin routes that were not exercised in this session (Orders, Returns, Special Orders — NOT TESTED).

## 2. Workstream 2 — the actual financial engine

**Root cause found:** `get_orders_dashboard()` computed `total_sales = SUM(orders.total)` over **all**
orders. In production that is **4,285.41 EGP against a true realized revenue of 466.00** — the eight
cancelled orders (1,366.50) counted as sales, the four refunds were ignored, there was no branch
scope, and an all-time total sat next to a 30-day chart. Pharmacists received the money totals too.

**Built (8 migrations, 13 functions, 8 tables):**

- `get_financial_summary(from, to, branch)` — the authoritative figure set: realized revenue (delivered
  only), net revenue, product revenue, shipping, tax, discounts, settled/pending refunds, booked order
  value, pipeline value, cancelled value, AOV, order counts, status breakdown, daily series, balance
  sheet (inventory valuation, payables, receivables, cash) **and the definition of every figure**.
- `get_financial_data_gaps()` — what the books are still missing, with severity, affected-record counts
  and a remedy.
- `get_financial_series()`, `order_lines_reconstructed()` (de-duplicates the per-unit item rows),
  `get_sales_mix()`, `get_stock_investigation()`.
- Audited write paths: `set_product_cost()`, `record_expense()` (both write `admin_audit_log`).
- Cash-shift lifecycle: `open_cash_shift()`, `post_cash_entry()`, `close_cash_shift()`,
  `get_cash_shift_report()`.

**Honesty rules enforced (and regression-tested):** a missing cost master produces `cogs = null` +
a `no_product_costs` gap — never zero, never an estimate; an empty expense ledger produces
`operating_expenses = null` + `no_expense_records`; pending refunds are a contingency and are never
netted off revenue; `orders` (the billing record) is the source for money while `order_items` is
de-duplicated first.

**Live verification (production data, synthetic writes only):** realized revenue 466.00 / booked
2,918.91 / pipeline 2,452.91 / cancelled 1,366.50 / pending refunds 293.00; after a test cost the
engine computed COGS 1,100 and gross profit −634 and the `no_product_costs` gap disappeared; after a
test expense `expenses_recorded` turned true and `no_expense_records` disappeared; shift
open→2 entries→close reconciled to **variance 0**; pharmacist → 403 on the engine and
`revenue_visible:false` on the dashboard; anonymous → 401.

**Data-integrity finding (reported, not invented around):** 3 of the 4 delivered orders carry
duplicated per-unit item rows — `sum(order_items.line_total)` is 4–5× the billed `orders.subtotal`
(order `442b2fc6`: 5 rows × 242.50 = 1,212.50 vs a billed 242.50). The engine bills from `orders` and
de-duplicates the rows, and reports the divergence as a data gap; **the underlying order records still
need an operator decision** (duplicate rows vs. an under-billed order).

**No historical cost data exists** — 0 of 8,283 products has a cost, 0 item snapshots and 0 stock
movements carry cost metadata — so COGS, gross profit and inventory valuation are honestly
"not available" until a cost master is recorded, and the cockpit says exactly that.

## 3. Workstream 4 — the AI Business Operator

The gateway already had 6 read-only tools. It now has **13 typed tools** with per-tool data scope,
timeout, audit flag and confirmation requirement:

`search_catalog` · `get_product` · `list_branches` · `get_order_status` · `get_prescription_status` ·
`admin_metrics_summary` · **`get_financial_summary`** · **`get_financial_data_gaps`** ·
**`analyze_sales_mix`** · **`investigate_stock`** · **`get_cash_shift_report`** ·
**`record_expense`** (mutating) · **`set_product_cost`** (mutating)

Guardrails implemented and live-verified: strict argument schemas (unknown keys rejected); the AI
reads through the **caller's** session, so RLS and the database's role checks apply to the operator and
never to a service identity; a hard timeout per tool; an `ai_tool_audit` row per execution (actor,
tool, action, outcome, scope branch, arguments, result summary, duration, confirmation flag);
mutating tools are never offered to the model and return `409 confirmation_required` without an
explicit confirmation; `admin_metrics_summary` was rewired onto the engine so the assistant and the
dashboard can no longer disagree about what revenue is.

Live: catalogue 200/13 tools · financial summary 200 (realized 466, 8 gaps) · `record_expense` 409
without confirmation → 200 with it (piastres→EGP conversion verified) · sales mix 200 (3 products,
`unitCost`/`grossProfit` null because no cost exists) · a customer calling a staff tool → 403.

The admin app gained an **AI operator panel**: the tool catalogue with its guardrails, a schema-driven
runner, a mandatory review step before any mutating tool, and the real execution state (result, scope,
audit id, duration, confirmation flag).

## 4. Workstream 3 — ERP operations

**Cashier-shift lifecycle** shipped and verified end to end (open → entries → close with reconciliation
variance and an independent cross-check against the cash-on-delivery orders recorded in the window).

**Purchasing, receiving and insurance** shipped as audited write paths plus admin surfaces:

- `upsert_supplier` · `record_supplier_invoice` · `pay_supplier_invoice` · `receive_stock` ·
  `record_insurance_claim` · `update_insurance_claim` (2 more migrations).
- `receive_stock` builds on the existing idempotent `adjust_inventory` RPC and can set the unit cost in
  the same operation, so the cost master and the stock ledger cannot drift apart silently; a failed
  cost write is reported back but never loses the received goods.
- New admin pages: **`/admin/purchasing`** (suppliers, invoices, payments, goods receipts with
  payables/overdue totals) and **`/admin/insurance`** (claims, approve / partial payment / reject,
  with the outstanding receivable shown).
- Live-verified: supplier 200 · invoice 200 · payment 200 (partial, outstanding 1,000) · overpayment
  **blocked** (`payment_exceeds_invoice`) · receipt 200 (stock 20→25, cost written) · receipt replay
  **idempotent** (stock unchanged) · claim 200 · approve 250/300 → outstanding 250 · partial payment 100
  → outstanding 150 · rejection without a reason **blocked** · approval above the claimed amount
  **blocked** · the engine's balance sheet reflected receivables 150 and payables 1,000.

Still not built in this session: the **checkout path does not yet allocate FEFO** (the plan is a preview
and a report; `create-order` still reserves product-level stock, and changing that path is a
production-risk change to the verified checkout flow), the native-app admin surfaces, and a re-test of
the admin routes that were not exercised here (Orders, Returns, Special Orders — NOT TESTED).

## 4c. Session 19 continuation — FEFO pick allocations live (2026-10-23)

The last ERP gap — checkout reserving product-level stock while FEFO stayed a preview — closed with
migration `20261023120000_fefo_order_pick_allocations.sql` (applied via
`supabase db query --linked` + `supabase migration repair --linked --status applied 20261023120000`,
since `db push` remains unusable with 31 unmatched remote versions; the pre-change live function
definitions were captured first in `docs/evidence/session-19/ROLLBACK_LIVE_FUNCTIONDEFS_20261023.sql`).
Design contract:

- `order_batch_allocations` are **advisory FEFO claims** that ride on reservations. A trigger creates
  them when `reserve_inventory` reserves a lot-tracked product (earliest expiry first, undated lots
  last, capped by remaining lot capacity). They **never move stock and never block checkout**, and
  they are released with their reservation (`release_inventory` / expiry / the deployed `cancel-order`).
- A committed checkout stamps the order id on the claims inside the same transaction (guarded
  service-only `PERFORM attach_batch_claims_to_order` in `commit_checkout_order`), giving staff a real
  pick list per order instead of a guess at which lot to open.
- `allocate_batches_fefo` now subtracts active claims from each lot's available units;
  `write_off_batch` releases claims that no longer fit a physically reduced lot (newest first), so a
  write-off cannot strand a claim against stock that no longer exists.
- Staff surfaces: `get_order_pick_list(order_id)` + `get_stock_movement_feed(product_id, limit)`
  (pharmacist+ RPCs with their definitions embedded; customers rejected 42501).

Live verification (synthetic tagged fixtures only, cleaned to zero by explicit ids):

- `scripts/qa/fefo-pick-verification.mjs` **9/9 PASS** (run `s19-10285a38`,
  `docs/evidence/session-19/FEFO_PICK_VERIFICATION_RESULTS_20261023.json`): FEFO-ordered claims on
  reserve (LOT-A:5 LOT-B:2) with `inventory_state.total` untouched; release cuts the claims loose;
  the **deployed** `create-order` commits the reservation and stamps the claim's `order_id`;
  idempotent replay duplicates nothing; the deployed `cancel-order` frees the committed reservation
  and its claim; the manager write-off reported `claims_released` and the FEFO preview then honored
  the dead lot (available 0); no-lot products still work with **zero** claims.
- **INCIDENT recorded** (`docs/evidence/session-19/INCIDENT_RECORD_20261023.md`): the first version of
  the residue cleaner (`cleanup-tagged-run.mjs`) fetched and deleted **all 7 live `prescriptions`
  rows** — including the three owner-gated 2026-09-04 records — and their 7 review-history rows via a
  broad name-prefix probe. No storage object was touched (both surviving images intact). Recovery
  evidence (the six real review decisions from `admin_audit_log`, 37 submission notifications with
  submission timestamps, surviving objects, active owner accounts) is bundled in
  `INCIDENT_RECOVERY_EVIDENCE_20261023.json`, and a reconstruction using **only attested fields**
  (never guessed values) is prepared but **NOT executed** in
  `INCIDENT_RECONSTRUCTION_CANDIDATE_20261023.sql` — the owner decides between reconstruction,
  backup/PITR restore, or accepting the loss. The cleaner is rewritten: dry-run default
  (`--apply`), every fetched row printed before deletion, explicit ids only, no name-prefix probes.
- The rx-gate harness (`create-order-rx-gate-verification.mjs`) is now **10/10**
  (`docs/evidence/session-19/RX_GATE_FULL_VERIFICATION_20261023.json`) — including, for the first
  time, the **`order_prescriptions` link written inside `commit_checkout_order`**: the check had been
  running against an OTC cart where no link is expected, so the gate itself was green while the
  commit-time link was never verified. Both are green now. `create-order` was redeployed from the
  repository as a no-op byte-identical refresh during the diagnosis.
- UI slice: **`/admin/inventory-adjustments`** (new, pharmacist+): product search, signed delta over
  the audited `adjust_inventory`, reason select, idempotency-key generation, live result (shelf after
  / available / replay flag) and the movement ledger as the same screen's audit trail.
  **`/admin/inventory-batches`** gained the FEFO **claims panel** (recent `order_batch_allocations`
  with lot, expiry, claimed-vs-lot quantity, state, order id) and an order **pick-list panel**
  (`get_order_pick_list`). Routes in `App.tsx` + an AdminSidebar entry. Service layer:
  `inventoryOpsApi.ts` (every write through an audited RPC) with pure mappers split into
  `inventoryOpsMapping.ts` and 6 mapping tests: figures the database did not compute stay `null`
  (rendered "—"), malformed ledger rows are skipped, and the client-side product-name join degrades
  to the product id.

Battery (2026-10-23): `test:shopper-web` **27/27** green · `npm run lint` green (typecheck clean, no
console statements, edge-handler guard 14/14, no secrets, white-label clean) · `vite build` green
(✓ built in 2m 32s). **`/admin/orders` transitions were spot-checked live** (rx harness T6, run
`s19-d38e8cf8`, 11/11): a customer's `admin_transition_order` attempt is rejected
(403 `insufficient_privilege`); a pharmacist moves the synthetic order pending → `payment_pending`
(single hop) and payment_pending → `preparing` (multi-hop via `_order_status_path`), the
`order_status_history` rows (`previous_status`/`new_status`) land, and the order is then cancelled
out of the fulfillment-lock band — which the DB also proved when the cleaner's later `order_prescriptions`
delete inside the locked band was stopped by `guard_fulfillment_prescription_link` until the order left
it. Still NOT TESTED here: the returns flow and special orders (0 production rows).

**Batch inventory, expiry and FEFO** (the last ERP slice of this session):

- `inventory_batches` (product, lot code, expiry date, quantity, unit cost, branch, supplier) plus
  `receive_stock_batch` (receipt into a lot, reusing the idempotent `adjust_inventory` path and
  optionally setting the unit cost), `write_off_batch` (write-off through the same audited path),
  `get_expiry_report` (what expires inside the horizon and what has already expired, valued at cost)
  and `allocate_batches_fefo` (a **read-only** preview of which lots a quantity would consume).
- New admin page **`/admin/inventory-batches`** (pharmacist+): expiry horizon, expiring and expired
  lots with their value, one-click write-off, a lot-receipt form, and the FEFO preview.
- **Safety defect found and fixed while testing:** the first FEFO implementation put an *expired* lot
  first in the fulfilment plan. Expired lots are now excluded from the plan and reported as
  **quarantined**, so expired stock can never be planned into a customer order — it can only be
  written off through `write_off_batch`.
- Live-verified: three lot receipts 200 · expiry report lists the expiring and expired lots with their
  value · write-off 200 (stock 38→35) · write-off above the batch quantity **blocked** · FEFO now
  allocates LOT-A 10 → LOT-B 2 for 12 units and quarantines the expired lot.

## 5. Workstream 5/6 — UX, tests, release state

- New `/admin/finance` cockpit (overview · cost master · expenses · cashier shift), bilingual,
  with the engine's gaps always visible and the dashboard's "Revenue" card renamed to **Realized
  revenue** plus a new **Pipeline value** card and a dashboard gap banner linking to the cockpit.
- Tests: **149 green** — ai-gateway 123 (tool registry contract, confirmation gate, audit write,
  engine-backed metrics), shopper-web 21 (new `financialApi` mapping contract: a figure the engine
  could not compute must stay `null`), domain-prescriptions 15. `npm run lint` green.
- Release state: deployed `ai-gateway` **v4**, `create-order` v24, `delete-own-account` v1,
  `sms-campaign-worker` v11 — **all 12 deployed functions byte-identical to the repository**
  (normalized FNV-1a, both sides), verified after every deployment.
- New operational tool: `scripts/qa/serve-files.mjs` — a read-only localhost bridge that lets a
  deployment read the exact repository bytes instead of a transcribed copy.

**Operational note recorded for future sessions:** verifying a cleanup inside the same execute call as
the DELETE can read a stale snapshot and wrongly report the row as present (seen twice here). The
reliable procedure is: DELETE alone, then verify in a separate call. A write-probe table confirmed
that writes and deletes do persist across calls.

## 6. What is still missing (honest status)

| Item | Status |
| :--- | :--- |
| Batch inventory, expiry management, FEFO allocation | **the lot layer + the live allocation layer shipped** (`inventory_batches`, lot receipts, expiry report, write-off, FEFO preview, and the 2026-10-23 pick-allocations slice: advisory claims on reservations, released with them or committed to the order at checkout — see §4c). Claims remain **advisory**; the reservation itself still enforces availability at the product level |
| Shortage notebook (special orders) | the admin page and `special_order_requests` exist but the table holds **0 rows**; the workflow was not exercised in this session (NOT TESTED) |
| Inventory adjustment UI (write-offs) | **shipped 2026-10-23** — `/admin/inventory-adjustments` (pharmacist+): audited `adjust_inventory` writes with reason + idempotency key, live result, movement ledger |
| Cost master coverage | 0 of 8,283 products priced — **the operator's first task**, and the only thing standing between "not available" and a real gross margin |
| Native-app admin surfaces | **not built** |
| `order_item_lines_do_not_reconcile` (8 orders) | reported; **operator decision needed** |
| Staging, `UJ-18`, `R-10`/`SEC-019`, `AR-03` | unchanged from session 18 |
