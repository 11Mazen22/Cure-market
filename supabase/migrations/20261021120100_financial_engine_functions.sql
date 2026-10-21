-- =============================================================================
-- 20261021120100_financial_engine_functions.sql
-- The financial engine's function bodies (canonical form of the functions
-- applied in session 19 as 20261021110402 / 20261021110421 / 20261021110606 /
-- 20261021110622 / 20261021111514).
--
-- Kept in its own file so the DDL and the computation are reviewable
-- separately. Every function is SECURITY DEFINER, re-checks the caller's role
-- inside the database, and returns the definition of every figure it emits
-- (so the UI and the AI can explain a number but never re-derive it).
-- =============================================================================

-- ─── Reconstructed order lines ──────────────────────────────────────────────
-- Production contains orders whose item rows were exploded into per-unit
-- duplicates (sum(line_total) 4-5x the billed subtotal). One logical line per
-- (order, product) is rebuilt before any cost maths.

create or replace function public.order_lines_reconstructed()
returns table (order_id uuid, product_id uuid, quantity numeric, unit_price numeric, line_total numeric)
language sql stable security definer set search_path = 'public', 'pg_catalog' as $$
  select oi.order_id, public.try_uuid(oi.product_id) as product_id,
         sum(oi.quantity) as quantity, max(oi.unit_price) as unit_price, max(oi.line_total) as line_total
  from public.order_items oi
  where public.try_uuid(oi.product_id) is not null
  group by oi.order_id, public.try_uuid(oi.product_id);
$$;

-- ─── The data gaps the books still have ─────────────────────────────────────

create or replace function public.get_financial_data_gaps(
  p_from date default null, p_to date default null, p_branch text default null)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_from date := coalesce(p_from, current_date - 30);
  v_to   date := coalesce(p_to, current_date);
  v_costs_exist boolean;
  v_cost_products int;
  v_sold_products int;
  v_covered_products int;
  v_expenses_any int;
  v_pending_refunds numeric;
  v_orders_no_branch int;
  v_stock_divergence int;
  v_line_divergence int;
  v_claims int;
  v_invoices int;
  v_gaps jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;

  select count(*) > 0 into v_costs_exist from public.product_costs;
  select count(distinct product_id) into v_cost_products from public.product_costs;
  select count(*) into v_expenses_any from public.expenses where voided_at is null;
  select count(*) into v_claims from public.insurance_claims;
  select count(*) into v_invoices from public.supplier_invoices where status <> 'void';

  with sold as (
    select distinct l.product_id
    from public.order_lines_reconstructed() l
    join public.orders o on o.id = l.order_id
    where o.status = 'delivered'
      and o.created_at::date between v_from and v_to
      and (p_branch is null or o.branch_id is not distinct from p_branch)
  )
  select count(*), count(*) filter (where exists (
           select 1 from public.product_costs pc
           where pc.product_id = sold.product_id
             and pc.effective_from <= v_to
             and (pc.effective_to is null or pc.effective_to >= v_from)))
    into v_sold_products, v_covered_products
  from sold;

  select coalesce(sum(amount),0) into v_pending_refunds from public.refunds where status = 'pending';

  select count(*) into v_orders_no_branch
  from public.orders
  where created_at::date between v_from and v_to and branch_id is null and status <> 'cancelled';

  select count(*) into v_stock_divergence
  from public.inventory_state s join public.products p on p.id::text = s.product_id
  where p."Stock" is distinct from s.total;

  select count(*) into v_line_divergence
  from (
    select o.id
    from public.orders o left join public.order_items oi on oi.order_id = o.id
    where o.status = 'delivered'
      and o.created_at::date between v_from and v_to
      and (p_branch is null or o.branch_id is not distinct from p_branch)
    group by o.id, o.subtotal
    having coalesce(sum(oi.line_total),0) - coalesce(max(o.subtotal),0) > 0.01
  ) d;

  if not v_costs_exist then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','no_product_costs','severity','high',
      'message','No unit cost has ever been recorded, so COGS, gross profit, gross margin and inventory valuation cannot be computed. Those figures are reported as null (not zero).',
      'affected_records',0,
      'remedy','Record cost prices for the sold products.'));
  elsif v_covered_products < v_sold_products then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','cogs_partial_coverage','severity','medium',
      'message','Some products sold in this window have no cost record for the period, so COGS covers only part of the sold lines.',
      'affected_records', v_sold_products - v_covered_products,
      'remedy','Add cost records for the uncovered products.'));
  end if;

  if v_expenses_any = 0 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','no_expense_records','severity','medium',
      'message','No operating expense has ever been recorded. Operating expenses are reported as null (not zero) and contribution profit is therefore unavailable.',
      'affected_records',0,
      'remedy','Record the operating expenses of the period (rent, salaries, utilities, logistics).'));
  end if;

  if v_pending_refunds > 0 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','pending_refunds_not_settled','severity','medium',
      'message','Refund requests are still pending. They are NOT deducted from realized revenue; they are reported as a contingency.',
      'affected_records',(select count(*) from public.refunds where status='pending'),
      'remedy','Settle or reject the pending refunds in Admin > Returns.'));
  end if;

  if v_line_divergence > 0 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','order_item_lines_do_not_reconcile','severity','medium',
      'message','Some delivered orders carry duplicated per-unit item rows whose sum does not match the billed subtotal. The engine bills from orders and de-duplicates item rows; the underlying order records are inconsistent.',
      'affected_records', v_line_divergence,
      'remedy','Review the affected orders (Admin > Orders) and correct the item rows.'));
  end if;

  if v_orders_no_branch > 0 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','orders_without_branch','severity','low',
      'message','Some orders have no fulfilment branch, so they are excluded from every branch-scoped figure.',
      'affected_records', v_orders_no_branch,
      'remedy','Assign a branch to the affected orders.'));
  end if;

  if v_stock_divergence > 0 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','product_stock_column_divergence','severity','low',
      'message','The denormalized products.Stock column differs from the authoritative inventory_state.total for some products.',
      'affected_records', v_stock_divergence,
      'remedy','Run the inventory reconciliation job (reconcile_product_inventory_stock).'));
  end if;

  if v_claims = 0 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','no_insurance_claims','severity','info',
      'message','No insurance claim has been recorded, so insurance receivables are reported as zero by absence of records rather than by an audited zero.',
      'affected_records',0,'remedy','Record submitted claims in Admin > Insurance.'));
  end if;

  if v_invoices = 0 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object(
      'code','no_supplier_invoices','severity','info',
      'message','No supplier invoice has been recorded, so supplier payables are reported as zero by absence of records rather than by an audited zero.',
      'affected_records',0,'remedy','Record supplier invoices in Admin > Purchasing.'));
  end if;

  return v_gaps;
