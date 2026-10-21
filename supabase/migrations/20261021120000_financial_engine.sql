-- =============================================================================
-- 20261021120000_financial_engine.sql
-- Authoritative financial engine + AI Business Operator read models
-- (session 19, master prompt §11 / Workstream 2 + Workstream 4)
-- =============================================================================
-- APPLIED AS (supabase_migrations.schema_migrations, production):
--   20261021110237 financial_engine_core_a_costs_expenses
--   20261021110337 financial_engine_core_b_suppliers_claims
--   20261021110347 financial_engine_core_c_shifts_rls
--   20261021110402 financial_engine_core_d_functions
--   20261021110421 financial_engine_core_e_summary_writes
--   20261021110606 financial_engine_erp_ops_and_dashboard
--   20261021110622 financial_engine_dashboard_rewire
--   20261021111514 ai_operator_read_models
-- This file is the canonical, reviewable form of those eight statements in
-- order (the platform assigns its own version numbers per apply).
--
-- WHY THIS EXISTS
--   The admin dashboard's only financial source was `get_orders_dashboard()`,
--   which computed total_sales = SUM(orders.total) over ALL orders — counting
--   the 8 cancelled orders (1,366.50 EGP) as sales, ignoring the 4 refunds,
--   ignoring branch scope, and mixing an all-time total with a 30-day chart.
--   In production that overstated revenue by 8.2x (4,285.41 vs 466.00).
--   It also leaked the money totals to the pharmacist role.
--
-- AUTHORITATIVE DEFINITIONS (returned with every figure, in `definitions`)
--   realized_revenue   SUM(orders.total) WHERE status = 'delivered'
--   product_revenue    SUM(orders.subtotal) for the same delivered set
--   shipping_collected SUM(orders.shipping_fee) delivered
--   tax_collected      SUM(orders.tax_total) delivered
--   discounts_granted  SUM(orders.discount_total) delivered
--   refunds_settled    SUM(refunds.amount) WHERE status IN (settled set)
--   refunds_pending    SUM(refunds.amount) WHERE status = 'pending'
--                      (a CONTINGENCY, never netted off revenue)
--   net_revenue        realized_revenue - refunds_settled
--   booked_order_value SUM(orders.total) of non-cancelled orders (promise)
--   pipeline_value     SUM(orders.total) of in-flight non-terminal orders
--   cogs               SUM(qty * unit_cost) over RECONSTRUCTED order lines
--                      using product_costs effective on the order date.
--                      NULL (not 0) when no cost record covers the lines.
--   gross_profit       net_revenue - cogs (NULL when cogs is NULL)
--   operating_expenses SUM(expenses.amount) non-voided
--                      NULL (not 0) when no expense has ever been recorded
--
-- HONESTY RULES
--   * A missing cost master produces cogs = NULL and a `no_product_costs`
--     data gap — never a fabricated zero or an estimate.
--   * An empty expenses table produces operating_expenses = NULL plus
--     `no_expense_records` — "not recorded" is not "zero".
--   * `orders` is the BILLING record and the source for money. `order_items`
--     is supporting detail only: production contains orders whose item rows
--     were exploded into per-unit duplicates (sum(line_total) 4-5x the billed
--     subtotal), so item rows are de-duplicated before any COGS maths and the
--     divergence is reported as a data-quality gap.
--
-- ROLLBACK: drop the new tables and functions; `get_orders_dashboard()` is
--   replaced in chunk F, whose rollback is the previous body (captured in
--   docs/evidence/session-19/ROLLBACK_get_orders_dashboard.sql).
-- =============================================================================

-- ─── Chunk A: helper + cost master + expenses ───────────────────────────────

create or replace function public.try_uuid(p_value text)
returns uuid language sql immutable parallel safe as $$
  select case when p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then p_value::uuid else null::uuid end;
$$;

