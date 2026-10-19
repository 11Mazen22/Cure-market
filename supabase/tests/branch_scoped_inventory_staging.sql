-- =============================================================================
-- branch_scoped_inventory_staging.sql — STAGING-ONLY verification for
-- supabase/migrations/20261019120000_branch_scoped_inventory_phase1.sql
-- =============================================================================
-- STATUS: PREPARED — NOT RUN (B-02 staging does not exist yet; session-9
-- revision: Part 3 static hardening checks + placeholder-type fixes).
--
-- PRECONDITIONS (all required before running):
--   1. The phase-1 migration has been applied to the staging project.
--   2. supabase/seed/staging_fixtures.sql has run (synthetic products/branches).
--   3. At least one pharmacist account exists AND is branch-assigned:
--        select id, branch_id from public.profiles
--         where role = 'pharmacist' and branch_id is not null limit 1;
--      Paste that id below as :STAFF_UUID. If none exists, create one via the
--      Admin API then:  select public.set_pharmacist_branch('<uuid>', 'maadi');
--   4. A synthetic product id:
--        select id from public.products where "Name" like 'STAGING-SYNTH-%' limit 1;
--      Paste it below as :PRODUCT_ID.
--
-- RUN AS: SQL editor / psql on the staging project. Part 2 runs inside a
-- transaction that is rolled back — it deliberately leaves no rows behind.
-- Part 3 (session 9) adds read-only hardening checks (trigger definition,
-- search_path pinning, recursion guard, RPC ACLs).
--
-- EXPECTED RESULTS: every assertion passes; no exception is raised.
-- =============================================================================

-- ── Part 1: structural checks (read-only) ────────────────────────────────────

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='inventory_reservations' and column_name='branch_id') then
    raise exception 'TEST FAIL: inventory_reservations.branch_id missing';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='stock_movements' and column_name='branch_id') then
    raise exception 'TEST FAIL: stock_movements.branch_id missing';
  end if;
  -- Phase 1 is additive: the new columns must stay nullable so every existing
  -- writer keeps working before/without stamping.
  if exists (select 1 from information_schema.columns
             where table_schema='public'
               and table_name in ('inventory_reservations','stock_movements')
               and column_name='branch_id' and is_nullable <> 'YES') then
    raise exception 'TEST FAIL: branch_id columns must be nullable in phase 1 (additive design)';
  end if;
  if not exists (select 1 from pg_trigger
                 where tgrelid='public.inventory_reservations'::regclass
                   and tgname='trg_inventory_reservations_branch' and not tgisinternal) then
    raise exception 'TEST FAIL: reservations branch trigger missing';
  end if;
  if not exists (select 1 from pg_trigger
                 where tgrelid='public.stock_movements'::regclass
                   and tgname='trg_stock_movements_branch' and not tgisinternal) then
    raise exception 'TEST FAIL: movements branch trigger missing';
  end if;
  if to_regprocedure('public.branch_inventory_summary()') is null then
    raise exception 'TEST FAIL: branch_inventory_summary() missing';
  end if;
  raise notice 'PART 1 PASS: columns, triggers, function present.';
end
$$;

-- Anonymous callers must NOT be able to read the summary (EXECUTE revoked and
-- the function itself checks auth.uid()).
do $$
begin
  if has_function_privilege('anon', 'public.branch_inventory_summary()', 'EXECUTE') then
    raise exception 'TEST FAIL: anon role can execute branch_inventory_summary()';
  end if;
  raise notice 'PART 1b PASS: anon has no EXECUTE on branch_inventory_summary().';
end
$$;

-- ── Part 2: behaviour checks (transactional, rolled back) ────────────────────
-- Replace the two placeholders, then run the block between begin; and rollback;

begin;

do $$
declare
  v_staff    text := 'PASTE-STAFF-UUID';
  v_product  text := 'PASTE-PRODUCT-ID';
  v_branch   text;
  v_moved    text;
  v_summary  jsonb;
begin
  if v_staff = 'PASTE-STAFF-UUID' then
    raise exception 'TEST FAIL: set :STAFF_UUID before running (see header precondition 3)';
  end if;
  if v_product = 'PASTE-PRODUCT-ID' then
    raise exception 'TEST FAIL: set :PRODUCT_ID before running (see header precondition 4)';
  end if;

  select branch_id into v_branch from public.profiles where id = v_staff;
  if v_branch is null then
    raise exception 'TEST FAIL: staff member % has no branch_id (precondition 3)', v_staff;
  end if;

  -- Simulate the pharmacist's authenticated session.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff)::text, true);

  -- 2a. Adjustment movement inherits the actor's branch.
  perform public.adjust_inventory(v_product, 5, 'staging branch test', 'stg-branch-test-' || gen_random_uuid()::text);

  select m.branch_id into v_moved
    from public.stock_movements m
   where m.kind = 'adjust'
   order by m.created_at desc
   limit 1;

  if v_moved is distinct from v_branch then
    raise exception 'TEST FAIL: adjust movement branch % != actor branch %', v_moved, v_branch;
  end if;
  raise notice 'PART 2a PASS: adjust movement stamped with actor branch (%).', v_branch;

  -- 2b. Summary RPC returns rows and includes the actor's branch.
  perform set_config('role', 'authenticated', true);
  v_summary := public.branch_inventory_summary();
  if jsonb_typeof(v_summary) <> 'array' then
    raise exception 'TEST FAIL: summary is not a JSON array';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_summary) e where e ->> 'branch_id' = v_branch
  ) then
    raise exception 'TEST FAIL: summary does not contain branch %', v_branch;
  end if;
  raise notice 'PART 2b PASS: summary contains branch % with % entries total.', v_branch, jsonb_array_length(v_summary);
