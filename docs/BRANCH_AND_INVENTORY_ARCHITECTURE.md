# BRANCH AND INVENTORY ARCHITECTURE

**Status:** branch model **implemented and live**; branch-scoped inventory attribution is **Phase 1
prepared** (session 6) — additive migration, **NOT applied anywhere** (staging + operator approval
required). TRUE per-branch stock allocation remains Phase 2.
**Assessment date:** 2026-10-19 (session 5 live verification: 6 branches, 24 delivery zones, 8,283
`inventory_state` rows, RPC signatures; **session-6 deltas:** 30 live orders are branch-tagged across 5
branches (+2 unassigned); all staff `profiles.branch_id` are NULL (admin 4, driver 4, pharmacist 2 —
zero branch assignments); `commit_inventory` has **no root repo-side definition** (remote-only drift,
B-04; current remote body captured session 8 in `20261019130000_capture_commit_inventory_ddl.sql` —
prepared, unapplied) — which is why Phase 1 uses additive triggers instead of function rewrites).
**Related:** `MASTER_REQUIREMENTS_RECONCILIATION.md` §8 · `RESET_DATA_MANIFEST.md` ·
`DATABASE_MIGRATION_RECONCILIATION.md` · `SESSION_6_EXECUTION_REPORT.md` §7.
**Session-6 artifacts:** `supabase/migrations/20261019120000_branch_scoped_inventory_phase1.sql`
(prepared, not pushed); `supabase/tests/branch_scoped_inventory_staging.sql` (rolls back);
admin orders branch filter in `apps/shopper-web/src/app/admin/OrdersManager.tsx` +
`src/services/orderBranchFilter.ts` (4 unit tests, green). Branch stamping happens at **commit time**
(cart holds are branch-agnostic until `resolve_delivery_zone` picks the fulfilment branch).

---

## 1. What exists today (verified live)

| Layer | Implementation |
| :--- | :--- |
| Branch registry | `public."Branch"` — Prisma-managed (camelCase quoted columns: `nameAr/nameEn/governorate/area/address/lat/lng/mapEmbedSrc/loadFactor/isActive/phone`). **6 rows live.** |
| Delivery zones | `public."DeliveryZone"` — polygons + fee policy per branch: `baseFee`, `freeAboveSubtotal`, `surgeStartHour/EndHour/Multiplier`. **24 rows live.** |
| Zone resolution | `resolve_delivery_zone(p_lat, p_lng, p_subtotal)` → `(branch_id, branch_name_ar/en, zone_id, zone_name, base_fee, effective_fee, surge_applied, free_above_subtotal, distance_km)`. Workload-aware branch selection (`20260829030000`) and surge cast fixes (`20261010120000`, `20260826962000`). |
| Order snapshot | `orders.branch_id` (FK → `"Branch"`) + `orders.zone_id` (FK → `"DeliveryZone"`) + fee fields, resolved once at checkout and **stable for the order's lifetime** (`20260826953000`). |
| Staff assignment | `profiles.branch_id` (FK → `"Branch"`, `20260827090000`); RPC `set_pharmacist_branch(p_pharmacist_id uuid, p_branch_id text)`; branch-aware pharmacist RLS policy on orders. |
| Access control | Branch/zone tables are read-only for clients: SELECT policies exist, **no write policies** (writes denied; reinforced by `20260904150000_fix_branch_zone_rls_deny_all.sql`). Mutations happen through Prisma (the NestJS API in `apps/api`, AdminAuthGuard) or operations SQL — never from the storefront. |
| Admin surface | **NEW (session 5):** `/admin/branches` read-only overview — branches, zones, assigned staff, 30-day order counts per branch (`BranchesManager.tsx`). |
| Unused placeholder | `public.pharmacies` exists but is **empty (0 rows)** — multi-pharmacy tenancy is not implemented; v1 is one pharmacy per deployment (white-label), multi-branch within it. |

## 2. Current inventory model (global stock)

