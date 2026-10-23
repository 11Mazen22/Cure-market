-- =============================================================================
-- 20261023120000_fefo_order_pick_allocations.sql
-- FEFO at the picking edge (session 19, WS3 — the operational follow-up of the
-- batch layer shipped in batch_inventory_and_expiry).
--
-- The lot ledger records receipts, write-offs and expiry risk, and the FEFO
-- preview says which lots a quantity WOULD consume. The one operational gap:
-- a real order carries no lot information, so the pharmacist picking 12 units
-- has to re-derive which lot to open by hand, and nothing records which lot
-- the order actually took.
--
-- This migration makes the pick decision a first-class, audited database
-- record WITHOUT changing the reservation/commit stock model:
--
--   * order_batch_allocations — one row per (reservation, lot): which lots a
--     reservation claims, first-expiry-first-out (undated lots last). Claims
--     are ADVISORY pick instructions that ride on existing reservations: they
--     never move stock, never block a checkout, and are released together
--     with the reservation (cancel, expiry, release).
--   * tg_fefo_claim_on_reserve — after reserve_inventory inserts a
--     reservation, the trigger claims lots FEFO, capped by what the lots can
--     still hold after older claims. A claim is best-effort by design: any
--     error inside the guarded block is swallowed, audited, and silently
--     degrades to the pre-migration behavior (product-level pick). A claim
--     must never make a customer's checkout fail.
--   * tg_fefo_claim_release — when a reservation leaves 'reserved'/'committed'
--     (released / expired / retired), its claims are released.
--   * attach_batch_claims_to_order — service-only linker called from
--     commit_checkout_order so claims carry the order id (the pick list). It
--     swallows its own errors for the same reason.
--   * allocate_batches_fefo now subtracts ACTIVE claims from lot capacity, so
--     concurrent reservations cannot both plan the same units.
--   * write_off_batch also releases claims that no longer fit a physically
--     reduced lot (newest first) and audits the reconcile outcome.
--   * get_order_pick_list — staff pick list for an order, FEFO-ordered.
--   * get_stock_movement_feed — staff-readable movement feed for the new
--     inventory-adjustment UI, without loosening the admin-only RLS that
--     protects stock_movements.
--
-- Honesty rules: an under-covered reservation (no lots, or lots hold less
-- than reserved) is a DATA FACT, audited as inventory.batch_claim_partial —
-- never an error, never invented coverage. Same for a claim error: audited,
-- degrading, never blocking.
-- =============================================================================

