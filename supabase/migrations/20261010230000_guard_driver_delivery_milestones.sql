-- Forward-only delivery lifecycle hardening. No historical rows are rewritten.
-- Old inconsistent rows are audited separately; these guards apply to new
-- state changes. The cancellation RPC already writes response_status =
-- 'cancelled', so admit that existing canonical terminal state first.
ALTER TABLE public.delivery_assignments
  DROP CONSTRAINT delivery_assignments_response_status_check;
ALTER TABLE public.delivery_assignments
  ADD CONSTRAINT delivery_assignments_response_status_check
  CHECK (response_status IN
    ('offered', 'accepted', 'declined', 'superseded', 'completed', 'expired', 'cancelled'));

-- Exactly one live normal delivery assignment per order. Return collection
-- is a separate workflow and is intentionally outside this invariant.
CREATE UNIQUE INDEX delivery_assignments_one_active_delivery_per_order
  ON public.delivery_assignments (order_id)
  WHERE assignment_kind IN ('assigned', 'reassigned')
    AND response_status IN ('offered', 'accepted');

CREATE OR REPLACE FUNCTION public.block_driver_assignment_direct_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  -- Validated RPCs are SECURITY DEFINER and run as their owner. Block direct
  -- PostgREST writes by drivers AND staff so no authenticated caller can
  -- forge timestamps or terminal assignment state outside those RPCs.
  -- The existing return-pickup flow still closes its assignment directly
  -- after process-return succeeds. Do not change that separate workflow here.
  IF current_user = 'authenticated'
     AND NEW.assignment_kind IN ('assigned', 'reassigned') THEN
    RAISE EXCEPTION 'use_driver_assignment_rpc' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF current_user = 'authenticated'
       AND OLD.assignment_kind IN ('assigned', 'reassigned') THEN
      RAISE EXCEPTION 'use_driver_assignment_rpc' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- Staff reassignment is the only normal way to replace an active delivery.
-- The order is locked before assignment rows, matching accept/pickup/complete.
-- A picked-up parcel has no documented custody-transfer workflow, so silently
-- offering it to another driver is unsafe and is rejected for staff review.
CREATE OR REPLACE FUNCTION public.manual_assign_driver(p_order_id uuid, p_driver_id uuid)
RETURNS public.orders
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_old_status text;
  v_active public.delivery_assignments;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'manager')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."DriverProfile" AS driver
    JOIN public.profiles AS profile ON profile.id = driver."userId"
    WHERE driver."userId" = p_driver_id
      AND driver.status IN ('APPROVED', 'ACTIVE')
      AND profile.role = 'driver'
  ) THEN
    RAISE EXCEPTION 'invalid_driver' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  v_old_status := v_order.status::text;
  IF v_old_status NOT IN ('ready', 'driver_assigned', 'driver_accepted') THEN
    RAISE EXCEPTION 'order_not_assignable' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_active FROM public.delivery_assignments
  WHERE order_id = p_order_id AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status IN ('offered', 'accepted')
  FOR UPDATE;
  IF v_active.id IS NOT NULL AND v_active.picked_up_at IS NOT NULL THEN
    RAISE EXCEPTION 'custody_handoff_required' USING ERRCODE = '22023';
  END IF;
  IF v_old_status = 'driver_accepted'
     AND (v_active.id IS NULL OR v_active.response_status <> 'accepted') THEN
    RAISE EXCEPTION 'assignment_state_inconsistent' USING ERRCODE = '22023';
  END IF;
  IF v_active.id IS NOT NULL AND v_active.driver_id = p_driver_id THEN
    IF v_active.response_status = 'offered' THEN
      RETURN v_order; -- replay of the same offer, no second active row
    END IF;
    RAISE EXCEPTION 'driver_already_accepted' USING ERRCODE = '22023';
  END IF;

  UPDATE public.delivery_assignments
  SET response_status = 'superseded', superseded_at = now()
  WHERE order_id = p_order_id AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status IN ('offered', 'accepted');

  INSERT INTO public.delivery_assignments
    (order_id, driver_id, assigned_by, assignment_kind, response_status)
  VALUES (p_order_id, p_driver_id, auth.uid(),
    CASE WHEN v_order.assigned_driver_id IS NULL THEN 'assigned' ELSE 'reassigned' END,
    'offered');

  UPDATE public.orders
  SET assigned_driver_id = p_driver_id,
      dispatch_status = 'assigned',
      status = CASE WHEN v_old_status = 'driver_accepted'
        THEN 'driver_assigned'::public.order_status ELSE status END,
      last_status_at = CASE WHEN v_old_status = 'driver_accepted' THEN now() ELSE last_status_at END,
      updated_at = now()
  WHERE id = p_order_id RETURNING * INTO v_order;

  IF v_old_status = 'ready' THEN
    v_order := public.transition_order(p_order_id, 'driver_assigned');
  END IF;
  RETURN v_order;
