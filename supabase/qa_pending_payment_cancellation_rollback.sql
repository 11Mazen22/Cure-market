-- Run only after loading the cancellation migration in the same transaction.
-- ROLLBACK is supplied by the caller; this file never commits.
DO $qa$
DECLARE
  customer constant uuid := 'f26db07e-4ef6-4d14-bd35-6695a7053796';
  pharmacist constant uuid := 'fa77bf60-6fbf-4952-8879-afd202c25e52';
  driver constant uuid := 'dfb15a49-bb07-4b57-ac12-25d1e25cf8ce';
  admin_actor constant uuid := 'c9ca0ba9-f4c8-41a4-98ce-64b0394ccac2';
  product constant text := '0001177b-4e88-4f3a-9daa-788de9c47072';
  oa uuid; ob uuid; oc uuid; od uuid; oe uuid; oh uuid; oi uuid;
  reservation_id uuid; assignment_id uuid; first_cancellation uuid;
  original_reserved integer; original_committed integer;
  action json; result json;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', customer::text, true);
  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] A','0000000000','{"qa":true}',
    'pending_payment','instapay','failed',10) RETURNING id INTO oa;
  action := public.get_order_actions(oa);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'A/L action denied: %',action;
  END IF;
  result := public.execute_order_cancellation(oa,'OTHER','QA A','qa-cancel-a-20261011-unique');
  first_cancellation := (result->>'cancellation_id')::uuid;
  IF first_cancellation IS NULL OR (SELECT status FROM public.orders WHERE id=oa) <> 'cancelled' THEN
    RAISE EXCEPTION 'A cancellation failed';
  END IF;
  result := public.execute_order_cancellation(oa,'OTHER','QA replay','qa-cancel-a-20261011-unique');
  IF (result->>'replay')::boolean IS DISTINCT FROM true OR
     (result->>'cancellation_id')::uuid IS DISTINCT FROM first_cancellation THEN
    RAISE EXCEPTION 'I replay failed';
  END IF;
  BEGIN
    PERFORM public.execute_order_cancellation(oa,'OTHER','QA duplicate','qa-cancel-a-20261011-other');
    RAISE EXCEPTION 'K accepted duplicate';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'order_already_cancelled' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM public.cancellations WHERE order_id=oa) <> 1
     OR (SELECT count(*) FROM public.refunds WHERE order_id=oa) <> 0 THEN
    RAISE EXCEPTION 'K duplicate side effect';
  END IF;
  action := public.get_order_actions(oa);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'L cancelled action allowed';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] J','0000000000','{"qa":true}',
    'pending_payment','instapay','failed',10) RETURNING id INTO ob;
  BEGIN
    PERFORM public.execute_order_cancellation(ob,'OTHER','QA cross-order','qa-cancel-a-20261011-unique');
    RAISE EXCEPTION 'J cross-order replay accepted';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'idempotency_key_conflict' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub', pharmacist::text, true);
  BEGIN
    PERFORM public.execute_order_cancellation(oa,'OTHER','QA cross-actor','qa-cancel-a-20261011-unique');
    RAISE EXCEPTION 'J cross-actor replay accepted';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'idempotency_key_conflict' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.admin_review_payment(oa,'verified',NULL);
    RAISE EXCEPTION 'F payment review accepted cancelled order';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'cancelled_order_payment_review_forbidden' THEN RAISE; END IF;
  END;
  IF (SELECT payment_status FROM public.orders WHERE id=oa) <> 'failed' THEN
    RAISE EXCEPTION 'F payment review mutated cancelled order';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', customer::text, true);
  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,payment_proof_url,total)
  VALUES(customer,'[QA] B','0000000000','{"qa":true}',
    'pending_payment','vodafone','pending_verification','qa://proof',20)
  RETURNING id INTO ob;
  action := public.get_order_actions(ob);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM true OR
     (action->'cancel'->>'refundReviewRequired')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'B/L action mismatch: %',action;
  END IF;
  result := public.execute_order_cancellation(ob,'PAYMENT_PROBLEM','QA B','qa-cancel-b-20261011-unique');
  IF result->>'refund_status' <> 'PENDING' OR
     (SELECT count(*) FROM public.refunds WHERE order_id=ob AND status='pending') <> 1 THEN
    RAISE EXCEPTION 'B refund review missing';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] C','0000000000','{"qa":true}',
    'pending_payment','instapay','verified',30) RETURNING id INTO oc;
  action := public.get_order_actions(oc);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM true OR
     (action->'cancel'->>'refundReviewRequired')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'C/L action mismatch: %',action;
  END IF;
  result := public.execute_order_cancellation(oc,'OTHER','QA C','qa-cancel-c-20261011-unique');
  IF result->>'financial_action' <> 'REFUND' OR
     (SELECT count(*) FROM public.refunds WHERE order_id=oc AND amount=30) <> 1 THEN
    RAISE EXCEPTION 'C verified refund review missing';
  END IF;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] D/G','0000000000','{"qa":true}',
    'pending_payment','cod','pending',40) RETURNING id INTO od;
  SELECT reserved INTO original_reserved FROM public.inventory_state WHERE product_id=product;
  UPDATE public.inventory_state SET reserved=reserved+1 WHERE product_id=product;
  INSERT INTO public.inventory_reservations(product_id,user_id,quantity,state,
    reservation_kind,order_id,idempotency_key)
  VALUES(product,customer,1,'reserved','order',od,'qa-reserve-d-20261011-unique')
  RETURNING id INTO reservation_id;
  PERFORM set_config('request.jwt.claim.sub', pharmacist::text, true);
  action := public.get_order_actions(od);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'D/G/L reserved action denied';
  END IF;
  PERFORM public.execute_order_cancellation(od,'OTHER','QA D','qa-cancel-d-20261011-unique');
  IF (SELECT state FROM public.inventory_reservations WHERE id=reservation_id) <> 'released' OR
     (SELECT reserved FROM public.inventory_state WHERE product_id=product)
       IS DISTINCT FROM original_reserved THEN
    RAISE EXCEPTION 'D/G pharmacist inventory release failed';
  END IF;

  -- Real checkout commonly commits reservations before a later cancellation.
  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Committed reservation','0000000000','{"qa":true}',
    'pending_payment','cod','pending',40) RETURNING id INTO oi;
  SELECT committed INTO original_committed FROM public.inventory_state WHERE product_id=product;
  UPDATE public.inventory_state SET committed=committed+1 WHERE product_id=product;
  INSERT INTO public.inventory_reservations(product_id,user_id,quantity,state,
    reservation_kind,order_id,idempotency_key)
  VALUES(product,customer,1,'committed','order',oi,'qa-reserve-committed-20261011')
  RETURNING id INTO reservation_id;
  PERFORM public.execute_order_cancellation(oi,'OTHER','QA committed stock',
    'qa-cancel-committed-20261011');
  IF (SELECT state FROM public.inventory_reservations WHERE id=reservation_id) <> 'released' OR
     (SELECT committed FROM public.inventory_state WHERE product_id=product)
       IS DISTINCT FROM original_committed THEN
    RAISE EXCEPTION 'D/G committed inventory release failed';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] E','0000000000','{"qa":true}',
    'ready','cod','pending',50) RETURNING id INTO oe;
  PERFORM public.manual_assign_driver(oe,driver);
  SELECT id INTO assignment_id FROM public.delivery_assignments
    WHERE order_id=oe AND response_status='offered';
  PERFORM set_config('request.jwt.claim.sub', driver::text, true);
  PERFORM public.driver_accept_assignment(assignment_id);
  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  action := public.get_order_actions(oe);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'E/L accepted pre-pickup action denied';
  END IF;
  PERFORM public.execute_order_cancellation(oe,'OTHER','QA E','qa-cancel-e-20261011-unique');
  IF (SELECT count(*) FROM public.delivery_assignments WHERE order_id=oe
     AND response_status IN ('offered','accepted')) <> 0 THEN
    RAISE EXCEPTION 'E active assignment remains';
  END IF;

  -- No manager identity persists. This QA admin is manager only inside the
  -- enclosing transaction; its original role is restored by ROLLBACK.
  UPDATE public.profiles SET role='manager' WHERE id=admin_actor;
  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] H','0000000000','{"qa":true}',
    'pending_payment','cod','pending',60) RETURNING id INTO oh;
  UPDATE public.inventory_state SET reserved=reserved+1 WHERE product_id=product;
  INSERT INTO public.inventory_reservations(product_id,user_id,quantity,state,
    reservation_kind,order_id,idempotency_key)
  VALUES(product,customer,1,'reserved','order',oh,'qa-reserve-h-20261011-unique')
  RETURNING id INTO reservation_id;
  PERFORM public.execute_order_cancellation(oh,'OTHER','QA H','qa-cancel-h-20261011-unique');
  IF (SELECT actor_type FROM public.cancellations WHERE order_id=oh) <> 'manager' OR
     (SELECT state FROM public.inventory_reservations WHERE id=reservation_id) <> 'released' OR
     (SELECT reserved FROM public.inventory_state WHERE product_id=product)
       IS DISTINCT FROM original_reserved THEN
    RAISE EXCEPTION 'H manager audit/release failed';
  END IF;

  -- Financially ambiguous states must be denied consistently by action and
  -- mutation, without making a cancellation/refund record.
  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Online pending','0000000000','{"qa":true}',
    'pending_payment','online','pending',70) RETURNING id INTO ob;
  action := public.get_order_actions(ob);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM false OR
     action->'cancel'->>'reason' NOT LIKE '%Online payment is unresolved%' THEN
    RAISE EXCEPTION 'online pending boundary failed: %',action;
  END IF;
  BEGIN
    PERFORM public.execute_order_cancellation(ob,'OTHER','QA online pending',
      'qa-online-pending-20261011');
    RAISE EXCEPTION 'online pending cancellation accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM NOT LIKE 'Order cannot be cancelled:%' THEN RAISE; END IF;
  END;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Partial refund','0000000000','{"qa":true}',
    'pending_payment','instapay','partially_refunded',80) RETURNING id INTO ob;
  action := public.get_order_actions(ob);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM false OR
     action->'cancel'->>'reason' NOT LIKE '%Partial refund%' THEN
    RAISE EXCEPTION 'partial refund boundary failed: %',action;
  END IF;
  BEGIN
    PERFORM public.execute_order_cancellation(ob,'OTHER','QA partial refund',
      'qa-partial-refund-20261011');
    RAISE EXCEPTION 'partial refund cancellation accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM NOT LIKE 'Order cannot be cancelled:%' THEN RAISE; END IF;
  END;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Authorized','0000000000','{"qa":true}',
    'pending_payment','online','authorized',90) RETURNING id INTO ob;
  action := public.get_order_actions(ob);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM false OR
     action->'cancel'->>'reason' NOT LIKE '%authorization%' THEN
    RAISE EXCEPTION 'authorized payment boundary failed: %',action;
  END IF;
  BEGIN
    PERFORM public.execute_order_cancellation(ob,'OTHER','QA authorized payment',
      'qa-authorized-payment-20261011');
    RAISE EXCEPTION 'authorized payment cancellation accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM NOT LIKE 'Order cannot be cancelled:%' THEN RAISE; END IF;
  END;

  INSERT INTO public.orders(user_id,customer_name,customer_phone,customer_address,
    status,payment_method,payment_status,total)
  VALUES(customer,'[QA] Pickup boundary','0000000000','{"qa":true}',
    'ready','cod','pending',100) RETURNING id INTO ob;
  PERFORM public.manual_assign_driver(ob,driver);
  SELECT id INTO assignment_id FROM public.delivery_assignments
    WHERE order_id=ob AND response_status='offered';
  PERFORM set_config('request.jwt.claim.sub', driver::text, true);
  PERFORM public.driver_accept_assignment(assignment_id);
  PERFORM set_config('request.jwt.claim.sub', admin_actor::text, true);
  UPDATE public.delivery_assignments SET picked_up_at=now() WHERE id=assignment_id;
  action := public.get_order_actions(ob);
  IF (action->'cancel'->>'allowed')::boolean IS DISTINCT FROM false OR
     action->'cancel'->>'reason' NOT LIKE '%picked up%' THEN
    RAISE EXCEPTION 'pickup boundary action failed: %',action;
  END IF;
  BEGIN
    PERFORM public.execute_order_cancellation(ob,'OTHER','QA pickup boundary',
      'qa-pickup-boundary-20261011');
    RAISE EXCEPTION 'post-pickup cancellation accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM NOT LIKE 'Order cannot be cancelled:%' THEN RAISE; END IF;
  END;
  SET CONSTRAINTS ALL IMMEDIATE;
