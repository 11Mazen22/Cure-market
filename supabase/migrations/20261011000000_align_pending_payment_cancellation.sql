-- Forward-only cancellation consistency. Draft only: do not apply without a
-- separate production approval. No historical rows are changed here.
-- Keep all existing RPC names, argument lists, return types and grants.

-- The existing audit constraint omits a role that execute_order_cancellation
-- already recognizes. The unique order/key constraints remain unchanged.
ALTER TABLE public.cancellations
  DROP CONSTRAINT cancellations_actor_type_check;
ALTER TABLE public.cancellations
  ADD CONSTRAINT cancellations_actor_type_check
  CHECK (actor_type = ANY (ARRAY[
    'customer'::text, 'pharmacist'::text, 'driver'::text,
    'admin'::text, 'manager'::text, 'system'::text
  ]));

-- The customer-visible cancellation reason is persisted on orders. The
-- cancellations row also contains an internal staff note and refund/audit
-- details, so customers must not be able to SELECT that row directly. Staff
-- retain their existing read policy; all writes stay behind the RPC.
DROP POLICY IF EXISTS "Customers can view own cancellations" ON public.cancellations;
REVOKE ALL ON TABLE public.cancellations FROM anon, authenticated;
GRANT SELECT ON TABLE public.cancellations TO authenticated;

