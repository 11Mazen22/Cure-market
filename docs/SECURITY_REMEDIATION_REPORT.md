# SECURITY REMEDIATION REPORT (`gntpxffonjvnvadjclpl` & Codebase)

**Execution Date:** 2026-10-17  
**Authorized Target Project:** `gntpxffonjvnvadjclpl` (`Motahheda Pharmacy`)  
**Migration Applied:** `supabase/migrations/20261017201000_complete_security_definer_rls_and_acl_hardening.sql`  
**Edge Function Deployed:** `process-return` (Version `8`, `verify_jwt = true`)

---

## 1. Executive Summary of Security Posture Transformation

| Security Metric | Pre-Remediation State | Post-Remediation State | Verification Method |
| :--- | :--- | :--- | :--- |
| **`anon`-executable `SECURITY DEFINER` functions in `public`** | **63** | **5** (`get_catalog_light`, `get_popular_searches`, `search_products`, `search_products_fuzzy`, `validate_inventory`) | Live `pg_proc` + `has_function_privilege('anon', oid, 'EXECUTE')` query |
| **`pg_default_acl` in `public` for `postgres` functions (`obj_type='f'`)** | Granted `EXECUTE` (`=X`) to `PUBLIC` / `anon` | `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}` (`anon` removed) | Live `pg_default_acl` inspection |
| **`public.broadcast_notification` authorization (`SEC-002`)** | Checked user-mutable `auth.users.raw_user_meta_data->>'role'` AND granted `EXECUTE` to `anon` | Enforces `public.is_manager(auth.uid())`; `EXECUTE` revoked from `PUBLIC, anon` | Live `pg_get_functiondef` + privilege check |
| **`public.reserve_inventory` authorization (`SEC-003`)** | Allowed `auth.uid() IS NULL` fallback (`'anonymous'`) AND granted `EXECUTE` to `anon` | Rejects unauthenticated callers (`v_user_id IS NULL`); `EXECUTE` revoked from `PUBLIC, anon` | Live `pg_get_functiondef` + privilege check |
| **`public.notification_unread_count` authorization (`SEC-004`)** | Allowed any caller (including `anon`) to query any user UUID's unread count | Enforces `p_user_id = auth.uid() OR public.is_manager(auth.uid())`; `EXECUTE` revoked from `PUBLIC, anon` | Live `pg_get_functiondef` + privilege check |
| **Role-helper functions (`is_admin`, `is_manager`, `is_driver`, `current_app_role`, `has_permission`, `get_my_claims`, `is_claims_admin`)** | Granted `EXECUTE` to `anon` and accepted arbitrary `user_id` UUIDs for enumeration | `EXECUTE` revoked from `PUBLIC, anon`; internal check blocks non-managers from probing other users' UUIDs; 38 `public` RLS policies retargeted `TO authenticated` | Live `pg_proc` + `pg_policies` inspection |
| **Mutable `search_path` functions in `public` (non-extension)** | **2** (`set_updated_at()`, `update_updated_at_column()`) | **0** (both pinned to `SET search_path = public, pg_temp`) | Live `pg_proc` `proconfig` inspection |
| **`storage.objects` policies with `{public}` role (`SEC-006`)** | **7** (including 6 staff/authenticated prescription & receipt policies) | **1** (`"product-images: public read"` only; all 6 staff/receipt policies retargeted `TO authenticated`) | Live `pg_policies` query on `storage.objects` |
| **Edge Function `process-return` JWT enforcement (`SEC-007`)** | `verify_jwt = false` (deployed v7) | `verify_jwt = true` (deployed v8 + configured in `supabase/config.toml`) | `npx supabase functions list --project-ref gntpxffonjvnvadjclpl` |
| **`apps/shopper-web` raw `console.*` leaks (`SEC-010`)** | **33** occurrences across 17 files | **0** occurrences (`node scripts/check-no-console.mjs` exits `0`) | Automated CI gate script |
| **`apps/api` `BranchesService` mass-assignment (`SEC-011`)** | Raw `data: any` passed directly to `prisma.branch.create` / `update` | Strict Zod `.strict()` allowlist (`CreateBranchSchema`, `UpdateBranchSchema`) + pagination bounds (`take <= 100`) | Unit test + schema verification |

