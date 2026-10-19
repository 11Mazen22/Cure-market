-- =============================================================================
-- 20261019210000_reconcile_session13_applied_versions.sql
-- =============================================================================
-- STATUS: APPLIED to production (session 13, 2026-10-19).
--
-- WHY: session 13 applied repository migrations directly to the production
-- project through the management API. That channel records schema_migrations
-- rows under the *apply time* (e.g. 20261019194843), not under the repository
-- file version (e.g. 20261018120000). The repository versions therefore have
-- no remote rows, and a future `supabase db push` would attempt to re-apply
-- them. This migration forwards the exact statements recorded for the applied
-- rows into canonical rows keyed by the repository file version.
--
-- It is replay-safe: every insert uses `on conflict (version) do nothing`, and
-- the source rows (apply-time versions) are left in place as the audit trail.
--
-- Mapping (apply-time row -> repository file):
--   20261019194843  -> 20261018120000_sec012_coupon_read_scoping.sql
--   20261019194854  -> 20261018120100_sec014_anon_least_privilege.sql
--   20261019194951 + 20261019195041
--                   -> 20261019120500_sec014_followup_anon_read_dependencies.sql
--   20261019195201  -> 20261019120000_branch_scoped_inventory_phase1.sql
--   20261019195300  -> 20261019130000_capture_commit_inventory_ddl.sql
--   20261019091555  -> 20261019140000_repair_return_eligibility_body_drift.sql
--
-- Verifying (read-only):
--   select version, name from supabase_migrations.schema_migrations
--   where version in ('20261018120000','20261018120100','20261019120000',
--                     '20261019120500','20261019130000','20261019140000');
-- =============================================================================

BEGIN;

-- 1. SEC-012 coupon read scoping (applied 20261019194843)
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
SELECT '20261018120000', 'sec012_coupon_read_scoping', statements
FROM supabase_migrations.schema_migrations
WHERE version = '20261019194843'
ON CONFLICT (version) DO NOTHING;

-- 2. SEC-014 anonymous least privilege (applied 20261019194854)
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
SELECT '20261018120100', 'sec014_anon_least_privilege', statements
FROM supabase_migrations.schema_migrations
WHERE version = '20261019194854'
ON CONFLICT (version) DO NOTHING;

-- 3. SEC-014 follow-up anon read dependencies (applied in two parts:
--    20261019194951 + 20261019195041; concatenated in application order)
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
SELECT '20261019120500', 'sec014_followup_anon_read_dependencies',
       coalesce((SELECT statements FROM supabase_migrations.schema_migrations
                 WHERE version = '20261019194951'), '{}'::text[]) ||
       coalesce((SELECT statements FROM supabase_migrations.schema_migrations
                 WHERE version = '20261019195041'), '{}'::text[])
ON CONFLICT (version) DO NOTHING;

-- 4. Branch-scoped inventory phase 1 (applied 20261019195201)
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
SELECT '20261019120000', 'branch_scoped_inventory_phase1', statements
FROM supabase_migrations.schema_migrations
WHERE version = '20261019195201'
ON CONFLICT (version) DO NOTHING;

-- 5. Capture commit_inventory DDL (applied 20261019195300)
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
SELECT '20261019130000', 'capture_commit_inventory_ddl', statements
FROM supabase_migrations.schema_migrations
WHERE version = '20261019195300'
ON CONFLICT (version) DO NOTHING;

-- 6. Repair return-eligibility body drift (applied 20261019091555)
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
SELECT '20261019140000', 'repair_return_eligibility_body_drift', statements
FROM supabase_migrations.schema_migrations
WHERE version = '20261019091555'
ON CONFLICT (version) DO NOTHING;

COMMIT;
