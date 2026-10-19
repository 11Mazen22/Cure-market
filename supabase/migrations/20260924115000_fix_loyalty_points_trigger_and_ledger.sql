-- ============================================================================
-- Fix: Reconcile fn_award_loyalty_points_on_payment_verified with real
-- public.loyalty_ledger schema (which has delta, balance_after, kind, source,
-- source_ref, etc., NOT points, direction, reason) and add order_id column.
--
-- This resolves:
-- Postgres 42703: column "order_id" of relation "loyalty_ledger" does not exist
-- when admin_review_payment() or any payment verification trigger updates orders.payment_status.
-- ============================================================================

-- 1. Ensure loyalty_ledger has order_id column for direct joins and backwards-compatibility
ALTER TABLE public.loyalty_ledger
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS loyalty_ledger_order_id_idx
  ON public.loyalty_ledger (order_id)
  WHERE order_id IS NOT NULL;

-- 2. Re-create fn_award_loyalty_points_on_payment_verified to correctly write to:
--    - loyalty_point_awards (idempotency guard)
--    - loyalty_wallets (legacy compatibility)
--    - loyalty_accounts (production balance & lifetime points)
--    - loyalty_ledger (production ledger row matching full schema)
CREATE OR REPLACE FUNCTION public.fn_award_loyalty_points_on_payment_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_config          public.loyalty_config%ROWTYPE;
  v_points          bigint;
  v_already_awarded boolean;
  v_account         public.loyalty_accounts%ROWTYPE;
  v_new_balance     bigint;
  v_new_lifetime    bigint;
  v_new_tier        uuid;
BEGIN
  -- Only fire when payment_status transitions TO 'verified'
  IF NEW.payment_status IS DISTINCT FROM 'verified' THEN RETURN NEW; END IF;
  IF OLD.payment_status = 'verified' THEN RETURN NEW; END IF;
  -- Cancelled orders never earn points
  IF NEW.status = 'cancelled' THEN RETURN NEW; END IF;
  -- Must have a user
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;

  -- Idempotency check (race condition / retry guard)
  SELECT EXISTS(
    SELECT 1 FROM public.loyalty_point_awards WHERE order_id = NEW.id
  ) INTO v_already_awarded;

  IF v_already_awarded THEN
    RETURN NEW;
  END IF;

  -- Load config
  SELECT * INTO v_config FROM public.loyalty_config WHERE id = 1;

  -- Minimum spend gate
  IF v_config.min_order_egp IS NOT NULL AND NEW.total < v_config.min_order_egp THEN
    RETURN NEW;
  END IF;

  -- Calculate points: floor(total * rate)
  IF v_config.points_per_egp IS NOT NULL AND v_config.points_per_egp > 0 THEN
    v_points := floor(NEW.total::numeric * v_config.points_per_egp)::bigint;
  ELSE
    v_points := floor(NEW.total::numeric)::bigint;
  END IF;

  IF v_points <= 0 THEN RETURN NEW; END IF;

  -- Record the award (unique constraint prevents double-award)
  BEGIN
    INSERT INTO public.loyalty_point_awards (order_id, user_id, points)
    VALUES (NEW.id, NEW.user_id, v_points::integer);
  EXCEPTION WHEN unique_violation THEN
    RETURN NEW;
  END;

  -- Maintain legacy loyalty_wallets table if present
  BEGIN
    INSERT INTO public.loyalty_wallets (user_id, balance)
    VALUES (NEW.user_id, v_points::integer)
    ON CONFLICT (user_id)
    DO UPDATE SET
      balance    = public.loyalty_wallets.balance + EXCLUDED.balance,
      updated_at = now();
  EXCEPTION WHEN undefined_table THEN
    NULL;
  END;

  -- Update production loyalty_accounts
  PERFORM public._loyalty_lock(NEW.user_id);
  v_account := public._loyalty_ensure_account(NEW.user_id);
  v_new_balance  := v_account.balance + v_points;
  v_new_lifetime := v_account.lifetime_earned + v_points;
  v_new_tier     := public._loyalty_recompute_tier(v_new_lifetime);

  UPDATE public.loyalty_accounts
  SET balance         = v_new_balance,
      lifetime_earned = v_new_lifetime,
      tier_id         = coalesce(v_new_tier, tier_id),
      updated_at      = now()
  WHERE user_id = NEW.user_id;

  -- Write to loyalty_ledger matching complete schema
  INSERT INTO public.loyalty_ledger (
    user_id,
    order_id,
    delta,
    balance_after,
    kind,
    source,
    source_ref,
    metadata,
    created_at
  ) VALUES (
    NEW.user_id,
    NEW.id,
    v_points,
    v_new_balance,
    'earn',
    'order',
    NEW.id::text,
    jsonb_build_object('order_id', NEW.id, 'reason', 'order_payment_verified', 'total', NEW.total),
    now()
  );

  RETURN NEW;
END;
$fn$;
