-- ============================================================================
-- Fix: Reconcile order transition state machine for pending_payment and fast-forward
--
-- 1. Updates transition_order() to recognize both 'pending_payment' and 'payment_pending'
--    as valid states transitioning to 'payment_approved'.
-- 2. Updates admin_review_payment() to advance orders in 'pending_payment'
--    to 'payment_approved' upon verification.
-- 3. Updates _order_status_path() to include payment_pending/pending_payment and
--    status synonyms so admin status jumps (e.g. to 'preparing') work flawlessly.
-- ============================================================================

-- 1. _order_status_path supporting all valid intermediate states and synonyms
CREATE OR REPLACE FUNCTION public._order_status_path(p_from text, p_to text)
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
AS $function$
DECLARE
  v_normalized_from text := CASE
    WHEN p_from IN ('pending_payment', 'payment_pending') THEN 'payment_pending'
    WHEN p_from = 'processing' THEN 'preparing'
    WHEN p_from = 'confirmed' THEN 'preparing'
    WHEN p_from = 'picked_up' THEN 'out_for_delivery'
    WHEN p_from = 'shipped' THEN 'out_for_delivery'
    ELSE p_from
  END;
  v_normalized_to text := CASE
    WHEN p_to IN ('pending_payment', 'payment_pending') THEN 'payment_pending'
    WHEN p_to = 'processing' THEN 'preparing'
    WHEN p_to = 'confirmed' THEN 'preparing'
    WHEN p_to = 'picked_up' THEN 'out_for_delivery'
    WHEN p_to = 'shipped' THEN 'out_for_delivery'
    ELSE p_to
  END;
  v_chain text[] := ARRAY[
    'pending',
    'verification',
    'payment_pending',
    'payment_approved',
    'preparing',
    'ready',
    'driver_assigned',
    'driver_accepted',
    'out_for_delivery',
    'delivered'
  ];
  v_from_idx int;
  v_to_idx int;
BEGIN
  v_from_idx := array_position(v_chain, v_normalized_from);
  v_to_idx := array_position(v_chain, v_normalized_to);
  IF v_from_idx IS NULL OR v_to_idx IS NULL OR v_to_idx <= v_from_idx THEN
    RETURN NULL;
  END IF;
  RETURN v_chain[v_from_idx + 1 : v_to_idx];
END;
$function$;

-- 2. transition_order supporting pending_payment and payment_pending symmetrically
CREATE OR REPLACE FUNCTION public.transition_order(p_order_id uuid, p_next_status text)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path to 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
  END IF;

  SELECT role::text INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'manager', 'pharmacist', 'driver') THEN
    RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
  END IF;

  IF p_next_status = 'cancelled' THEN
    RAISE EXCEPTION 'use_execute_order_cancellation' USING errcode = '22023',
      HINT = 'Cancellation must go through execute_order_cancellation() (directly, via admin_transition_order, or the cancel-order Edge Function) so assignment/inventory/refund/notification cleanup always runs.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING errcode = 'P0002';
  END IF;

  IF NOT (
    (v_order.status::text = 'pending' AND p_next_status IN ('verification', 'pending_payment', 'payment_pending')) OR
    (v_order.status::text = 'verification' AND p_next_status IN ('pending_payment', 'payment_pending', 'payment_approved')) OR
    (v_order.status::text IN ('pending_payment', 'payment_pending') AND p_next_status = 'payment_approved') OR
    (v_order.status::text = 'payment_approved' AND p_next_status = 'preparing') OR
    (v_order.status::text = 'preparing' AND p_next_status = 'ready') OR
    (v_order.status::text = 'ready' AND p_next_status = 'driver_assigned') OR
    (v_order.status::text = 'driver_assigned' AND p_next_status = 'driver_accepted') OR
    (v_order.status::text = 'driver_accepted' AND p_next_status = 'out_for_delivery') OR
    (v_order.status::text = 'out_for_delivery' AND p_next_status = 'delivered') OR
    (v_order.status::text IN ('delivered', 'cancelled') AND p_next_status = 'archived')
  ) THEN
    RAISE EXCEPTION 'invalid_order_transition' USING errcode = '22023';
  END IF;

  IF v_role = 'driver' THEN
    IF p_next_status NOT IN ('driver_accepted', 'out_for_delivery', 'delivered')
       OR v_order.assigned_driver_id IS DISTINCT FROM auth.uid()
       OR NOT EXISTS (
         SELECT 1
         FROM public.delivery_assignments AS assignment
         WHERE assignment.order_id = p_order_id
           AND assignment.driver_id = auth.uid()
           AND (
             (p_next_status = 'driver_accepted' AND assignment.response_status = 'offered')
             OR (p_next_status IN ('out_for_delivery', 'delivered') AND assignment.response_status = 'accepted')
           )
       ) THEN
      RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
    END IF;
  END IF;

  IF v_role = 'pharmacist' THEN
    IF p_next_status NOT IN ('verification', 'pending_payment', 'payment_pending', 'payment_approved', 'preparing', 'ready') THEN
      RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
    END IF;
  END IF;

  UPDATE public.orders
  SET status = p_next_status::public.order_status,
      last_status_at = now(),
      updated_at = now(),
      payment_status = CASE
        WHEN p_next_status = 'payment_approved' AND payment_status IS DISTINCT FROM 'verified' THEN 'verified'
        ELSE payment_status
      END
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$function$;

-- 3. admin_review_payment advancing pending_payment orders as well
CREATE OR REPLACE FUNCTION public.admin_review_payment(
  p_order_id uuid,
  p_decision text,
  p_failure_reason text DEFAULT NULL::text
)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path to 'public'
AS $function$
DECLARE
  v_order public.orders;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
  END IF;

  IF NOT (
    public.is_manager()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'pharmacist')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
  END IF;

  IF p_decision NOT IN ('verified', 'failed') THEN
    RAISE EXCEPTION 'invalid_decision' USING errcode = '22023';
  END IF;

  UPDATE public.orders
  SET payment_status = p_decision,
      failure_reason = CASE WHEN p_decision = 'failed'
        THEN coalesce(nullif(trim(p_failure_reason), ''), 'تم رفض الإيصال من قِبَل الإدارة')
        ELSE failure_reason
      END,
      updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING errcode = 'P0002';
  END IF;

  IF p_decision = 'verified' AND v_order.status::text IN ('verification', 'pending_payment', 'payment_pending') THEN
    BEGIN
      v_order := public.transition_order(p_order_id, 'payment_approved');
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN v_order;
END;
$function$;
