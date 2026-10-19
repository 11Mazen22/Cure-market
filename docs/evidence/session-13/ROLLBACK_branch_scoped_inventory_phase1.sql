-- Rollback for branch_scoped_inventory_phase1 (session 13, 2026-10-19).
-- Forward migration: supabase/migrations/20261019120000_branch_scoped_inventory_phase1.sql
-- NOTE: steps run in this order (triggers -> functions -> indexes -> FKs -> columns).
-- Dropping the branch_id columns discards any branch attribution stamped after
-- the forward apply; capture the two column distributions first if needed:
--   select branch_id, count(*) from public.inventory_reservations group by 1;
--   select branch_id, count(*) from public.stock_movements group by 1;

drop trigger if exists trg_inventory_reservations_branch on public.inventory_reservations;
drop trigger if exists trg_stock_movements_branch on public.stock_movements;

drop function if exists public.branch_inventory_summary();
drop function if exists public.tg_inventory_reservations_branch();
drop function if exists public.tg_stock_movements_branch();

drop index if exists public.inventory_reservations_branch_idx;
drop index if exists public.stock_movements_branch_created_idx;

alter table public.inventory_reservations drop constraint if exists inventory_reservations_branch_id_fkey;
alter table public.stock_movements drop constraint if exists stock_movements_branch_id_fkey;

alter table public.inventory_reservations drop column if exists branch_id;
alter table public.stock_movements drop column if exists branch_id;

notify pgrst, 'reload schema';
