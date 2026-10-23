-- ROLLBACK material: live function definitions captured 2026-10-23 BEFORE applying 20261023120000_fefo_order_pick_allocations
-- Recreate these verbatim after removing the pick-allocation objects to revert to the pre-migration behavior.


-- commit_checkout_order ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commit_checkout_order(p_order jsonb, p_items jsonb, p_prescription_ids uuid[], p_reservation_ids uuid[], p_coupon_code text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE o public.orders; columns_sql text; reservation public.inventory_reservations; rx uuid; prior_claims text; prior_sub text;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN
   RAISE EXCEPTION 'service_only' USING ERRCODE='42501'; END IF;
 o:=jsonb_populate_record(NULL::public.orders,p_order);
 IF o.id IS NULL OR o.user_id IS NULL OR length(coalesce(o.idempotency_key,''))<16
   OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 THEN
   RAISE EXCEPTION 'invalid_checkout_commit' USING ERRCODE='22023'; END IF;
 -- Serialize the unique command before writing anything. Defaults on omitted
 -- columns (including QR token) are deliberately preserved.
 PERFORM pg_advisory_xact_lock(hashtextextended(o.user_id::text||':'||o.idempotency_key,0));
 IF EXISTS(SELECT 1 FROM public.orders WHERE user_id=o.user_id AND idempotency_key=o.idempotency_key) THEN
   RETURN (SELECT id FROM public.orders WHERE user_id=o.user_id AND idempotency_key=o.idempotency_key); END IF;
 IF cardinality(coalesce(p_reservation_ids,'{}'::uuid[])) <> jsonb_array_length(p_items)
   OR (SELECT count(DISTINCT id) FROM unnest(p_reservation_ids) AS id) <> jsonb_array_length(p_items)
   OR (SELECT count(DISTINCT i->>'product_id') FROM jsonb_array_elements(p_items) AS i) <> jsonb_array_length(p_items) THEN
   RAISE EXCEPTION 'inventory_reservation_required' USING ERRCODE='22023'; END IF;
 SELECT string_agg(format('%I',key),',' ORDER BY key) INTO columns_sql FROM jsonb_object_keys(p_order) AS key;
 EXECUTE format('INSERT INTO public.orders(%s) SELECT %s FROM jsonb_populate_record(NULL::public.orders,$1)',columns_sql,columns_sql) USING p_order;
 INSERT INTO public.order_items(order_id,product_id,quantity,unit_price,line_total,product_snapshot)
 SELECT o.id,i.product_id,i.quantity,i.unit_price,i.line_total,i.product_snapshot
 FROM jsonb_to_recordset(p_items) AS i(product_id text,quantity numeric,unit_price numeric,line_total numeric,product_snapshot jsonb);
 -- Consistent Rx order across distinct checkout commands prevents opposite
 -- caller lists from taking the same row locks in opposite order.
 FOR rx IN SELECT value FROM unnest(coalesce(p_prescription_ids,'{}'::uuid[])) AS input(value) ORDER BY value LOOP
   PERFORM 1 FROM public.prescriptions r WHERE r.id=rx AND r.user_id=o.user_id AND r.review_status='approved'
     AND EXISTS(SELECT 1 FROM storage.objects s WHERE s.bucket_id='prescriptions' AND s.name=r.image_path) FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'prescription_evidence_required' USING ERRCODE='23503'; END IF;
   INSERT INTO public.order_prescriptions(order_id,prescription_id) VALUES(o.id,rx);
 END LOOP;
 -- Keep the existing reservation RPC/ledger, now inside this transaction.
 prior_claims:=current_setting('request.jwt.claims',true); prior_sub:=current_setting('request.jwt.claim.sub',true);
 PERFORM set_config('request.jwt.claim.sub',o.user_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',o.user_id,'role','authenticated')::text,true);
 IF (SELECT count(*) FROM public.inventory_reservations WHERE id=ANY(p_reservation_ids)) <> jsonb_array_length(p_items) THEN
   RAISE EXCEPTION 'inventory_reservation_required' USING ERRCODE='22023'; END IF;
 FOR reservation IN SELECT * FROM public.inventory_reservations WHERE id=ANY(p_reservation_ids) ORDER BY product_id,id FOR UPDATE LOOP
   IF reservation.user_id IS DISTINCT FROM o.user_id OR reservation.state::text <> 'reserved' OR reservation.expires_at<=now()
     OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_items) item WHERE item->>'product_id'=reservation.product_id
       AND (item->>'quantity')::numeric=reservation.quantity) THEN
     RAISE EXCEPTION 'invalid_checkout_reservation' USING ERRCODE='22023'; END IF;
   PERFORM public.commit_inventory(reservation.id,o.id,'order:'||o.id::text||':commit:'||reservation.id::text);
 END LOOP;
 IF p_coupon_code IS NOT NULL THEN
   PERFORM public.record_coupon_redemption(p_coupon_code,o.user_id,o.id,o.subtotal);
 END IF;
 PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);
 RETURN o.id;
