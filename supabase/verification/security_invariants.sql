-- ============================================================================
-- security_invariants.sql — READ-ONLY verification of the security posture
-- documented in docs/SECURITY_REMEDIATION_REPORT.md and
-- docs/FINAL_INDEPENDENT_AUDIT.md (audited 2026-10-17, project gntpxffonjvnvadjclpl).
--
-- EVERY statement is a SELECT. Running this file performs no writes.
-- Expected values are embedded as comments; they were verified live on
-- 2026-10-17. Run after any migration touching functions/policies/grants.
-- ============================================================================

-- 1. `anon`-executable SECURITY DEFINER functions in `public`.
--    EXPECTED (after 20261017201000): exactly these 5 RPCs —
--    get_catalog_light, get_popular_searches, search_products,
--    search_products_fuzzy, validate_inventory
SELECT p.oid::regprocedure AS function_signature
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY 1;

SELECT count(*) AS anon_security_definer_count
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
-- EXPECTED: 5

-- 2. Default privileges for new functions created by `postgres` in `public`.
--    EXPECTED: no anon, no PUBLIC.
SELECT defaclrole::regrole AS grantor, defaclnamespace::regnamespace AS schema,
       defaclobjtype AS obj_type, defaclacl AS acl
FROM pg_default_acl
WHERE defaclnamespace = 'public'::regnamespace
  AND defaclobjtype = 'f';
-- EXPECTED ACL for postgres: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}

-- 3. SECURITY DEFINER, non-extension functions with a mutable search_path in
--    `public`. EXPECTED: 0 rows (both remediated functions pinned
--    `SET search_path = public, pg_temp`).
SELECT p.oid::regprocedure AS function_signature, p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
LEFT JOIN pg_depend d ON d.objid = p.oid AND d.deptype = 'e'
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND d.objid IS NULL
  AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')
ORDER BY 1;

-- 4. Fully-permissive policies on `storage.objects` (role {public}).
--    EXPECTED: only "product-images: public read".
SELECT polname, polcmd, polroles::regrole[] AS roles, pg_get_expr(polqual, polrelid) AS using_expr
FROM pg_policy
WHERE polrelid = 'storage.objects'::regclass
  AND polroles = '{0}'::oid[];

-- 5. Blocking foreign keys on auth.users(id).
--    EXPECTED: 0.
SELECT conrelid::regclass AS table_name, conname, confdeltype
FROM pg_constraint
WHERE confrelid = 'auth.users'::regclass
  AND contype = 'f'
  AND confdeltype IN ('a', 'r');

-- 6. Cron containment: jobs that must remain inactive are 6,7,9,10,11.
SELECT jobid, jobname, active, schedule
FROM cron.job
ORDER BY jobid;

-- 7. Legacy role target on public-schema policies (INFORMATIONAL; audited 111
--    at 2026-10-17 — bodies use inline profiles subqueries and were verified
--    anon-safe; tracked as SEC-015 documentation debt).
SELECT count(*) AS public_role_policies_in_public_schema
FROM pg_policy p
JOIN pg_class c ON c.oid = p.polrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND p.polroles = '{0}'::oid[];

-- 8. Direct table grants held by `anon` in public (INFORMATIONAL; audited ~85
--    tables including TRUNCATE-class privileges; not PostgREST-reachable;
--    tracked as SEC-014 defense-in-depth debt — fix requires authorization).
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'anon' AND table_schema = 'public'
ORDER BY table_name, privilege_type;

-- 9. SEC-012 finding reference: `coupons` read access.
--    EXPECTED (open finding): a policy allowing role `authenticated` to read
--    active coupon rows. Re-check after any coupon-policy migration.
SELECT polname, polcmd, polroles::regrole[] AS roles, pg_get_expr(polqual, polrelid) AS using_expr
FROM pg_policy
WHERE polrelid = 'public.coupons'::regclass;

-- 10. Function bodies that must keep their internal authorization gates
--     (SEC-002/003/004/005). Spot-check that the guards are present.
SELECT p.oid::regprocedure AS fn,
       pg_get_functiondef(p.oid) LIKE '%is_manager%' AS mentions_is_manager,
       pg_get_functiondef(p.oid) LIKE '%auth.uid()%' AS mentions_auth_uid
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('broadcast_notification','reserve_inventory','notification_unread_count','is_manager','has_permission')
ORDER BY 1;
-- EXPECTED: broadcast_notification → mentions_is_manager = true;
--           reserve_inventory → mentions_auth_uid = true;
--           notification_unread_count → mentions_auth_uid = true.

-- NOTE: `process-return` verify_jwt=true is an Edge Function setting and is NOT
-- queryable through SQL. Verify with:
--   npx supabase functions list --project-ref <ref> -o json
-- EXPECTED: slug process-return, status ACTIVE, verify_jwt true (audited v8).