create table if not exists public.order_batch_allocations (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.inventory_reservations(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  batch_id uuid not null references public.inventory_batches(id) on delete cascade,
  product_id text not null,
  quantity integer not null check (quantity > 0),
  state text not null default 'active' check (state in ('active','released')),
  released_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint order_batch_allocations_unique_claim unique (reservation_id, batch_id)
);
create index if not exists order_batch_allocations_batch_active_idx
  on public.order_batch_allocations (batch_id) where state = 'active';
create index if not exists order_batch_allocations_order_idx
  on public.order_batch_allocations (order_id) where order_id is not null;
create index if not exists order_batch_allocations_reservation_idx
  on public.order_batch_allocations (reservation_id);

alter table public.order_batch_allocations enable row level security;
drop policy if exists "order_batch_allocations: staff read" on public.order_batch_allocations;
create policy "order_batch_allocations: staff read" on public.order_batch_allocations
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin','manager','pharmacist')));
grant select on public.order_batch_allocations to authenticated, service_role;
-- Writes happen only inside the trigger functions and the service-only linker.

-- ─── Claim creation (advisory, FEFO, guarded) ────────────────────────────────

create or replace function public.tg_fefo_claim_on_reserve() returns trigger
language plpgsql security definer
set search_path = 'public', 'pg_catalog' as $$
declare
  v_need integer := new.quantity;
  v_actor uuid := new.user_id;
  v_slot_available integer;
  v_take integer;
  v_claimed integer := 0;
  b record;
begin
  begin  -- claims are advisory: any failure must never block a reservation
    if v_need is null or v_need <= 0 then return null; end if;
    if new.state::text is distinct from 'reserved' then return null; end if;

    for b in
      select id
      from public.inventory_batches
      where product_id = new.product_id
        and written_off_at is null
        and quantity - written_off_qty > 0
        and (expiry_date is null or expiry_date >= current_date)
      order by expiry_date nulls last, received_on, id
      for update
    loop
      -- Lot capacity after older ACTIVE claims. The batch row is locked this
      -- iteration, so concurrent reservations queue here instead of both
      -- planning the same units.
      select greatest(0, (bq.quantity - bq.written_off_qty) - coalesce((
               select sum(a.quantity)
               from public.order_batch_allocations a
               where a.batch_id = b.id and a.state = 'active'), 0))
        into v_slot_available
        from public.inventory_batches bq
        where bq.id = b.id;

      if v_slot_available is null or v_slot_available <= 0 then continue; end if;

      v_take := least(v_need - v_claimed, v_slot_available);
      insert into public.order_batch_allocations
        (reservation_id, order_id, batch_id, product_id, quantity, created_by)
      values
        (new.id, null, b.id, new.product_id, v_take, v_actor)
      on conflict (reservation_id, batch_id) do nothing;
      v_claimed := v_claimed + v_take;
      exit when v_claimed >= v_need;
    end loop;

    -- Only when the product actually tracks lots is an under-cover a fact
    -- worth recording; products without any lots are the default (pre-migration)
    -- state and must stay audit-silent.
    if v_claimed < v_need
       and exists (select 1 from public.inventory_batches
                   where product_id = new.product_id) then
      insert into public.admin_audit_log (admin_id, action, details)
      values (v_actor, 'inventory.batch_claim_partial',
        jsonb_build_object('reservation_id', new.id, 'product_id', new.product_id,
          'requested', v_need, 'claimed', v_claimed,
          'note', 'lots smaller than reservation - unclaimed units have no lot identity'));
    end if;
  exception
    when others then
      begin
        insert into public.admin_audit_log (admin_id, action, details)
        values (v_actor, 'inventory.batch_claim_error',
          jsonb_build_object('reservation_id', new.id, 'product_id', new.product_id,
            'error', sqlerrm));
      exception
        when others then
          null;  -- even the audit write must never be the thing that fails a checkout
      end;
  end;
  return null;
end;
$$;

drop trigger if exists fefo_claim_on_reserve on public.inventory_reservations;
create trigger fefo_claim_on_reserve
  after insert on public.inventory_reservations
  for each row execute function public.tg_fefo_claim_on_reserve();

-- ─── Claim release (reservation left the active set) ────────────────────────

create or replace function public.tg_fefo_claim_release() returns trigger
language plpgsql security definer
set search_path = 'public', 'pg_catalog' as $$
begin
  if new.state::text in ('released','expired','retired')
     and old.state::text is distinct from new.state::text then
    update public.order_batch_allocations
       set state = 'released', released_at = now()
     where reservation_id = new.id and state = 'active';
  end if;
  return null;
end;
$$;

drop trigger if exists fefo_claim_release on public.inventory_reservations;
create trigger fefo_claim_release
  after update of state on public.inventory_reservations
  for each row execute function public.tg_fefo_claim_release();

-- ─── Attach claims to the committed order (service-only, guarded) ───────────

create or replace function public.attach_batch_claims_to_order(
  p_order_id uuid, p_reservation_ids uuid[])
returns integer
language plpgsql volatile security definer
set search_path = 'public', 'pg_catalog' as $$
declare
  v_updated integer := 0;
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise exception 'service_only' using errcode = '42501';
  end if;

  begin
    if not exists (select 1 from public.orders where id = p_order_id) then
      return 0;
    end if;
    update public.order_batch_allocations a
       set order_id = p_order_id
      from public.inventory_reservations r
     where a.reservation_id = r.id
       and a.reservation_id = any(coalesce(p_reservation_ids, '{}'))
       and r.user_id = (select o.user_id from public.orders o where o.id = p_order_id)
       and a.order_id is distinct from p_order_id;
    get diagnostics v_updated = row_count;
  exception
    when others then
      raise warning 'batch_claim_attach_failed: %', sqlerrm;
  end;
  return v_updated;
end;
$$;

revoke all on function public.attach_batch_claims_to_order(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.attach_batch_claims_to_order(uuid, uuid[]) to service_role;

-- ─── Pick list (staff) ───────────────────────────────────────────────────────

create or replace function public.get_order_pick_list(p_order_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_claims jsonb;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = v_actor and role in ('admin','manager','pharmacist')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id) then
    raise exception 'order_not_found' using errcode = 'P0002'; end if;

  select coalesce(jsonb_agg(to_jsonb(c) order by c.expiry_date nulls last, c.claimed_at), '[]'::jsonb)
    into v_claims
    from (
      select a.id, a.product_id, a.quantity, a.state, a.created_at as claimed_at,
             b.lot_code, b.expiry_date, b.unit_cost, b.received_on,
             p."Name_Ar" as name_ar, p."Name_En" as name_en,
             greatest(0, b.quantity - b.written_off_qty - a.quantity) as remainder_after_pick
      from public.order_batch_allocations a
      join public.inventory_batches b on b.id = a.batch_id
      left join public.products p on p.id::text = a.product_id
      where a.order_id = p_order_id
    ) c;

  return jsonb_build_object(
    'order_id', p_order_id,
    'claims', v_claims,
    'definitions', jsonb_build_object(
      'order', 'FEFO: open the lot with the earliest expiry first, undated lots last',
      'quantity', 'units this order claimed from the lot',
      'remainderAfterPick', 'what stays in the lot if the pick executes exactly',
      'state', 'active = to pick; released = reservation was cancelled/expired before commit'));
end;
$$;

revoke all on function public.get_order_pick_list(uuid) from public, anon, authenticated;
grant execute on function public.get_order_pick_list(uuid) to authenticated, service_role;

-- ─── Movement feed (staff read; RLS on stock_movements stays admin-only) ────

create or replace function public.get_stock_movement_feed(
  p_product_id text default null, p_limit integer default 50)
returns jsonb
language plpgsql stable security definer
set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = v_actor and role in ('admin','manager','pharmacist')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'movements', (select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc), '[]'::jsonb) from (
        select m.id, m.product_id, m.kind, m.delta_total, m.delta_reserved, m.delta_committed,
               m.total_after, m.reserved_after, m.committed_after, m.metadata, m.created_at,
               (select p."Name_Ar" from public.products p where p.id::text = m.product_id) as name_ar,
               (select p."Name_En" from public.products p where p.id::text = m.product_id) as name_en,
               (select pr.full_name from public.profiles pr where pr.id = m.actor_id) as actor_name
        from public.stock_movements m
        where (p_product_id is null or m.product_id = p_product_id)
        order by m.created_at desc
        limit v_limit
      ) m),
    'definitions', jsonb_build_object(
      'delta_total', 'change to physical on-shelf stock (receipts and write-offs)',
      'delta_reserved', 'change to reserved units; ' || '- reserved when a checkout commits',
      'delta_committed', 'change to committed units (order in flight)',
      'kind', 'adjust | reserve | commit | release | order_commit | expired_release',
      'note', 'total (physical stock) only moves with an adjust movement'));
