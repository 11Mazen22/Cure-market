# POST-RESET VALIDATION

**Status: PREPARED — NOT RUN** (executes immediately after any future clean reset; staging first, then
production per `RESET_DATA_MANIFEST.md` §6). Session-6 revision (script r3): Block-A scope gains
`coupon_redemptions`; `inventory_reservations.order_id` must end NULL; gate variables expanded — see
addendum below.
**Assessment date:** 2026-10-19 (session 5 baseline counts; session-6 FK/trigger audit + r3 revision).
Baseline values in §5 were captured the same day via read-only MCP queries and are the comparison points.

**Rule:** if any check fails, restore from the verified dump — do not patch forward. Archive all
outputs (SQL results + screenshots) with the reset approval record.

### 0. Session-6 addendum (script r3) — added checks

1. **§1.1 Block-A query gains `coupon_redemptions`** (moved from Block B in r3; it references `orders`).
2. **New check — reservation links cleared (default scope):**
   ```sql
   select count(*) as linked_order_rows
     from public.inventory_reservations
    where order_id is not null;
   -- expected after a default-scope run: 0
   ```
3. **Gate variables at execution:** `wt.target_env` (`staging`|`live`) + `wt.confirm_clean_reset`
   (environment-specific acknowledgment); for live additionally `wt.confirm_recovery_sha256` (64-hex
   SHA-256 of the verified dump) and `wt.confirm_owner_approval` (written approval reference). The
   script also prints a per-table deletion manifest (`reset-manifest <table> = <n>`) that must be
   captured with the approval record **before** execution.

### 0b. Session-10 addendum (script r5) — cron dependency guard checks

The r5 script prints a read-only **CRON DEPENDENCY REPORT** before any mutation and refuses to run
while a business-mutating cron job is active. After a reset attempt (and before re-enabling any cron
job), verify:

```sql
-- a) No business-mutating job active (r5 guard invariant; expected 0).
select count(*) as active_business_jobs
  from cron.job
 where active
   and jobname <> 'cleanup-completed-cron-history';

-- b) Every hardcoded identity referenced by cron jobs still resolves (expected referenced = resolved).
select count(distinct m[1]) as referenced,
       count(distinct p.id) as resolved
  from cron.job j
  cross join lateral regexp_matches(j.command, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', 'g') m
  left join public.profiles p on p.id = (m[1])::uuid
 where j.command ~ 'request\.jwt\.claims';
```

At the 2026-10-19 audit both checks passed: 0 active business jobs; 1/1 identity resolved (the shared
identity impersonated by `expire-stale-reservations` and `auto-dispatch-tick`). That identity is staff
(`role=admin`, `status=Active`) and is therefore *preserved* by Block D — never delete, demote, or ban
it without first re-pointing those jobs (`RESET_DATA_MANIFEST.md` §1.2).

---

## 1. Data checks (read-only SQL)

### 1.1 Block A must be empty

```sql
select n,
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', n), false, true, '')))[1]::text::bigint as rows
from unnest(array[
  'orders','order_items','order_status_history','order_notes','order_prescriptions',
  'cancellations','prescriptions','prescription_review_history','refill_requests',
  'return_requests','return_items','return_timeline','refunds',
  'notifications','notification_outbox','notification_delivery_attempts',
  'special_order_requests','special_orders','integration_events',
  'cart_items','addresses','favorites','wishlist_items','search_events','search_sessions',
  'product_reviews','review_helpful_votes','loyalty_accounts','loyalty_ledger','loyalty_wallets',
  'loyalty_point_awards','reward_audit_logs','anti_fraud_events','gift_redemptions',
  'referral_codes','referral_rewards','user_suspensions','medication_reminders','dose_logs',
  'dependents','allergies','conditions','insurance_cards'
]) as n order by n;
```

**Expected: every row `0`.** (Include Block B/C tables in the same query if those blocks were run.)

### 1.2 Preserved objects still present