---

## 2. Detailed Remediation Breakdown

### 2.1 `pg_default_acl` Hardening (`SEC-001` / `E1`)
- Executed:
  ```sql
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO authenticated, service_role;
  ```
- **Live Post-Check (`pg_default_acl`)**:
  - `postgres` in `public` (`obj_type = 'f'`): `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`.
  - *Platform Note*: The managed superuser role `supabase_admin` retains its platform-managed default ACL entry because `postgres` is not a member of `supabase_admin` on hosted Supabase. Because all Supabase CLI migrations and SQL Editor statements execute as `postgres`, the `postgres` default ACL governs future migrations. As defense-in-depth, explicit `REVOKE EXECUTE ... FROM PUBLIC, anon` should also remain standard practice in new RPC migrations.

### 2.2 `SECURITY DEFINER` Function Lockdown (`SEC-001` / `E2`)
All 63 `SECURITY DEFINER` functions in `public` were classified into four operational tiers:
1. **Public Storefront Read-Only RPCs (5 functions — `anon` + `authenticated` + `service_role`)**:
   - `public.get_catalog_light()`
   - `public.get_popular_searches(integer, integer)`
   - `public.search_products(text, text, numeric, numeric, boolean, boolean, integer, integer)`
   - `public.search_products_fuzzy(text, numeric, integer)`
   - `public.validate_inventory(text, integer)`
2. **Trigger Functions (14 functions — `PUBLIC, anon, authenticated` revoked; invoked internally by PostgreSQL trigger manager as table owner)**:
   - `audit_Admin_User_Changes`, `audit_Order_Status_Transition`, `audit_role_change`, `enforce_order_state_machine`, `handle_new_user`, `log_inventory_change`, `log_order_status_change`, `notify_order_status_change`, `sync_branch_inventory_to_product`, `sync_order_status_timestamps`, `sync_product_stock_status`, `sync_profile_role_to_auth`, `trg_enqueue_order_notification`, `update_product_rating_stats`.
3. **Service-Role / Webhook / Cron Internal RPCs (18 functions — `PUBLIC, anon, authenticated` revoked; `service_role` only)**:
   - Includes `process_payment_callback`, `release_expired_reservations`, `cleanup_expired_idempotency_keys`, `cleanup_old_analytics`, `cleanup_old_audit_logs`, `cleanup_old_driver_locations`, `cleanup_old_notifications`, `cleanup_old_search_logs`, `enqueue_notification`, `mark_notification_sent`, `mark_notification_failed`, `process_notification_batch`, `refresh_analytics_views`, `recalculate_customer_tiers`, `sync_all_inventory_totals`, `expire_promotions`, `generate_daily_sales_summary`, `archive_completed_orders`.
4. **Authenticated User & Staff RPCs (26 functions — `PUBLIC, anon` revoked; `authenticated` + `service_role` granted, with internal role/ownership checks)**:
   - Includes `broadcast_notification`, `notification_unread_count`, `reserve_inventory`, `is_admin`, `is_manager`, `is_driver`, `current_app_role`, `has_permission`, `get_my_claims`, `is_claims_admin`, and all authenticated checkout/order/driver/admin RPCs.

### 2.3 Retargeting 38 `public` RLS Policies & 6 `storage.objects` Policies (`E3` & `E4`)
- Prior to revoking `anon` execution on `is_manager`, `is_admin`, and `has_permission`, 38 RLS policies in `public` (including policies on `products`, `promotions`, and `promotion_products` where `anon` has `SELECT` grants) were attached to role `{public}` rather than `{authenticated}`.
- Migration `20261017201000` dynamically retargeted all 38 `public` policies and 6 `storage.objects` policies to `TO authenticated`.
- **Live Verification**:
  - `anon_broken_rls_policies_on_storefront_tables = 0`
  - Only **1** `storage.objects` policy remains on `{public}`: `"product-images: public read"` (`cmd = SELECT`, `qual = (bucket_id = 'product-images'::text)`).