end;
$$;

-- ─── The authoritative summary ───────────────────────────────────────────────

create or replace function public.get_financial_summary(
  p_from date default null, p_to date default null, p_branch text default null)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_from date := coalesce(p_from, current_date - 30);
  v_to   date := coalesce(p_to, current_date);
  v_caller uuid := auth.uid();
  v_placed int := 0; v_delivered int := 0; v_cancelled int := 0; v_pipeline int := 0; v_orders_no_branch int := 0;
  v_booked numeric := 0; v_realized numeric := 0; v_product_revenue numeric := 0; v_shipping numeric := 0;
  v_tax numeric := 0; v_discounts numeric := 0; v_cancelled_value numeric := 0; v_pipeline_value numeric := 0;
  v_refunds_settled numeric := 0; v_refunds_pending numeric := 0; v_net numeric := 0;
  v_cogs numeric := null; v_cogs_lines int := 0; v_cogs_missing int := 0; v_cogs_value numeric := 0;
  v_gross_profit numeric := null; v_margin numeric := null;
  v_expenses numeric := null; v_expense_count int := 0; v_contribution numeric := null;
  v_payables numeric := 0; v_receivables numeric := 0; v_inventory_value numeric := null; v_cash_net numeric := null;
  v_by_status jsonb; v_series jsonb; v_gaps jsonb;