END $function$


-- allocate_batches_fefo ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.allocate_batches_fefo(p_product_id text, p_quantity integer DEFAULT NULL::integer, p_branch_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_batches jsonb;
  v_need integer;
  v_allocated integer := 0;
  v_plan jsonb;
  v_quarantined jsonb;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = v_actor and role in ('admin','manager','pharmacist')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if public.try_uuid(p_product_id) is null then raise exception 'invalid_product_id' using errcode = '22023'; end if;

  select coalesce(jsonb_agg(to_jsonb(b) order by b.expiry_date nulls last, b.received_on, b.id), '[]'::jsonb)
  into v_batches
  from (select id, product_id, lot_code, expiry_date, quantity, unit_cost, branch_id, received_on
        from public.inventory_batches
        where product_id = p_product_id
          and written_off_at is null
          and quantity - written_off_qty > 0
          and (p_branch_id is null or branch_id is not distinct from p_branch_id)) b;

  v_need := coalesce(p_quantity, 0);

  -- Expired batches are NEVER part of a sell plan: they are reported apart so
  -- they can be written off or quarantined instead of reaching a customer.
  select coalesce(jsonb_agg(to_jsonb(q) order by q.expiry_date), '[]'::jsonb) into v_quarantined
  from (select b.id, b.lot_code, b.expiry_date, (b.quantity - b.written_off_qty) as quantity, b.unit_cost
        from public.inventory_batches b
        where b.product_id = p_product_id and b.written_off_at is null
          and b.expiry_date is not null and b.expiry_date < current_date
          and (b.quantity - b.written_off_qty) > 0
          and (p_branch_id is null or b.branch_id is not distinct from p_branch_id)) q;

  with live as (
    select b.id, b.lot_code, b.expiry_date, b.received_on,
           (b.quantity - b.written_off_qty) as available_quantity
    from public.inventory_batches b
    where b.product_id = p_product_id and b.written_off_at is null
      and (b.quantity - b.written_off_qty) > 0
      and (b.expiry_date is null or b.expiry_date >= current_date)
      and (p_branch_id is null or b.branch_id is not distinct from p_branch_id)
  ), planned as (
    select l.*, greatest(0, v_need - coalesce(sum(l.available_quantity) over (
             order by l.expiry_date nulls last, l.received_on rows between unbounded preceding and 1 preceding), 0)) as take
    from live l
  )
  select coalesce(jsonb_agg(jsonb_build_object(
             'batchId', id, 'lotCode', lot_code, 'expiryDate', expiry_date,
             'available', available_quantity, 'take', least(take, available_quantity))
           order by expiry_date nulls last, received_on), '[]'::jsonb),
         coalesce(sum(least(take, available_quantity)), 0)
    into v_plan, v_allocated
  from planned;

  return jsonb_build_object(
    'product_id', p_product_id,
    'requested', v_need,
    'allocated', v_allocated,
    'sufficient', v_need = 0 or v_allocated >= v_need,
    'plan', v_plan,
    'quarantined', v_quarantined,
    'batches', v_batches,
    'definitions', jsonb_build_object(
      'order', 'first-expiry-first-out: batches with the nearest expiry are taken first, undated batches last',
      'allocated', 'total units the plan would consume',
      'plan', 'per-batch take for the requested quantity',
      'quarantined', 'expired batches excluded from the plan - they must be written off or quarantined, never sold',
      'note', 'preview only - this function never moves stock'));
end;
$function$


-- write_off_batch ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.write_off_batch(p_batch_id uuid, p_quantity integer DEFAULT NULL::integer, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_batch public.inventory_batches%rowtype;
  v_take integer;
  v_key text;
  v_result jsonb;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;

  select * into v_batch from public.inventory_batches where id = p_batch_id for update;
  if v_batch.id is null then raise exception 'batch_not_found' using errcode = 'P0002'; end if;

  v_take := coalesce(p_quantity, v_batch.quantity - v_batch.written_off_qty);
  if v_take <= 0 then raise exception 'invalid_quantity' using errcode = '22023'; end if;
  if v_take > v_batch.quantity - v_batch.written_off_qty then
    raise exception 'write_off_exceeds_batch' using errcode = '22023';
  end if;

  v_key := 'writeoff:' || v_batch.id::text || ':' || (v_batch.written_off_qty + v_take)::text;
  v_result := public.adjust_inventory(v_batch.product_id, -v_take,
      coalesce(p_reason, 'batch_write_off'), v_key);

  update public.inventory_batches
     set written_off_qty = written_off_qty + v_take,
         written_off_at = case when written_off_qty + v_take >= quantity then now() else written_off_at end,
         note = coalesce(nullif(btrim(coalesce(p_reason,'')),''), note)
   where id = p_batch_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'inventory.write_off_batch', jsonb_build_object(
    'batch_id', p_batch_id, 'product_id', v_batch.product_id, 'quantity', v_take, 'reason', p_reason));

  return v_result || jsonb_build_object('batch_id', p_batch_id, 'written_off', v_take);
end;
$function$


-- get_expiry_report ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_expiry_report(p_within_days integer DEFAULT 90, p_branch_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_horizon integer := greatest(1, least(coalesce(p_within_days, 90), 730));
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','manager','pharmacist')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'horizonDays', v_horizon,
    'expiringSoon', (select coalesce(jsonb_agg(to_jsonb(e) order by e.expiry_date), '[]'::jsonb) from (
        select b.id, b.product_id, p."Name_Ar" as name_ar, p."Name_En" as name_en, b.lot_code, b.expiry_date,
               (b.quantity - b.written_off_qty) as quantity, b.unit_cost, b.branch_id
        from public.inventory_batches b join public.products p on p.id::text = b.product_id
        where b.written_off_at is null and b.expiry_date is not null
          and b.expiry_date between current_date and current_date + v_horizon
          and (b.quantity - b.written_off_qty) > 0
          and (p_branch_id is null or b.branch_id is not distinct from p_branch_id)
      ) e),
    'expired', (select coalesce(jsonb_agg(to_jsonb(e) order by e.expiry_date), '[]'::jsonb) from (
        select b.id, b.product_id, p."Name_Ar" as name_ar, p."Name_En" as name_en, b.lot_code, b.expiry_date,
               (b.quantity - b.written_off_qty) as quantity, b.unit_cost, b.branch_id
        from public.inventory_batches b join public.products p on p.id::text = b.product_id
        where b.written_off_at is null and b.expiry_date is not null
          and b.expiry_date < current_date
          and (b.quantity - b.written_off_qty) > 0
          and (p_branch_id is null or b.branch_id is not distinct from p_branch_id)
      ) e),
    'definitions', jsonb_build_object(
      'expiringSoon', 'live batches whose expiry date falls inside the horizon',
      'expired', 'live batches whose expiry date has passed and that were not written off',
      'quantity', 'units still on hand in the batch (quantity - written off)'));
end;
$function$