### 2.4 Edge Function `process-return` Hardening (`SEC-007` / `E5`)
- Added `[functions.process-return]` with `verify_jwt = true` in `supabase/config.toml`.
- Deployed `process-return` via `npx supabase functions deploy process-return --project-ref gntpxffonjvnvadjclpl --use-api`.
- Verified live status via `npx supabase functions list --project-ref gntpxffonjvnvadjclpl -o json`:
  - `slug`: `"process-return"`
  - `status`: `"ACTIVE"`
  - `version`: `8`
  - `verify_jwt`: `true`
- Note: The function body in `supabase/functions/process-return/index.ts` already enforces both JWT user extraction (`supabaseAuth.auth.getUser(token)`) and staff role authorization (`admin` / `manager` / `staff`). Enabling gateway `verify_jwt = true` restores edge gateway defense-in-depth.

---

## 3. Independent Re-Verification (`2026-10-17` audit pass, read-only)

Every row of the §1 scorecard was re-derived from live catalog queries (never from this document):

| Check | Live result | Verdict |
| :--- | :--- | :--- |
| `anon`-executable `SECURITY DEFINER` functions in `public` | exactly **5** (`get_catalog_light`, `get_popular_searches`, `search_products`, `search_products_fuzzy`, `validate_inventory`) | **CONFIRMED** |
| `pg_default_acl` for `postgres` in `public` (`obj_type='f'`) | `{postgres=X,authenticated=X,service_role=X}` (no `anon`, no `PUBLIC`) | **CONFIRMED** |
| `broadcast_notification` body | gates on `is_manager(auth.uid())` | **CONFIRMED** |
| `reserve_inventory` body | rejects `auth.uid() IS NULL` | **CONFIRMED** |
| `notification_unread_count` body | `p_user_id = auth.uid() OR is_manager(...)` | **CONFIRMED** |
| `is_admin` / `has_permission` | no `anon` EXECUTE; cross-user probing guard present | **CONFIRMED** |
| Mutable `search_path` (non-extension) functions in `public` | **0** | **CONFIRMED** |
| `storage.objects` policies on `{public}` | only `product-images: public read` | **CONFIRMED** |
| `process-return` deployment | v8, `ACTIVE`, `verify_jwt = true` | **CONFIRMED** |
| Loyalty admin RPCs (`earn_loyalty_points`, `apply_campaign_bonus`, `create_referral_reward`) | all gate on `is_admin()`; no `anon` EXECUTE | **CONFIRMED** |

**New findings from the same pass** (not covered above; full detail in
`FINAL_INDEPENDENT_AUDIT.md` §2 and `REMAINING_BLOCKERS_AND_RISKS.md`):

- `SEC-012` (MEDIUM): `coupons` readable by any authenticated user → coupon-code enumeration.
- `SEC-013` (LOW): `append_search_session_query` identity-binding gap remains.
- `SEC-014` (MEDIUM): `anon` retains direct table grants (~85 tables) — not PostgREST-reachable; defense-in-depth debt.
- `SEC-015` (LOW): 111 `public` RLS policies still target `{public}` role (bodies verified anon-safe).
- `SEC-016` (MEDIUM): edge-function repo/remote drift.
- `SEC-017`/`SEC-018` (MEDIUM/LOW): `track-order` (`verify_jwt=false`) handler review pending; `generate-embeddings` `CRON_SECRET` fails-closed claim not re-executed.

**Phase history:** the earlier hardening phase (68 → 63) is documented in
`SECURITY_REMEDIATION_REPORT_2026-10-17.md`, now explicitly marked as superseded by this document.

