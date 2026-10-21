-- =============================================================================
-- 20261021120200_financial_engine_erp_and_ai_models.sql
-- Cash-shift lifecycle, the dashboard rewiring, and the AI Business Operator
-- read models (session 19, Workstream 3 + 4).
--
-- APPLIED AS: 20261021110606 financial_engine_erp_ops_and_dashboard
--              20261021110622 financial_engine_dashboard_rewire
--              20261021111514 ai_operator_read_models
--
-- ROLLBACK for the dashboard rewiring: the previous `get_orders_dashboard()`
-- body is captured in docs/evidence/session-19/ROLLBACK_get_orders_dashboard.sql
-- (it summed ALL order totals, cancelled included, and leaked the money
--  totals to the pharmacist role).
-- =============================================================================

-- ─── Cashier shift lifecycle ────────────────────────────────────────────────
-- One open shift per branch; entries are appended while it is open; closing
-- it reconciles the counted cash against the expected cash and stores the
-- variance, plus an independent cross-check against the cash-on-delivery
-- orders the system recorded inside the shift window.

create or replace function public.open_cash_shift(
  p_branch_id text default null, p_opening_cash numeric default 0, p_note text default null)
returns uuid
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_role public.app_role;
  v_existing uuid;
  v_id uuid;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select role into v_role from public.profiles where id = v_actor;
  if v_role is null or v_role not in ('admin','manager','pharmacist') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'invalid_opening_cash' using errcode = '22023';
  end if;

  select id into v_existing from public.cash_shifts
   where status = 'open' and branch_id is not distinct from p_branch_id
   order by opened_at desc limit 1;
  if v_existing is not null then return v_existing; end if;

  insert into public.cash_shifts (branch_id, opened_by, opening_cash, note)
  values (p_branch_id, v_actor, round(p_opening_cash,2), p_note) returning id into v_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'cash_shift.open', jsonb_build_object('shift_id', v_id, 'branch_id', p_branch_id, 'opening_cash', round(p_opening_cash,2)));
  return v_id;
end;
$$;

create or replace function public.post_cash_entry(
  p_shift_id uuid, p_kind text, p_amount numeric, p_method text default 'cash',
  p_order_id uuid default null, p_reference text default null, p_note text default null)
returns uuid
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_role public.app_role;
  v_status text;
  v_id uuid;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select role into v_role from public.profiles where id = v_actor;
  if v_role is null or v_role not in ('admin','manager','pharmacist') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if p_amount is null or p_amount = 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;

  select status into v_status from public.cash_shifts where id = p_shift_id;
  if v_status is null then raise exception 'shift_not_found' using errcode = 'P0002'; end if;
  if v_status <> 'open' then raise exception 'shift_closed' using errcode = '22023'; end if;

  insert into public.cash_shift_entries (shift_id, kind, amount, method, order_id, reference, note, created_by)
  values (p_shift_id, p_kind, round(p_amount,2), p_method, p_order_id, p_reference, p_note, v_actor)
  returning id into v_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'cash_shift.entry', jsonb_build_object(
    'shift_id', p_shift_id, 'entry_id', v_id, 'kind', p_kind, 'amount', round(p_amount,2), 'method', p_method));
  return v_id;
end;
$$;

create or replace function public.close_cash_shift(
  p_shift_id uuid, p_counted_cash numeric, p_note text default null)