END;
$function$;

-- Existing web operations exposed a direct unassign path that left an offer
-- active. Keep staff recovery available, but make it atomic and custody-safe.
CREATE OR REPLACE FUNCTION public.manual_unassign_driver(p_order_id uuid)
RETURNS public.orders
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order public.orders;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'manager')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_order.status::text NOT IN ('ready', 'driver_assigned', 'driver_accepted')
     OR EXISTS (
       SELECT 1 FROM public.delivery_assignments
       WHERE order_id = p_order_id AND assignment_kind IN ('assigned', 'reassigned')
         AND response_status IN ('offered', 'accepted') AND picked_up_at IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'custody_handoff_required' USING ERRCODE = '22023';
  END IF;
  UPDATE public.delivery_assignments
  SET response_status = 'superseded', superseded_at = now()
  WHERE order_id = p_order_id AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status IN ('offered', 'accepted');
  UPDATE public.orders
  SET assigned_driver_id = NULL, dispatch_status = 'idle',
      status = 'ready', last_status_at = now(), updated_at = now()
  WHERE id = p_order_id RETURNING * INTO v_order;
  RETURN v_order;
END;
$function$;
REVOKE ALL ON FUNCTION public.manual_unassign_driver(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manual_unassign_driver(uuid) TO authenticated;

-- The live waterfall currently clears the driver pointer when an offer
-- expires but leaves status = driver_assigned, so it never selects the order
-- again (it selects ready + idle). Restore the ready/idle state atomically.
CREATE OR REPLACE FUNCTION public.reset_order_after_offer_expired()
RETURNS trigger LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF OLD.response_status = 'offered' AND NEW.response_status = 'expired'
     AND NEW.assignment_kind IN ('assigned', 'reassigned') THEN
    UPDATE public.orders
    SET assigned_driver_id = NULL, dispatch_status = 'idle',
        status = 'ready', last_status_at = now(), updated_at = now()
    WHERE id = NEW.order_id AND assigned_driver_id = NEW.driver_id
      AND dispatch_status = 'searching' AND status = 'driver_assigned';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER reset_order_after_offer_expired
AFTER UPDATE OF response_status ON public.delivery_assignments
FOR EACH ROW EXECUTE FUNCTION public.reset_order_after_offer_expired();

CREATE TRIGGER block_driver_assignment_direct_update
BEFORE INSERT OR UPDATE ON public.delivery_assignments
FOR EACH ROW EXECUTE FUNCTION public.block_driver_assignment_direct_update();
-- The live table also grants TRUNCATE/TRIGGER to API roles. Neither is used
-- by the app, and neither should be an escape hatch around the row guards.
REVOKE DELETE, TRUNCATE, TRIGGER ON public.delivery_assignments
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.transition_order(p_order_id uuid, p_next_status text)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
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
         SELECT 1 FROM public.delivery_assignments AS assignment
         WHERE assignment.order_id = p_order_id
           AND assignment.driver_id = auth.uid()
           AND assignment.assignment_kind IN ('assigned', 'reassigned')
           AND assignment.superseded_at IS NULL
           AND (
             (p_next_status = 'driver_accepted'
               AND assignment.response_status = 'accepted'
               AND assignment.responded_at IS NOT NULL)
             OR (p_next_status = 'out_for_delivery'
               AND assignment.response_status = 'accepted'
               AND assignment.picked_up_at IS NOT NULL
               AND (assignment.arrived_at_pharmacy IS NOT NULL OR EXISTS (
                 SELECT 1 FROM public.delivery_pickup_overrides
                 WHERE assignment_id = assignment.id
               )))
             OR (p_next_status = 'delivered'
               AND assignment.response_status = 'completed'
               AND assignment.arrived_at_customer IS NOT NULL
               AND assignment.picked_up_at IS NOT NULL
               AND (assignment.arrived_at_pharmacy IS NOT NULL OR EXISTS (
                 SELECT 1 FROM public.delivery_pickup_overrides
                 WHERE assignment_id = assignment.id
               ))
               AND assignment.delivered_at IS NOT NULL)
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

CREATE OR REPLACE FUNCTION public.driver_accept_assignment(p_assignment_id uuid)
RETURNS delivery_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_row public.delivery_assignments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING errcode = '42501';
  END IF;

  SELECT order_id INTO v_order_id FROM public.delivery_assignments WHERE id = p_assignment_id;
  IF v_order_id IS NULL THEN
    RAISE EXCEPTION 'assignment_not_found_or_already_resolved' USING errcode = '22023';
  END IF;

  PERFORM id FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = v_order_id AND o.assigned_driver_id = auth.uid()
      AND o.status = 'driver_assigned'
      AND (
        o.dispatch_status = 'searching'
        OR (
          o.dispatch_status = 'assigned'
          AND EXISTS (
            SELECT 1 FROM public.delivery_assignments da
            WHERE da.id = p_assignment_id AND da.assignment_kind IN ('assigned', 'reassigned')
              AND da.superseded_at IS NULL
          )
        )
      )
  ) THEN
    RAISE EXCEPTION 'assignment_not_found_or_already_resolved' USING errcode = '22023';
  END IF;

  UPDATE public.delivery_assignments
  SET response_status = 'accepted', responded_at = now()
  WHERE id = p_assignment_id
    AND driver_id = auth.uid()
    AND assignment_kind IN ('assigned', 'reassigned')
    AND superseded_at IS NULL
    AND response_status = 'offered'
    AND (expires_at IS NULL OR expires_at > now())
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_found_or_already_resolved' USING errcode = '22023';
  END IF;

  PERFORM public.transition_order(v_order_id, 'driver_accepted');
  UPDATE public.orders SET dispatch_status = 'assigned' WHERE id = v_order_id;
  RETURN v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.driver_confirm_pickup(p_assignment_id uuid)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_order public.orders;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;

  -- Match manual reassignment's order-first lock order to avoid a deadlock.
  SELECT order_id INTO v_order_id FROM public.delivery_assignments
  WHERE id = p_assignment_id AND driver_id = auth.uid();
  IF v_order_id IS NULL THEN
    RAISE EXCEPTION 'assignment_not_arrived_at_pharmacy' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.orders WHERE id = v_order_id FOR UPDATE;
  PERFORM 1 FROM public.delivery_assignments
  WHERE id = p_assignment_id AND order_id = v_order_id
    AND driver_id = auth.uid() AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status = 'accepted' AND superseded_at IS NULL
    AND arrived_at_pharmacy IS NOT NULL AND picked_up_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_arrived_at_pharmacy' USING ERRCODE = '22023';
  END IF;

  UPDATE public.delivery_assignments
  SET picked_up_at = now()
  WHERE id = p_assignment_id AND driver_id = auth.uid()
    AND response_status = 'accepted' AND superseded_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_found_or_already_resolved' USING ERRCODE = '22023';
  END IF;

  v_order := public.transition_order(v_order_id, 'out_for_delivery');
  RETURN v_order;
END;
$function$;

CREATE OR REPLACE FUNCTION public.driver_complete_delivery(p_assignment_id uuid)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_order public.orders;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;

  SELECT order_id INTO v_order_id FROM public.delivery_assignments
  WHERE id = p_assignment_id AND driver_id = auth.uid();
  IF v_order_id IS NULL THEN
    RAISE EXCEPTION 'assignment_not_arrived_at_customer' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.orders WHERE id = v_order_id FOR UPDATE;
  PERFORM 1 FROM public.delivery_assignments
  WHERE id = p_assignment_id AND order_id = v_order_id
    AND driver_id = auth.uid() AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status = 'accepted' AND superseded_at IS NULL
    AND picked_up_at IS NOT NULL
    AND arrived_at_customer IS NOT NULL AND delivered_at IS NULL
    AND (arrived_at_pharmacy <= picked_up_at OR EXISTS (
      SELECT 1 FROM public.delivery_pickup_overrides
      WHERE assignment_id = p_assignment_id
    ))
    AND picked_up_at <= arrived_at_customer
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_arrived_at_customer' USING ERRCODE = '22023';
  END IF;

  UPDATE public.delivery_assignments
  SET delivered_at = now(), response_status = 'completed'
  WHERE id = p_assignment_id AND driver_id = auth.uid()
    AND response_status = 'accepted' AND superseded_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_found_or_already_resolved' USING ERRCODE = '22023';
  END IF;

  v_order := public.transition_order(v_order_id, 'delivered');
  RETURN v_order;
END;
$function$;

-- The admin order panel has a manual "Out for Delivery" recovery action.
-- Preserve it as an explicit, reasoned pickup attestation, not a raw status
-- change that pretends the driver RPC ran. It does not fabricate GPS arrival.
CREATE TABLE public.delivery_pickup_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL UNIQUE REFERENCES public.delivery_assignments(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  reason text NOT NULL CHECK (length(btrim(reason)) >= 12),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.delivery_pickup_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_pickup_overrides FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_confirm_pickup_override(p_order_id uuid, p_reason text)
RETURNS public.orders
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_assignment public.delivery_assignments;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'manager')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 12 THEN
    RAISE EXCEPTION 'delivery_override_reason_required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'driver_accepted'
     OR v_order.assigned_driver_id IS NULL THEN
    RAISE EXCEPTION 'order_not_driver_accepted' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_assignment FROM public.delivery_assignments
  WHERE order_id = p_order_id AND driver_id = v_order.assigned_driver_id
    AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status = 'accepted' AND superseded_at IS NULL
    AND picked_up_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_accepted' USING ERRCODE = '22023';
  END IF;
  UPDATE public.delivery_assignments SET picked_up_at = now()
  WHERE id = v_assignment.id;
  INSERT INTO public.delivery_pickup_overrides
    (order_id, assignment_id, actor_id, reason)
  VALUES (p_order_id, v_assignment.id, auth.uid(), btrim(p_reason));
  v_order := public.transition_order(p_order_id, 'out_for_delivery');
  RETURN v_order;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_confirm_pickup_override(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_confirm_pickup_override(uuid, text) TO authenticated;

-- Privileged, explicitly audited recovery when customer GPS/driver RPC data
-- is unavailable but operations independently confirms physical delivery.
-- This never fabricates arrival/pickup timestamps; drivers cannot call it.
CREATE TABLE public.delivery_completion_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL UNIQUE REFERENCES public.delivery_assignments(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  reason text NOT NULL CHECK (length(btrim(reason)) >= 12),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.delivery_completion_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_completion_overrides FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_complete_delivery_override(
  p_order_id uuid, p_reason text
)
RETURNS public.orders
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_assignment public.delivery_assignments;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'manager')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 12 THEN
    RAISE EXCEPTION 'delivery_override_reason_required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'out_for_delivery'
     OR v_order.assigned_driver_id IS NULL THEN
    RAISE EXCEPTION 'order_not_out_for_delivery' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_assignment FROM public.delivery_assignments
  WHERE order_id = p_order_id AND driver_id = v_order.assigned_driver_id
    AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status = 'accepted' AND superseded_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_accepted' USING ERRCODE = '22023';
  END IF;

  UPDATE public.delivery_assignments
  SET delivered_at = now(), response_status = 'completed'
  WHERE id = v_assignment.id;
  INSERT INTO public.delivery_completion_overrides
    (order_id, assignment_id, actor_id, reason)
  VALUES (p_order_id, v_assignment.id, auth.uid(), btrim(p_reason));
  v_order := public.transition_order(p_order_id, 'delivered');
  RETURN v_order;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_complete_delivery_override(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_complete_delivery_override(uuid, text) TO authenticated;

-- Deferred checks inspect the final state of an RPC transaction, allowing
-- its assignment stamp and order transition to be atomic in either order.
-- No existing row is rewritten or scanned here; historical anomalies are
-- separately classified and need a reviewed repair before being touched.
CREATE OR REPLACE FUNCTION public.assert_delivery_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_order public.orders;
  v_active public.delivery_assignments;
  v_complete public.delivery_assignments;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    IF TG_OP = 'UPDATE' THEN
      IF OLD.status IS NOT DISTINCT FROM NEW.status
         AND OLD.assigned_driver_id IS NOT DISTINCT FROM NEW.assigned_driver_id
         AND OLD.dispatch_status IS NOT DISTINCT FROM NEW.dispatch_status THEN
        RETURN NULL;
      END IF;
    END IF;
    v_order_id := NEW.id;
  ELSE
    IF TG_OP = 'UPDATE' THEN
      IF OLD.response_status IS NOT DISTINCT FROM NEW.response_status
         AND OLD.driver_id IS NOT DISTINCT FROM NEW.driver_id
         AND OLD.superseded_at IS NOT DISTINCT FROM NEW.superseded_at
         AND OLD.arrived_at_pharmacy IS NOT DISTINCT FROM NEW.arrived_at_pharmacy
         AND OLD.picked_up_at IS NOT DISTINCT FROM NEW.picked_up_at
         AND OLD.arrived_at_customer IS NOT DISTINCT FROM NEW.arrived_at_customer
         AND OLD.delivered_at IS NOT DISTINCT FROM NEW.delivered_at THEN
        RETURN NULL;
      END IF;
    END IF;
    v_order_id := NEW.order_id;
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT * INTO v_active FROM public.delivery_assignments
  WHERE order_id = v_order_id AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status IN ('offered', 'accepted');
  IF v_active.id IS NOT NULL THEN
    IF v_order.assigned_driver_id IS DISTINCT FROM v_active.driver_id
       OR v_active.superseded_at IS NOT NULL
       OR (v_active.response_status = 'offered' AND v_order.status <> 'driver_assigned')
       OR (v_active.response_status = 'accepted'
           AND v_order.status::text NOT IN ('driver_accepted', 'out_for_delivery')) THEN
      RAISE EXCEPTION 'active_assignment_order_mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF (v_order.status = 'driver_assigned'
      AND (v_order.assigned_driver_id IS NULL
        OR v_active.id IS NULL OR v_active.response_status <> 'offered'))
     OR (v_order.status::text IN ('driver_accepted', 'out_for_delivery')
      AND (v_order.assigned_driver_id IS NULL
        OR v_active.id IS NULL OR v_active.response_status <> 'accepted')) THEN
    RAISE EXCEPTION 'order_missing_actionable_assignment' USING ERRCODE = '23514';
  END IF;
  IF v_order.status = 'out_for_delivery' AND (
    v_active.picked_up_at IS NULL OR
    (v_active.arrived_at_pharmacy IS NULL AND NOT EXISTS (
      SELECT 1 FROM public.delivery_pickup_overrides
      WHERE assignment_id = v_active.id
    ))
  ) THEN
    RAISE EXCEPTION 'pickup_milestone_missing' USING ERRCODE = '23514';
  END IF;
  IF v_order.status::text IN ('delivered', 'cancelled', 'archived')
     AND v_active.id IS NOT NULL THEN
    RAISE EXCEPTION 'terminal_order_has_active_assignment' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.delivery_assignments
    WHERE order_id = v_order_id AND assignment_kind IN ('assigned', 'reassigned')
      AND response_status = 'completed'
  ) AND v_order.status::text NOT IN ('delivered', 'archived') THEN
    RAISE EXCEPTION 'completed_assignment_order_mismatch' USING ERRCODE = '23514';
  END IF;

  -- The existing admin fast-forward RPC can otherwise traverse the entire
  -- status graph in one transaction and finish at delivered with no driver
  -- pointer. That would evade a check conditioned on assigned_driver_id.
  -- Historical delivered rows are not scanned or changed by this migration.
  IF v_order.status = 'delivered' AND v_order.assigned_driver_id IS NULL THEN
    RAISE EXCEPTION 'delivered_order_missing_driver' USING ERRCODE = '23514';
  END IF;

  IF v_order.status = 'delivered' AND v_order.assigned_driver_id IS NOT NULL THEN
    SELECT * INTO v_complete FROM public.delivery_assignments
    WHERE order_id = v_order_id AND driver_id = v_order.assigned_driver_id
      AND assignment_kind IN ('assigned', 'reassigned')
      AND response_status = 'completed' AND superseded_at IS NULL;
    IF NOT FOUND OR v_complete.delivered_at IS NULL THEN
      RAISE EXCEPTION 'delivered_order_missing_completed_assignment' USING ERRCODE = '23514';
    END IF;
    IF NOT coalesce((
      v_complete.picked_up_at IS NOT NULL
      AND v_complete.arrived_at_customer IS NOT NULL
      AND (v_complete.arrived_at_pharmacy <= v_complete.picked_up_at
        OR EXISTS (
          SELECT 1 FROM public.delivery_pickup_overrides
          WHERE assignment_id = v_complete.id
        ))
      AND v_complete.picked_up_at <= v_complete.arrived_at_customer
      AND v_complete.arrived_at_customer <= v_complete.delivered_at
    ), false) AND NOT EXISTS (
      SELECT 1 FROM public.delivery_completion_overrides
      WHERE order_id = v_order_id AND assignment_id = v_complete.id
    ) THEN
      RAISE EXCEPTION 'delivery_milestones_missing' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END;
$function$;

CREATE CONSTRAINT TRIGGER assert_delivery_lifecycle_on_orders
AFTER INSERT OR UPDATE ON public.orders
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.assert_delivery_lifecycle();
CREATE CONSTRAINT TRIGGER assert_delivery_lifecycle_on_assignments
AFTER INSERT OR UPDATE ON public.delivery_assignments
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.assert_delivery_lifecycle();

-- Explicit anon grants survive a REVOKE FROM PUBLIC. These RPCs already
-- reject auth.uid() IS NULL, so removing anon EXECUTE changes no valid flow.
REVOKE ALL ON FUNCTION public.manual_assign_driver(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.driver_accept_assignment(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.driver_decline_assignment(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.driver_confirm_pickup(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.driver_complete_delivery(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_delivery_arrival(uuid, text, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.execute_order_cancellation(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manual_assign_driver(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.driver_accept_assignment(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.driver_decline_assignment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.driver_confirm_pickup(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.driver_complete_delivery(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_delivery_arrival(uuid, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_order_cancellation(uuid, text, text, text) TO authenticated;