**Code-side companion findings (this audit):** `SEC-010` re-verified — `node scripts/check-no-console.mjs`
exits `0`; `SEC-011` re-verified in source — but the prior claim that a *passing* unit test existed for
the branch schemas was inaccurate (the old spec called non-existent methods). The spec was rewritten;
its result is recorded in `IMPLEMENTATION_EXECUTION_REPORT.md` §Session 2.

### 3.1 Session-2 addendum (2026-10-18, code-side; live DB untouched)

- **`SEC-019` (MEDIUM):** the API debug scripts `apps/api/test_*.js` carried a plaintext bearer JWT
  plus user PII (UUIDs, account email). All occurrences were redacted in this workspace
  (tokens/emails replaced with redaction placeholders); a follow-up scan for `eyJ` tokens and
  `@gmail` addresses returns no hits under `apps/api`. The change is uncommitted (`R-01`); token
  rotation is an operator action (`R-10`, `REMAINING_BLOCKERS_AND_RISKS.md` §5).
- **`SEC-011` spec:** the rewritten `branches.service.spec.ts` ran clean in the full API Jest run —
  `7/7` suites, `38/38` tests (2026-10-18; `npx jest --detectOpenHandles --forceExit` in `apps/api`,
  1269 s).
- No live database, ACL, policy, cron, or edge-function change was made in session 2 (read-only
  verification only).

### 3.2 Session-3 addendum (2026-10-18 continuation; live DB untouched)

- **`SEC-012` + `SEC-014` — fixes prepared (unapplied):** two forward migrations now exist in
  `supabase/migrations/` (`20261018120000_sec012_coupon_read_scoping.sql`,
  `20261018120100_sec014_anon_least_privilege.sql`) with evidence, allow-list, rollback SQL and a
  post-apply test matrix in `SECURITY_REMEDIATION_PLAN.md`. Session-3 inventory of the `SEC-014`
  surface: **555** `anon` grant rows on `public` tables (incl. **78 TRUNCATE**) + USAGE on 5
  sequences; the allow-list is the 10 relations read directly by clients or by anon-executable
  SECURITY INVOKER RPCs. Application remains **BLOCKED** on authorization (`B-03`) + backup (`B-01`).
- **Drift finding:** `coupon_batches admin all` / `coupon_batches public read` exist only live; the
  applied `20261017201000` migration `ALTER`s them, so a fresh replay from zero fails (`R-13` →
  `DATABASE_MIGRATION_RECONCILIATION.md` §5.2). The `public read` policy is dropped by the prepared
  `SEC-012` migration.
- **`SEC-017`/`B-05` — `track-order` static source review: PASS.** The handler enforces an owner-JWT
  identity match or a 128-bit `qr_token` match; the guest path returns status fields only; live
  columns `orders.qr_token` / `customer_lat` / `customer_lng` confirmed. No source change
  recommended; the deployed-revision check remains open (`B-04`).
- **`AR-04` correction:** there is **no anonymous insert path** on `special_order_requests` (the
  INSERT policy is authenticated-only); the prior claim is retracted (`FINAL_INDEPENDENT_AUDIT.md`
  §5).
- **`SEC-019` census (values never printed):** this workspace is clean (only anon keys in gitignored
  `.env.local`); the original + master-audit workspaces still carry 11 token-bearing scripts each
  (app-redesign 6): anon keys + **3 legacy-environment `authenticated` tokens** (not current-project)
  + email/UUID PII. The original repo is pushed to GitHub; anonymous fetch → 404 → private or
  removed (**UNVERIFIED**). Operator removal/history/vault checklist: `SECURITY_CONTAINMENT_STATUS.md` §9
  (session-7 reclassification: those `authenticated` strings are one forged test JWT — §3.1).
- No live database, ACL, policy, cron, or edge-function change was made in this continuation
  (read-only verification only).
