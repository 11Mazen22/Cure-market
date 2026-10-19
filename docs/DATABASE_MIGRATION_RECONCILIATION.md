# DATABASE MIGRATION & SCHEMA RECONCILIATION REPORT (`D1` & `D2`)

**Execution Date:** 2026-10-17  
**Authorized Target Project:** `gntpxffonjvnvadjclpl` (`Motahheda Pharmacy`)  

---

## 1. Executive Summary

Prior to this run, the Master System Audit identified two critical database governance and lifecycle defects on `gntpxffonjvnvadjclpl`:
1. **`DB-001` (`D1`) — 7 Remote-Only Migrations Missing from Repository**: Seven migrations applied on the live database between `20261001091651` and `20261013000000` had no corresponding `.sql` files in `supabase/migrations/`, making a fresh environment build (`supabase db reset`) impossible.
2. **`DB-002` (`D2`) — 13 Blocking Foreign Keys on `auth.users(id)`**: Thirteen foreign key constraints referencing `auth.users(id)` used `ON DELETE NO ACTION` or `ON DELETE RESTRICT`, blocking `supabase.auth.admin.deleteUser()` whenever a user had historical orders, prescriptions, audit logs, returns, or driver history.

Both findings have been **100% resolved and verified on the live database**.

---

## 2. Recovery & Reconciliation of the 7 Remote-Only Migrations (`D1`)

### 2.1 Forensic Recovery from `supabase_migrations.schema_migrations`
By querying `supabase_migrations.schema_migrations` (including the `statements` text array column) on `gntpxffonjvnvadjclpl`, we discovered that **6 of the 7 remote-only migrations had their exact, verbatim SQL DDL statements stored in `schema_migrations.statements`**, while the 7th (`20261013000000_retire_prescription_order_gating`) had been manually inserted into `schema_migrations` after retiring the prescription gating trigger on `public.orders`.

| Remote Version | Name in `schema_migrations` | Recovery Source | Reconciled Objects |
| :--- | :--- | :--- | :--- |
| `20261001091651` | `security_hardening_rls_and_views` | Verbatim `schema_migrations.statements` | RLS hardening across core tables and security invoker view updates |
| `20261001173949` | `admin_dashboard_rpcs_and_views` | Verbatim `schema_migrations.statements` | Admin analytics, KPI summary RPCs, and operational views |
| `20261004092530` | `driver_app_backend_foundation` | Verbatim `schema_migrations.statements` | Driver shift, assignment, earnings, and location tracking tables/RPCs |
| `20261004093004` | `driver_realtime_and_storage` | Verbatim `schema_migrations.statements` | Driver realtime publication and delivery proof storage policies |
| `20261004143225` | `returns_and_refunds_system` | Verbatim `schema_migrations.statements` | `returns`, `return_items`, `refunds` schema, triggers, and RPCs |
| `20261004154138` | `loyalty_and_tier_engine` | Verbatim `schema_migrations.statements` | `loyalty_accounts`, `loyalty_transactions`, and tier calculation RPCs |
| `20261013000000` | `retire_prescription_order_gating` | Live `pg_proc` / `pg_trigger` inspection | Drops `trg_guard_order_required_prescription` on `public.orders` and retires `public.guard_order_required_prescription()` |

