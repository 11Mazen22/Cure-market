-- =============================================================================
-- capture_commit_inventory_ddl.sql — repository capture of a remote-only RPC
-- =============================================================================
-- STATUS: APPLIED to production 2026-10-19 (session 13, direct authorized
-- apply) as remote version 20261019195300; canonical row 20261019130000 was
-- reconciled by 20261019210000_reconcile_session13_applied_versions.sql.
-- Post-apply verification: definition md5 unchanged (ccd27efd86e03cc1888a462fd46033cd).
-- This is the R-16 reconciliation for the remote-only `commit_inventory`.
--
-- WHY: `commit_inventory(uuid, uuid, text)` exists in the live project but was created
-- remotely by migration 20261004093004 (recovered only by 20261017200000, which
-- re-created its sibling `commit_checkout_order` but NOT this function). The root
-- migration history never creates it; a stale May-2026 copy exists under
-- `apps/shopper-native/supabase/migrations/` (not the authoritative apply path).
-- Gap effect: a fresh environment built from the root history alone would lack the
-- function that `create-order` (local) and `commit_checkout_order` (recovered) call.
--
-- SOURCE: byte capture of pg_get_functiondef for public.commit_inventory(uuid,uuid,text)
-- from project gntpxffonjvnvadjclpl on 2026-10-19 via a read-only MCP query
-- (remote definition body ~2.79 KB). The body was cross-checked line-for-line against
-- the independent native-side May-2026 copy (logic-identical; only pg_get_functiondef
-- formatting differs). The ACL statements mirror
-- 20261017201000_complete_security_definer_rls_and_acl_hardening.sql (commit_inventory).
--
-- EFFECTS IF APPLIED:
--   * Live project: no-op — CREATE OR REPLACE of the identical function (same signature
--     keeps the same function identity/OID); the ACL statements re-assert identical grants.
--   * Fresh build: restores the missing definition. (Orphaned earlier ACL statements in
--     20261017201000 still require the separate baseline-repair workstream, R-13, before a
--     from-scratch replay can succeed — this file does not by itself make replay safe.)
--
-- Do not edit the body independently; re-capture from the live database instead.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.commit_inventory(p_reservation_id uuid, p_order_id uuid, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_user_id    uuid := auth.uid();
  v_res        public.inventory_reservations%rowtype;
  v_state      public.inventory_state%rowtype;
  v_order_user uuid;
begin
  if p_idempotency_key is null or length(p_idempotency_key) < 16 then
    raise exception using errcode = '22023', message = 'idempotency_key_required';
  end if;

  select * into v_res from public.inventory_reservations
    where id = p_reservation_id for update;
  if not found then
    raise exception using errcode = '23503', message = 'reservation_not_found';
  end if;

  if v_res.user_id <> v_user_id and not public.is_admin() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;

  if v_res.state = 'committed' and v_res.order_id = p_order_id then
    return jsonb_build_object(
      'reservation_id', v_res.id,
      'state',          'committed',
      'order_id',       p_order_id,
      'replay',         true
    );
  end if;
  if v_res.state <> 'reserved' then
    raise exception using errcode = '22023', message = 'state_' || v_res.state || '_not_committable';
  end if;

  select user_id into v_order_user from public.orders where id = p_order_id;
  if not found then
    raise exception using errcode = '23503', message = 'order_not_found';
  end if;
  if v_order_user <> v_res.user_id then
    raise exception using errcode = '22023', message = 'order_user_mismatch';
  end if;

  perform public._inventory_lock(v_res.product_id);
  v_state := public._inventory_ensure_state(v_res.product_id);

  update public.inventory_reservations
     set state        = 'committed',
         committed_at = now(),
         order_id     = p_order_id
   where id = v_res.id;

  update public.inventory_state
     set reserved  = greatest(reserved  - v_res.quantity, 0),
         committed = committed + v_res.quantity
   where product_id = v_res.product_id;

  insert into public.stock_movements (
    product_id, delta_reserved, delta_committed,
    total_after, reserved_after, committed_after,
    kind, reservation_id, actor_id, idempotency_key,
    metadata
  ) values (
    v_res.product_id, -v_res.quantity, v_res.quantity,
    v_state.total,
    greatest(v_state.reserved - v_res.quantity, 0),
    v_state.committed + v_res.quantity,
    'commit', v_res.id, v_user_id, p_idempotency_key,
    jsonb_build_object('order_id', p_order_id)
  );

  return jsonb_build_object(
    'reservation_id', v_res.id,
    'state',          'committed',
    'order_id',       p_order_id,
    'committed',      v_res.quantity,
    'replay',         false
  );
end;
$function$;

-- ACLs — identical to the already-applied hardening migration (idempotent re-assertion).
REVOKE ALL ON FUNCTION public.commit_inventory(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_inventory(uuid, uuid, text) TO authenticated, service_role;