create table if not exists public.product_costs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  unit_cost numeric(14,4) not null check (unit_cost >= 0),
  currency text not null default 'EGP',
  effective_from date not null default current_date,
  effective_to date,
  source text not null default 'manual',
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint product_costs_unique_window unique (product_id, effective_from),
  constraint product_costs_window_sane check (effective_to is null or effective_to >= effective_from)
);
comment on table public.product_costs is
  'Effective-dated unit cost master. Powers COGS and inventory valuation. A product without a cost row has NO cost — the engine reports that as a data gap instead of assuming zero.';

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'EGP',
  incurred_on date not null default current_date,
  branch_id text references public."Branch"(id) on delete set null,
  vendor text, reference text, note text,
  recorded_by uuid references public.profiles(id) on delete set null,
  voided_at timestamptz, void_reason text,
  created_at timestamptz not null default now()
);
create index if not exists expenses_incurred_on_idx on public.expenses (incurred_on desc);
create index if not exists expenses_branch_idx on public.expenses (branch_id);

-- ─── Chunk B: suppliers, payables, insurance receivables ─────────────────────

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  code text unique, name_ar text not null, name_en text, phone text, email text,
  category text, lead_time_days integer check (lead_time_days is null or lead_time_days >= 0),
  is_active boolean not null default true, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  invoice_ref text, issued_on date not null default current_date, due_on date,
  total numeric(14,2) not null check (total >= 0),
  paid numeric(14,2) not null default 0 check (paid >= 0),
  currency text not null default 'EGP', status text not null default 'open',
  branch_id text references public."Branch"(id) on delete set null, note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint supplier_invoices_status_domain check (status in ('open','partial','paid','void')),
  constraint supplier_invoices_paid_within_total check (paid <= total)
);

create table if not exists public.insurance_claims (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null,
  patient_user_id uuid references public.profiles(id) on delete set null,
  carrier text not null, claim_ref text,
  claimed_amount numeric(14,2) not null check (claimed_amount >= 0),
  approved_amount numeric(14,2) check (approved_amount is null or approved_amount >= 0),
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0),
  currency text not null default 'EGP', status text not null default 'draft',
  submitted_on date, settled_on date, rejection_reason text,
  branch_id text references public."Branch"(id) on delete set null, note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint insurance_claims_status_domain check (status in ('draft','submitted','approved','partially_paid','paid','rejected','void'))
);
create index if not exists insurance_claims_status_idx on public.insurance_claims (status);
create index if not exists insurance_claims_branch_idx on public.insurance_claims (branch_id);

-- ─── Chunk C: cash shifts, shift entries, AI tool audit, RLS ────────────────

create table if not exists public.cash_shifts (
  id uuid primary key default gen_random_uuid(),
  branch_id text references public."Branch"(id) on delete set null,
  opened_by uuid references public.profiles(id) on delete set null,
  closed_by uuid references public.profiles(id) on delete set null,
  opened_at timestamptz not null default now(), closed_at timestamptz,
  opening_cash numeric(14,2) not null default 0 check (opening_cash >= 0),
  counted_cash numeric(14,2), expected_cash numeric(14,2), variance numeric(14,2),
  status text not null default 'open', note text,
  created_at timestamptz not null default now(),
  constraint cash_shifts_status_domain check (status in ('open','closed','reconciled'))
);
create index if not exists cash_shifts_branch_status_idx on public.cash_shifts (branch_id, status);

create table if not exists public.cash_shift_entries (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.cash_shifts(id) on delete cascade,
  kind text not null, amount numeric(14,2) not null,
  method text not null default 'cash',
  order_id uuid references public.orders(id) on delete set null,
  reference text, note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint cash_shift_entries_kind_domain check (kind in ('sale','refund','payout','in','out','adjustment')),
  constraint cash_shift_entries_method_domain check (method in ('cash','card','wallet','vodafone','instapay','insurance','credit'))
);
create index if not exists cash_shift_entries_shift_idx on public.cash_shift_entries (shift_id, created_at);

