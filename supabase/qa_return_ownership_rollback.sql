-- Run after loading 20261011010000_guard_return_request_ownership.sql
-- inside ONE caller-owned transaction. The caller must ROLLBACK.
-- Uses only a QA identity and transaction-scoped synthetic rows.

DO $qa$
DECLARE
  v_owner constant uuid := 'f26db07e-4ef6-4d14-bd35-6695a7053796';
  v_other constant uuid := '00000000-0000-4000-8000-000000000002';
  v_order uuid;
  v_pending uuid;
  v_cancelled uuid;
  v_result json;
  v_replay json;
  v_eligibility json;
  v_request uuid;
  v_item_id constant bigint := 9000000000001;
BEGIN
  INSERT INTO public.orders(user_id, customer_name, customer_phone,
    customer_address, status, payment_method, payment_status, total)
  VALUES(v_owner, '[QA] Return ownership', '0000000000', '{"qa":true}'::jsonb,
    'delivered', 'cod', 'pending', 20)
  RETURNING id INTO v_order;
  INSERT INTO public.order_status_history(order_id, previous_status, new_status,
    actor_id, reason, created_at)
  VALUES(v_order, 'out_for_delivery', 'delivered', v_owner,
    '[QA] Delivered transition', now());
  INSERT INTO public.order_items(id, order_id, product_id, quantity, unit_price,
    line_total, product_snapshot)
  OVERRIDING SYSTEM VALUE
  VALUES(v_item_id, v_order, '0001177b-4e88-4f3a-9daa-788de9c47072',
    2, 10, 20, '{"name":"[QA] Return item"}'::jsonb);
  PERFORM set_config('qa.return.order_id', v_order::text, true);

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  v_eligibility := public.get_return_eligibility(v_order);
  IF (v_eligibility->>'eligible')::boolean IS DISTINCT FROM true OR
     (v_eligibility->'items'->0->>'available_quantity')::numeric <> 2 THEN
    RAISE EXCEPTION 'A eligibility failed: %', v_eligibility;
  END IF;
  v_result := public.request_return(v_order, 'QA damaged item', 'PHYSICAL_RETURN',
    'qa-return-ownership-20261011-unique',
    jsonb_build_array(jsonb_build_object('order_item_id',v_item_id,'quantity',1)));
  v_request := (v_result->>'request_id')::uuid;
  IF v_request IS NULL OR
     (SELECT count(*) FROM public.return_requests WHERE id=v_request AND user_id=v_owner) <> 1 OR
     (SELECT count(*) FROM public.return_items WHERE request_id=v_request) <> 1 OR
     (SELECT count(*) FROM public.return_timeline WHERE return_id=v_request) <> 1 THEN
    RAISE EXCEPTION 'A persisted return failed: %', v_result;
  END IF;
  PERFORM set_config('qa.return.request_id', v_request::text, true);
  v_replay := public.request_return(v_order, 'QA damaged item', 'PHYSICAL_RETURN',
    'qa-return-ownership-20261011-unique',
    jsonb_build_array(jsonb_build_object('order_item_id',v_item_id,'quantity',1)));
  IF (v_replay->>'request_id')::uuid IS DISTINCT FROM v_request OR
     (SELECT count(*) FROM public.return_requests WHERE order_id=v_order) <> 1 THEN
    RAISE EXCEPTION 'H replay duplicated return';
  END IF;
  BEGIN
    PERFORM public.request_return(v_order, 'QA exceeds available', 'PHYSICAL_RETURN',
      'qa-return-overquantity-20261011',
      jsonb_build_array(jsonb_build_object('order_item_id',v_item_id,'quantity',2)));
    RAISE EXCEPTION 'H overquantity accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'return_quantity_exceeds_available' THEN RAISE; END IF;
  END;

  INSERT INTO public.orders(user_id, customer_name, customer_phone,
    customer_address, status, payment_method, total)
  VALUES(v_owner, '[QA] Pending return', '0000000000', '{"qa":true}'::jsonb,
    'pending', 'cod', 10) RETURNING id INTO v_pending;
  INSERT INTO public.orders(user_id, customer_name, customer_phone,
    customer_address, status, payment_method, total)
  VALUES(v_owner, '[QA] Cancelled return', '0000000000', '{"qa":true}'::jsonb,
    'cancelled', 'cod', 10) RETURNING id INTO v_cancelled;
  IF (public.get_return_eligibility(v_pending)->>'eligible')::boolean IS DISTINCT FROM false OR
     (public.get_return_eligibility(v_cancelled)->>'eligible')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'I non-delivered eligibility failed';
  END IF;
  BEGIN
    PERFORM public.request_return(v_cancelled, 'QA invalid', 'PHYSICAL_RETURN',
      'qa-return-cancelled-20261011',
      jsonb_build_array(jsonb_build_object('order_item_id',v_item_id,'quantity',1)));
    RAISE EXCEPTION 'I cancelled order accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM NOT LIKE 'order_not_eligible_for_return:%' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_other::text, true);
  v_eligibility := public.get_return_eligibility(v_order);
  IF v_eligibility->>'reason' <> 'ORDER_NOT_FOUND' OR
     json_array_length(v_eligibility->'items') <> 0 THEN
    RAISE EXCEPTION 'C cross-customer eligibility leaked: %', v_eligibility;
  END IF;
  BEGIN
    PERFORM public.request_return(v_order, 'QA foreign', 'PHYSICAL_RETURN',
      'qa-return-foreign-20261011',
      jsonb_build_array(jsonb_build_object('order_item_id',v_item_id,'quantity',1)));
    RAISE EXCEPTION 'D cross-customer RPC accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM <> 'order_not_found_or_not_owned' THEN RAISE; END IF;
  END;
