-- Keep background maintenance from exhausting Nano database resources.
-- This migration is forward-only: it preserves application data and only
-- prunes completed pg_cron execution metadata after a seven-day retention.

create or replace function public.run_embeddings_if_pending()
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public, net, vault
as $$
declare
  request_id bigint;
begin
  if not exists (
    select 1
    from public.products p
    where p.is_active = true
      and p.embedding is null
      and p.embedding_failed_attempts < 5
      and public.product_search_document(
        p."Name_Ar",
        p."Name_En",
        p."Category_Name",
        p."Category_Name_En"
      ) <> ''
    limit 1
  ) then
    return null;
  end if;

  select net.http_post(
    url := 'https://gntpxffonjvnvadjclpl.supabase.co/functions/v1/generate-embeddings',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'cron_secret'
      ),
      'Content-Type',
      'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  ) into request_id;

  return request_id;
end;
$$;

revoke all on function public.run_embeddings_if_pending() from public, anon, authenticated;
grant execute on function public.run_embeddings_if_pending() to service_role;

do $$
declare
  existing_job_id bigint;
begin
  select jobid
  into existing_job_id
  from cron.job
  where jobname = 'generate-embeddings-tick';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'generate-embeddings-tick',
    '*/2 * * * *',
    'select public.run_embeddings_if_pending();'
  );
end;
$$;

create or replace function public.cleanup_completed_cron_history(
  p_retention interval default interval '7 days',
  p_batch_size integer default 5000
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, cron
as $$
declare
  deleted_count integer;
begin
  if p_retention < interval '1 day' then
    raise exception 'cron history retention must be at least one day';
  end if;

  with expired as (
    select details.ctid
    from cron.job_run_details details
    where details.end_time < clock_timestamp() - p_retention
      and details.status in ('succeeded', 'failed')
    order by details.end_time
    limit greatest(1, least(p_batch_size, 10000))
  )
  delete from cron.job_run_details details
  using expired
  where details.ctid = expired.ctid;

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.cleanup_completed_cron_history(interval, integer)
  from public, anon, authenticated;
grant execute on function public.cleanup_completed_cron_history(interval, integer)
  to service_role;

do $$
declare
  existing_job_id bigint;
begin
  select jobid
  into existing_job_id
  from cron.job
  where jobname = 'cleanup-completed-cron-history';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'cleanup-completed-cron-history',
    '23 * * * *',
    'select public.cleanup_completed_cron_history(interval ''7 days'', 5000);'
  );
end;
$$;

-- These pairs were proven identical from pg_index metadata and none backs a
-- constraint. Keep the repository-standard/index-in-use name from each pair.
drop index if exists public.addresses_user_id_idx;
drop index if exists public.loyalty_ledger_user_time_idx;
drop index if exists public.order_items_order_id_idx;
drop index if exists public.idx_products_price;
drop index if exists public.products_code_trgm;
drop index if exists public.products_name_ar_trgm;
drop index if exists public.products_name_en_trgm;
drop index if exists public.product_is_sale_idx;
drop index if exists public.products_barcode_trgm;
drop index if exists public.products_default_sort_idx;
drop index if exists public.products_search_vector_gin;

create index if not exists idx_products_category_counts_covering
  on public.products ("Category_Name", "Category_Name_En")
  include ("Stock")
  where is_active is not false
    and "Category_Name" is not null
    and btrim("Category_Name") <> '';

create or replace function public.get_category_counts()
returns table (
  category_name text,
  category_name_en text,
  product_count bigint,
  in_stock_count bigint
)
language sql
stable
set search_path = public
as $$
  select
    p."Category_Name" as category_name,
    p."Category_Name_En" as category_name_en,
    count(*) as product_count,
    count(*) filter (where coalesce(p."Stock", 0) > 0) as in_stock_count
  from public.products p
  where p.is_active is not false
    and p."Category_Name" is not null
    and btrim(p."Category_Name") <> ''
  group by p."Category_Name", p."Category_Name_En"
  order by product_count desc;
$$;