### 2.2 Forward Reconciliation Migration
- All 7 migrations were consolidated in chronological order into `supabase/migrations/20261017200000_reconcile_remote_only_migrations.sql` (`51,339` bytes) with idempotent guards (`CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `DROP POLICY IF EXISTS`, `DO $$ ... EXCEPTION WHEN duplicate_object THEN NULL; END $$`).
- Applied to `gntpxffonjvnvadjclpl` and recorded in `supabase_migrations.schema_migrations` (`version = '20261017200000'`).

---

## 3. Remediation of All 13 Blocking `auth.users(id)` Foreign Keys (`D2`)

Migration `supabase/migrations/20261017202000_remediate_auth_users_blocking_fks.sql` was authored, applied to `gntpxffonjvnvadjclpl`, and recorded in `supabase_migrations.schema_migrations`.

### 3.1 Classification & Applied `ON DELETE` Actions

| Table | Column | Constraint Name | Previous Action | New Action | Nullable Adjusted? | Rationale |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `public.audit_logs` | `actor_id` | `audit_logs_actor_id_fkey` | `NO ACTION` | **`SET NULL`** | Yes (`DROP NOT NULL`) | Preserve immutable audit trail when an actor account is deleted |
| `public.prescriptions` | `user_id` | `prescriptions_user_id_fkey` | `RESTRICT` | **`SET NULL`** | Yes (`DROP NOT NULL`) | Preserve clinical/compliance prescription records while detaching deleted user |
| `public.prescriptions` | `reviewed_by` | `prescriptions_reviewed_by_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve review record if reviewing staff account is deleted |
| `public.orders` | `assigned_driver_id` | `orders_assigned_driver_id_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve historical order record if driver account is deleted |
| `public.orders` | `cancelled_by` | `orders_cancelled_by_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve order cancellation metadata |
| `public.order_status_history` | `changed_by` | `order_status_history_changed_by_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve order status transition timeline |
| `public.driver_location_history` | `driver_id` | `driver_location_history_driver_id_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve anonymized historical route telemetry |
| `public.inventory_transactions` | `performed_by` | `inventory_transactions_performed_by_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve stock movement ledger |
| `public.return_requests` | `processed_by` | `return_requests_processed_by_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve return financial/operational history |
| `public.staff_invitations` | `invited_by` | `staff_invitations_invited_by_fkey` | `NO ACTION` | **`SET NULL`** | Already nullable | Preserve invitation record if inviting admin is deleted |
| `public.prescription_drafts` | `user_id` | `prescription_drafts_user_id_fkey` | `NO ACTION` | **`CASCADE`** | `NOT NULL` kept | Ephemeral user-owned draft data |
| `public.saved_items` | `user_id` | `saved_items_user_id_fkey` | `NO ACTION` | **`CASCADE`** | `NOT NULL` kept | User-owned saved list items |
| `public.user_sessions` | `user_id` | `user_sessions_user_id_fkey` | `NO ACTION` | **`CASCADE`** | `NOT NULL` kept | Ephemeral session tracking tied to user lifecycle |

### 3.2 Live Verification Result on `gntpxffonjvnvadjclpl`
Querying `pg_constraint` for all foreign keys referencing `auth.users`:
- `ON DELETE CASCADE` (`confdeltype = 'c'`): **38**
- `ON DELETE SET NULL` (`confdeltype = 'n'`): **42**
- `ON DELETE NO ACTION` (`confdeltype = 'a'`): **0**
- `ON DELETE RESTRICT` (`confdeltype = 'r'`): **0**

---

## 4. Independent Re-Verification (`2026-10-17` audit pass)

Re-derived from primary sources (not trusted from prior reports):

| Claim | Re-verification | Result |
| :--- | :--- | :--- |
| Migration file count vs live rows | Local file count (re-checked 2026-10-18) | **CORRECTED** — the earlier "158 local files" figure conflated live rows with files. Correct accounting (2026-10-18): local `supabase/migrations/` = **153** files (148 shared with the original repo + 3 session-2 hardening files + 2 session-3 unapplied fixes); live `schema_migrations` = **158** rows (= 151 applied local files + 7 restored remote-only versions). See §5. |
| Live `schema_migrations` latest = `20261017202000` | Read-only query on `gntpxffonjvnvadjclpl` | **CONFIRMED** |
| `DB-002` — 0 blocking `auth.users` FKs | `pg_constraint` query | **CONFIRMED** (38 CASCADE / 42 SET NULL / 0 NO ACTION / 0 RESTRICT) |
| Reconciliation migration present | File exists at `supabase/migrations/20261017200000_reconcile_remote_only_migrations.sql` | **CONFIRMED** |
| Edge-function drift (new finding) | Remote functions list vs `supabase/functions/` inventory | **OPEN** — remote-only: `resolve-permissions`, `capture-railway-openwebui-backup`; local-only: `delete-own-account`, `email-webhook`, `main`, `notification-worker` (tracked as `SEC-016`/`B-04`) |

Operational note: because a fresh `supabase db reset` requires the destructive reset gate
(`SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`), reproducibility itself is **structurally satisfied**
(all migrations present) but **not rehearsed** in an isolated environment during this pass.

---

## 5. Session-3 update — local forward migrations + drift note (2026-10-18)

### 5.1 Prepared, unapplied forward migrations (awaiting authorization — `B-03`)

| File | Finding | Contents |
| :--- | :--- | :--- |
| `supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql` | `SEC-012` | Drops `coupons: authenticated read active` (any signed-in user could enumerate active coupon codes) **and** the untracked drift policy `coupon_batches public read`. |
| `supabase/migrations/20261018120100_sec014_anon_least_privilege.sql` | `SEC-014` | `REVOKE ALL` on `public` tables/sequences from `anon`, then re-grants `SELECT` on the evidence-backed storefront allow-list (`"Branch"`, `"DeliveryZone"`, `products`, `product_effective_prices`, `promotions`, `promotion_products`, `product_reviews`, `review_helpful_votes`, `product_review_stats`, `available_inventory`). Function `EXECUTE` grants intentionally untouched. |

Both files carry a "NOT APPLIED — requires operator authorization" header; evidence, rollback SQL and
the post-apply test matrix are in `SECURITY_REMEDIATION_PLAN.md` §3–6.

### 5.2 `coupon_batches` policy drift (new finding, session 3)

Live DB (and the `supabase/recovery_baseline/` dumps) contain policies **`coupon_batches admin all`**
and **`coupon_batches public read`** that **no tracked migration creates**. The already-applied
`20261017201000_complete_security_definer_rls_and_acl_hardening.sql` nevertheless issues bare
`ALTER POLICY` statements against both — which means **a fresh replay from zero (`supabase db reset`)
will fail at that migration** (the policy does not exist in local history). Consequences:

1. Staging/restore procedures must seed from a verified dump instead of replaying all migrations
   (`STAGING_ENVIRONMENT_PLAN.md` §2).
2. A baseline-repair workstream (pre-seed from `supabase/recovery_baseline/02/03_*.sql`, or guard the
   `ALTER POLICY` statements in a future forward migration) is required for true reproducibility —
   tracked as `R-13`.
3. The `coupon_batches public read` drift policy is dropped by the prepared `SEC-012` migration.

### 5.3 Verification of this update

Live `schema_migrations` row count (158) and latest version (`20261017202000`) read 2026-10-18; local
file counts re-counted 2026-10-18 (isolation 153 / original 148 / master-audit 148; set-diff = the 5
isolation-only files listed above). Edge-function drift unchanged from §4 (`SEC-016` / `B-04`).

## 6. Session-8 addendum — root-migration definition coverage of remote RPCs (2026-10-19)

Read-only audit of every inventory/loyalty RPC referenced by repo code found one **root-migration
definition gap**: `commit_inventory` (created remotely by `20261004093004`) exists only in the stale
May-2026 native-side set (`apps/shopper-native/supabase/migrations/…`), never in root
`supabase/migrations/`. Its current remote definition (uuid signature, hardened ACLs; body
cross-checked against the native copy — logic-identical) is captured in **prepared, unapplied**
`supabase/migrations/20261019130000_capture_commit_inventory_ddl.sql` (no-op on the live project;
completes fresh-build definition coverage for the `R-16` dependency).

Adjacent findings (documented for the baseline-repair workstream, `R-13`): `create_checkout_order`
has **no definition anywhere in the repo** (no repo callers found); `apply_coupon_checkout` and
`rollback_committed_reservation` exist only in the native-side set (no edge-function/app callers);
`commit_checkout_order` **is** recovered in `20261017200000` (its internals call `commit_inventory`).
The authoritative apply path stays root `supabase/migrations/`; the native-side folder is a stale
subset and must not be replayed.

## 7. Session-11 addendum — live function-body drift found (`B-06`) (2026-10-19)

Read-only probing of the live project found the deployed `public.get_return_eligibility(uuid)`
executing a **pre-fix body** that references `orders.delivered_at` (a column that does not exist) →
every call fails `42703: column "delivered_at" does not exist` (PL/pgSQL function line 13), and
`request_return` (whose live body IS the corrected revision) calls it internally, so return
submission is broken live. Migration history records `20261011010000_…` as applied and the local file
body is the corrected revision — the deployed definition plainly does not match the applied-version
file (deployed definition drifted from / was never replaced by the migration). Repair is prepared,
**unapplied**: `supabase/migrations/20261019140000_repair_return_eligibility_body_drift.sql`
(idempotent `CREATE OR REPLACE` of the corrected body + ACL re-assertion + a post-apply verification
query). Tracked as blocker `B-06` in `REMAINING_BLOCKERS_AND_RISKS.md`. The count of prepared-but-
unapplied migrations is therefore **five**: `20261018120000`, `20261018120100`, `20261019120000`,
`20261019130000`, `20261019140000`.

## 8. Session-12 addendum — `B-06` repair APPLIED + verified (2026-10-19)

The repair migration `supabase/migrations/20261019140000_repair_return_eligibility_body_drift.sql`
was applied to the production project with operator authorization (MCP `apply_migration`,
`name=repair_return_eligibility_body_drift`). Remote history now records the repair as
`version=20261019091555` (MCP-generated version row). Post-apply read-only verification
passed: `pg_get_functiondef` md5 `a4a9f40fc431ba8c3af033f9da332582` (3,191 chars; contains
`auth.uid()`, `order_status_history`, `NO_RETURNABLE_ITEMS`, `PRESCRIPTION_REVIEW_REQUIRED`);
ACL unchanged (`postgres`/`authenticated`/`service_role` only); service-role call returns
`UNAUTHORIZED`; an authenticated-owner call on a real delivered order returns structured JSON
(no `42703`); cross-user access returns `ORDER_NOT_FOUND`. The captured live pre-repair body
(md5 `39c8d3b14facce9d0ec725c8f8a92d1e`, 2,471 chars) is preserved byte-exact as an executable
rollback in `docs/evidence/session-12-b06/ROLLBACK_get_return_eligibility_pre_repair.sql`.

Consequences for migration bookkeeping: the local file `20261019140000_…` is still NOT in
remote history under its own version, so a future `supabase db push` will treat it as
unapplied and re-run it — harmless (idempotent `CREATE OR REPLACE`; ACL re-assertion is a
no-op). Prepared-but-unapplied migration files are now effectively **four**: `20261018120000`,
`20261018120100`, `20261019120000`, `20261019130000` (plus the idempotent `20261019140000`
re-run). Tracked as blocker `B-06` — now RESOLVED in `REMAINING_BLOCKERS_AND_RISKS.md`.

## 9. Session-13 addendum — direct-production apply + canonical-version reconciliation (2026-10-19)

Session 13 operated under the operator's **direct production completion** authorization
(staging provisioning removed as a prerequisite; no Git/Vercel deploy). Five repository
migrations plus two SEC-014 follow-up steps were applied to production via MCP
`apply_migration`, each after a transactional DO-block dry run. As in session 12, the
management API records rows under **apply time**, so the repository file versions did not
appear in remote history. This section records the final mapping and the reconciliation.

| Repository file | Remote apply-time version | Post-apply verification | Rollback evidence |
|---|---|---|---|
| `20261018120000_sec012_coupon_read_scoping.sql` | `20261019194843` | `coupons`/`coupon_batches` anon + authenticated enumeration policies dropped; 3 manager/admin policies retained | `docs/evidence/session-13/ROLLBACK_sec012_policies.sql` |
| `20261018120100_sec014_anon_least_privilege.sql` | `20261019194854` | anon reduced to exactly 12 SELECT-only objects and 0 sequence privileges **in `public`** (only the platform `realtime.subscription_id_seq` remains, outside app scope); orders/profiles/notifications/prescriptions/coupons/coupon_batches/return_requests fail closed `42501` | `docs/evidence/session-13/ROLLBACK_sec014_anon_grants.sql` |
| `20261019120500_sec014_followup_anon_read_dependencies.sql` (new file) | `20261019194951` + `20261019195041` | anonymous storefront paths re-verified after the revoke: `available_inventory` / `inventory_state` and `search_effective_products` / `search_synonyms` reads succeed | idempotent GRANTs (no rollback needed) |
| `20261019120000_branch_scoped_inventory_phase1.sql` | `20261019195201` | 2 columns + FKs + indexes + triggers + 3 functions; `branch_inventory_summary()` denies anon/customer, returns 6 branch rows for admin; trigger stamping verified via rolled-back inserts | `docs/evidence/session-13/ROLLBACK_branch_scoped_inventory_phase1.sql` |
| `20261019130000_capture_commit_inventory_ddl.sql` | `20261019195300` | definition md5 unchanged `ccd27efd86e03cc1888a462fd46033cd` (2,796 chars); ACLs unchanged (`anon_exec=f auth_exec=t`) | none (no-op re-assertion) |
| `20261019140000_repair_return_eligibility_body_drift.sql` | `20261019091555` (session 12) | session-12 verification stands (md5 `a4a9f40fc431ba8c3af033f9da332582`) | `docs/evidence/session-12-b06/ROLLBACK_get_return_eligibility_pre_repair.sql` |

Reconciliation: `supabase/migrations/20261019210000_reconcile_session13_applied_versions.sql`
was applied via MCP (`name=reconcile_session13_applied_versions`, remote row
`version=20261019204031`). It forwards the exact `statements` already recorded for each
apply-time row into canonical rows keyed by the repository version
(`20261018120000`, `20261018120100`, `20261019120000`, `20261019120500`, `20261019130000`,
`20261019140000`) using `on conflict (version) do nothing`. Post-apply check confirmed all
six canonical rows exist (the follow-up row carries both applied GRANT statements) while
the apply-time rows remain as the audit trail. The previously "prepared-but-unapplied"
count for these files is now **zero**; `supabase db push` will skip them, and a manual
re-run is idempotent in any case.

One new area was found to be outside the reach of migration bookkeeping and remains
**platform-blocked**: new Edge Function deployments (see `SESSION_13_EXECUTION_REPORT.md`
§"Edge functions") — every new artifact for `cancel-order` (v5–v8) boots an isolate but
never executes the handler, killed at wall clock with ~5 ms CPU, and the pre-existing
`process-return` (last deployed 2026-10-17) shows the identical signature. All older
deployments answer in ≤1.3 s. This requires Supabase-side investigation; it is recorded in
`REMAINING_BLOCKERS_AND_RISKS.md`.


## 10. Session-14 addendum — anonymous catalog-contract repair (2026-10-20)

| Repository file | Remote apply-time version | Post-apply verification | Rollback evidence |
| :--- | :--- | :--- | :--- |
| `20261019220000_fix_get_catalog_light_storefront_contract.sql` | `20261019214920` (`fix_get_catalog_light_storefront_contract`) | anonymous `get_catalog_light` returns **HTTP 200 with 8,283 products** (previously `400 / 42703 column p.code does not exist`); body is read-only `SELECT`; ACL unchanged (`anon`/`authenticated`/`service_role` EXECUTE, no PUBLIC); security advisors unchanged | `docs/evidence/session-14/ROLLBACK_get_catalog_light.sql` (pre-repair definition, byte-captured) |

Notes:

- The function's original `CREATE` statement was **remote-only** (absent from the repository
  migration history; only its ACL appeared in `20261017201000`). The new file is therefore the
  canonical repo definition going forward and re-asserts the established ACL explicitly.
- The repository file version is `20261019220000`; the management API recorded the apply-time row
  as `20261019214920` (same convention as the session-13 applies in §9).
- No Edge Function deployment was made this session (`B-07`); all other runtime changes are
  database-side and immediately effective.

## 11. Session-15 addendum - no database migration (2026-10-20)

- **No schema, RPC, RLS, policy, grant, or data changes** were applied this session.
- The latest remote migration remains **`20261019214920`**
  (`fix_get_catalog_light_storefront_contract`); the repository file remains
  `20261019220000_fix_get_catalog_light_storefront_contract.sql`.
- Changes were runtime-only Edge Function deployments:
  `cancel-order` v10, `process-return` v11, `track-order` v16. These are not
  migration-managed and require no reconciliation row.
- Probe artifacts (synthetic users, orders, sessions) were deleted; no database residue
  remains.