| Component | Role |
| :--- | :--- |
| `products.Stock` | Merchant-visible quantity (kept consistent by `20260924104113_reconcile_product_inventory_stock`). |
| `inventory_state` | Per-product authoritative state — **8,283 rows live** (one per product). |
| `inventory_reservations` | Concurrency-safe holds — **326 rows live**; `reserve_inventory(p_product_id, p_quantity, p_reservation_kind, p_reservation_ref, p_idempotency_key, p_expires_in_secs default 900)` returns jsonb; stale holds expire (`20260904160000_schedule_expire_stale_reservations`). |
| `validate_inventory(p_product_id, p_requested)` | Read-side availability check (jsonb). |
| `stock_movements` | Append-only ledger of every adjustment — **661 rows live**; written by pharmacist adjustments (`20260809100000`) and reservation releases. |
| Legacy artifacts | `public.inventory` table exists but is empty/unused; the stale reset seed references `branch_inventory` / `inventory_batches` — those tables **do not exist** (see `RESET_DATA_MANIFEST.md` §4). |

Concurrency safety of `reserve_inventory` was verified in the security remediation pass (SEC-003
idempotency + row-level locking). **Branch dimension is absent:** stock, reservations, and movements
are pharmacy-global; nothing allocates or reports stock per branch.

## 3. Branch-aware operations already working

1. **Checkout:** coordinates → `resolve_delivery_zone` → branch/zone + fee stored on the order.
2. **Pharmacist scope:** branch-aware RLS policy (a pharmacist assigned to a branch sees that branch's orders) + `set_pharmacist_branch` assignment from the admin staff screen.
3. **Operations visibility:** the new Branches page reports 30-day order volume per branch from `orders.branch_id`.
4. **Notifications/assignment:** `delivery_assignments` (55 rows live) and driver flows operate per order, independent of the branch internals.

## 4. Gap: branch-scoped inventory — target design (phase plan)

**Problem.** Two physical branches share one stock number. A reservation in branch A can satisfy an
order routed to branch B, and per-branch availability/transfer workflows are impossible.

**Option A — Staged additive (recommended first):** keep the global pool as source of truth; add the
branch dimension to the existing ledger:
- additive columns: `inventory_reservations.branch_id`, `stock_movements.branch_id` (nullable, default `NULL` = unallocated/central);
- write-side: checkout passes the resolved `branch_id` into `reserve_inventory` (parameter added with a default → backwards compatible);
- reporting: per-branch availability = `inventory_state` minus reservations filtered by branch;
- migrations are **additive only**, no backfill required to ship; backfill assigns historical rows to the central bucket.

**Option B — Full per-branch ledger:** `branch_stock` table (product × branch quantity), all RPCs
branch-parameterized, transfers between branches as first-class movements. Higher fidelity, larger
migration + RLS + reporting surface; only justified once the pharmacy actually manages per-branch
stock (transfers, branch-level purchasing).

**Staged path (both options):** design freeze → migration authored but **not applied** → staged
rehearsal data → apply with approval per the program’s migration gate (`B-03`), then UI
(branch selector in the pharmacist queue + per-branch figures on the Branches page).

**Explicitly out of scope until then:** per-branch pricing/availability, transfers, branch-level
purchasing/consumption reports.

## 5. Branch order queues and reporting (current limits)

- `OrdersManager` has no branch filter yet (follow-up, no migration needed — `orders.branch_id` is already exposed to staff).
- `get_orders_dashboard` (dashboard KPIs) is **not** branch-parameterized; the Branches page counts are the only branch reporting today.
- Metric definitions live in `ANALYTICS_METRIC_DEFINITIONS.md`; any branch metric must be added there first.

## 6. Branch administration write path

Branch and zone **writes** remain platform-managed (Prisma migrations / operations SQL) because:
1. they are configuration, not business data (must survive/seed a clean reset);
2. polygons and fee policy changes have checkout-wide blast radius and deserve migration review;
3. the console stays a least-privilege reader.
If the operator wants in-console branch editing, the sanctioned path is a staff-scoped RPC with an
`admin_audit_log` entry and actor checks — designed here, **not implemented**.

## 7. Testing and verification

| Item | Evidence |
| :--- | :--- |
| Zone resolution correctness | Verified in security/functional passes (workload-aware + surge fixes shipped as migrations with advisor follow-ups). |
| Reservations concurrency | SEC-003 verification (prior sessions). |
| Branches page | typecheck + build + gates (session 5); live read-only data sources. |
| End-to-end branch journeys | **NOT RUN** (staging required — `B-02`). |
