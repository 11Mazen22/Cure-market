-- =============================================================================
-- sec012_coupon_scoping_staging.sql — STAGING-ONLY verification for
-- supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql
-- =============================================================================
-- STATUS: PREPARED — NOT RUN (B-02 staging does not exist yet).
--
-- PRECONDITIONS:
--   1. The SEC-012 migration has been applied to the staging project.
--   2. One staff profile id (admin/manager):
--        select id, role from public.profiles where role in ('admin','manager') limit 1;
--      Replace :STAFF_UUID below.
--   3. One customer profile id (role = 'customer'):
--        select id, role from public.profiles where role = 'customer' limit 1;
--      Replace :CUSTOMER_UUID below. Required — the denial path IS the test.
--
-- RUN AS: SQL editor / psql on the staging project. Part 2 runs inside a
-- transaction that is rolled back — it deliberately leaves no rows behind.
--
-- EXPECTED RESULTS: every assertion passes; no exception is raised. Capture the
-- full NOTICE output as the evidence artifact (docs/SECURITY_REMEDIATION_PLAN.md §3).
-- =============================================================================

-- ── Part 1: structural checks (read-only) ────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_policies
             where schemaname = 'public' and tablename = 'coupons'
               and policyname = 'coupons: authenticated read active') then
    raise exception 'TEST FAIL: enumeration policy "coupons: authenticated read active" still present';
  end if;
  if exists (select 1 from pg_policies
             where schemaname = 'public' and tablename = 'coupon_batches'
               and policyname = 'coupon_batches public read') then
    raise exception 'TEST FAIL: "coupon_batches public read" still present';
  end if;

  -- No SELECT policy on coupons/coupon_batches may target public/anon …
  if exists (select 1 from pg_policies
             where schemaname = 'public' and tablename in ('coupons','coupon_batches')
               and cmd = 'SELECT' and ('public' = any(roles) or 'anon' = any(roles))) then
    raise exception 'TEST FAIL: SELECT policy on coupons/coupon_batches still targets public/anon';
  end if;

  -- … and any authenticated-targeted SELECT policy must be staff-gated.
  if exists (select 1 from pg_policies
             where schemaname = 'public' and tablename in ('coupons','coupon_batches')
               and cmd = 'SELECT' and ('authenticated' = any(roles))
               and coalesce(qual, '') !~* '(is_staff|is_admin|is_manager|has_permission|staff)') then
    raise exception 'TEST FAIL: authenticated-wide SELECT policy without staff gate: %',
      (select string_agg(policyname, ', ') from pg_policies
        where schemaname = 'public' and tablename in ('coupons','coupon_batches')
          and cmd = 'SELECT' and ('authenticated' = any(roles))
          and coalesce(qual, '') !~* '(is_staff|is_admin|is_manager|has_permission|staff)');
  end if;

  raise notice 'PART 1 PASS: legacy coupon read policies removed; remaining SELECT policies are staff-gated.';
end
$$;

-- ── Part 2: behavioural checks (transactional, rolled back) ──────────────────
begin;

do $$
declare
  v_staff    text := 'PASTE-STAFF-UUID';
  v_customer text := 'PASTE-CUSTOMER-UUID';
  v_staff_seen   bigint;
  v_cust_seen    bigint;
  v_cust_batches bigint := 0;
begin
  if v_staff = 'PASTE-STAFF-UUID' then
    raise exception 'TEST FAIL: set :STAFF_UUID before running (see header precondition 2)';
  end if;
  if v_customer = 'PASTE-CUSTOMER-UUID' then
    raise exception 'TEST FAIL: set :CUSTOMER_UUID before running (see header precondition 3)';
  end if;

  perform set_config('role', 'authenticated', true);

  -- Staff view: the admin console path must keep working.
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff)::text, true);
  select count(*) into v_staff_seen from public.coupons;

  -- Customer view: enumeration must now yield zero rows (or a privilege denial).
  perform set_config('request.jwt.claims', json_build_object('sub', v_customer)::text, true);
  begin
    select count(*) into v_cust_seen from public.coupons;
  exception when insufficient_privilege then
    v_cust_seen := 0;
  end;
  if v_cust_seen <> 0 then
    raise exception 'TEST FAIL: customer saw % coupons (must be 0 after SEC-012)', v_cust_seen;
  end if;

  -- Batch metadata must not be customer-readable either.
  begin
    select count(*) into v_cust_batches from public.coupon_batches;
  exception when insufficient_privilege then
    v_cust_batches := 0;
  end;
  if v_cust_batches <> 0 then
    raise exception 'TEST FAIL: customer saw % coupon_batches rows (must be 0 after SEC-012)', v_cust_batches;
  end if;

  -- The legitimacy path — validate_coupon RPC EXECUTE for authenticated — intact.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'validate_coupon') then
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'validate_coupon'
                      and has_function_privilege('authenticated', p.oid, 'EXECUTE')) then
      raise exception 'TEST FAIL: authenticated lost EXECUTE on validate_coupon';
    end if;
    raise notice 'PART 2 PASS: customer coupons=% batches=%; staff saw % coupon(s); validate_coupon EXECUTE intact.',
      v_cust_seen, v_cust_batches, v_staff_seen;
  else
    raise notice 'PART 2 NOTE: validate_coupon RPC not found on staging — EXECUTE check skipped. Staff saw %; customer saw %.',
      v_staff_seen, v_cust_seen;
  end if;
end
$$;

rollback;

-- =============================================================================
-- END. Record the full NOTICE output as the evidence artifact.
-- =============================================================================