returns jsonb
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_role public.app_role;
  v_status text;
  v_branch text;
  v_opening numeric;
  v_expected numeric;
  v_variance numeric;
  v_sales numeric; v_refunds numeric; v_in numeric; v_out numeric; v_payout numeric;
  v_system_cod numeric;
  v_opened_at timestamptz;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select role into v_role from public.profiles where id = v_actor;
  if v_role is null or v_role not in ('admin','manager','pharmacist') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if p_counted_cash is null or p_counted_cash < 0 then raise exception 'invalid_counted_cash' using errcode = '22023'; end if;

  select status, branch_id, opening_cash, opened_at into v_status, v_branch, v_opening, v_opened_at
    from public.cash_shifts where id = p_shift_id for update;
  if v_status is null then raise exception 'shift_not_found' using errcode = 'P0002'; end if;
  if v_status <> 'open' then raise exception 'shift_closed' using errcode = '22023'; end if;

  select
    coalesce(sum(amount) filter (where kind='sale'    and method='cash'),0),
    coalesce(sum(amount) filter (where kind='refund'  and method='cash'),0),
    coalesce(sum(amount) filter (where kind='in'      and method='cash'),0),
    coalesce(sum(amount) filter (where kind='out'     and method='cash'),0),
    coalesce(sum(amount) filter (where kind='payout'  and method='cash'),0)
  into v_sales, v_refunds, v_in, v_out, v_payout
  from public.cash_shift_entries where shift_id = p_shift_id;

  v_expected := round(v_opening + v_sales + v_in - v_refunds - v_out - v_payout, 2);
  v_variance := round(p_counted_cash - v_expected, 2);

  select coalesce(sum(total),0) into v_system_cod
  from public.orders
  where payment_method = 'cod'
    and payment_status = 'verified'
    and created_at >= v_opened_at
    and (v_branch is null or branch_id is not distinct from v_branch);

  update public.cash_shifts
     set closed_at = now(), closed_by = v_actor, counted_cash = round(p_counted_cash,2),
         expected_cash = v_expected, variance = v_variance, status = 'closed', note = p_note
   where id = p_shift_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'cash_shift.close', jsonb_build_object(
    'shift_id', p_shift_id, 'expected_cash', v_expected, 'counted_cash', round(p_counted_cash,2),
    'variance', v_variance, 'branch_id', v_branch));

  return jsonb_build_object(
    'shift_id', p_shift_id, 'status', 'closed',
    'opening_cash', v_opening,
    'cash_sales', v_sales, 'cash_refunds', v_refunds, 'cash_in', v_in, 'cash_out', v_out, 'cash_payouts', v_payout,
    'expected_cash', v_expected, 'counted_cash', round(p_counted_cash,2), 'variance', v_variance,
    'system_cod_total_in_window', round(v_system_cod,2),
    'reconciled', v_variance = 0,
    'definitions', jsonb_build_object(
      'expected_cash', 'opening_cash + cash sales + cash in - cash refunds - cash out - cash payouts recorded on the shift',
      'variance', 'counted_cash - expected_cash; zero means the counter balanced',
      'system_cod_total_in_window', 'SUM(orders.total) where payment_method=cod and payment_status=verified since the shift opened (independent cross-check)'));
end;
$$;

create or replace function public.get_cash_shift_report(p_shift_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_shift jsonb;
  v_entries jsonb;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = v_actor and role in ('admin','manager','pharmacist')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select to_jsonb(s) - 'branch_id' into v_shift
  from (select id, branch_id, opened_by, closed_by, opened_at, closed_at, opening_cash, counted_cash,
               expected_cash, variance, status, note from public.cash_shifts where id = p_shift_id) s;

  select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at), '[]'::jsonb) into v_entries
  from (select id, kind, amount, method, order_id, reference, note, created_at
        from public.cash_shift_entries where shift_id = p_shift_id) e;

  return jsonb_build_object('shift', v_shift, 'entries', v_entries);
end;
$$;

grant execute on function public.open_cash_shift(text, numeric, text) to authenticated, service_role;
grant execute on function public.post_cash_entry(uuid, text, numeric, text, uuid, text, text) to authenticated, service_role;
grant execute on function public.close_cash_shift(uuid, numeric, text) to authenticated, service_role;
grant execute on function public.get_cash_shift_report(uuid) to authenticated, service_role;
revoke execute on function public.open_cash_shift(text, numeric, text) from public, anon;
revoke execute on function public.post_cash_entry(uuid, text, numeric, text, uuid, text, text) from public, anon;
revoke execute on function public.close_cash_shift(uuid, numeric, text) from public, anon;
revoke execute on function public.get_cash_shift_report(uuid) from public, anon;

-- ─── The dashboard RPC, rewritten on top of the engine ───────────────────────
-- Same function name and shape, correct semantics: realized revenue instead of
-- "every order ever placed", a branch-scoped window, the engine's gaps, and
-- NO money for the pharmacist role (the old body returned totals to anyone who
-- passed the role gate).

create or replace function public.get_orders_dashboard()
returns json
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_summary jsonb;
  v_manager boolean;
  v_days jsonb;
