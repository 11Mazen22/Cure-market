-- =============================================================================
-- White-Template Commerce Platform
-- merchant_clean_reset_v2_prepared.sql
-- =============================================================================
-- STATUS: PREPARED — NEVER EXECUTED, NEVER SYNTAX-VALIDATED AGAINST A DATABASE.
--
-- Revision r3 (2026-10-19, session 6) — read-only FK audit against the live schema:
--   * 79/79 relations resolve; the only two outside-block references into Block A
--     were `coupon_redemptions -> orders` and `inventory_reservations -> orders`.
--     Both are fixed below: coupon_redemptions is moved into Block A (it is a
--     transactional record, not catalog config), and reservation order links are
--     cleared explicitly because TRUNCATE bypasses ON DELETE SET NULL actions.
--   * No TRUNCATE triggers exist on any target table; no business-mutating cron
--     job is active (only `cleanup-completed-cron-history`).
--   * Gates strengthened (environment-scoped acknowledgments) and a per-table
--     deletion manifest is printed as NOTICE rows before truncation.
--
-- Revision r4 (2026-10-19, session 9):
--   * Added a read-only TARGET FINGERPRINT notice block (database name, server
--     address/port, postmaster boot time, key row counts) so the dry-run /
--     execution log positively records WHICH database was targeted. No deletion
--     logic changed; all gates unchanged.
--
-- DO NOT RUN THIS SCRIPT ON THE LIVE PROJECT until ALL of the following hold:
--   1. B-01 closed: fresh pg_dump -Fc completed AND a restore rehearsal verified
--      (dump SHA-256 recorded; restore rehearsal into an isolated instance passed).
--   2. B-02 closed: this script dry-run on a staging instance with the full
--      POST_RESET_VALIDATION.md checklist passing.
--   3. Target-environment verification: the operator confirms, out-of-band, the
--      exact project/DB being targeted (dashboard ref + connection) — the
--      session-variable gate below is an acknowledgment, NOT an authorization.
--      (r4: capture the TARGET FINGERPRINT NOTICE lines with the run record.)
--   4. Deletion manifest reviewed: the NOTICE rows printed below match the
--      reviewed manifest (docs/RESET_DATA_MANIFEST.md + docs/POST_RESET_VALIDATION.md).
--   5. Explicit written operator approval for the target project.
--   6. Freeze window: writes quiesced, merchant notified, notification sends paused.
--
-- Replaces supabase/seed/merchant_clean_reset_and_demo_seed.sql, which references
-- a legacy schema that no longer exists (see docs/RESET_DATA_MANIFEST.md §4).
--
-- DESIGN NOTES
--   * TRUNCATE is used WITHOUT CASCADE on purpose. If any FK-referencing table
--     is missing from a block, the statement fails atomically and names the
--     table. That is the desired safe failure. NEVER add CASCADE blindly.
--   * Everything runs in ONE transaction; either the block commits or nothing.
--   * No storage objects are touched here (bucket objects are cleaned separately
--     via the Storage API — see POST_RESET_VALIDATION.md §4).
--   * Blocks B and C are commented out by default (merchant decisions).
--
-- USAGE (only after the gate conditions above):
--   -- staging dry-run (synthetic / restorable data only):
--   select set_config('wt.target_env', 'staging', false);
--   select set_config('wt.confirm_clean_reset', 'CONFIRMED-STAGING-DRYRUN', false);
--   -- live execution (ALL variables required):
--   select set_config('wt.target_env', 'live', false);
--   select set_config('wt.confirm_clean_reset', 'CONFIRMED-VERIFIED-BACKUP-LIVE-REHEARSED', false);
--   select set_config('wt.confirm_recovery_sha256', '<64-hex sha256 of the verified dump>', false);
--   select set_config('wt.confirm_owner_approval', '<written approval reference/ticket>', false);
--   -- then run this script; the variables are checked below.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- HARD GATE — refuses to run unless the operator explicitly acknowledged a
-- staging dry-run or a verified backup + owner approval. Nothing in this
-- script executes before this DO block passes. NOTE: this gate records
-- acknowledgment only; the procedural preconditions in the header remain the
-- actual authorization chain.
-- ---------------------------------------------------------------------------
do $$
declare
  v_env     text := coalesce(current_setting('wt.target_env', true), '');
  v_confirm text := coalesce(current_setting('wt.confirm_clean_reset', true), '');