-- This is the single policy source used by both the action UI and the
-- cancellation mutation. A pending online payment cannot be assumed unpaid;
-- a submitted manual proof is permitted but creates a refund-review record.
CREATE OR REPLACE FUNCTION public.get_order_actions(p_order_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_order public.orders;
  v_user_id uuid := auth.uid();
  v_role text;
  v_method text;
  v_payment text;
  v_can_cancel boolean := false;
  v_cancel_reason text;
  v_refund_review boolean := false;
  v_can_return boolean := false;
  v_return_reason text := 'ORDER_NOT_DELIVERED';
  v_cancel_reasons text[] := '{}';
BEGIN
  IF v_user_id IS NULL THEN
    RETURN json_build_object(
      'cancel', json_build_object('allowed', false, 'reason', 'Unauthorized', 'reasons', '[]'::json),
      'return', json_build_object('allowed', false, 'reason', 'Unauthorized'));
  END IF;

  SELECT role::text INTO v_role FROM public.profiles WHERE id = v_user_id;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN json_build_object(
      'cancel', json_build_object('allowed', false, 'reason', 'Order not found', 'reasons', '[]'::json),
      'return', json_build_object('allowed', false, 'reason', 'Order not found'));
  END IF;

  IF v_role IS NULL OR v_role NOT IN ('customer', 'pharmacist', 'manager', 'admin', 'driver')
     OR (v_role = 'customer' AND v_order.user_id IS DISTINCT FROM v_user_id)
     OR (v_role = 'driver' AND v_order.assigned_driver_id IS DISTINCT FROM v_user_id) THEN
    RETURN json_build_object(
      'cancel', json_build_object('allowed', false, 'reason', 'Unauthorized', 'reasons', '[]'::json),
      'return', json_build_object('allowed', false, 'reason', 'Unauthorized'));
  END IF;

  IF v_role = 'customer' THEN
    v_cancel_reasons := ARRAY['CHANGED_MIND', 'ORDERED_BY_MISTAKE', 'WRONG_ADDRESS',
      'DUPLICATE_ORDER', 'PAYMENT_PROBLEM', 'DELIVERY_DELAY', 'FOUND_ELSEWHERE', 'OTHER'];
  ELSIF v_role IN ('pharmacist', 'manager', 'admin') THEN
    v_cancel_reasons := ARRAY['PRODUCT_UNAVAILABLE', 'STOCK_MISMATCH',
      'PRESCRIPTION_REJECTED', 'PRESCRIPTION_UNCLEAR', 'PHARMACY_CANNOT_FULFILL',
      'PHARMACY_CLOSED', 'OTHER'];
  ELSE
    v_cancel_reasons := ARRAY['CUSTOMER_UNREACHABLE', 'ADDRESS_UNREACHABLE',
      'VEHICLE_ISSUE', 'SAFETY_ISSUE', 'DELIVERY_PROBLEM', 'OTHER'];
  END IF;

  IF v_order.status = 'delivered' THEN
    v_can_return := true;
    v_return_reason := NULL;
  END IF;

  IF v_order.status = 'cancelled' THEN
    v_cancel_reason := 'Order is already cancelled.';
  ELSIF v_order.status::text IN ('picked_up', 'out_for_delivery', 'shipped', 'delivered', 'archived') THEN
    v_cancel_reason := 'Order has been picked up or completed; cancellation is no longer possible.';
  ELSIF v_order.status::text NOT IN (
    'pending', 'confirmed', 'verification', 'pending_payment', 'payment_pending',
    'payment_approved', 'preparing', 'processing', 'ready',
    'driver_assigned', 'driver_accepted') THEN
    v_cancel_reason := 'This order stage cannot be cancelled.';
  ELSIF EXISTS (
    SELECT 1 FROM public.delivery_assignments AS a
    WHERE a.order_id = p_order_id AND a.assignment_kind IN ('assigned', 'reassigned')
      AND a.response_status IN ('offered', 'accepted') AND a.picked_up_at IS NOT NULL
  ) THEN
    v_cancel_reason := 'The driver already picked up the order; a documented handoff is required.';
  ELSIF v_order.status::text IN ('driver_assigned', 'driver_accepted') AND NOT EXISTS (
    SELECT 1 FROM public.delivery_assignments AS a
    WHERE a.order_id = p_order_id AND a.driver_id = v_order.assigned_driver_id
      AND a.assignment_kind IN ('assigned', 'reassigned')
      AND a.response_status = CASE WHEN v_order.status = 'driver_assigned'
        THEN 'offered' ELSE 'accepted' END
      AND a.superseded_at IS NULL
  ) THEN
    v_cancel_reason := 'Assignment state is inconsistent; staff review is required.';
  ELSIF v_order.status::text NOT IN ('driver_assigned', 'driver_accepted') AND EXISTS (
    SELECT 1 FROM public.delivery_assignments AS a
    WHERE a.order_id = p_order_id AND a.assignment_kind IN ('assigned', 'reassigned')
      AND a.response_status IN ('offered', 'accepted')
  ) THEN
    v_cancel_reason := 'Assignment state is inconsistent; staff review is required.';
  ELSE
    v_method := lower(coalesce(v_order.payment_method, ''));
    v_payment := lower(coalesce(v_order.payment_status, ''));
    IF v_payment = 'partially_refunded' THEN
      v_cancel_reason := 'Partial refund requires financial review before cancellation.';
    ELSIF v_payment = 'authorized' THEN
      v_cancel_reason := 'Payment authorization must be voided or resolved before cancellation.';
    ELSIF v_payment IN ('verified', 'captured') THEN
      v_can_cancel := true;
      v_refund_review := true;
    ELSIF v_payment = 'refunded' THEN
      v_can_cancel := true;
    ELSIF v_payment = 'pending_verification' THEN
      IF v_method IN ('instapay', 'vodafone', 'wallet', 'bank_transfer') THEN
        v_can_cancel := true;
        v_refund_review := true;
      ELSE
        v_cancel_reason := 'Payment is in review and must be resolved before cancellation.';
      END IF;
    ELSIF v_payment IN ('pending', 'unpaid', 'failed') THEN
      IF v_method IN ('cod', 'cash', 'cash_on_delivery', 'instapay', 'vodafone', 'wallet', 'bank_transfer')
         OR (v_payment IN ('unpaid', 'failed') AND v_method = 'online') THEN
        v_can_cancel := true;
        v_refund_review := v_method IN ('instapay', 'vodafone', 'wallet', 'bank_transfer')
          AND (nullif(btrim(coalesce(v_order.payment_proof_url, '')), '') IS NOT NULL
            OR nullif(btrim(coalesce(v_order.payment_reference, '')), '') IS NOT NULL);
      ELSIF v_method = 'online' THEN
        v_cancel_reason := 'Online payment is unresolved; confirm or void it before cancellation.';
      ELSE
        v_cancel_reason := 'Unknown payment method requires staff review before cancellation.';
      END IF;
    ELSE
      v_cancel_reason := 'Unknown payment state requires staff review before cancellation.';
    END IF;
  END IF;

  RETURN json_build_object(
    'cancel', json_build_object('allowed', v_can_cancel, 'reason', v_cancel_reason,
      'reasons', array_to_json(v_cancel_reasons), 'refundReviewRequired', v_refund_review),
    'return', json_build_object('allowed', v_can_return, 'reason', v_return_reason));
END;
$function$;

-- A reservation belonging to a customer may be released by the actor of a
-- genuine, already-recorded cancellation of that SAME order. This does not
-- grant staff a general-purpose inventory release right. Direct user/owner
-- and existing admin behavior are preserved.
CREATE OR REPLACE FUNCTION public.release_inventory(
  p_reservation_id uuid, p_reason text, p_idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_res public.inventory_reservations%rowtype;
  v_state public.inventory_state%rowtype;
  v_was_committed boolean;
BEGIN
  IF p_idempotency_key IS NULL OR length(p_idempotency_key) < 16 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'idempotency_key_required';
  END IF;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'forbidden';
  END IF;

  SELECT * INTO v_res FROM public.inventory_reservations
  WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '23503', message = 'reservation_not_found';
  END IF;

  IF v_res.user_id IS DISTINCT FROM v_user_id AND NOT public.is_admin()
     AND NOT (p_reason = 'ORDER_CANCELLED' AND EXISTS (
       SELECT 1 FROM public.cancellations AS c
       JOIN public.profiles AS profile ON profile.id = c.actor_id
       JOIN public.orders AS o ON o.id = c.order_id
       WHERE c.order_id = v_res.order_id AND c.actor_id = v_user_id
         AND c.actor_type = profile.role::text
         AND c.actor_type IN ('pharmacist', 'manager', 'driver')
         AND o.status = 'cancelled'
     )) THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'forbidden';
  END IF;

  IF v_res.state = 'released' THEN
    RETURN jsonb_build_object('reservation_id', v_res.id, 'state', 'released', 'replay', true);
  END IF;
  IF v_res.state NOT IN ('reserved', 'committed') THEN
    RAISE EXCEPTION USING errcode = '22023',
      message = 'state_' || v_res.state || '_not_releasable';
  END IF;
  v_was_committed := (v_res.state = 'committed');
  PERFORM public._inventory_lock(v_res.product_id);
  v_state := public._inventory_ensure_state(v_res.product_id);

  UPDATE public.inventory_reservations
  SET state = 'released', released_at = now(),
      metadata = metadata || jsonb_build_object('release_reason', p_reason)
  WHERE id = v_res.id;
  IF v_was_committed THEN
    UPDATE public.inventory_state
    SET committed = greatest(committed - v_res.quantity, 0)
    WHERE product_id = v_res.product_id;
  ELSE
    UPDATE public.inventory_state
    SET reserved = greatest(reserved - v_res.quantity, 0)
    WHERE product_id = v_res.product_id;
  END IF;

  INSERT INTO public.stock_movements (
    product_id, delta_reserved, delta_committed, total_after, reserved_after,
    committed_after, kind, reservation_id, actor_id, idempotency_key, metadata
  ) VALUES (
    v_res.product_id,
    CASE WHEN v_was_committed THEN 0 ELSE -v_res.quantity END,
    CASE WHEN v_was_committed THEN -v_res.quantity ELSE 0 END,
    v_state.total,
    CASE WHEN v_was_committed THEN v_state.reserved ELSE greatest(v_state.reserved - v_res.quantity, 0) END,
    CASE WHEN v_was_committed THEN greatest(v_state.committed - v_res.quantity, 0) ELSE v_state.committed END,
    'release', v_res.id, v_user_id, p_idempotency_key,
    jsonb_build_object('reason', p_reason, 'released_from', v_res.state)
  );
  RETURN jsonb_build_object('reservation_id', v_res.id, 'state', 'released',
    'product_id', v_res.product_id, 'released', v_res.quantity, 'replay', false);
END;
$function$;

-- Lock before replay lookup, then authorize against the requested order.
-- Reusing a key across actors or orders can no longer return someone else's
-- cancellation. A second key for an already-cancelled order is rejected.
CREATE OR REPLACE FUNCTION public.execute_order_cancellation(
  p_order_id uuid, p_reason_code text, p_note text, p_idempotency_key text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_actor_type text;
  v_order public.orders;
  v_existing public.cancellations;
  v_cancel_id uuid;
  v_res record;
  v_actions json;
  v_refund_status text := 'NOT_REQUIRED';
  v_refund_amount numeric := 0;
  v_financial_action text := 'NONE';
  v_notification_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
  END IF;
  IF length(btrim(coalesce(p_idempotency_key, ''))) < 16 THEN
    RAISE EXCEPTION 'idempotency_key_required' USING errcode = '22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING errcode = 'P0002';
  END IF;
  SELECT role::text INTO v_role FROM public.profiles WHERE id = v_user_id;
  IF v_role = 'customer' THEN
    v_actor_type := 'customer';
    IF v_order.user_id IS DISTINCT FROM v_user_id THEN
      RAISE EXCEPTION 'unauthorized' USING errcode = '42501';
    END IF;
  ELSIF v_role IN ('admin', 'pharmacist', 'manager') THEN
    v_actor_type := v_role;
  ELSIF v_role = 'driver' THEN
    v_actor_type := 'driver';
    IF v_order.assigned_driver_id IS DISTINCT FROM v_user_id THEN
      RAISE EXCEPTION 'unauthorized' USING errcode = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'unauthorized' USING errcode = '42501';
  END IF;

  SELECT * INTO v_existing FROM public.cancellations
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.order_id IS DISTINCT FROM p_order_id
       OR v_existing.actor_id IS DISTINCT FROM v_user_id
       OR v_existing.actor_type IS DISTINCT FROM v_actor_type THEN
      RAISE EXCEPTION 'idempotency_key_conflict' USING errcode = '23505';
    END IF;
    RETURN json_build_object('success', true, 'cancellation_id', v_existing.id,
      'refund_status', v_existing.refund_status,
      'financial_action', v_existing.financial_action, 'replay', true);
  END IF;
  IF EXISTS (SELECT 1 FROM public.cancellations WHERE order_id = p_order_id)
     OR v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'order_already_cancelled' USING errcode = '22023';
  END IF;

  v_actions := public.get_order_actions(p_order_id);
  IF NOT coalesce((v_actions->'cancel'->>'allowed')::boolean, false) THEN
    RAISE EXCEPTION 'Order cannot be cancelled: %',
      v_actions->'cancel'->>'reason' USING errcode = '22023';
  END IF;

  IF coalesce((v_actions->'cancel'->>'refundReviewRequired')::boolean, false) THEN
    v_refund_status := 'PENDING';
    v_refund_amount := greatest(v_order.total, 0);
    v_financial_action := 'REFUND';
  END IF;

  -- All cleanup stays in the same transaction as the cancellation audit.
  UPDATE public.delivery_assignments
  SET response_status = 'cancelled', superseded_at = now(),
      decline_reason = 'Order Cancelled'
  WHERE order_id = p_order_id AND response_status IN ('offered', 'accepted');

  INSERT INTO public.cancellations (
    order_id, actor_type, actor_id, reason_code, note, previous_status,
    refund_status, refund_amount, idempotency_key, financial_action
  ) VALUES (
    p_order_id, v_actor_type, v_user_id, p_reason_code, p_note, v_order.status,
    v_refund_status, v_refund_amount, p_idempotency_key, v_financial_action
  ) RETURNING id INTO v_cancel_id;

  UPDATE public.orders SET status = 'cancelled',
    cancellation_reason = p_reason_code, cancelled_by = v_user_id,
    cancelled_at = now(), last_status_at = now(), updated_at = now()
  WHERE id = p_order_id;

  FOR v_res IN SELECT id FROM public.inventory_reservations
    WHERE order_id = p_order_id AND state IN ('reserved', 'committed')
  LOOP
    PERFORM public.release_inventory(v_res.id, 'ORDER_CANCELLED',
      p_idempotency_key || '-inv-' || v_res.id::text);
  END LOOP;

  IF v_financial_action = 'REFUND' THEN
    INSERT INTO public.refunds (
      order_id, amount, status, reason, created_by, idempotency_key, gateway_reference
    ) VALUES (
      p_order_id, v_refund_amount, 'pending', p_reason_code, v_user_id,
      p_idempotency_key || '-refund', v_order.payment_reference
    );
  END IF;

  IF v_order.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id, type, category, title, body, data, action_url, is_read, event_key
    ) VALUES (
      v_order.user_id, 'order', 'order_updates',
      'تم إلغاء طلبك', 'تم إلغاء طلبك بنجاح. ستتم مراجعة أي مبلغ مدفوع لاسترداده إن وجد.',
      jsonb_build_object('kind', 'order_cancelled', 'orderId', p_order_id, 'reason', p_reason_code),
      '/order/' || p_order_id::text, false,
      'order:' || p_order_id::text || ':cancelled'
    ) RETURNING id INTO v_notification_id;

    INSERT INTO public.notification_outbox (
      notification_id, recipient_id, event_type, category, title, body,
      payload, idempotency_key
    ) VALUES (
      v_notification_id, v_order.user_id, 'order', 'order_updates',
      'تم إلغاء طلبك', 'تم إلغاء طلبك بنجاح. ستتم مراجعة أي مبلغ مدفوع لاسترداده إن وجد.',
      jsonb_build_object('data', jsonb_build_object('kind', 'order_cancelled',
        'orderId', p_order_id, 'reason', p_reason_code),
        'action_url', '/order/' || p_order_id::text,
        'notification_id', v_notification_id),
      p_idempotency_key || '-notify'
    );
  END IF;

  RETURN json_build_object('success', true, 'cancellation_id', v_cancel_id,
    'refund_status', v_refund_status, 'financial_action', v_financial_action,
    'replay', false);
END;
$function$;

-- Payment review is serialized with cancellation and cannot resurrect or
-- alter the financial state of a cancelled order. The public RPC signature
-- and ordinary verified/failed behavior are unchanged.
CREATE OR REPLACE FUNCTION public.admin_review_payment(
  p_order_id uuid, p_decision text, p_failure_reason text DEFAULT NULL::text)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_manager() OR EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'pharmacist')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
  END IF;
  IF p_decision NOT IN ('verified', 'failed') THEN
    RAISE EXCEPTION 'invalid_decision' USING errcode = '22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING errcode = 'P0002';
  END IF;
  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'cancelled_order_payment_review_forbidden' USING errcode = '22023';
  END IF;

  UPDATE public.orders SET payment_status = p_decision,
    failure_reason = CASE WHEN p_decision = 'failed'
      THEN coalesce(nullif(trim(p_failure_reason), ''), 'تم رفض الإيصال من قِبَل الإدارة')
      ELSE failure_reason END,
    updated_at = now()
  WHERE id = p_order_id RETURNING * INTO v_order;

  IF p_decision = 'verified' AND v_order.status::text IN
     ('verification', 'pending_payment', 'payment_pending') THEN
    v_order := public.transition_order(p_order_id, 'payment_approved');
  END IF;
  RETURN v_order;
END;
$function$;

NOTIFY pgrst, 'reload schema';