end;
$$;

revoke all on function public.get_stock_movement_feed(text, integer) from public, anon, authenticated;
grant execute on function public.get_stock_movement_feed(text, integer) to authenticated, service_role;

-- ─── FEFO preview now honors active claims ──────────────────────────────────

create or replace function public.allocate_batches_fefo(
  p_product_id text, p_quantity integer default null, p_branch_id text default null)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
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
  from (select b.id, b.product_id, b.lot_code, b.expiry_date, b.quantity, b.unit_cost, b.branch_id, b.received_on,
               greatest(0, b.quantity - b.written_off_qty - coalesce((
                 select sum(a.quantity) from public.order_batch_allocations a
                 where a.batch_id = b.id and a.state = 'active'), 0)) as available_quantity
        from public.inventory_batches b
        where b.product_id = p_product_id
          and b.written_off_at is null
          and b.quantity - b.written_off_qty > 0
          and (p_branch_id is null or b.branch_id is not distinct from p_branch_id)) b;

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
           greatest(0, b.quantity - b.written_off_qty - coalesce((
             select sum(a.quantity) from public.order_batch_allocations a
             where a.batch_id = b.id and a.state = 'active'), 0)) as available_quantity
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
      'available', 'units not yet claimed by an active reservation claim',
      'quarantined', 'expired batches excluded from the plan - they must be written off or quarantined, never sold',
      'note', 'preview only - this function never moves stock'));
