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
--
-- SESSION-11 ADDITIONS (sections 5-8, prepared, staging-gated as always)
--   5. price backfill for the synthetic products (checkout needs a price)
--   6. one synthetic coupon (STAGING10) for coupon-scope checks
--   7. optional delivered-order + pending-assignment fixtures, enabled only
--      when wt.fixture_customer_id / wt.fixture_driver_id are set (see section 8)
--   The journey harness consumes the printed ids:
--     $env:STAGING_FIXTURE_ORDER_ID       = "<UJ-09 fixture order id>"
--     $env:STAGING_FIXTURE_ASSIGNMENT_ID  = "<UJ-15 fixture assignment id>"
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

-- 5. Price backfill: checkout pricing reads products."Price"; the synthetic
--    products start unpriced, so give them a small synthetic price.
update public.products
   set "Price" = 50
 where "Name" like 'STAGING-SYNTH-%'
   and coalesce("Price", 0) = 0;

-- 6. One synthetic coupon for coupon-scope / checkout checks (idempotent).
insert into public.coupons (code, discount_type, discount_value, per_user_limit, is_active)
select 'STAGING10', 'percentage', 10, 1, true
 where not exists (select 1 from public.coupons where code = 'STAGING10');

-- 7. Zone coverage note: the create-order Edge Function resolves delivery zones
--    via resolve_delivery_zone(lat, lng, subtotal). If no delivery zone covers
--    the synthetic coordinates it falls back to the nearest branch (the 6 rows
--    inserted above). If checkout still answers 422 address_not_deliverable on
--    staging, add a DeliveryZone row (polygon jsonb) covering central Cairo
--    through the dashboard — do not edit this file for that.
--
-- 8. OPTIONAL order fixtures (delivered order for UJ-09; pending assignment for
--    UJ-15). Enable by setting BOTH auth uuids in the same session first:
--
--      select set_config('wt.fixture_customer_id', '<customer-uuid>', false);
--      select set_config('wt.fixture_driver_id',   '<driver-uuid>',   false);
--
--    then run this section. The printed ids go into the harness env vars named
--    in the file header. Everything is synthetic and idempotent (re-runs skip).
do $$
declare
  v_customer uuid := nullif(current_setting('wt.fixture_customer_id', true), '')::uuid;
  v_driver   uuid := nullif(current_setting('wt.fixture_driver_id', true), '')::uuid;
  v_order_delivered uuid := gen_random_uuid();
  v_order_assign    uuid := gen_random_uuid();
  v_assignment_id   uuid := gen_random_uuid();
  v_product text;
  v_price numeric;
begin
  if v_customer is null or v_driver is null then
    raise notice 'staging fixtures: order/assignment fixtures SKIPPED (set wt.fixture_customer_id and wt.fixture_driver_id to enable)';
    return;
  end if;

  select p.id::text, coalesce(p."Price", 0)
    into v_product, v_price
    from public.products p
   where p."Name" like 'STAGING-SYNTH-%'
   order by p."Name"
   limit 1;
  if v_product is null then
    raise notice 'staging fixtures: order/assignment fixtures SKIPPED (no STAGING-SYNTH product found)';
    return;
  end if;

  -- 8a. Delivered order (UJ-09). delivered_at is derived from order_status_history.
  if not exists (select 1 from public.orders o where o.idempotency_key = 'staging-fixture-delivered') then
    insert into public.orders
      (id, user_id, status, customer_name, customer_phone, customer_address,
       customer_lat, customer_lng, subtotal, total, shipping_fee, last_status_at,
       idempotency_key, note)
    values
      (v_order_delivered, v_customer, 'delivered', 'STAGING Fixture', '+201000000000',
       jsonb_build_object('formatted', 'STAGING fixture address'), 30.01, 31.01,
       v_price, v_price, 0, now() - interval '1 day',
       'staging-fixture-delivered', 'staging fixture (safe to delete)');

    insert into public.order_items (order_id, product_id, quantity, unit_price, line_total, product_snapshot)
    values (v_order_delivered, v_product, 1, v_price, v_price, '{}'::jsonb);

    insert into public.order_status_history (order_id, previous_status, new_status, reason, created_at)
    values (v_order_delivered, null, 'delivered', 'staging fixture', now() - interval '1 day');

    raise notice 'UJ-09 fixture order id: %', v_order_delivered;
  else
    select o.id into v_order_delivered from public.orders o where o.idempotency_key = 'staging-fixture-delivered';
    raise notice 'UJ-09 fixture order id (existing): %', v_order_delivered;
  end if;

  -- 8b. Pending assignment (UJ-15) on a fresh 'ready' order.
  if not exists (select 1 from public.orders o where o.idempotency_key = 'staging-fixture-assign') then
    insert into public.orders
      (id, user_id, status, customer_name, customer_phone, customer_address,
       customer_lat, customer_lng, subtotal, total, shipping_fee, last_status_at,
       idempotency_key, note)
    values
      (v_order_assign, v_customer, 'ready', 'STAGING Fixture', '+201000000000',
       jsonb_build_object('formatted', 'STAGING fixture address'), 30.01, 31.01,
       v_price, v_price, 0, now(),
       'staging-fixture-assign', 'staging fixture (safe to delete)');

    insert into public.delivery_assignments (id, order_id, driver_id, expires_at)
    values (v_assignment_id, v_order_assign, v_driver, now() + interval '2 days');

    raise notice 'UJ-15 fixture assignment id: %', v_assignment_id;
  else
    select a.id into v_assignment_id
      from public.delivery_assignments a
      join public.orders o on o.id = a.order_id
     where o.idempotency_key = 'staging-fixture-assign'
     order by a.created_at desc
     limit 1;
    if v_assignment_id is not null then
      raise notice 'UJ-15 fixture assignment id (existing): %', v_assignment_id;
    else
      raise notice 'staging fixtures: assignment row missing for the existing assign-order — delete that order and re-run';
    end if;
  end if;
end
$$;