begin
  if not (public.is_manager() or exists (
      select 1 from public.profiles where id = auth.uid() and role = 'pharmacist')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  v_manager := public.is_manager();

  if not v_manager then
    return json_build_object(
      'total_orders', (select count(*)::int from public.orders
                        where created_at >= now() - interval '30 days' and status <> 'cancelled'),
      'total_sales', null,
      'revenue_visible', false,
      'orders_by_day', (select coalesce(json_agg(json_build_object(
          'day', d.day, 'label', d.day, 'orders', d.orders,
          'delivered_orders', d.delivered_orders, 'sales', null) order by d.day), '[]'::json)
        from (select (o.created_at at time zone 'Africa/Cairo')::date as day,
                     count(*) filter (where o.status <> 'cancelled')::int as orders,
                     count(*) filter (where o.status = 'delivered')::int as delivered_orders
              from public.orders o
              where o.created_at >= now() - interval '30 days'
              group by 1) d),
      'definitions', json_build_object(
        'total_orders', 'non-cancelled orders created in the last 30 days',
        'total_sales', 'not available to the pharmacist role (money visibility is restricted to admin/manager)'));
  end if;

  v_summary := public.get_financial_summary(current_date - 30, current_date, null);

  select coalesce(json_agg(json_build_object(
      'day', s.day, 'label', s.day, 'orders', s.orders,
      'delivered_orders', s.delivered_orders, 'cancelled_orders', s.cancelled_orders,
      'sales', s.realized_revenue, 'booked_value', s.booked_value, 'pipeline_value', s.pipeline_value)
      order by s.day), '[]'::json)
  into v_days
  from jsonb_to_recordset(coalesce(v_summary->'series','[]'::jsonb))
       as s(day text, orders int, delivered_orders int, cancelled_orders int,
            realized_revenue numeric, booked_value numeric, pipeline_value numeric);

  return json_build_object(
    'total_orders', (v_summary->'orders'->>'placed')::int,
    'total_sales', (v_summary->'revenue'->>'realized_revenue')::float,
    'revenue_visible', true,
    'realized_revenue', (v_summary->'revenue'->>'realized_revenue')::float,
    'net_revenue', (v_summary->'revenue'->>'net_revenue')::float,
    'booked_order_value', (v_summary->'revenue'->>'booked_order_value')::float,
    'pipeline_value', (v_summary->'revenue'->>'pipeline_value')::float,
    'cancelled_value', (v_summary->'revenue'->>'cancelled_value')::float,
    'refunds_pending', (v_summary->'revenue'->>'refunds_pending')::float,
    'delivered_orders', (v_summary->'orders'->>'delivered')::int,
    'cancelled_orders', (v_summary->'orders'->>'cancelled')::int,
    'cogs_available', coalesce((v_summary->'profit'->>'cogs_available')::boolean, false),
    'gross_profit', (v_summary->'profit'->>'gross_profit')::float,
    'data_gaps', v_summary->'data_gaps',
    'orders_by_day', v_days,
    'definitions', v_summary->'definitions');
end;
$$;

grant execute on function public.get_orders_dashboard() to authenticated, service_role;
revoke execute on function public.get_orders_dashboard() from public, anon;

-- ─── AI Business Operator read models ────────────────────────────────────────
-- Both are SECURITY DEFINER helpers that re-check the caller's role, and are
-- invoked with the CALLER's client, so the AI can never widen its own
-- visibility: it reads exactly what the signed-in operator may read.

create or replace function public.get_sales_mix(
  p_from date default null, p_to date default null, p_branch text default null, p_limit int default 10)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_from date := coalesce(p_from, current_date - 30);
  v_to   date := coalesce(p_to, current_date);
  v_rows jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;

  with sold as (
    select l.product_id, l.product_id::text as product_text,
           sum(l.quantity) as qty, sum(l.line_total) as billed,
           min(o.created_at::date) as first_sold, max(o.created_at::date) as last_sold
    from public.order_lines_reconstructed() l
    join public.orders o on o.id = l.order_id
    where o.status = 'delivered'
      and o.created_at::date between v_from and v_to
      and (p_branch is null or o.branch_id is not distinct from p_branch)
    group by l.product_id
  ), priced as (
    select s.*, p."Name" as name, p."Name_Ar" as name_ar, p."Name_En" as name_en,
           p."Price" as list_price, pc.unit_cost
    from sold s
    join public.products p on p.id = s.product_id
    left join lateral (
      select pc2.unit_cost from public.product_costs pc2
      where pc2.product_id = s.product_id
        and pc2.effective_from <= v_to
        and (pc2.effective_to is null or pc2.effective_to >= v_from)
      order by pc2.effective_from desc limit 1
    ) pc on true
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'productId', product_text,
           'name', coalesce(name_en, name),
           'nameAr', name_ar,
           'quantity', round(qty,2),
           'billedRevenue', round(billed,2),
           'listPrice', list_price,
           'unitCost', unit_cost,
           'grossProfit', case when unit_cost is null then null else round(billed - qty * unit_cost, 2) end,
           'firstSold', first_sold,
           'lastSold', last_sold
         ) order by billed desc), '[]'::jsonb)
  into v_rows
  from (select * from priced order by billed desc limit greatest(1, least(p_limit, 50))) t;

  return jsonb_build_object(
    'window', jsonb_build_object('from', v_from, 'to', v_to, 'branch', p_branch),
    'products', v_rows,
    'definitions', jsonb_build_object(
      'billedRevenue', 'SUM(reconstructed line total) of DELIVERED orders in the window (reconstructed lines de-duplicate the per-unit duplicate rows found in production)',
      'grossProfit', 'billedRevenue - quantity * unit_cost; null when no cost record exists for the product',
      'unitCost', 'product_costs.unit_cost effective in the window; null when the product has no cost record'));
