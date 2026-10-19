-- =============================================================================
-- staging_fixtures.sql — synthetic data for a STAGING project only.
-- =============================================================================
-- STATUS: PREPARED — never run anywhere yet. Session 6.
--
-- HARD RULE: refuses to run unless wt.target_env = 'staging'. Never point this
-- at the live project; it writes only synthetic catalog/branch rows and never
-- touches customer data.
--
-- WHEN TO USE
--   * Option A staging (restored from the B-01 dump): branches/products may
--     already exist — every statement below is idempotent, so running it is
--     harmless; it only adds missing STAGING-* rows.
--   * Fresh (non-restored) staging: this gives the journey tests a minimal,
--     clearly-synthetic catalog + the 6 official branch ids so checkout/zone
--     resolution can be exercised.
--
-- USAGE
--   select set_config('wt.target_env', 'staging', false);
--   -- then run this whole file (SQL editor or psql).
--
-- TEST ACCOUNTS (NOT creatable via SQL — use the Supabase Admin API/dashboard
-- on the staging project only, then run the follow-ups below):
--   1. customer@staging.invalid  (role customer)
--   2. pharmacist@staging.invalid (role pharmacist)
--   3. manager@staging.invalid    (role manager)
--   4. admin@staging.invalid      (role admin)
--   5. driver@staging.invalid     (role driver)
--   After creating the pharmacist, assign them to a branch so branch-scoped
--   tests can run:
--     select public.set_pharmacist_branch('<pharmacist-uuid>', 'maadi');
-- =============================================================================

do $$
begin
  if coalesce(current_setting('wt.target_env', true), '') <> 'staging' then
    raise exception using
      message = 'staging_fixtures refuses to run unless wt.target_env = ''staging''',
      hint = 'This file is for staging projects only. It must never run on the live project.';
  end if;
end
$$;

-- 1. The 6 official branches (ids shared with apps/shopper-web branchesApi and
--    the native app) — insert only if missing; never overwrite operator data.
insert into public."Branch" (id, "nameAr", "nameEn", governorate, area, lat, lng, "updatedAt")
values
  ('gardenia',         'STAGING - جاردينيا سيتي',   'STAGING - Gardenia City',   'Cairo', 'Staging', 30.0683587, 31.3880317, now()),
  ('maadi',            'STAGING - المعادي',        'STAGING - Maadi',           'Cairo', 'Staging', 29.9776648, 31.2842375, now()),
  ('masakin-dhabbat',  'STAGING - مساكن الضباط',   'STAGING - Masakin Dhabbat', 'Cairo', 'Staging', 30.0482374, 31.3909549, now()),
  ('masakin-dhabbat-2','STAGING - مساكن الضباط ٢', 'STAGING - Masakin Dhabbat 2','Cairo','Staging', 30.0569117, 31.4005032, now()),
  ('ismailia-14',      'STAGING - الاسماعيلية ١٤', 'STAGING - Ismailia 14',     'Cairo', 'Staging', 30.0495768, 31.3882602, now()),
  ('ismailia-13',      'STAGING - الاسماعيلية ١٣', 'STAGING - Ismailia 13',     'Cairo', 'Staging', 30.0501768, 31.3888602, now())
on conflict (id) do nothing;

-- 2. Synthetic catalog — 6 products, clearly labelled, no real names/barcodes.
insert into public.products ("Name")
select 'STAGING-SYNTH-00' || g::text
  from generate_series(1, 6) as g
 where not exists (
   select 1 from public.products p where p."Name" = 'STAGING-SYNTH-00' || g::text
 );

-- 3. Stock: 25 units per synthetic product (mirrors inventory_state semantics:
--    available = total - reserved - committed).
insert into public.inventory_state (product_id, total)
select p.id, 25
  from public.products p
 where p."Name" like 'STAGING-SYNTH-%'
on conflict (product_id) do nothing;

-- 4. Machine-readable marker for the post-reset validation queries.
do $$
declare
  n_products int;
begin
  select count(*) into n_products from public.products where "Name" like 'STAGING-SYNTH-%';
  raise notice 'staging fixtures ready: % synthetic products', n_products;
end
$$;