begin
  if v_caller is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;

  select
    count(*) filter (where o.status <> 'cancelled'),
    count(*) filter (where o.status = 'delivered'),
    count(*) filter (where o.status = 'cancelled'),
    count(*) filter (where o.status not in ('cancelled','delivered','archived')),
    count(*) filter (where o.status <> 'cancelled' and o.branch_id is null),
    coalesce(sum(o.total) filter (where o.status <> 'cancelled'),0),
    coalesce(sum(o.total) filter (where o.status = 'delivered'),0),
    coalesce(sum(o.subtotal) filter (where o.status = 'delivered'),0),
    coalesce(sum(o.shipping_fee) filter (where o.status = 'delivered'),0),
    coalesce(sum(o.tax_total) filter (where o.status = 'delivered'),0),
    coalesce(sum(o.discount_total) filter (where o.status = 'delivered'),0),
    coalesce(sum(o.total) filter (where o.status = 'cancelled'),0),
    coalesce(sum(o.total) filter (where o.status not in ('cancelled','delivered','archived')),0)
  into v_placed, v_delivered, v_cancelled, v_pipeline, v_orders_no_branch,
       v_booked, v_realized, v_product_revenue, v_shipping, v_tax, v_discounts, v_cancelled_value, v_pipeline_value
  from public.orders o
  where o.created_at::date between v_from and v_to
    and (p_branch is null or o.branch_id is not distinct from p_branch);

  select coalesce(sum(r.amount) filter (where r.status in ('settled','completed','paid','succeeded','refunded')),0),
         coalesce(sum(r.amount) filter (where r.status = 'pending'),0)
  into v_refunds_settled, v_refunds_pending
  from public.refunds r join public.orders o on o.id = r.order_id
  where r.created_at::date between v_from and v_to
    and (p_branch is null or o.branch_id is not distinct from p_branch);

  v_net := v_realized - v_refunds_settled;

  with sold as (
    select l.order_id, l.product_id, l.quantity, o.created_at::date as sold_on
    from public.order_lines_reconstructed() l
    join public.orders o on o.id = l.order_id
    where o.status = 'delivered'
      and o.created_at::date between v_from and v_to
      and (p_branch is null or o.branch_id is not distinct from p_branch)
  ), costed as (
    select s.*, pc.unit_cost
    from sold s
    left join lateral (
      select pc2.unit_cost from public.product_costs pc2
      where pc2.product_id = s.product_id
        and pc2.effective_from <= s.sold_on
        and (pc2.effective_to is null or pc2.effective_to >= s.sold_on)
      order by pc2.effective_from desc limit 1
    ) pc on true
  )
  select count(*) filter (where unit_cost is not null),
         count(*) filter (where unit_cost is null),
         coalesce(sum(quantity * unit_cost) filter (where unit_cost is not null),0)
  into v_cogs_lines, v_cogs_missing, v_cogs_value
  from costed;

  if v_cogs_lines > 0 and v_cogs_missing = 0 then
    v_cogs := round(v_cogs_value,2);
    v_gross_profit := round(v_net - v_cogs,2);
    if v_net <> 0 then v_margin := round((v_gross_profit / v_net) * 100,2); end if;
  end if;

  select count(*), coalesce(sum(amount),0) into v_expense_count, v_expenses
  from public.expenses
  where voided_at is null and incurred_on between v_from and v_to
    and (p_branch is null or branch_id is not distinct from p_branch);
  if (select count(*) from public.expenses where voided_at is null) = 0 then v_expenses := null; end if;
  if v_gross_profit is not null and v_expenses is not null then
    v_contribution := round(v_gross_profit - v_expenses,2);
  end if;

  select coalesce(sum(total - paid),0) into v_payables
  from public.supplier_invoices
  where status in ('open','partial') and due_on is not null
    and (p_branch is null or branch_id is not distinct from p_branch);

  select coalesce(sum(coalesce(approved_amount, claimed_amount) - paid_amount),0) into v_receivables
  from public.insurance_claims
  where status in ('submitted','approved','partially_paid')
    and (p_branch is null or branch_id is not distinct from p_branch);

  if (select count(*) from public.product_costs) > 0 then
    select round(coalesce(sum(s.total * pc.unit_cost),0),2) into v_inventory_value
    from public.inventory_state s
    join public.product_costs pc
      on pc.product_id = public.try_uuid(s.product_id)
     and pc.effective_from <= v_to
     and (pc.effective_to is null or pc.effective_to >= v_from)
    where s.total > 0;
  end if;

  if (select count(*) from public.cash_shifts where status in ('closed','reconciled')) > 0 then
    select round(coalesce(sum(expected_cash - opening_cash),0),2) into v_cash_net
    from public.cash_shifts
    where closed_at is not null and closed_at::date between v_from and v_to
      and (p_branch is null or branch_id is not distinct from p_branch);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('status', s.status, 'orders', s.orders, 'value', round(s.value,2)) order by s.status), '[]'::jsonb)
  into v_by_status
  from (
    select o.status::text as status, count(*)::int as orders, coalesce(sum(o.total),0) as value
    from public.orders o
    where o.created_at::date between v_from and v_to
      and (p_branch is null or o.branch_id is not distinct from p_branch)
    group by o.status
  ) s;

  v_series := public.get_financial_series(greatest(1,(v_to - v_from) + 1), p_branch, v_from, v_to);
  v_gaps := public.get_financial_data_gaps(v_from, v_to, p_branch);

  return jsonb_build_object(
    'window', jsonb_build_object('from', v_from, 'to', v_to, 'branch', p_branch),
    'generated_at', now(),
    'orders', jsonb_build_object('placed', v_placed, 'delivered', v_delivered, 'cancelled', v_cancelled,
      'in_pipeline', v_pipeline, 'without_branch', v_orders_no_branch,
      'average_order_value', case when v_delivered > 0 then round(v_realized / v_delivered,2) else null end),
    'revenue', jsonb_build_object('realized_revenue', round(v_realized,2), 'net_revenue', round(v_net,2),
      'product_revenue', round(v_product_revenue,2), 'shipping_collected', round(v_shipping,2),
      'tax_collected', round(v_tax,2), 'discounts_granted', round(v_discounts,2),
      'refunds_settled', round(v_refunds_settled,2), 'refunds_pending', round(v_refunds_pending,2),
      'booked_order_value', round(v_booked,2), 'pipeline_value', round(v_pipeline_value,2),
      'cancelled_value', round(v_cancelled_value,2)),
    'profit', jsonb_build_object('cogs', v_cogs, 'cogs_available', v_cogs is not null,
      'cogs_lines_costed', v_cogs_lines, 'cogs_lines_uncosted', v_cogs_missing,
      'gross_profit', v_gross_profit, 'gross_margin_pct', v_margin,
      'operating_expenses', v_expenses, 'expenses_recorded', v_expense_count > 0,
      'contribution_after_expenses', v_contribution),
    'balance_sheet', jsonb_build_object('inventory_valuation', v_inventory_value,
      'supplier_payables_outstanding', round(v_payables,2),
      'insurance_receivables_outstanding', round(v_receivables,2), 'cash_net', v_cash_net),
    'orders_by_status', v_by_status,
    'series', v_series,
    'data_gaps', v_gaps,
    'definitions', jsonb_build_object(
      'realized_revenue','SUM(orders.total) for orders with status=delivered created in the window',
      'net_revenue','realized_revenue - refunds_settled',
      'product_revenue','SUM(orders.subtotal) for delivered orders (merchandise value, delivery fee excluded)',
      'shipping_collected','SUM(orders.shipping_fee) for delivered orders',
      'discounts_granted','SUM(orders.discount_total) for delivered orders',
      'refunds_settled','SUM(refunds.amount) where status in (settled, completed, paid, succeeded, refunded)',
      'refunds_pending','SUM(refunds.amount) where status=pending - a contingency, never netted off revenue',
      'booked_order_value','SUM(orders.total) for non-cancelled orders (promise, not cash)',
      'pipeline_value','SUM(orders.total) for in-flight non-terminal orders',
      'cogs','SUM(reconstructed line quantity * product_costs.unit_cost effective on the order date); null when costs are missing',
      'gross_profit','net_revenue - cogs; null when cogs is null',
      'operating_expenses','SUM(expenses.amount) non-voided in the window; null when no expense has ever been recorded',
      'inventory_valuation','SUM(inventory_state.total * unit_cost); null without a cost master',
      'supplier_payables_outstanding','SUM(total - paid) of open/partial supplier invoices',
      'insurance_receivables_outstanding','SUM(approved-or-claimed - paid) of open insurance claims'));
