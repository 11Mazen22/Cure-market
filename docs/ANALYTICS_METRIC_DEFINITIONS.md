# ANALYTICS METRIC DEFINITIONS

**Status:** canonical definitions for every KPI currently surfaced in the admin console, plus rules
for adding new ones. **Assessment date:** 2026-10-19 (session 5; sources verified in code).
**Related:** `MASTER_REQUIREMENTS_RECONCILIATION.md` §11 · `adminDashboardApi.ts` ·
`DashboardOverview.tsx` · `BranchesManager.tsx` · `ReturnsManager.tsx`.

**Rule:** no KPI ships to a surface before it is defined here. Prefer server-side aggregation
(RPC/table) over client-side arithmetic; when a metric is computed client-side, the exact filter set
must be written down below.

---

## 1. Dashboard KPIs (admin overview)

| Metric | Definition (exact) | Source (verified) | Limits / notes |
| :--- | :--- | :--- | :--- |
| **Total orders** | Count of orders returned by the dashboard RPC. | `supabase.rpc("get_orders_dashboard")` → `total_orders` | Not filtered by status; not branch-aware. |
| **Total sales** | Sales aggregate returned by the same RPC. | `get_orders_dashboard` → `total_sales` | **Definition review pending:** the RPC’s revenue semantics (status inclusion, refund netting) must be re-derived from the RPC body before being quoted externally; refunds are **not** netted client-side. |
| **Orders by day (trend)** | Per-day series for the trend chart. | `get_orders_dashboard` → `orders_by_day[] {day, orders, sales}` | Day bucketing follows the RPC (server-side); timezone of bucketing to be confirmed when the RPC is next touched. |
| **New / active customers (7d)** | Customers considered active within the trailing 7 days by the directory summary. | `fetchDirectorySummary("customers")` (`adminUsersApi.ts`) → recently-active count (7d) | Directory semantics; not a cohort metric. |
| **Low stock items** | Count of products where `is_active = true` and `0 < Stock ≤ 5`. | `products` head-count query in `adminDashboardApi.ts` | Threshold (5) is a code constant — change here if changed there. |
| **Total products** | Product count shown on the overview. | Dashboard metrics (products queries) | Active-scope only, per the implementing query. |
| **Total categories** | Category count shown under the products card. | Dashboard metrics | Derived from product data (no standalone categories table live). |
| **Barcoded products** | Products with a barcode recorded. | Dashboard metrics | — |
| **Barcode coverage %** | `round(barcodedProducts / totalProducts × 100)`; guards divide-by-zero. | `DashboardOverview.tsx` | Client-side arithmetic on the two metrics above. |
| **Order status breakdown** | Distribution of orders by current status. | Orders service (admin list query) | Follows the order status model; not branch-aware. |

## 2. Returns KPIs (NEW — returns console, session 5)

Computed client-side over `return_requests` with the status buckets defined in
`apps/shopper-web/src/services/returnsWorkflow.ts` (single source of truth, mirrored by tests):

| Bucket | Statuses included |
| :--- | :--- |
| Open | `REQUESTED`, `UNDER_REVIEW` |
| Approved / pickup pipeline | `APPROVED`, `AWAITING_PICKUP`, `DRIVER_ASSIGNED`, `PICKUP_IN_PROGRESS`, `PICKUP_FAILED`, `PICKED_UP`, `RETURN_IN_TRANSIT` |
| At pharmacy | `RECEIVED`, `INSPECTION` |
| Refund | `APPROVED_FOR_REFUND`, `REFUND_PENDING` |
| Closed | `COMPLETED`, `REJECTED`, `RETURN_REJECTED` |

## 3. Branch KPIs (NEW — Branches page, session 5)

| Metric | Definition | Source |
| :--- | :--- | :--- |
| **Orders per branch (30d)** | Count of orders with `branch_id = branch` and `created_at` within the trailing 30 days. | `orders` head-count query per branch in `BranchesManager.tsx` |
| **Assigned staff per branch** | Profiles with `branch_id = branch`. | `profiles` (`branch_id` not null) |
| **Zone fee policy** | Per zone: base fee, free-above subtotal, surge window + multiplier. | `DeliveryZone` rows |

## 4. Known limitations (honest register)

1. **No branch dimension in the RPC metrics** — dashboard KPIs are pharmacy-global; per-branch figures exist only on the Branches page.
2. **Refunds not netted** into “total sales”; returns analytics do not appear on the dashboard.
3. **No cohort/retention, funnel, or LTV metrics** — deliberately out of scope for v1.
4. **AI-assisted summaries not implemented** (gateway exists; no analytics workflow wired).
5. Metrics derived client-side (returns buckets, coverage %) recompute on every load — acceptable at current volumes, revisit with server aggregation if tables grow.

## 5. Change process

1. Define the metric here first (definition + source + limits).
2. Prefer a server-side RPC/aggregate; if client-side, document the exact filters.
3. Update `DashboardOverview.tsx` / page code.
4. Add/extend tests where the metric math is non-trivial (see `returnsWorkflow.test.ts` pattern).
