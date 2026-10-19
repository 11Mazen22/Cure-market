-- Session 14 — repair the anonymous storefront catalog contract.
--
-- Live defect (2026-10-20): public.get_catalog_light() referenced lowercase
-- columns (p.code, p.barcode, p.name, p.price, p.category_id, ...) that do
-- not exist on the legacy public.products table. The table exposes the
-- historical mixed-case columns ("Code", "Barcode", "Name", "Name_Ar",
-- "Name_En", "Price", "Stock", "Category", "Category_Name",
-- "Category_Name_En"). Anonymous calls therefore failed with
--   HTTP 400 / 42703: column p.code does not exist
-- and leaked schema hints to unauthenticated callers, breaking UJ-01
-- (anonymous catalog browse) and the staging smoke contract.
--
-- Repair: re-implement the same declared response contract using the
-- column patterns already proven by public.search_products() (the live,
-- working catalog search RPC), keeping SECURITY DEFINER + pinned
-- search_path and the established anon/authenticated EXECUTE ACL.
--
-- Behaviour: active products only, ordered by category then name; stock
-- mirrors products."Stock" exactly as search_products does. Read-only.
--
-- Rollback: docs/evidence/session-14/ROLLBACK_get_catalog_light.sql

create or replace function public.get_catalog_light()
returns table (
  id text,
  code text,
  barcode text,
  name text,
  name_ar text,
  name_en text,
  price numeric,
  stock numeric,
  is_active boolean,
  in_stock boolean,
  category_id text,
  category_name_ar text,
  category_name_en text,
  image_url text
)
language sql
security definer
set search_path to 'public'
as $fn$
  select
    p.id::text,
    p."Code",
    p."Barcode",
    p."Name",
    p."Name_Ar",
    p."Name_En",
    p."Price",
    coalesce(p."Stock", 0)::numeric,
    p.is_active,
    coalesce(p."Stock", 0) > 0,
    p."Category",
    p."Category_Name",
    p."Category_Name_En",
    p.image_url
  from public.products p
  where p.is_active = true
  order by p."Category", p."Name"
$fn$;

revoke all on function public.get_catalog_light() from public;
grant execute on function public.get_catalog_light() to anon, authenticated, service_role;
