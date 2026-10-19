-- Execute inside BEGIN ... ROLLBACK only, against QA-labelled synthetic orders.
-- Exercises the live RPCs used by the deployed Admin bundle.
DO $qa$
DECLARE
  customer constant uuid := 'f26db07e-4ef6-4d14-bd35-6695a7053796';
  admin_actor constant uuid := 'c9ca0ba9-f4c8-41a4-98ce-64b0394ccac2';
  first_driver constant uuid := 'dfb15a49-bb07-4b57-ac12-25d1e25cf8ce';
  replacement_driver constant uuid := 'fa77bf60-6fbf-4952-8879-afd202c25e52';
  order_one uuid; order_two uuid; order_three uuid; order_four uuid; order_five uuid;
  assignment_id uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  -- A second approved QA driver exists only in this transaction. No profile
  -- or DriverProfile change survives the caller's ROLLBACK.
  UPDATE public.profiles SET role='driver' WHERE id=replacement_driver;
  IF NOT EXISTS (SELECT 1 FROM public."DriverProfile"
    WHERE "userId"=replacement_driver AND status='APPROVED') THEN
    RAISE EXCEPTION 'second transient QA driver not approved';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Admin lifecycle 1','0000000000','{"qa":true}',
    'payment_approved','cod','verified',10) RETURNING id INTO order_one;
  PERFORM public.transition_order(order_one,'preparing');
  PERFORM public.transition_order(order_one,'ready');
  IF (SELECT status FROM public.orders WHERE id=order_one) <> 'ready' THEN
    RAISE EXCEPTION 'adjacent preparation transitions failed';
  END IF;
  PERFORM public.manual_assign_driver(order_one,first_driver);
  PERFORM public.manual_assign_driver(order_one,replacement_driver);
  IF (SELECT count(*) FROM public.delivery_assignments WHERE order_id=order_one
    AND response_status IN ('offered','accepted')) <> 1 OR
     (SELECT assigned_driver_id FROM public.orders WHERE id=order_one)
       IS DISTINCT FROM replacement_driver THEN
    RAISE EXCEPTION 'atomic pre-acceptance reassignment failed';
  END IF;
  SELECT id INTO assignment_id FROM public.delivery_assignments
    WHERE order_id=order_one AND driver_id=replacement_driver AND response_status='offered';
  PERFORM set_config('request.jwt.claim.sub', replacement_driver::text, true);
  PERFORM public.driver_accept_assignment(assignment_id);
  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  IF (SELECT status FROM public.orders WHERE id=order_one) <> 'driver_accepted' THEN
    RAISE EXCEPTION 'replacement driver could not accept';
  END IF;
  BEGIN
    PERFORM public.admin_confirm_pickup_override(order_one,'short');
    RAISE EXCEPTION 'pickup override accepted missing reason';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'delivery_override_reason_required' THEN RAISE; END IF;
  END;
  PERFORM public.admin_confirm_pickup_override(order_one,
    'QA attested physical pickup at pharmacy');
  IF (SELECT status FROM public.orders WHERE id=order_one) <> 'out_for_delivery' OR
     (SELECT count(*) FROM public.delivery_pickup_overrides WHERE order_id=order_one) <> 1 THEN
    RAISE EXCEPTION 'audited pickup override failed';
  END IF;
  BEGIN
    PERFORM public.manual_unassign_driver(order_one);
    RAISE EXCEPTION 'post-pickup unassignment accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'custody_handoff_required' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.manual_assign_driver(order_one,first_driver);
    RAISE EXCEPTION 'post-pickup reassignment accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'order_not_assignable' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.admin_complete_delivery_override(order_one,'short');
    RAISE EXCEPTION 'delivery override accepted missing reason';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'delivery_override_reason_required' THEN RAISE; END IF;
  END;
  PERFORM public.admin_complete_delivery_override(order_one,
    'QA attested customer delivery with signed receipt');
  IF (SELECT status FROM public.orders WHERE id=order_one) <> 'delivered' OR
     (SELECT count(*) FROM public.delivery_completion_overrides WHERE order_id=order_one) <> 1 THEN
    RAISE EXCEPTION 'audited delivery override failed';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Admin lifecycle 2','0000000000','{"qa":true}',
    'ready','cod','pending',10) RETURNING id INTO order_two;
  PERFORM public.manual_assign_driver(order_two,first_driver);
  PERFORM public.manual_unassign_driver(order_two);
  IF (SELECT status FROM public.orders WHERE id=order_two) <> 'ready' OR
     (SELECT count(*) FROM public.delivery_assignments WHERE order_id=order_two
       AND response_status IN ('offered','accepted')) <> 0 THEN
    RAISE EXCEPTION 'pre-acceptance unassignment failed';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Admin lifecycle 3','0000000000','{"qa":true}',
    'ready','cod','pending',10) RETURNING id INTO order_three;
  PERFORM public.manual_assign_driver(order_three,first_driver);
  SELECT id INTO assignment_id FROM public.delivery_assignments
    WHERE order_id=order_three AND response_status='offered';
  PERFORM set_config('request.jwt.claim.sub', first_driver::text, true);
  PERFORM public.driver_accept_assignment(assignment_id);
  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  PERFORM public.manual_unassign_driver(order_three);
  IF (SELECT status FROM public.orders WHERE id=order_three) <> 'ready' OR
     (SELECT count(*) FROM public.delivery_assignments WHERE order_id=order_three
       AND response_status IN ('offered','accepted')) <> 0 THEN
    RAISE EXCEPTION 'post-acceptance unassignment failed';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Admin lifecycle 4','0000000000','{"qa":true}',
    'ready','cod','pending',10) RETURNING id INTO order_four;
  PERFORM public.manual_assign_driver(order_four,first_driver);
  SELECT id INTO assignment_id FROM public.delivery_assignments
    WHERE order_id=order_four AND response_status='offered';
  PERFORM set_config('request.jwt.claim.sub', first_driver::text, true);
  PERFORM public.driver_accept_assignment(assignment_id);
  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  PERFORM public.manual_assign_driver(order_four,replacement_driver);
  IF (SELECT count(*) FROM public.delivery_assignments WHERE order_id=order_four
    AND response_status IN ('offered','accepted')) <> 1 OR
     (SELECT status FROM public.orders WHERE id=order_four) <> 'driver_assigned' THEN
    RAISE EXCEPTION 'atomic post-acceptance reassignment failed';
  END IF;
  SELECT id INTO assignment_id FROM public.delivery_assignments
    WHERE order_id=order_four AND driver_id=replacement_driver AND response_status='offered';
  PERFORM set_config('request.jwt.claim.sub', replacement_driver::text, true);
  PERFORM public.driver_accept_assignment(assignment_id);
  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  IF (SELECT status FROM public.orders WHERE id=order_four) <> 'driver_accepted' THEN
    RAISE EXCEPTION 'replacement after acceptance could not accept';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Admin lifecycle 5','0000000000','{"qa":true}',
    'ready','cod','pending',10) RETURNING id INTO order_five;
  BEGIN
    UPDATE public.orders SET status='driver_assigned',assigned_driver_id=first_driver
    WHERE id=order_five;
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'old direct lifecycle write accepted';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'order_missing_actionable_assignment'
       AND SQLERRM NOT LIKE '%orders_dispatch_status_driver_invariant%' THEN
      RAISE;
    END IF;
  END;
  SET CONSTRAINTS ALL IMMEDIATE;
END;
$qa$;
