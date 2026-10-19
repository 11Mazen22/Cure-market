-- Rollback for supabase/migrations/20261019220000_fix_get_catalog_light_storefront_contract.sql
-- Restores the exact pre-session-14 definition captured live on 2026-10-20
-- (which was broken: referenced lowercase columns absent from public.products).
-- Apply only to undo the repair; the restored state reproduces HTTP 400 / 42703
-- for anonymous callers.

create or replace function public.get_catalog_light()
returns table(id text, code text, barcode text, name text, name_ar text, name_en text, price numeric, stock numeric, is_active boolean, in_stock boolean, category_id text, category_name_ar text, category_name_en text, image_url text)
language sql
security definer
set search_path to 'public'
as $function$
  SELECT
    p.id,
    p.code,
    p.barcode,
    p.name,
    p.name_ar,
    p.name_en,
    p.price,
    COALESCE(i.available, 0) as stock,
    p.is_active,
    COALESCE(i.available, 0) > 0 as in_stock,
    p.category_id,
    p.category_name_ar,
    p.category_name_en,
    p.image_url
  FROM public.products p
  LEFT JOIN public.inventory i ON i.product_id = p.id
  WHERE p.is_active = true
  ORDER BY p.category_id, p.name;
$function$;

revoke all on function public.get_catalog_light() from public;
grant execute on function public.get_catalog_light() to anon, authenticated, service_role;