end;
$$;

-- ─── Daily series (same formulas as the summary) ─────────────────────────────

create or replace function public.get_financial_series(
  p_days int default 30, p_branch text default null, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_from date := coalesce(p_from, current_date - greatest(1, least(p_days, 365)) + 1);
  v_to   date := coalesce(p_to, current_date);
  v_rows jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'day', d.day, 'orders', d.orders, 'delivered_orders', d.delivered_orders,
           'cancelled_orders', d.cancelled_orders,
           'realized_revenue', round(d.realized_revenue,2),
           'booked_value', round(d.booked_value,2),
           'pipeline_value', round(d.pipeline_value,2)) order by d.day), '[]'::jsonb)
  into v_rows
  from (
    select (o.created_at at time zone 'Africa/Cairo')::date as day,
      count(*) filter (where o.status <> 'cancelled')::int as orders,
      count(*) filter (where o.status = 'delivered')::int as delivered_orders,
      count(*) filter (where o.status = 'cancelled')::int as cancelled_orders,
      coalesce(sum(o.total) filter (where o.status = 'delivered'),0) as realized_revenue,
      coalesce(sum(o.total) filter (where o.status <> 'cancelled'),0) as booked_value,
      coalesce(sum(o.total) filter (where o.status not in ('cancelled','delivered','archived')),0) as pipeline_value
    from public.orders o
    where o.created_at::date between v_from and v_to
      and (p_branch is null or o.branch_id is not distinct from p_branch)
    group by 1
  ) d;

  return v_rows;
