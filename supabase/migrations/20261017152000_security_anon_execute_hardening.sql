-- Phase B (C1.6 remediation): close anonymous execution on unguarded write paths
-- and restrict guest PII in special_orders.
--
-- Evidence: docs/PHASE_C1.6_ANONYMOUS_EXPOSURE_PREFLIGHT.md
-- Root cause: pg_default_acl grants EXECUTE on new public functions to anon.
-- Forward-only; no schema/DDL changes to tables. Rollback SQL is in the C1.6 report §6.4.

begin;

-- ---------------------------------------------------------------------------
-- Group A — unguarded, anonymous-reachable writers
-- ---------------------------------------------------------------------------

-- Writes delivery_assignments / orders / notifications with no caller check.
-- Cron job 7 invokes it as `authenticated`, so that grant must remain.
revoke execute on function public.auto_dispatch_tick() from public, anon;

-- Destructive DELETE with caller-controlled retention and no caller check.
-- Cron job 9 runs as the function owner (postgres); no application caller exists.
revoke execute on function public.cleanup_stale_driver_locations(integer, integer)
  from public, anon, authenticated;
grant execute on function public.cleanup_stale_driver_locations(integer, integer)
  to service_role;

-- Writes search_sessions for any caller-supplied user_id (no identity binding).
-- `authenticated` is intentionally preserved pending runtime-usage evidence.
revoke execute on function public.append_search_session_query(uuid, text, text)
  from public, anon;

-- ---------------------------------------------------------------------------
-- Group B — defence in depth (already guarded / not callable)
-- ---------------------------------------------------------------------------

-- Guarded by is_admin() -> raises 42501 for anon; the grant is redundant.
revoke execute on function public.expire_stale_reservations(integer) from public, anon;

-- RETURNS trigger with no trigger attached: not callable as an RPC.
revoke execute on function public.guard_order_fulfillment_review()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- RLS — special_orders holds guest PII (name, phone, email, notes) and has no
-- owner column, so it cannot be scoped per-customer. Read and update must be
-- staff-only. INSERT stays available to authenticated submitter flows.
-- ---------------------------------------------------------------------------

drop policy if exists "Allow read access for all users" on public.special_orders;
drop policy if exists "Allow update for authenticated users" on public.special_orders;

create policy "special_orders: staff read"
  on public.special_orders
  for select
  to authenticated
  using (public.is_manager());

create policy "special_orders: staff update"
  on public.special_orders
  for update
  to authenticated
  using (public.is_manager())
  with check (public.is_manager());

commit;
