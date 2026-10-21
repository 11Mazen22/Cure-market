# SESSION 19 — BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-21 · **Status:** `CONTROLLED DEMO AVAILABLE (B-02 deviation accepted in writing)` ·
commercial release still `NOT READY`
**Evidence:** `SESSION_19_EXECUTION_REPORT.md`, `docs/evidence/session-19/FINANCIAL_ENGINE_LIVE_VERIFICATION.json`

## 1. Closed this session

| ID | Was | Now | Evidence |
| :--- | :--- | :--- | :--- |
| Admin "revenue" figure | `get_orders_dashboard()` summed every order ever placed — 4,285.41 EGP against a true realized 466.00 (8.2x overstated), refunds ignored, no branch scope, all-time total beside a 30-day chart | **CORRECTED** — the dashboard now delegates to `get_financial_summary()`; realized revenue, net revenue, pipeline, booked, cancelled and pending refunds are separate, branch-scoped figures | `FINANCIAL_ENGINE_LIVE_VERIFICATION.json` |
| Money visibility | the dashboard returned money totals to the pharmacist role | **FIXED** — pharmacists get counts only (`revenue_visible:false`); the engine returns 403 | same |
| No financial engine | no cost master, no expense ledger, no payables, no receivables, no cash reconciliation anywhere | **BUILT** — 13 functions, 8 tables, audited write paths, 8 migrations applied and drift-verified | same |
| AI assistant was read-only and unaudited | 6 read-only tools, no audit trail, no timeouts, no confirmation path, no branch scope, and its own revenue figure | **EXTENDED** — 13 typed tools with scope/timeout/audit/confirmation; `admin_metrics_summary` now reads the engine so the AI and the dashboard cannot disagree | same |
| Cashier shift lifecycle | did not exist | **SHIPPED** — open / post entry / close with reconciliation variance and an independent cash-on-delivery cross-check (verified: variance 0) | same |
| Deployment fidelity | function bundles had to be retyped into the deploy call | **SOLVED** — `scripts/qa/serve-files.mjs` serves the repository over localhost so a deployment uploads the exact bytes; all 12 deployed functions verified byte-identical afterwards | same |

## 2. New findings that need an owner decision

| Finding | Detail | Recommended action |
| :--- | :--- | :--- |
| **No cost data at all** | 0 of 8,283 active products has a unit cost; 0 item snapshots and 0 stock movements carry cost metadata. COGS, gross profit, gross margin and inventory valuation therefore **cannot be computed** from existing data | Price the sold products (Admin > Finance > Cost master) — this is the single highest-value data task; until then those figures stay "not available" by design |
| **8 delivered orders do not reconcile** | `sum(order_items.line_total)` is 4–5x the billed `orders.subtotal` (3 of 4 delivered orders): e.g. `442b2fc6` has 5 rows of 242.50 against a billed 242.50 | Decide per order whether the rows are duplicated writes or the order was under-billed; the engine bills from `orders` and flags the divergence meanwhile |
| **4 refunds pending (293.00 EGP)** | `refunds.status = 'pending'`; they are a contingency, not yet a revenue reduction | Settle or reject them in Admin > Returns so the figure becomes final |
| **3 prescriptions reference lost images** (2026-09-04) | unchanged from session 17; untouched | request the images or mark `image_integrity_status='missing'` |
| **2 legacy deployed-only functions** | `resolve-permissions` (no callers, backing DB function absent) and `capture-railway-openwebui-backup` | delete with sign-off (unchanged ask from session 18) |
| **6 products diverge** | `products.Stock` ≠ `inventory_state.total` | run `reconcile_product_inventory_stock` |

## 3. Still open (unchanged)

`B-02` staging (accepted deviation for the demo/pilot gates) · `UJ-18` destructive reset (gate-closed)
· `R-10`/`SEC-019` operator credential housekeeping · `AR-03` leaked-password protection ·
`auto-dispatch-tick` stays off until go-live.

## 4. Next session — highest-value work, in order

1. **Cost master seeding** for the sold products → COGS, gross profit and inventory valuation switch
   from "not available" to real figures (the engine is ready; only the data is missing).
2. **Purchasing / receiving** and the **insurance claims** workflow are now shipped (pages + audited
   write paths), and the **batch/expiry/FEFO** lot layer is shipped as a preview + report. The next
   slice is to make the **checkout path itself allocate FEFO** (lot-level reservations instead of
   product-level ones) and to add a **write-off surface** over `adjust_inventory`.
3. **Cost master seeding** for the sold products → COGS, gross profit and inventory valuation switch
   from "not available" to real figures (the engine is ready; only the data is missing).
4. **Inventory adjustments UI** over the existing `adjust_inventory` RPC, with the audit trail surfaced.
5. **Native-app admin surfaces** and a re-test of the untouched admin routes (Orders, Returns,
   Special Orders) that are still marked NOT TESTED.
6. **Operational hygiene**: verify cleanups from a separate session (see the operational note in the
   session report), and keep the `serve-files.mjs` deployment bridge for exact bundles.