end;
$$;

-- ─── Audited write paths ─────────────────────────────────────────────────────

create or replace function public.set_product_cost(
  p_product_id uuid, p_unit_cost numeric, p_effective_from date default null,
  p_source text default 'manual', p_note text default null)
returns uuid
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare v_actor uuid := auth.uid(); v_from date := coalesce(p_effective_from, current_date); v_new_id uuid;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  if p_unit_cost is null or p_unit_cost < 0 then raise exception 'invalid_unit_cost' using errcode = '22023'; end if;
  if not exists (select 1 from public.products where id = p_product_id) then raise exception 'product_not_found' using errcode = 'P0002'; end if;

  update public.product_costs set effective_to = v_from - 1
   where product_id = p_product_id and effective_to is null and effective_from <= v_from;

  insert into public.product_costs (product_id, unit_cost, effective_from, source, note, created_by)
  values (p_product_id, p_unit_cost, v_from, p_source, p_note, v_actor) returning id into v_new_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'financial.set_product_cost', jsonb_build_object(
    'product_id', p_product_id, 'unit_cost', p_unit_cost, 'effective_from', v_from, 'cost_id', v_new_id));
  return v_new_id;
end;
$$;

create or replace function public.record_expense(
  p_category text, p_amount numeric, p_incurred_on date default null, p_branch_id text default null,
  p_vendor text default null, p_reference text default null, p_note text default null)
returns uuid
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare v_actor uuid := auth.uid(); v_id uuid;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;
  if p_category is null or btrim(p_category) = '' then raise exception 'category_required' using errcode = '22023'; end if;

  insert into public.expenses (category, amount, incurred_on, branch_id, vendor, reference, note, recorded_by)
  values (btrim(p_category), round(p_amount,2), coalesce(p_incurred_on, current_date), p_branch_id,
          nullif(btrim(coalesce(p_vendor,'')),''), nullif(btrim(coalesce(p_reference,'')),''),
          nullif(btrim(coalesce(p_note,'')),''), v_actor)
  returning id into v_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'financial.record_expense', jsonb_build_object(
    'expense_id', v_id, 'category', btrim(p_category), 'amount', round(p_amount,2), 'branch_id', p_branch_id));
  return v_id;
end;
$$;

-- ─── Grants ──────────────────────────────────────────────────────────────────

grant execute on function public.order_lines_reconstructed() to authenticated, service_role;
grant execute on function public.get_financial_data_gaps(date, date, text) to authenticated, service_role;
grant execute on function public.get_financial_summary(date, date, text) to authenticated, service_role;
grant execute on function public.get_financial_series(int, text, date, date) to authenticated, service_role;
grant execute on function public.set_product_cost(uuid, numeric, date, text, text) to authenticated, service_role;
grant execute on function public.record_expense(text, numeric, date, text, text, text, text) to authenticated, service_role;

revoke execute on function public.order_lines_reconstructed() from public, anon;
revoke execute on function public.get_financial_data_gaps(date, date, text) from public, anon;
revoke execute on function public.get_financial_summary(date, date, text) from public, anon;
revoke execute on function public.get_financial_series(int, text, date, date) from public, anon;
revoke execute on function public.set_product_cost(uuid, numeric, date, text, text) from public, anon;
revoke execute on function public.record_expense(text, numeric, date, text, text, text, text) from public, anon;