| Check | SQL | Expected |
| :--- | :--- | :--- |
| Branches/zones intact | `select count(*) from public."Branch"; select count(*) from public."DeliveryZone";` | > 0 (operator-seeded), baseline was 6 / 24 |
| Reward config intact | `select count(*) from public.reward_tiers;` | 4 (or operator’s accepted config) |
| Audit history intact | `select count(*) from public.admin_audit_log;` | retained (baseline 96; may grow) |
| Core RPCs present | `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('review_prescription','request_return','transition_return_status','reserve_inventory','validate_inventory','resolve_delivery_zone','set_pharmacist_branch','notify_staff_prescription_submitted','get_orders_dashboard') order by 1;` | all 9 names returned (review_prescription appears twice — both overloads) |
| RLS still enabled | `select tablename, count(*) from pg_policies where schemaname='public' and tablename in ('orders','prescriptions','return_requests','refunds','notification_outbox') group by 1;` | policies exist on the customer/staff tables; `notification_outbox` intentionally 0 (service-role-only) |
| Buckets intact | `select id, public from storage.buckets order by id;` | `prescriptions` (private), `product-images`, `receipts`, `noata-ai-migration-backups` — definitions unchanged |
| Cron definitions | `select jobid, jobname, active from cron.job order by jobid;` | definitions present; `active` exactly per operator decision (do not enable silently); then run the §0b dependency checks (r5) before re-enabling any job |
| Migrations intact | `select count(*) from supabase_migrations.schema_migrations;` | unchanged from pre-reset count (158 at 2026-10-19) |

### 1.3 Storage object hygiene (separate from SQL)

1. List objects per bucket via the Storage API/dashboard.
2. Purge orphaned merchant objects (`prescriptions/**`, `product-images/**`, `receipts/**`) only if Block B/D ran.
3. **Keep** `noata-ai-migration-backups` objects.
4. Confirm no bucket policy changed during the operation.

## 2. Application smoke (staging dry-run mandatory; production rerun optional post-approval)

| # | Journey | Expected |
| :--- | :--- | :--- |
| S1 | Anonymous catalog browse + product page | Renders; no errors; catalog reflects post-reset seed |
| S2 | Search for a seeded product | Results returned |
| S3 | Sign up new customer | Account created; profile row appears |
| S4 | Add to cart → checkout entry | Cart persists; reservation flow reachable |
| S5 | Prescription upload (new customer) | Row created `pending_review`; object at `{userId}/{id}/image.*`; staff notification queued |
| S6 | Admin sign-in + dashboard | KPIs load; zeros/states consistent with reset |
| S7 | Orders / returns / prescriptions admin lists | Empty or fresh-data only; no prior-tenant rows |
| S8 | Branches & Zones page | 6/24 (or operator’s seed) with staff mapping intact |
| S9 | Notification center | Clean; realtime subscription connects |
| S10 | Driver app sign-in | Works; no stale assignments |

## 3. Advisor baseline check

Run `get_advisors` (security + performance) and compare against the 2026-10-19 baseline:

| Type | Baseline (2026-10-19) |
| :--- | :--- |
| Security | INFO `rls_enabled_no_policy` ×11 · WARN `extension_in_public` ×5 · WARN anon-SDEF ×5 · WARN authenticated-SDEF ×96 · WARN leaked-password ×1 |
| Performance | INFO `unindexed_foreign_keys` ×55 · WARN `auth_rls_initplan` ×126 · INFO `unused_index` ×134 · WARN `multiple_permissive_policies` ×177 |

**Pass criterion:** no *new* lint categories; counts within expectation of the reset (unused-index and
permissive-policy counts may drop). Record the delta.

## 4. Failure handling

1. Stop. Do not run further statements.
2. `pg_restore` from the B-01 dump (see `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` §4).
3. Re-verify pre-reset counts (baselines in `RESET_DATA_MANIFEST.md` §2) and application smoke.
4. Root-cause the failed check before scheduling another attempt.

## 5. Sign-off template

| Role | Name | Date | Evidence link |
| :--- | :--- | :--- | :--- |
| Operator (backup verified) | | | |
| Engineer (checks 1–3) | | | |
| Reviewer (smoke S1–S10) | | | |
