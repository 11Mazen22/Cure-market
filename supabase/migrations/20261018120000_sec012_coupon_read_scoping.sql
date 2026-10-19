-- =============================================================================
-- SEC-012 — Coupon read scoping (enumeration fix)
-- =============================================================================
-- Finding (CONFIRMED via live catalog, 2026-10-18):
--
--   1. Policy "coupons: authenticated read active" (SELECT, roles {public},
--      qual: auth.uid() IS NOT NULL AND is_active = true) allowed ANY
--      signed-in user to enumerate every active coupon code and its discount
--      parameters directly through PostgREST.
--
--   2. Policy "coupon_batches public read" (SELECT, roles {public},
--      qual: is_active = true AND (expires_at IS NULL OR expires_at > now()))
--      exposes active batch metadata to anonymous callers. This policy is
--      NOT created by any tracked migration in supabase/migrations/
--      (remote-only drift, recorded in docs/DATABASE_MIGRATION_RECONCILIATION.md).
--      No client reads public.coupon_batches (static scan 2026-10-18).
--
-- Intended behavior after this migration:
--
--   * Coupon validation remains fully available to shoppers through the
--     SECURITY DEFINER RPC public.validate_coupon(...) (called by the
--     validate-coupon Edge Function and the native client preview).
--   * Staff keep full CRUD via "coupons: manager all" / "coupon_batches
--     admin all" / "coupon_batches: manager all" (roles {authenticated}).
--   * Anonymous access to coupon tables remains blocked (no anon policies).
--
-- Risk of applying: none identified.
--   - Anonymous reads were already denied (qual requires auth.uid()).
--   - Only the authenticated-wide SELECT and the unused public batch read
--     disappear.
--
-- STATUS: APPLIED to production 2026-10-19 (session 13, direct authorized
-- apply) as remote version 20261019194843; canonical row 20261018120000 was
-- reconciled by 20261019210000_reconcile_session13_applied_versions.sql.
-- Rollback: docs/evidence/session-13/ROLLBACK_sec012_policies.sql.
-- Forward-only, no data changes. Review: docs/SECURITY_REMEDIATION_PLAN.md §3.
-- =============================================================================

BEGIN;

DROP POLICY IF EXISTS "coupons: authenticated read active" ON public.coupons;
DROP POLICY IF EXISTS "coupon_batches public read"          ON public.coupon_batches;

COMMIT;

NOTIFY pgrst, 'reload schema';