begin
  if v_env = 'staging' then
    if v_confirm <> 'CONFIRMED-STAGING-DRYRUN' then
      raise exception using
        message = 'Hard gate: staging requires wt.confirm_clean_reset = CONFIRMED-STAGING-DRYRUN',
        hint = 'Staging dry-runs only. Never point this file at the live project without the live acknowledgments.';
    end if;
    raise notice 'Hard gate passed: STAGING dry-run acknowledged.';
  elsif v_env = 'live' then
    if v_confirm <> 'CONFIRMED-VERIFIED-BACKUP-LIVE-REHEARSED' then
      raise exception using
        message = 'Hard gate: live requires wt.confirm_clean_reset = CONFIRMED-VERIFIED-BACKUP-LIVE-REHEARSED',
        hint = 'Set it only after B-01 restore-rehearsal evidence is recorded (docs/SAFE_BACKUP_AND_RESTORE_RUNBOOK.md).';
    end if;
    if coalesce(current_setting('wt.confirm_recovery_sha256', true), '') !~ '^[0-9a-f]{64}$' then
      raise exception using
        message = 'Hard gate: live requires wt.confirm_recovery_sha256 = the SHA-256 of the verified dump (64 lowercase hex chars)',
        hint = 'Get it from the backup README produced by scripts/backup/new-verified-backup.ps1.';
    end if;
    if length(btrim(coalesce(current_setting('wt.confirm_owner_approval', true), ''))) < 8 then
      raise exception using
        message = 'Hard gate: live requires wt.confirm_owner_approval = the written approval reference (>= 8 chars)';
    end if;
    raise notice 'Hard gate passed: LIVE execution acknowledged (recovery SHA-256 + owner approval reference recorded).';
  else
    raise exception using
      message = 'Hard gate: wt.target_env is unset or invalid (must be ''staging'' or ''live'')',
      hint = 'Deliberately explicit: there is no default environment.';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- TARGET FINGERPRINT (r4, session 9) — read-only; printed for the run log so
-- the dry-run/approval record positively identifies the database this script
-- actually ran on. Counts are non-PII. Capture the NOTICE line with the
-- approval evidence.
-- ---------------------------------------------------------------------------
do $$
declare
  v_addr text := coalesce(inet_server_addr()::text, 'n/a');
  v_port int  := inet_server_port();
  v_orders bigint;
  v_products bigint;
  v_reservations bigint;
  v_movements bigint;
begin
  select count(*) into v_orders       from public.orders;
  select count(*) into v_products     from public.products;
  select count(*) into v_reservations from public.inventory_reservations;
  select count(*) into v_movements    from public.stock_movements;
  raise notice 'TARGET FINGERPRINT: db=% server=%:% boot=% | orders=% products=% reservations=% movements=%',
    current_database(), v_addr, v_port, pg_postmaster_start_time(),
    v_orders, v_products, v_reservations, v_movements;
end
$$;

-- ---------------------------------------------------------------------------
-- FK HYGIENE (audited 2026-10-19 against live constraints) — must run BEFORE
-- the Block A truncate. TRUNCATE bypasses ON DELETE actions, so every FK from
-- outside a block into a truncated table must be resolved first:
--   1. coupon_redemptions -> orders: coupon_redemptions is moved into Block A
--      below (transactional record; 0 rows live at audit time). Merchant
--      decision left open: coupon_batches.redeemed_count is NOT auto-reset —
--      add `update public.coupon_batches set redeemed_count = 0;` only if the
--      new tenant should reuse old codes to their full limits.
--   2. inventory_reservations -> orders (ON DELETE SET NULL): the reservation
--      ledger is kept with the stock, so the order links are cleared here
--      explicitly instead. inventory_state reserved/committed counters are
--      unaffected (they mirror reservation states, not links).
-- ---------------------------------------------------------------------------
update public.inventory_reservations
   set order_id = null
 where order_id is not null;

-- ---------------------------------------------------------------------------
-- DELETION MANIFEST EVIDENCE — prints the exact row counts this run will
-- delete. Capture this NOTICE output with the reset approval record; it is the
-- "reviewed exact deletion manifest" of precondition 4 in the header.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  n bigint;
begin
  foreach t in array array[
    'orders','order_items','order_status_history','order_notes','order_prescriptions',
    'cancellations','customer_order_reports','customer_order_report_staff_notes',
    'delivery_assignments','delivery_issues','delivery_issue_events','delivery_pickup_overrides',
    'delivery_completion_overrides','driver_locations','DriverProfile','DriverLocation',
    'DeliveryAssignment','DriverSession','DriverEarning','prescriptions','prescription_review_history',
    'prescription_storage_integrity_events','refill_requests','return_requests','return_items',
    'return_timeline','refunds','notifications','notification_outbox','notification_delivery_attempts',
    'inbox_notifications','notification_deliveries','notification_batches','special_order_requests',
    'special_orders','integration_events','sms_campaigns','sms_campaign_recipients','sms_audit_log',
    'user_suspensions','user_deletion_log','medication_reminders','dose_logs','dependents','allergies',
    'conditions','insurance_cards','favorites','wishlist_items','cart_items','addresses','search_events',
    'search_sessions','product_reviews','review_helpful_votes','loyalty_accounts','loyalty_ledger',
    'loyalty_wallets','loyalty_point_awards','reward_idempotency_keys','reward_audit_logs',
    'anti_fraud_events','gift_redemptions','referral_codes','referral_rewards','coupon_redemptions'
  ] loop
    execute format('select count(*) from public.%I', t) into n;
    raise notice 'reset-manifest % = %', t, n;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- BLOCK A — transactional business data (safe default scope).
