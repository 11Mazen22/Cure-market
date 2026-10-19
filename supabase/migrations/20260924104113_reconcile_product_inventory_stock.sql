-- Keep the legacy catalog stock column and the reservation ledger consistent.
-- inventory_state is the reservation source of truth; products."Stock" is the
-- available quantity exposed to catalog clients.

create or replace function public.sync_inventory_state_from_product_stock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  -- fn_sync_product_stock mirrors inventory_state back into products. Avoid
  -- recursively writing the same value into inventory_state in that path.
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  insert into public.inventory_state (
    product_id,
    total,
    reserved,
    committed
  )
  values (
    new.id::text,
    greatest(coalesce(new."Stock", 0)::integer, 0),
    0,
    0
  )
  on conflict (product_id) do update
  set total =
    greatest(coalesce(new."Stock", 0)::integer, 0)
    + public.inventory_state.reserved
    + public.inventory_state.committed;

  return new;
end;
$$;

drop trigger if exists trg_products_sync_inventory_stock on public.products;
create trigger trg_products_sync_inventory_stock
after insert or update of "Stock" on public.products
for each row
execute function public.sync_inventory_state_from_product_stock();

revoke all on function public.sync_inventory_state_from_product_stock()
  from public, anon, authenticated;

-- Bounded repair helper. It derives counters from reservation history, locks
-- only the selected ledger rows, and preserves the catalog's current available
-- quantity while rebuilding total = available + reserved + committed.
create or replace function public.reconcile_product_inventory_stock(
  p_batch_size integer default 500
)
returns integer
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_updated integer;
begin
  with actual as (
    select
      r.product_id,
      coalesce(sum(r.quantity) filter (
        where r.state = 'reserved'
          and r.expires_at >= clock_timestamp()
      ), 0)::integer as reserved,
      coalesce(sum(r.quantity) filter (
        where r.state = 'committed'
      ), 0)::integer as committed
    from public.inventory_reservations r
    group by r.product_id
  ),
  targets as (
    select
      i.product_id,
      greatest(coalesce(p."Stock", 0)::integer, 20) as available,
      coalesce(a.reserved, 0) as reserved,
      coalesce(a.committed, 0) as committed
    from public.inventory_state i
    join public.products p on p.id::text = i.product_id
    left join actual a on a.product_id = i.product_id
    where i.reserved <> coalesce(a.reserved, 0)
       or i.committed <> coalesce(a.committed, 0)
       or i.total <> (
         greatest(coalesce(p."Stock", 0)::integer, 20)
         + coalesce(a.reserved, 0)
         + coalesce(a.committed, 0)
       )
    order by i.product_id
    limit greatest(1, least(coalesce(p_batch_size, 500), 1000))
    for update of i skip locked
  ),
  repaired as (
    update public.inventory_state i
    set
      total = targets.available + targets.reserved + targets.committed,
      reserved = targets.reserved,
      committed = targets.committed
    from targets
    where i.product_id = targets.product_id
    returning i.product_id
  )
  select count(*) into v_updated from repaired;

  return v_updated;
end;
$$;

revoke all on function public.reconcile_product_inventory_stock(integer)
  from public, anon, authenticated;
grant execute on function public.reconcile_product_inventory_stock(integer)
  to service_role;