end;
$$;

create or replace function public.get_stock_investigation(
  p_product_id uuid, p_days int default 30)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_from timestamptz := now() - (greatest(1, least(p_days, 365)) || ' days')::interval;
  v_state jsonb;
  v_product jsonb;
  v_movements jsonb;
  v_sales jsonb;
  v_cost numeric;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','manager','pharmacist')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if p_product_id is null then raise exception 'product_id_required' using errcode = '22023'; end if;

  select to_jsonb(p) - 'embedding' - 'search_doc' - 'search_blob' - 'search_vector' into v_product
  from (select id, "Code", "Barcode", "Name", "Name_Ar", "Name_En", "Price", "Stock", is_active, requires_prescription
        from public.products where id = p_product_id) p;

  if v_product is null then raise exception 'product_not_found' using errcode = 'P0002'; end if;

  select to_jsonb(s) into v_state
  from (select product_id, total, reserved, committed, version, updated_at
        from public.inventory_state where product_id = p_product_id::text) s;

  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc), '[]'::jsonb) into v_movements
  from (select kind, delta_total, delta_reserved, delta_committed, branch_id, created_at, metadata
        from public.stock_movements
        where product_id = p_product_id::text and created_at >= v_from
        order by created_at desc limit 50) m;

  with sold as (
    select l.product_id, sum(l.quantity) as qty, sum(l.line_total) as billed, count(distinct l.order_id) as orders
    from public.order_lines_reconstructed() l
    join public.orders o on o.id = l.order_id
    where l.product_id = p_product_id
      and o.status = 'delivered'
      and o.created_at >= v_from
    group by l.product_id
  )
  select case when count(*) = 0 then null else jsonb_build_object(
           'unitsSold', round(max(qty),2), 'revenue', round(max(billed),2), 'orders', max(orders)::int) end
  into v_sales
  from sold;

  select unit_cost into v_cost
  from public.product_costs
  where product_id = p_product_id
    and effective_from <= current_date
    and (effective_to is null or effective_to >= current_date)
  order by effective_from desc limit 1;

  return jsonb_build_object(
    'product', v_product,
    'stock', v_state,
    'unitCost', v_cost,
    'inventoryValue', case when v_cost is null or v_state is null then null
                           else round((v_state->>'total')::numeric * v_cost, 2) end,
    'sales', v_sales,
    'movements', v_movements,
    'windowDays', greatest(1, least(p_days, 365)),
    'definitions', jsonb_build_object(
      'stock', 'inventory_state (total/reserved/committed) — the authoritative stock, not the denormalized products.Stock column',
      'unitCost', 'effective product cost; null when the product has no cost record',
      'inventoryValue', 'total * unitCost; null without a cost record',
      'movements', 'stock_movements in the window (latest 50)'));
end;
$$;

grant execute on function public.get_sales_mix(date, date, text, int) to authenticated, service_role;
grant execute on function public.get_stock_investigation(uuid, int) to authenticated, service_role;
revoke execute on function public.get_sales_mix(date, date, text, int) from public, anon;
revoke execute on function public.get_stock_investigation(uuid, int) from public, anon;