END;
$qa$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f26db07e-4ef6-4d14-bd35-6695a7053796', true);
DO $qa$ BEGIN
  IF (SELECT count(*) FROM public.return_requests WHERE id=current_setting('qa.return.request_id')::uuid) <> 1 OR
     (SELECT count(*) FROM public.return_items WHERE request_id=current_setting('qa.return.request_id')::uuid) <> 1 OR
     (SELECT count(*) FROM public.return_timeline WHERE return_id=current_setting('qa.return.request_id')::uuid) <> 1 THEN
    RAISE EXCEPTION 'B owner cannot read return';
  END IF;
END $qa$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
DO $qa$ BEGIN
  IF EXISTS (SELECT 1 FROM public.return_requests WHERE id=current_setting('qa.return.request_id')::uuid) OR
     EXISTS (SELECT 1 FROM public.return_items WHERE request_id=current_setting('qa.return.request_id')::uuid) OR
     EXISTS (SELECT 1 FROM public.return_timeline WHERE return_id=current_setting('qa.return.request_id')::uuid) THEN
    RAISE EXCEPTION 'C cross-customer direct SELECT leaked';
  END IF;
  BEGIN
    UPDATE public.return_requests SET reason='QA foreign edit'
      WHERE id=current_setting('qa.return.request_id')::uuid;
    RAISE EXCEPTION 'D direct UPDATE accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;
  BEGIN
    INSERT INTO public.return_requests(order_id,user_id,reason,idempotency_key)
    VALUES(current_setting('qa.return.order_id')::uuid,
      '00000000-0000-4000-8000-000000000002','QA bypass','qa-return-direct-bypass');
    RAISE EXCEPTION 'G direct INSERT accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;
  IF has_table_privilege('authenticated','public.return_requests','TRUNCATE') OR
     has_table_privilege('authenticated','public.return_items','TRUNCATE') OR
     has_table_privilege('authenticated','public.return_timeline','TRUNCATE') THEN
    RAISE EXCEPTION 'G direct TRUNCATE grant remains';
  END IF;
END $qa$;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
DO $qa$ BEGIN
  IF has_function_privilege('anon','public.get_return_eligibility(uuid)','EXECUTE') OR
     has_function_privilege('anon','public.request_return(uuid,text,return_resolution,text,jsonb)','EXECUTE') OR
     has_table_privilege('anon','public.return_requests','SELECT') THEN
    RAISE EXCEPTION 'E anonymous grant remains';
  END IF;
  BEGIN
    PERFORM public.get_return_eligibility(current_setting('qa.return.order_id')::uuid);
    RAISE EXCEPTION 'E anonymous RPC accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;
END $qa$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'fa77bf60-6fbf-4952-8879-afd202c25e52', true);
DO $qa$ BEGIN
  IF (SELECT count(*) FROM public.return_requests WHERE id=current_setting('qa.return.request_id')::uuid) <> 1 OR
     (SELECT count(*) FROM public.return_items WHERE request_id=current_setting('qa.return.request_id')::uuid) <> 1 OR
     (SELECT count(*) FROM public.return_timeline WHERE return_id=current_setting('qa.return.request_id')::uuid) <> 1 THEN
    RAISE EXCEPTION 'F staff cannot read return';
  END IF;
  IF has_table_privilege('authenticated','public.return_requests','UPDATE') THEN
    RAISE EXCEPTION 'F staff direct write grant remains';
  END IF;
END $qa$;

SET LOCAL ROLE service_role;
SELECT public.transition_return_status(current_setting('qa.return.request_id')::uuid,
  'UNDER_REVIEW'::public.return_status, 'pharmacist',
  'fa77bf60-6fbf-4952-8879-afd202c25e52'::uuid, 'QA review', '{}'::jsonb);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f26db07e-4ef6-4d14-bd35-6695a7053796', true);
DO $qa$ BEGIN
  IF (SELECT status::text FROM public.return_requests
      WHERE id=current_setting('qa.return.request_id')::uuid) <> 'UNDER_REVIEW' THEN
    RAISE EXCEPTION 'F staff transition not visible to owner';
  END IF;
END $qa$;
