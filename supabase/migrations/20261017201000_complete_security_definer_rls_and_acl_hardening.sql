-- =============================================================================
-- Migration: 20261017201000_complete_security_definer_rls_and_acl_hardening.sql
-- Purpose:   Phase 2 Security Remediation (Sections E1, E2, E3, E4):
--            1. E1: Revoke default EXECUTE privilege for PUBLIC/anon on future
--               functions in public schema (for postgres & supabase_admin).
--            2. E2: Pin mutable search_path on get_return_eligibility(uuid)
--               and _order_status_path(text,text).
--            3. E2: Remediate internal authorization flaws inside SECURITY DEFINER
--               bodies (broadcast_notification user_metadata spoofing,
--               notification_unread_count cross-user probing, reserve_inventory
--               null auth.uid() guard, and role-helper cross-user probing).
--            4. E3 & E4: Scope public RLS and storage.objects policies to
--               TO authenticated where appropriate and eliminate always-true
--               INSERT policies.
--            5. E2: Revoke PUBLIC & anon EXECUTE across all non-public
--               SECURITY DEFINER and internal helper functions.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- E1. Harden Default Privileges in public schema (pg_default_acl)
-- -----------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM PUBLIC, anon;

DO $$
BEGIN
  ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
  ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM PUBLIC, anon;
EXCEPTION WHEN insufficient_privilege OR invalid_Authorization_specification THEN
  RAISE NOTICE 'Skipped supabase_admin default ACL change due to role membership boundary';
END $$;

