-- =============================================================================
-- 20261021120400_batch_inventory_and_expiry.sql
-- Batch inventory, expiry management and FEFO (session 19, WS3)
--
-- APPLIED AS: batch_inventory_and_expiry
--              fefo_excludes_expired_batches
--
-- A shelf is not a number, it is a set of lots with expiry dates. This adds
-- the lot layer on top of the existing product-level stock:
--   * inventory_batches — product_id TEXT (matching inventory_state and
--     stock_movements; products.id is a uuid so no FK is possible here),
--     lot code, expiry date, quantity, unit cost, branch, supplier.
--   * receive_stock_batch — a receipt INTO a lot: it reuses the existing
--     idempotent adjust_inventory path for the stock movement and can set the
--     unit cost in the same operation.
--   * allocate_batches_fefo — a READ-ONLY preview of which lots a quantity
--     would consume, first-expiry-first-out. Expired lots are EXCLUDED from
--     the plan and reported as quarantined: expired stock must be written off,
--     never sold.
--   * write_off_batch — writes a lot off through adjust_inventory, keeping the
--     stock ledger and the lot ledger in step.
--   * get_expiry_report — what expires inside the horizon and what has already
--     expired, with the value at cost.
-- =============================================================================

create table if not exists public.inventory_batches (
  id uuid primary key default gen_random_uuid(),
  product_id text not null,
  lot_code text,
  expiry_date date,
  quantity integer not null check (quantity >= 0),
  unit_cost numeric(14,4) check (unit_cost is null or unit_cost >= 0),
  branch_id text references public."Branch"(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  source text not null default 'goods_receipt',
  received_on date not null default current_date,
  expires_at timestamptz,
  written_off_at timestamptz,
  written_off_qty integer not null default 0,
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists inventory_batches_product_idx on public.inventory_batches (product_id, expiry_date);
create index if not exists inventory_batches_expiry_idx on public.inventory_batches (expiry_date) where written_off_at is null;

alter table public.inventory_batches enable row level security;
drop policy if exists "inventory_batches: staff read" on public.inventory_batches;
create policy "inventory_batches: staff read" on public.inventory_batches for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin','manager','pharmacist')));
drop policy if exists "inventory_batches: manager write" on public.inventory_batches;
create policy "inventory_batches: manager write" on public.inventory_batches for all to authenticated
  using (public.is_manager()) with check (public.is_manager());
grant select on public.inventory_batches to authenticated, service_role;

-- ─── Receive a lot ───────────────────────────────────────────────────────────

create or replace function public.receive_stock_batch(
  p_product_id text, p_quantity integer, p_expiry_date date default null,
  p_lot_code text default null, p_unit_cost numeric default null,
  p_branch_id text default null, p_supplier_id uuid default null,
  p_reason text default null, p_idempotency_key text default null)
returns jsonb
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_key text := nullif(trim(coalesce(p_idempotency_key,'')), '');
  v_result jsonb;
  v_batch_id uuid;
  v_cost_id uuid;
  v_cost_error text;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'invalid_quantity' using errcode = '22023'; end if;
  if v_key is null or length(v_key) < 16 then raise exception 'idempotency_key_required' using errcode = '22023'; end if;

  v_result := public.adjust_inventory(p_product_id, p_quantity, coalesce(p_reason, 'goods_receipt_batch'), v_key);

  insert into public.inventory_batches (product_id, lot_code, expiry_date, quantity, unit_cost, branch_id, supplier_id, source, note, created_by)
  values (p_product_id, nullif(btrim(coalesce(p_lot_code,'')),''), p_expiry_date, p_quantity, p_unit_cost,
          p_branch_id, p_supplier_id, 'goods_receipt', nullif(btrim(coalesce(p_reason,'')),''), v_actor)
  returning id into v_batch_id;

  if p_unit_cost is not null then
    begin
      v_cost_id := public.set_product_cost(public.try_uuid(p_product_id), p_unit_cost, current_date, 'goods_receipt', p_reason);
    exception when others then
      v_cost_error := sqlerrm;
    end;
  end if;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'inventory.receive_batch', jsonb_build_object(
    'batch_id', v_batch_id, 'product_id', p_product_id, 'quantity', p_quantity,
    'expiry_date', p_expiry_date, 'lot_code', p_lot_code, 'cost_id', v_cost_id, 'cost_error', v_cost_error));

  return v_result || jsonb_build_object('batch_id', v_batch_id, 'cost_id', v_cost_id, 'cost_error', v_cost_error,
    'expiry_date', p_expiry_date, 'lot_code', p_lot_code);
end;
$$;

-- ─── FEFO preview (expired lots never enter the plan) ───────────────────────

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
$$;

-- ─── Write-off ───────────────────────────────────────────────────────────────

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
$$;

-- ─── Expiry report ───────────────────────────────────────────────────────────

create or replace function public.get_expiry_report(
  p_within_days integer default 90, p_branch_id text default null)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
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
$$;

grant execute on function public.receive_stock_batch(text, integer, date, text, numeric, text, uuid, text, text) to authenticated, service_role;
grant execute on function public.allocate_batches_fefo(text, integer, text) to authenticated, service_role;
grant execute on function public.write_off_batch(uuid, integer, text) to authenticated, service_role;
grant execute on function public.get_expiry_report(integer, text) to authenticated, service_role;
revoke execute on function public.receive_stock_batch(text, integer, date, text, numeric, text, uuid, text, text) from public, anon;
revoke execute on function public.allocate_batches_fefo(text, integer, text) from public, anon;
revoke execute on function public.write_off_batch(uuid, integer, text) from public, anon;
revoke execute on function public.get_expiry_report(integer, text) from public, anon;
