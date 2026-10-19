-- =============================================================================
-- sec014_anon_least_privilege_staging.sql — STAGING-ONLY verification for
-- supabase/migrations/20261018120100_sec014_anon_least_privilege.sql
-- =============================================================================
-- STATUS: PREPARED — NOT RUN (B-02 staging does not exist yet).
--
-- PRECONDITIONS: the SEC-014 migration has been applied to the staging project.
--
-- RUN AS: SQL editor / psql on the staging project. Part 2 runs inside a
-- transaction that is rolled back.
--
-- EXPECTED RESULTS: every assertion passes; no exception is raised. Capture the
-- full NOTICE output as the evidence artifact (docs/SECURITY_REMEDIATION_PLAN.md §4).
-- =============================================================================

-- ── Part 1: grant-surface checks (read-only) ─────────────────────────────────
do $$
declare
  r record;
  t text;
  v_keep text[] := array[
    'Branch','DeliveryZone','products','product_effective_prices','promotions',
    'promotion_products','product_reviews','review_helpful_votes',
    'product_review_stats','available_inventory'
  ];
begin
  -- 1a. No write-class table privileges for anon anywhere in public …
  for r in
    select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','p','v','m')
  loop
    if has_table_privilege('anon', format('public.%I', r.relname), 'INSERT')
       or has_table_privilege('anon', format('public.%I', r.relname), 'UPDATE')
       or has_table_privilege('anon', format('public.%I', r.relname), 'DELETE')
       or has_table_privilege('anon', format('public.%I', r.relname), 'TRUNCATE')
       or has_table_privilege('anon', format('public.%I', r.relname), 'REFERENCES')
       or has_table_privilege('anon', format('public.%I', r.relname), 'TRIGGER') then
      raise exception 'TEST FAIL: anon still holds write-class privileges on public.%', r.relname;
    end if;

    -- 1b. SELECT only on the verified keep-list.
    if has_table_privilege('anon', format('public.%I', r.relname), 'SELECT')
       and not (r.relname = any(v_keep)) then
      raise exception 'TEST FAIL: anon holds SELECT on non-keep-list relation public.%', r.relname;
    end if;
  end loop;

  -- 1c. No column-level grants sneaking past the table-level checks.
  if exists (
    select 1
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','p','v','m')
       and a.attnum > 0 and not a.attisdropped
       and not has_table_privilege('anon', c.oid, 'SELECT')
       and (has_column_privilege('anon', c.oid, a.attnum, 'SELECT')
         or has_column_privilege('anon', c.oid, a.attnum, 'INSERT')
         or has_column_privilege('anon', c.oid, a.attnum, 'UPDATE'))
  ) then
    raise exception 'TEST FAIL: anon holds column-level privileges on a relation without table-level grants';
  end if;

  -- 1d. No sequence privileges for anon in public.
  for r in
    select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'S'
  loop
    if has_sequence_privilege('anon', format('public.%I', r.relname), 'USAGE')
       or has_sequence_privilege('anon', format('public.%I', r.relname), 'SELECT')
       or has_sequence_privilege('anon', format('public.%I', r.relname), 'UPDATE') then
      raise exception 'TEST FAIL: anon still holds sequence privileges on public.%', r.relname;
    end if;
  end loop;

  -- 1e. The keep-list itself must not have been over-revoked.
  foreach t in array v_keep loop
    if to_regclass(format('public.%I', t)) is not null
       and not has_table_privilege('anon', format('public.%I', t), 'SELECT') then
      raise exception 'TEST FAIL: keep-list relation public.% lost anon SELECT', t;
    end if;
  end loop;

  raise notice 'PART 1 PASS: anon grant surface equals the SEC-014 keep-list (10 relations; 0 write-class rows; 0 sequence privileges).';
end
$$;

-- ── Part 1b: RPC EXECUTE surface untouched ───────────────────────────────────
do $$
declare
  v_rpcs text[] := array[
    'resolve_delivery_zone','get_category_counts','get_featured_products','get_related_products',
    'get_trending_products','get_effective_product','search_effective_products',
    'get_catalog_light','search_products','search_products_fuzzy','validate_inventory','get_popular_searches'
  ];
  t text;
begin
  foreach t in array v_rpcs loop
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = t
                      and has_function_privilege('anon', p.oid, 'EXECUTE')) then
      raise exception 'TEST FAIL: anon lost EXECUTE on public.%()', t;
    end if;
  end loop;
  raise notice 'PART 1b PASS: anon EXECUTE intact on all 12 keep-list RPCs.';
end
$$;

-- ── Part 2: behavioural checks (transactional, rolled back) ──────────────────
begin;

do $$
begin
  perform set_config('role', 'anon', true);

  -- Keep-list read path: no permission error.
  perform 1 from public.products limit 1;
  raise notice 'PART 2a PASS: anon can still read public.products (keep-list).';

  -- Revoked surface: reading orders must now fail at the grant level.
  begin
    perform 1 from public.orders limit 1;
    raise exception 'TEST FAIL: anon could still read public.orders';
  exception
    when insufficient_privilege then
      raise notice 'PART 2b PASS: anon read of public.orders denied (insufficient_privilege).';
  end;
end
$$;

rollback;

-- =============================================================================
-- END. Record the full NOTICE output as the evidence artifact.
-- =============================================================================