-- Removes the previous tenant's operational records while keeping identities,
-- catalog, branches/zones, platform configuration, and audit history.
-- ---------------------------------------------------------------------------
truncate table
  public.orders,
  public.order_items,
  public.order_status_history,
  public.order_notes,
  public.order_prescriptions,
  public.cancellations,
  public.customer_order_reports,
  public.customer_order_report_staff_notes,
  public.delivery_assignments,
  public.delivery_issues,
  public.delivery_issue_events,
  public.delivery_pickup_overrides,
  public.delivery_completion_overrides,
  public.driver_locations,
  public."DriverProfile",
  public."DriverLocation",
  public."DeliveryAssignment",
  public."DriverSession",
  public."DriverEarning",
  public.prescriptions,
  public.prescription_review_history,
  public.prescription_storage_integrity_events,
  public.refill_requests,
  public.return_requests,
  public.return_items,
  public.return_timeline,
  public.refunds,
  public.notifications,
  public.notification_outbox,
  public.notification_delivery_attempts,
  public.inbox_notifications,
  public.notification_deliveries,
  public.notification_batches,
  public.special_order_requests,
  public.special_orders,
  public.integration_events,
  public.sms_campaigns,
  public.sms_campaign_recipients,
  public.sms_audit_log,
  public.user_suspensions,
  public.user_deletion_log,
  public.medication_reminders,
  public.dose_logs,
  public.dependents,
  public.allergies,
  public.conditions,
  public.insurance_cards,
  public.favorites,
  public.wishlist_items,
  public.cart_items,
  public.addresses,
  public.search_events,
  public.search_sessions,
  public.product_reviews,
  public.review_helpful_votes,
  public.loyalty_accounts,
  public.loyalty_ledger,
  public.loyalty_wallets,
  public.loyalty_point_awards,
  public.reward_idempotency_keys,
  public.reward_audit_logs,
  public.anti_fraud_events,
  public.gift_redemptions,
  public.referral_codes,
  public.referral_rewards,
  public.coupon_redemptions;   -- moved from Block B (FK -> orders; audit 2026-10-19)

-- ---------------------------------------------------------------------------
-- BLOCK B — catalog & stock (MERCHANT DECISION — uncomment ONLY if the new
-- tenant brings its own catalog. Keeping the catalog requires leaving this
-- entire block untouched; a partial run breaks FK expectations.)
-- ---------------------------------------------------------------------------
-- truncate table
--   public.products,
--   public.inventory,
--   public.inventory_state,
--   public.inventory_reservations,
--   public.stock_movements,
--   public.promotions,
--   public.promotion_products,
--   public.coupons,
--   public.coupon_batches;
--   -- (coupon_redemptions moved to Block A: it references orders and is a
--   --  transactional record, not catalog configuration — FK audit 2026-10-19.)

-- ---------------------------------------------------------------------------
-- BLOCK C — push tokens & device rows (MERCHANT DECISION — uncomment when
-- customer devices are not carried over; staff device rows are re-registered
-- on next sign-in).
-- ---------------------------------------------------------------------------
-- truncate table
--   public.notification_tokens,
--   public."NotificationToken",
--   public."NotificationLog",
--   public.user_devices;

-- ---------------------------------------------------------------------------
-- PRESERVED (explicitly NOT truncated anywhere in this script):
--   * Branch, DeliveryZone                     (operator re-seeds/edits directly)
--   * reward_tiers, reward_campaigns, reward_rules, loyalty_config
--   * gift_catalog, gift_inventory, search_synonyms, notification_templates
--   * admin_audit_log                          (platform governance history)
--   * _prisma_migrations and all schema objects
--   * storage bucket definitions (objects cleaned separately)
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- BLOCK D — customer identities (NOT SQL — operator procedure, run AFTER the
-- transaction commits):
--   1. List customers:    select id, email from public.profiles where role = 'customer';
--   2. For each customer, delete the auth user via the Supabase Admin API
--      (service role) — auth.users cascades to profiles per the repaired FK set
--      (20261017202000_remediate_auth_users_blocking_fks).
--   3. Never run blind DELETE statements against auth.* from the SQL editor.
--   4. Staff accounts (admin/manager/pharmacist/driver) are preserved.
--   5. Note (2026-10-19): inventory_reservations.user_id and
--      stock_movements.actor_id are ON DELETE SET NULL — deleting a customer
--      nulls the user link on any kept ledger rows; the reservations themselves
--      (which back kept stock counters) survive. Verify with
--      POST_RESET_VALIDATION.md §1.1a.
-- ---------------------------------------------------------------------------

commit;

-- ---------------------------------------------------------------------------
-- POST-RESET: run docs/POST_RESET_VALIDATION.md immediately and archive the
-- evidence with the reset approval. If anything fails, restore from the
-- verified dump — do not patch forward.
-- ---------------------------------------------------------------------------