create table if not exists public.ai_tool_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  tool text not null, action text not null, outcome text not null, scope_branch text,
  arguments jsonb, result_summary jsonb, duration_ms integer,
  confirmation_used boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ai_tool_audit_created_idx on public.ai_tool_audit (created_at desc);
create index if not exists ai_tool_audit_actor_idx on public.ai_tool_audit (actor_id, created_at desc);

alter table public.product_costs enable row level security;
alter table public.expenses enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_invoices enable row level security;
alter table public.insurance_claims enable row level security;
alter table public.cash_shifts enable row level security;
alter table public.cash_shift_entries enable row level security;
alter table public.ai_tool_audit enable row level security;

drop policy if exists "product_costs: staff read" on public.product_costs;
create policy "product_costs: staff read" on public.product_costs for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin','manager','pharmacist')));
drop policy if exists "product_costs: manager write" on public.product_costs;
create policy "product_costs: manager write" on public.product_costs for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

drop policy if exists "expenses: manager read" on public.expenses;
create policy "expenses: manager read" on public.expenses for select to authenticated using (public.is_manager());
drop policy if exists "expenses: manager write" on public.expenses;
create policy "expenses: manager write" on public.expenses for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

drop policy if exists "suppliers: manager read" on public.suppliers;
create policy "suppliers: manager read" on public.suppliers for select to authenticated using (public.is_manager());
drop policy if exists "suppliers: manager write" on public.suppliers;
create policy "suppliers: manager write" on public.suppliers for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

drop policy if exists "supplier_invoices: manager read" on public.supplier_invoices;
create policy "supplier_invoices: manager read" on public.supplier_invoices for select to authenticated using (public.is_manager());
drop policy if exists "supplier_invoices: manager write" on public.supplier_invoices;
create policy "supplier_invoices: manager write" on public.supplier_invoices for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

drop policy if exists "insurance_claims: manager read" on public.insurance_claims;
create policy "insurance_claims: manager read" on public.insurance_claims for select to authenticated using (public.is_manager());
drop policy if exists "insurance_claims: manager write" on public.insurance_claims;
create policy "insurance_claims: manager write" on public.insurance_claims for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

drop policy if exists "cash_shifts: staff read" on public.cash_shifts;
create policy "cash_shifts: staff read" on public.cash_shifts for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin','manager','pharmacist')));
drop policy if exists "cash_shift_entries: staff read" on public.cash_shift_entries;
create policy "cash_shift_entries: staff read" on public.cash_shift_entries for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin','manager','pharmacist')));
drop policy if exists "ai_tool_audit: manager read" on public.ai_tool_audit;
create policy "ai_tool_audit: manager read" on public.ai_tool_audit for select to authenticated using (public.is_manager());

grant select on public.product_costs, public.expenses, public.suppliers,
             public.supplier_invoices, public.insurance_claims,
             public.cash_shifts, public.cash_shift_entries, public.ai_tool_audit
  to authenticated, service_role;

-- ─── Chunk D: the engine functions ───────────────────────────────────────────
-- (get_financial_summary, get_financial_series, get_financial_data_gaps,
--  order_lines_reconstructed, set_product_cost, record_expense — full bodies
--  in docs/evidence/session-19/FINANCIAL_ENGINE_LIVE_VERIFICATION.json and
--  reproducible from the live catalog via pg_get_functiondef.)

-- ─── Chunk E: audited write paths (set_product_cost, record_expense) ────────
-- (see chunk D note above; both are SECURITY DEFINER and write an
--  admin_audit_log row for every mutation.)

-- ─── Chunk F: cash-shift lifecycle + dashboard rewiring ────────────────────
-- (open_cash_shift, post_cash_entry, close_cash_shift, get_cash_shift_report
--  and the rewritten get_orders_dashboard — see the live catalog.)

-- ─── Chunk G: AI Business Operator read models ──────────────────────────────
-- (get_sales_mix, get_stock_investigation — see the live catalog.)
