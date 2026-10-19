-- =============================================================================
-- 20261019120500_sec014_followup_anon_read_dependencies.sql
-- =============================================================================
-- STATUS: APPLIED to production (session 13, direct authorized apply) as remote
-- versions 20261019194951 (inventory_state dependency) and 20261019195041
-- (search_synonyms dependency) on 2026-10-19. This file consolidates both
-- follow-up steps into canonical local version 20261019120500; the executed
-- SQL is semantically identical (same GRANT statements).
--
-- WHY: SEC-014 (20261018120100) revoked anon's blanket table grants. Two
-- anonymous read paths intentionally survive SEC-014 and depend on grants to
-- objects that already have public-read RLS policies:
--
--   1. public.available_inventory (security_invoker view) reads
--      public.inventory_state, which has policy "inventory_state public read"
--      (qual: true). Without `GRANT SELECT ON public.inventory_state TO anon`,
--      anonymous storefront stock reads fail 42501.
--
--   2. public.search_effective_products (security invoker) reads
--      public.search_synonyms, which has policy "search_synonyms_read"
--      (qual: true). Without `GRANT SELECT ON public.search_synonyms TO anon`,
--      anonymous catalog search fails 42501.
--
-- Scope: only these two objects are re-granted. Post-apply verification showed
-- anon holding exactly 12 SELECT-only objects and 0 sequence privileges.
--
-- RECURRENCE: GRANT is idempotent (existing privilege is a no-op), so replay
-- in a fresh environment is safe.
-- =============================================================================

BEGIN;

GRANT SELECT ON public.inventory_state TO anon;

GRANT SELECT ON public.search_synonyms TO anon;

NOTIFY pgrst, 'reload schema';

COMMIT;
