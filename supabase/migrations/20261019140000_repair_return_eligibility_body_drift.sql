-- =============================================================================
-- 20261019140000_repair_return_eligibility_body_drift.sql
-- =============================================================================
-- STATUS: APPLIED to production 2026-10-19 (session 13, direct authorized
-- apply) as remote version 20261019091555; canonical row 20261019140000 was
-- reconciled by 20261019210000_reconcile_session13_applied_versions.sql.
--
-- DEFECT (verified live 2026-10-19, read-only probe):
--   public.get_return_eligibility(uuid) still executes its PRE-FIX body (from
--   20260830123500) which reads a non-existent column:
--       ERROR: 42703: column "delivered_at" does not exist
--   even though supabase_migrations history contains 20261011010000 (the
--   version whose file body derives delivered_at from order_status_history and
--   adds the auth.uid() + ownership checks).
--
-- IMPACT: the customer returns pipeline is BROKEN on the live project —
--   * direct calls to get_return_eligibility fail (42703);
--   * request_return (whose live body is the corrected one) calls
--     get_return_eligibility internally, so return submission fails too.
--   ACLs are already correct (anon=false, authenticated=true), so this is an
--   availability defect, not a confidentiality one.
--
-- FIX: re-apply the corrected function body (idempotent CREATE OR REPLACE) as a
--   NEW migration so `supabase db push` re-runs it on any environment whose
--   history already contains 20261011010000. Only the function body/ACLs are
--   touched — no data, no tables, no policies.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_return_eligibility(p_order_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order record;
  v_item record;
  v_items jsonb := '[]'::jsonb;
  v_already numeric;
  v_item_eligible boolean;
  v_item_reason text;
  v_eligible boolean := true;
  v_reason text;
  v_returnable_count integer := 0;
BEGIN
  -- SECURITY DEFINER bypasses table RLS: authorize before disclosing any
  -- order, product, or previous-return information.
  IF auth.uid() IS NULL THEN
    RETURN json_build_object('eligible', false, 'reason', 'UNAUTHORIZED', 'items', '[]'::json);
  END IF;
  -- orders has no delivered_at column. The audited delivered transition is
  -- the authoritative timestamp (and matches last_status_at on live rows).
  SELECT o.status,
    (SELECT max(h.created_at) FROM public.order_status_history AS h
     WHERE h.order_id = o.id AND h.new_status = 'delivered') AS delivered_at
    INTO v_order
  FROM public.orders AS o
  WHERE o.id = p_order_id AND o.user_id = auth.uid();
  IF NOT FOUND THEN
    RETURN json_build_object('eligible', false, 'reason', 'ORDER_NOT_FOUND', 'items', '[]'::json);
  END IF;

  IF v_order.status::text <> 'delivered' THEN
    v_eligible := false;
    v_reason := 'ORDER_NOT_DELIVERED';
  ELSIF v_order.delivered_at IS NULL THEN
    v_eligible := false;
    v_reason := 'DELIVERY_TIME_MISSING';
  ELSIF v_order.delivered_at + interval '14 days' < now() THEN
    v_eligible := false;
    v_reason := 'RETURN_WINDOW_EXPIRED';
  END IF;

  FOR v_item IN
    SELECT oi.id, oi.product_id, oi.quantity,
      (SELECT p.requires_prescription FROM public.products AS p
       WHERE oi.product_id IN (p.id::text, p."Code", p."Barcode") LIMIT 1) AS requires_prescription
    FROM public.order_items AS oi WHERE oi.order_id = p_order_id
  LOOP
    SELECT coalesce(sum(ri.requested_quantity), 0) INTO v_already
    FROM public.return_items AS ri
    JOIN public.return_requests AS rr ON rr.id = ri.request_id
    WHERE ri.order_item_id = v_item.id
      AND rr.status::text NOT IN ('REJECTED', 'RETURN_REJECTED');
    v_item_eligible := true;
    v_item_reason := NULL;
    IF v_already >= v_item.quantity THEN
      v_item_eligible := false;
      v_item_reason := 'QUANTITY_ALREADY_REQUESTED';
    ELSIF coalesce(v_item.requires_prescription, false) THEN
      v_item_eligible := false;
      v_item_reason := 'PRESCRIPTION_REVIEW_REQUIRED';
    END IF;
    IF v_item_eligible AND v_item.quantity > v_already THEN
      v_returnable_count := v_returnable_count + 1;
    END IF;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'order_item_id', v_item.id, 'product_id', v_item.product_id,
      'purchased_quantity', v_item.quantity, 'already_returned', v_already,
      'available_quantity', greatest(0, v_item.quantity - v_already),
      'eligible', v_item_eligible, 'reason', v_item_reason
    ));
  END LOOP;
  IF v_eligible AND v_returnable_count = 0 THEN
    v_eligible := false;
    v_reason := 'NO_RETURNABLE_ITEMS';
  END IF;
  RETURN json_build_object('eligible', v_eligible, 'reason', v_reason, 'items', v_items);
END;
$function$;

-- Keep the least-privilege ACL (anon denied; authenticated allowed), matching
-- the intent of 20261011010000 §grants.
REVOKE ALL ON FUNCTION public.get_return_eligibility(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_return_eligibility(uuid) TO authenticated;

-- POST-APPLY VERIFICATION (run on the target environment; returns one row):
--   select public.get_return_eligibility('00000000-0000-4000-8000-000000000000'::uuid);
--   -- expected (as service role): {"eligible": false, "reason": "UNAUTHORIZED", ...}
--   -- expected (authenticated, unknown order): {"eligible": false, "reason": "ORDER_NOT_FOUND", ...}
--   -- a 42703 error means the stale body is still active — re-check version history.