end
$$;

-- 2c. Cross-branch isolation: the same staff member cannot see admin-only
--     endpoints — spot-check that a customer-role uid is rejected.
--     (Set :CUSTOMER_UUID to any customer-role profile id on staging.)
do $$
declare
  v_customer text := 'PASTE-CUSTOMER-UUID';
begin
  if v_customer = 'PASTE-CUSTOMER-UUID' then
    raise notice 'PART 2c SKIPPED: customer placeholder not set.';
    return;
  end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_customer)::text, true);
  begin
    perform public.branch_inventory_summary();
    raise exception 'TEST FAIL: customer role could execute branch_inventory_summary()';
  exception
    when insufficient_privilege then
      raise notice 'PART 2c PASS: customer role rejected (insufficient_privilege).';
  end;
end
$$;

-- ── Part 3: static hardening checks (read-only, session 9) ───────────────────
do $$
declare
  v_rec  record;
  v_def  text;
  v_tg   record;
begin
  -- 3a. Exactly the two trigger functions; both SECURITY DEFINER with a pinned
  --     search_path.
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('tg_inventory_reservations_branch','tg_stock_movements_branch')) <> 2 then
    raise exception 'TEST FAIL: expected exactly 2 branch trigger functions';
  end if;
  for v_rec in
    select p.proname, p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '') as cfg
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('tg_inventory_reservations_branch','tg_stock_movements_branch')
  loop
    if not v_rec.prosecdef then
      raise exception 'TEST FAIL: % is not SECURITY DEFINER', v_rec.proname;
    end if;
    if v_rec.cfg !~ 'search_path=public,\s*pg_catalog' then
      raise exception 'TEST FAIL: % search_path not pinned (got %)', v_rec.proname, v_rec.cfg;
    end if;
  end loop;

  -- 3b. Trigger timing: reservations BEFORE INSERT OR UPDATE; movements BEFORE
  --     INSERT only (no UPDATE fan-out).
  if not exists (select 1 from pg_trigger
                 where tgrelid='public.inventory_reservations'::regclass
                   and tgname='trg_inventory_reservations_branch'
                   and (tgtype & 2) = 2 and ((tgtype & 4) = 4 or (tgtype & 16) = 16)) then
    raise exception 'TEST FAIL: reservations trigger is not BEFORE INSERT/UPDATE';
  end if;
  if not exists (select 1 from pg_trigger
                 where tgrelid='public.stock_movements'::regclass
                   and tgname='trg_stock_movements_branch'
                   and (tgtype & 2) = 2 and (tgtype & 4) = 4 and (tgtype & 16) = 0) then
    raise exception 'TEST FAIL: movements trigger is not BEFORE INSERT (INSERT-only)';
  end if;

  -- 3c. Recursion guard: neither trigger function writes to any table — the
  --     bodies only SELECT and assign NEW fields.
  for v_def in
    select pg_get_functiondef(p.oid)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('tg_inventory_reservations_branch','tg_stock_movements_branch')
  loop
    if v_def ~* '\m(insert\s+into|update\s+|delete\s+from|truncate\s)\M' then
      raise exception 'TEST FAIL: trigger function body contains a write statement (recursion risk): %', left(v_def, 120);
    end if;
  end loop;

  -- 3d. Summary RPC: SECURITY DEFINER + pinned search_path + anon revoked +
  --     authenticated granted.
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'branch_inventory_summary'
                    and p.prosecdef
                    and coalesce(array_to_string(p.proconfig, ','), '') ~ 'search_path=public,\s*pg_catalog') then
    raise exception 'TEST FAIL: branch_inventory_summary hardening attributes missing';
  end if;
  if has_function_privilege('anon', 'public.branch_inventory_summary()', 'EXECUTE') then
    raise exception 'TEST FAIL: anon can execute branch_inventory_summary()';
  end if;
  if not has_function_privilege('authenticated', 'public.branch_inventory_summary()', 'EXECUTE') then
    raise exception 'TEST FAIL: authenticated lost EXECUTE on branch_inventory_summary()';
  end if;

  raise notice 'PART 3 PASS: trigger/function hardening attributes verified (pinning, timing, recursion guard, ACLs).';
end
$$;

rollback;

-- =============================================================================
-- END. Record the full NOTICE output as the evidence artifact.
-- =============================================================================
