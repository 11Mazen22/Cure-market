-- Forward-only return RPC hardening. No historical rows are modified.
-- Both RPCs keep their deployed signatures and response shape for mobile clients.
-- Apply separately only after the pending cancellation migration is resolved.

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

CREATE OR REPLACE FUNCTION public.request_return(
  p_order_id uuid, p_reason text, p_resolution_type public.return_resolution,
  p_idempotency_key text, p_items jsonb
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_request_id uuid;
  v_existing_order_id uuid;
  v_item jsonb;
  v_order_item record;
  v_available numeric;
  v_quantity numeric;
  v_eligibility json;
  v_eligible_item jsonb;
  v_seen_ids bigint[] := '{}'::bigint[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(p_reason), '') IS NULL OR length(p_reason) > 1000
     OR nullif(btrim(p_idempotency_key), '') IS NULL OR length(p_idempotency_key) > 200
     OR p_resolution_type IS DISTINCT FROM 'PHYSICAL_RETURN'::public.return_resolution OR p_items IS NULL
     OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'invalid_return_request' USING ERRCODE = '22023';
  END IF;

  -- Lock the order first to serialize competing requests across all items.
  PERFORM 1 FROM public.orders AS o
  WHERE o.id = p_order_id AND o.user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found_or_not_owned' USING ERRCODE = '42501';
  END IF;

  SELECT rr.id, rr.order_id INTO v_request_id, v_existing_order_id
  FROM public.return_requests AS rr
  WHERE rr.idempotency_key = p_idempotency_key AND rr.user_id = auth.uid();
  IF FOUND THEN
    IF v_existing_order_id <> p_order_id THEN
      RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = '22023';
    END IF;
    RETURN json_build_object('success', true, 'request_id', v_request_id, 'note', 'Idempotency recovery');
  END IF;

  v_eligibility := public.get_return_eligibility(p_order_id);
  IF coalesce((v_eligibility->>'eligible')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'order_not_eligible_for_return: %', v_eligibility->>'reason' USING ERRCODE = '22023';
  END IF;

  -- Validate every selected item before writing anything; the order lock
  -- also prevents another request for this order from racing this check.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' OR
       (v_item->>'order_item_id') !~ '^[0-9]+$' OR
       (v_item->>'quantity') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'invalid_return_item' USING ERRCODE = '22023';
    END IF;
    v_quantity := (v_item->>'quantity')::numeric;
    IF v_quantity <= 0 THEN
      RAISE EXCEPTION 'invalid_return_quantity' USING ERRCODE = '22023';
    END IF;
    IF (v_item->>'order_item_id')::bigint = ANY(v_seen_ids) THEN
      RAISE EXCEPTION 'duplicate_return_item' USING ERRCODE = '22023';
    END IF;
    v_seen_ids := array_append(v_seen_ids, (v_item->>'order_item_id')::bigint);
    SELECT oi.id, oi.quantity INTO v_order_item
    FROM public.order_items AS oi
    WHERE oi.id = (v_item->>'order_item_id')::bigint AND oi.order_id = p_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'return_item_not_in_order' USING ERRCODE = '22023';
    END IF;
    SELECT value INTO v_eligible_item
    FROM jsonb_array_elements((v_eligibility->'items')::jsonb)
    WHERE (value->>'order_item_id')::bigint = v_order_item.id;
    IF v_eligible_item IS NULL OR (v_eligible_item->>'eligible')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION 'return_item_not_eligible' USING ERRCODE = '22023';
    END IF;
    v_available := (v_eligible_item->>'available_quantity')::numeric;
    IF v_quantity > v_available THEN
      RAISE EXCEPTION 'return_quantity_exceeds_available' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  INSERT INTO public.return_requests
    (order_id, user_id, status, resolution_type, idempotency_key, reason)
  VALUES (p_order_id, auth.uid(), 'REQUESTED', p_resolution_type, p_idempotency_key, btrim(p_reason))
  RETURNING id INTO v_request_id;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.return_items (request_id, order_item_id, requested_quantity, reason_code)
    VALUES (v_request_id, (v_item->>'order_item_id')::bigint,
            (v_item->>'quantity')::numeric, 'CUSTOMER_REQUEST');
  END LOOP;
  INSERT INTO public.return_timeline
    (return_id, order_id, actor_type, actor_id, action, new_status, reason)
  VALUES (v_request_id, p_order_id, 'customer', auth.uid(),
          'return_requested', 'REQUESTED', btrim(p_reason));
  RETURN json_build_object('success', true, 'request_id', v_request_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_return_eligibility(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_return(uuid, text, public.return_resolution, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_return_eligibility(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_return(uuid, text, public.return_resolution, text, jsonb) TO authenticated;

-- Existing customer INSERT policies allow bypassing request_return entirely;
-- broad default table grants even include TRUNCATE (which RLS does not guard).
-- The customer and pharmacist apps read these tables, but all writes use
-- request_return or the service-role process-return function. Preserve SELECT
-- with existing RLS while removing direct write and TRUNCATE authority.
REVOKE ALL ON TABLE public.return_requests, public.return_items, public.return_timeline
  FROM anon, authenticated;
GRANT SELECT ON TABLE public.return_requests, public.return_items, public.return_timeline
  TO authenticated;
