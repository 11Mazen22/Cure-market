-- =============================================================================
-- branch_scoped_inventory_phase1.sql — Phase 1: branch attribution & reporting
-- =============================================================================
-- STATUS: APPLIED to production 2026-10-19 (session 13, direct authorized
-- apply) as remote version 20261019195201; canonical row 20261019120000 was
-- reconciled by 20261019210000_reconcile_session13_applied_versions.sql.
-- Staging rehearsal (B-02) was bypassed under the session 13 direct-production
-- authorization; rollback: docs/evidence/session-13/ROLLBACK_branch_scoped_inventory_phase1.sql.
--
-- WHY ADDITIVE TRIGGERS, NOT FUNCTION REWRITES: `commit_inventory` and several
-- sibling inventory RPCs have no ROOT repo-side definition (remote-only drift,
-- tracked as B-04; a stale May-2026 native-side copy exists, and the current remote
-- body is captured in 20261019130000_capture_commit_inventory_ddl.sql). Rewriting
-- their bodies from memory would be unsafe.
-- Instead this migration only adds columns + BEFORE INSERT/UPDATE triggers, so
-- every existing writer (commit_inventory, commit_checkout_order,
-- adjust_inventory, release_inventory, rollback_committed_reservation) keeps
-- working unmodified and branch attribution happens in exactly one place.
-- `reserve_inventory` stays branch-agnostic on purpose: a cart hold exists
-- before any delivery address/zone — and therefore branch — is known.
--
-- SCOPE (Phase 1, per docs/BRANCH_AND_INVENTORY_ARCHITECTURE.md):
--   * inventory_reservations.branch_id — stamped when an order commits the
--     reservation (the order already carries its fulfilment branch).
--   * stock_movements.branch_id        — stamped from the reservation's branch,
--     or from the acting staff member's profile branch for movements that have
--     no reservation (manual adjustments).
--   * public.branch_inventory_summary() — staff-only reporting RPC for the
--     admin branches page / branch-level analytics (feature-detected client).
--   TRUE per-branch stock allocation (branch-level `total`) remains Phase 2;
--   this migration does NOT change availability math anywhere.
-- =============================================================================

-- 1. Columns + FKs ------------------------------------------------------------

alter table public.inventory_reservations
  add column if not exists branch_id text;
alter table public.stock_movements
  add column if not exists branch_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.inventory_reservations'::regclass
      and conname  = 'inventory_reservations_branch_id_fkey'
  ) then
    alter table public.inventory_reservations
      add constraint inventory_reservations_branch_id_fkey
      foreign key (branch_id) references public."Branch"(id) on delete set null;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.stock_movements'::regclass
      and conname  = 'stock_movements_branch_id_fkey'
  ) then
    alter table public.stock_movements
      add constraint stock_movements_branch_id_fkey
      foreign key (branch_id) references public."Branch"(id) on delete set null;
  end if;
end
$$;

create index if not exists inventory_reservations_branch_idx
  on public.inventory_reservations (branch_id)
  where branch_id is not null;

create index if not exists stock_movements_branch_created_idx
  on public.stock_movements (branch_id, created_at desc)
  where branch_id is not null;

-- 2. Trigger: reservations inherit the order's fulfilment branch --------------
-- Fires on INSERT and UPDATE (kept trigger-level simple on purpose: UPDATE OF
-- column lists are fragile, and inventory reservation updates are low-volume
-- commit/release flows).

create or replace function public.tg_inventory_reservations_branch()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if new.branch_id is null and new.order_id is not null then
    select o.branch_id into new.branch_id
      from public.orders o
     where o.id = new.order_id;
  end if;
  return new;
end;
$$;

revoke all on function public.tg_inventory_reservations_branch() from public, anon, authenticated;

drop trigger if exists trg_inventory_reservations_branch on public.inventory_reservations;
create trigger trg_inventory_reservations_branch
  before insert or update on public.inventory_reservations
  for each row execute function public.tg_inventory_reservations_branch();

-- 3. Trigger: stock movements inherit branch from reservation or actor --------

create or replace function public.tg_stock_movements_branch()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if new.branch_id is null then
    if new.reservation_id is not null then
      select coalesce(r.branch_id, o.branch_id)
        into new.branch_id
        from public.inventory_reservations r
        left join public.orders o on o.id = r.order_id
       where r.id = new.reservation_id;
    end if;
    if new.branch_id is null and new.actor_id is not null then
      select p.branch_id into new.branch_id
        from public.profiles p
       where p.id = new.actor_id;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.tg_stock_movements_branch() from public, anon, authenticated;

drop trigger if exists trg_stock_movements_branch on public.stock_movements;
create trigger trg_stock_movements_branch
  before insert on public.stock_movements
  for each row execute function public.tg_stock_movements_branch();

-- 4. Reporting RPC: branch_inventory_summary() --------------------------------
-- Staff-only (admin/manager/pharmacist). Returns one JSON row per branch that
-- has reservation/movement/order activity in scope, plus an unassigned bucket.
-- Read-only; changes no availability math.

create or replace function public.branch_inventory_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $$
declare
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_caller and role in ('admin', 'manager', 'pharmacist')
  ) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'branch_id',       b.branch_id,
               'active_holds',    (select count(*) from public.inventory_reservations r
                                     where r.branch_id is not distinct from b.branch_id
                                       and r.state = 'reserved'
                                       and r.expires_at > now()),
               'units_held',      (select coalesce(sum(r.quantity), 0) from public.inventory_reservations r
                                     where r.branch_id is not distinct from b.branch_id
                                       and r.state = 'reserved'
                                       and r.expires_at > now()),
               'committed_lines', (select count(*) from public.inventory_reservations r
                                     where r.branch_id is not distinct from b.branch_id
                                       and r.state = 'committed'),
               'orders_30d',      (select count(*) from public.orders o
                                     where o.branch_id is not distinct from b.branch_id
                                       and o.created_at > now() - interval '30 days'),
               'movements_30d',   (select count(*) from public.stock_movements m
                                     where m.branch_id is not distinct from b.branch_id
                                       and m.created_at > now() - interval '30 days')
             )
             order by b.branch_id nulls last
           )
    from (
      select distinct branch_id from public.inventory_reservations where branch_id is not null
      union
      select distinct branch_id from public.stock_movements where branch_id is not null
      union
      select distinct branch_id from public.orders where branch_id is not null
      union
      select null::text
    ) b(branch_id)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.branch_inventory_summary() from public, anon;
grant execute on function public.branch_inventory_summary() to authenticated, service_role;