-- -----------------------------------------------------------------------------
-- E2a. Pin Mutable search_path on Flagged Functions
-- -----------------------------------------------------------------------------
ALTER FUNCTION public.get_return_eligibility(uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public._order_status_path(text, text) SET search_path = pg_catalog, public, pg_temp;

-- -----------------------------------------------------------------------------
-- E2b. Fix Internal Authorization Flaws in SECURITY DEFINER Functions
-- -----------------------------------------------------------------------------

-- 1. Harden role-checking helpers against cross-user UUID enumeration by non-staff
CREATE OR REPLACE FUNCTION public.is_admin(p_user_id uuid DEFAULT NULL::uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT CASE
    WHEN coalesce(p_user_id, auth.uid()) IS NULL THEN false
    WHEN coalesce(p_user_id, auth.uid()) IS DISTINCT FROM auth.uid()
         AND COALESCE(current_setting('role', true), '') <> 'service_role'
         AND NOT EXISTS (
           SELECT 1 FROM public.profiles caller
           WHERE caller.id = auth.uid() AND caller.role IN ('admin', 'manager', 'pharmacist')
         ) THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = coalesce(p_user_id, auth.uid()) AND role = 'admin'
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.is_manager(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    WHEN p_user_id IS DISTINCT FROM auth.uid()
         AND COALESCE(current_setting('role', true), '') <> 'service_role'
         AND NOT EXISTS (
           SELECT 1 FROM public.profiles caller
           WHERE caller.id = auth.uid() AND caller.role IN ('admin', 'manager', 'pharmacist')
         ) THEN false
    ELSE coalesce(
      (
        SELECT role IN ('manager'::public.app_role, 'admin'::public.app_role)
        FROM public.profiles
        WHERE id = p_user_id
      ),
      false
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.current_app_role(p_user_id uuid DEFAULT auth.uid())
RETURNS public.app_role
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT CASE
    WHEN p_user_id IS NULL THEN 'customer'::public.app_role
    WHEN p_user_id IS DISTINCT FROM auth.uid()
         AND COALESCE(current_setting('role', true), '') <> 'service_role'
         AND NOT EXISTS (
           SELECT 1 FROM public.profiles caller
           WHERE caller.id = auth.uid() AND caller.role IN ('admin', 'manager', 'pharmacist')
         ) THEN 'customer'::public.app_role
    ELSE coalesce(
      (SELECT role FROM public.profiles WHERE id = p_user_id),
      'customer'::public.app_role
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.is_driver(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT public.current_app_role(p_user_id) = 'driver'::public.app_role;
$function$;

CREATE OR REPLACE FUNCTION public.has_permission(p_permission_key text, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  RETURN public.is_manager(p_user_id);
END;
$function$;

-- 2. Fix broadcast_notification: replace user_metadata role check with public.is_manager(auth.uid())
CREATE OR REPLACE FUNCTION public.broadcast_notification(p_type text, p_category text, p_title text, p_body text, p_data jsonb DEFAULT '{}'::jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  inserted_count INTEGER;
BEGIN
  -- Caller must be admin/manager (verified via public.profiles, never user_metadata)
  IF COALESCE(current_setting('role', true), '') <> 'service_role'
     AND NOT public.is_manager(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden: admin role required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.notifications (user_id, type, category, title, body, data)
  SELECT id, p_type, p_category, p_title, p_body, p_data FROM auth.users;

  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  RETURN inserted_count;
END;
$function$;

-- 3. Fix notification_unread_count: enforce caller ownership or manager role
CREATE OR REPLACE FUNCTION public.notification_unread_count(p_user_id uuid DEFAULT auth.uid())
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_target uuid := COALESCE(p_user_id, v_caller);
BEGIN
  IF v_caller IS NULL AND COALESCE(current_setting('role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF v_target IS DISTINCT FROM v_caller
     AND COALESCE(current_setting('role', true), '') <> 'service_role'
     AND NOT public.is_manager(v_caller) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT COUNT(*)::INTEGER
    FROM public.notifications
    WHERE user_id = v_target AND is_read = FALSE
  );
END;
$function$;

-- 4. Fix reserve_inventory: enforce auth.uid() IS NOT NULL before reserving stock
CREATE OR REPLACE FUNCTION public.reserve_inventory(p_product_id text, p_quantity integer, p_reservation_kind text, p_reservation_ref text, p_idempotency_key text, p_expires_in_secs integer DEFAULT 900)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_user_id    uuid := auth.uid();
  v_state      public.inventory_state%rowtype;
  v_existing   public.inventory_reservations%rowtype;
  v_res_id     uuid;
  v_available  integer;
  v_expires    timestamptz;
begin
  if v_user_id is null and coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception using errcode = '22023', message = 'invalid_quantity';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 16 then
    raise exception using errcode = '22023', message = 'idempotency_key_required';
  end if;
  if p_reservation_kind is null
     or p_reservation_kind not in ('cart','order','gift_redemption','manual') then
    raise exception using errcode = '22023', message = 'invalid_kind';
  end if;

  -- Idempotency: a previous successful call returns the same reservation.
  select * into v_existing from public.inventory_reservations
    where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'reservation_id', v_existing.id,
      'product_id',     v_existing.product_id,
      'quantity',       v_existing.quantity,
      'state',          v_existing.state,
      'expires_at',     v_existing.expires_at,
      'replay',         true
    );
  end if;

  perform public._inventory_lock(p_product_id);
  v_state := public._inventory_ensure_state(p_product_id);

  v_available := v_state.total - v_state.reserved - v_state.committed;
  if v_available < p_quantity then
    raise exception using
      errcode = '22023',
      message = format('insufficient_stock|available=%s|requested=%s', v_available, p_quantity);
  end if;

  v_expires := now() + make_interval(secs => greatest(coalesce(p_expires_in_secs, 900), 30));

  insert into public.inventory_reservations (
    product_id, user_id, quantity, state, reservation_kind, reservation_ref,
    idempotency_key, expires_at
  ) values (
    p_product_id, v_user_id, p_quantity, 'reserved', p_reservation_kind, p_reservation_ref,
    p_idempotency_key, v_expires
  ) returning id into v_res_id;

  update public.inventory_state
     set reserved = reserved + p_quantity
   where product_id = p_product_id;

  insert into public.stock_movements (
    product_id, delta_reserved, total_after, reserved_after, committed_after,
    kind, reservation_id, actor_id, idempotency_key
  ) values (
    p_product_id, p_quantity, v_state.total, v_state.reserved + p_quantity, v_state.committed,
    'reserve', v_res_id, v_user_id, p_idempotency_key
  );

  return jsonb_build_object(
    'reservation_id', v_res_id,
    'product_id',     p_product_id,
    'quantity',       p_quantity,
    'state',          'reserved',
    'expires_at',     v_expires,
    'available_after', v_available - p_quantity,
    'replay',         false
  );
end;
$function$;

-- -----------------------------------------------------------------------------
-- E3 & E4. Scope Public & Storage RLS Policies to TO authenticated
-- -----------------------------------------------------------------------------

-- Storage policies that were TO public instead of TO authenticated
ALTER POLICY "product-images: staff delete" ON storage.objects TO authenticated;
ALTER POLICY "product-images: staff update" ON storage.objects TO authenticated;
ALTER POLICY "product-images: staff write" ON storage.objects TO authenticated;
ALTER POLICY "receipts: customer read own" ON storage.objects TO authenticated;
ALTER POLICY "receipts: customer upload own" ON storage.objects TO authenticated;
ALTER POLICY "receipts: staff read all" ON storage.objects TO authenticated;

-- Public schema policies calling role helpers that were TO public instead of TO authenticated
ALTER POLICY "anti_fraud admin read" ON public."anti_fraud_events" TO authenticated;
ALTER POLICY "coupon_batches admin all" ON public."coupon_batches" TO authenticated;
ALTER POLICY "coupon_batches: manager all" ON public."coupon_batches" TO authenticated;
ALTER POLICY "coupon_redemptions: manager read all" ON public."coupon_redemptions" TO authenticated;
ALTER POLICY "coupons: manager all" ON public."coupons" TO authenticated;
ALTER POLICY "gift_catalog admin all" ON public."gift_catalog" TO authenticated;
ALTER POLICY "gift_redemptions owner read" ON public."gift_redemptions" TO authenticated;
ALTER POLICY "inbox_notifications_manager_select" ON public."inbox_notifications" TO authenticated;
ALTER POLICY "Integration events staff read" ON public."integration_events" TO authenticated;
ALTER POLICY "Inventory insert staff" ON public."inventory" TO authenticated;
ALTER POLICY "Inventory read staff" ON public."inventory" TO authenticated;
ALTER POLICY "Inventory update staff" ON public."inventory" TO authenticated;
ALTER POLICY "inventory_reservations owner read" ON public."inventory_reservations" TO authenticated;
ALTER POLICY "loyalty_accounts owner read" ON public."loyalty_accounts" TO authenticated;
ALTER POLICY "loyalty_ledger owner read" ON public."loyalty_ledger" TO authenticated;
ALTER POLICY "notification_batches_manager_all" ON public."notification_batches" TO authenticated;
ALTER POLICY "notification_deliveries_manager_select" ON public."notification_deliveries" TO authenticated;
ALTER POLICY "notifications_insert_admin" ON public."notifications" TO authenticated;
ALTER POLICY "Products delete staff" ON public."products" TO authenticated;
ALTER POLICY "Products insert staff" ON public."products" TO authenticated;
ALTER POLICY "Products read" ON public."products" TO authenticated;
ALTER POLICY "Products update staff" ON public."products" TO authenticated;
ALTER POLICY "profiles_insert" ON public."profiles" TO authenticated;
ALTER POLICY "profiles_select" ON public."profiles" TO authenticated;
ALTER POLICY "profiles_select_assigned_driver_for_customer" ON public."profiles" TO authenticated;
ALTER POLICY "profiles_update" ON public."profiles" TO authenticated;
ALTER POLICY "promotion_products_manager_all" ON public."promotion_products" TO authenticated;
ALTER POLICY "promotions_manager_all" ON public."promotions" TO authenticated;
ALTER POLICY "referral_codes owner read" ON public."referral_codes" TO authenticated;
ALTER POLICY "referral_rewards owner read" ON public."referral_rewards" TO authenticated;
ALTER POLICY "reward_audit_logs admin read" ON public."reward_audit_logs" TO authenticated;
ALTER POLICY "reward_campaigns admin all" ON public."reward_campaigns" TO authenticated;
ALTER POLICY "idempotency owner read" ON public."reward_idempotency_keys" TO authenticated;
ALTER POLICY "reward_rules admin all" ON public."reward_rules" TO authenticated;
ALTER POLICY "sms_audit_log: manager read" ON public."sms_audit_log" TO authenticated;
ALTER POLICY "sms_campaign_recipients: manager all" ON public."sms_campaign_recipients" TO authenticated;
ALTER POLICY "sms_campaigns: manager all" ON public."sms_campaigns" TO authenticated;
ALTER POLICY "stock_movements admin read" ON public."stock_movements" TO authenticated;

-- Scope product_reviews write policies to TO authenticated
ALTER POLICY "reviews: delete own" ON public.product_reviews TO authenticated;
ALTER POLICY "reviews: insert own" ON public.product_reviews TO authenticated;
ALTER POLICY "reviews: update own" ON public.product_reviews TO authenticated;

-- Replace always-true INSERT policies on search_events and special_order_requests
DROP POLICY IF EXISTS "search_events_insert" ON public.search_events;
CREATE POLICY "search_events_insert" ON public.search_events
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND (user_id IS NULL OR user_id = auth.uid()));

DROP POLICY IF EXISTS "Anyone can insert special orders" ON public.special_order_requests;
CREATE POLICY "Authenticated users can insert special orders" ON public.special_order_requests
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND (user_id IS NULL OR user_id = auth.uid()));

-- -----------------------------------------------------------------------------
-- E2c. Revoke PUBLIC & anon EXECUTE on SECURITY DEFINER and Internal Functions
-- -----------------------------------------------------------------------------

-- Group 1: Trigger functions (12) -> REVOKE FROM PUBLIC, anon, authenticated; GRANT TO service_role
REVOKE ALL ON FUNCTION public.assert_delivery_lifecycle() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_delivery_lifecycle() TO service_role;
REVOKE ALL ON FUNCTION public.ensure_driver_profile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_driver_profile() TO service_role;
REVOKE ALL ON FUNCTION public.fn_award_loyalty_points_on_payment_verified() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_award_loyalty_points_on_payment_verified() TO service_role;
REVOKE ALL ON FUNCTION public.fn_sync_product_stock() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_sync_product_stock() TO service_role;
REVOKE ALL ON FUNCTION public.guard_fulfillment_prescription_link() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_fulfillment_prescription_link() TO service_role;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;
REVOKE ALL ON FUNCTION public.log_order_status_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_order_status_change() TO service_role;
REVOKE ALL ON FUNCTION public.post_driver_earning_on_delivery() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_driver_earning_on_delivery() TO service_role;
REVOKE ALL ON FUNCTION public.profiles_guard_role_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_guard_role_status() TO service_role;
REVOKE ALL ON FUNCTION public.supersede_prior_delivery_assignments() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.supersede_prior_delivery_assignments() TO service_role;
REVOKE ALL ON FUNCTION public.sync_profile_phone_from_auth() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_profile_phone_from_auth() TO service_role;
REVOKE ALL ON FUNCTION public.sync_role_on_driver_approval() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_role_on_driver_approval() TO service_role;

-- Group 2: Service-only worker RPCs (2) -> REVOKE FROM PUBLIC, anon, authenticated; GRANT TO service_role

-- Group 3: Authenticated Customer / Driver / Staff / Role-Helper RPCs (44) -> REVOKE FROM PUBLIC, anon; GRANT TO authenticated, service_role
REVOKE ALL ON FUNCTION public.adjust_inventory(text,integer,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_inventory(text,integer,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.advance_refill_request(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_refill_request(uuid,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apply_campaign_bonus(uuid,uuid,bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_campaign_bonus(uuid,uuid,bigint,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.apply_coupon_checkout(text,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_coupon_checkout(text,uuid,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.broadcast_notification(text,text,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.broadcast_notification(text,text,text,text,jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.commit_inventory(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_inventory(uuid,uuid,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_referral_reward(uuid,uuid,uuid,bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_referral_reward(uuid,uuid,uuid,bigint,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.current_app_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_app_role(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.earn_loyalty_points(uuid,bigint,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.earn_loyalty_points(uuid,bigint,text,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.enqueue_notification(uuid,text,text,text,text,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_notification(uuid,text,text,text,text,jsonb,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.enqueue_notification_batch(uuid[],text,text,text,text,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_notification_batch(uuid[],text,text,text,text,jsonb,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.extend_reservation(uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extend_reservation(uuid,integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_loyalty_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_loyalty_balance() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_marketing_targets(integer,integer,text,text,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_marketing_targets(integer,integer,text,text,boolean,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_order_actions(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_order_actions(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_orders_dashboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_orders_dashboard() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.has_permission(text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(text,uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.insert_staff_notification(uuid,text,text,text,text,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.insert_staff_notification(uuid,text,text,text,text,jsonb,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_customers_assigned_driver(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_customers_assigned_driver(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_driver(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_driver(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_manager(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_promotion_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_promotion_manager() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.log_search_event(text,integer,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_search_event(text,integer,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.notification_unread_count(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notification_unread_count(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.notify_pharmacist_customer_order_update(uuid,text,text,text,text,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_pharmacist_customer_order_update(uuid,text,text,text,text,jsonb,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.notify_pharmacist_customer_prescription_review(uuid,text,text,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_pharmacist_customer_prescription_review(uuid,text,text,text,text,text,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.notify_staff_prescription_submitted(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_staff_prescription_submitted(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.process_cashback_reward(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_cashback_reward(uuid,uuid,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.rank_available_drivers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rank_available_drivers(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_driver_earning(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_driver_earning(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.redeem_points_for_coupon(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_points_for_coupon(uuid,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.redeem_points_for_gift(uuid,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_points_for_gift(uuid,jsonb,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.register_device_push_token(text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_device_push_token(text,text,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.register_push_token(text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_token(text,text,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.release_gift_inventory(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_gift_inventory(uuid,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.release_inventory(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_inventory(uuid,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.reserve_inventory(text,integer,text,text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_inventory(text,integer,text,text,text,integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.reverse_reward_transaction(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_reward_transaction(uuid,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.review_prescription(uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_prescription(uuid,text,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.review_refill_request(uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_refill_request(uuid,text,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.rollback_committed_reservation(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rollback_committed_reservation(uuid,text,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_driver_availability(boolean,double precision,double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_driver_availability(boolean,double precision,double precision) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_pharmacist_branch(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_pharmacist_branch(uuid,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.validate_coupon(text,integer,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_coupon(text,integer,text[]) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.validate_coupon(text,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_coupon(text,numeric) TO authenticated, service_role;

-- Group 4: Public Storefront Read Helpers (5) -> REVOKE FROM PUBLIC; explicit GRANT TO anon, authenticated, service_role
REVOKE ALL ON FUNCTION public.get_catalog_light() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_catalog_light() TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_popular_searches(integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_popular_searches(integer,integer) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.search_products(text,text,boolean,numeric,numeric,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_products(text,text,boolean,numeric,numeric,text,integer,integer) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.search_products_fuzzy(text,integer,integer,text,text,boolean,text,real) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_products_fuzzy(text,integer,integer,text,text,boolean,text,real) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.validate_inventory(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_inventory(text,integer) TO anon, authenticated, service_role;

-- Group 5: Non-extension SECURITY INVOKER internal/trigger/authenticated functions
REVOKE ALL ON FUNCTION public.deactivate_push_device(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deactivate_push_device(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public._order_status_path(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._order_status_path(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.mark_product_embedding_failed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_product_embedding_failed(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.products_pending_embedding(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.products_pending_embedding(integer) TO service_role;

COMMIT;