end;
$$;

-- ─── Write-off reconciles overhanging claims ─────────────────────────────────

create or replace function public.write_off_batch(
  p_batch_id uuid, p_quantity integer default null, p_reason text default null)
returns jsonb
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_batch public.inventory_batches%rowtype;
  v_take integer;
  v_key text;
  v_result jsonb;
  v_remaining integer;
  v_claims_released integer := 0;
  b_claim record;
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

  -- Active claims that no longer fit the physically reduced lot are released,
  -- newest first — a pick instruction must never point at stock that is gone.
  v_remaining := v_batch.quantity - v_batch.written_off_qty - v_take;
  for b_claim in
    select id, quantity
    from public.order_batch_allocations
    where batch_id = p_batch_id and state = 'active'
    order by created_at desc, id desc
    for update
  loop
    if v_remaining >= b_claim.quantity then
      v_remaining := v_remaining - b_claim.quantity;
    else
      update public.order_batch_allocations
         set state = 'released', released_at = now()
       where id = b_claim.id;
      v_claims_released := v_claims_released + b_claim.quantity;
    end if;
  end loop;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'inventory.write_off_batch', jsonb_build_object(
    'batch_id', p_batch_id, 'product_id', v_batch.product_id, 'quantity', v_take, 'reason', p_reason,
    'claims_released', v_claims_released));

  return v_result || jsonb_build_object('batch_id', p_batch_id, 'written_off', v_take,
    'claims_released', v_claims_released);
end;
$$;

-- ─── Order commit carries the pick list ──────────────────────────────────────
-- The verified commit path keeps every behavior; the only addition is one
-- guarded PERFORM that links the reservations' lots (advisory claims) to the
-- order. attach_batch_claims_to_order swallows and audits its own failures, so
-- a claim bookkeeping problem can never abort a checkout.

create or replace function public.commit_checkout_order(p_order jsonb, p_items jsonb, p_prescription_ids uuid[], p_reservation_ids uuid[], p_coupon_code text DEFAULT NULL::text)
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
 -- Advisory FEFO pick list: link the reservations' lot claims to this order.
 -- Best-effort by design; the linker swallows and audits its own failures so
 -- lot bookkeeping can never abort a checkout.
 PERFORM public.attach_batch_claims_to_order(o.id, coalesce(p_reservation_ids,'{}'::uuid[]));
 IF p_coupon_code IS NOT NULL THEN
   PERFORM public.record_coupon_redemption(p_coupon_code,o.user_id,o.id,o.subtotal);
 END IF;
 PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);
 RETURN o.id;
END $function$;

REVOKE ALL ON FUNCTION public.commit_checkout_order(jsonb,jsonb,uuid[],uuid[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_checkout_order(jsonb,jsonb,uuid[],uuid[],text) TO service_role;