END;
$qa$;

-- Customer-facing orders retain the reason code. Internal cancellation notes
-- remain visible to staff but are not selectable by the customer or anon.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f26db07e-4ef6-4d14-bd35-6695a7053796', true);
DO $qa$ BEGIN
  IF EXISTS (SELECT 1 FROM public.cancellations
    WHERE idempotency_key='qa-cancel-a-20261011-unique') THEN
    RAISE EXCEPTION 'customer can read internal cancellation row';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE customer_name='[QA] A'
    AND cancellation_reason='OTHER') THEN
    RAISE EXCEPTION 'customer-visible cancellation reason missing';
  END IF;
  IF has_table_privilege('authenticated','public.cancellations','TRUNCATE') OR
     has_table_privilege('authenticated','public.cancellations','INSERT') OR
     has_table_privilege('authenticated','public.cancellations','UPDATE') THEN
    RAISE EXCEPTION 'direct cancellation table grant remains';
  END IF;
END $qa$;

SELECT set_config('request.jwt.claim.sub', 'fa77bf60-6fbf-4952-8879-afd202c25e52', true);
DO $qa$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.cancellations
    WHERE idempotency_key='qa-cancel-a-20261011-unique' AND note='QA A') THEN
    RAISE EXCEPTION 'staff audit note unavailable';
  END IF;
END $qa$;
