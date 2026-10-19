-- =============================================================================
-- SEC-014 — Anonymous least-privilege hardening (tables, views, sequences)
-- =============================================================================
-- Finding (CONFIRMED via live catalog, 2026-10-18):
--
--   The `anon` role held arwdDxtm-class grants (INSERT, SELECT, UPDATE,
--   DELETE, TRUNCATE, REFERENCES, TRIGGER) on ~85 tables in `public`, plus
--   USAGE on 5 sequences:
--     integration_events_id_seq, loyalty_point_awards_id_seq,
--     order_items_id_seq, search_events_id_seq, search_synonyms_id_seq.
--
--   Row-level security currently blocks actual data access for almost all of
--   them (their policies require auth.uid()), but the grants violate least
--   privilege and turn any future policy mistake into direct data exposure
--   (e.g. TRUNCATE is never used by PostgREST and must never be held by a
--   client-facing role).
--
-- Fix (verified minimal anonymous surface):
--
--   Revoke ALL anon privileges on public tables/views/sequences, then
--   re-grant only what verified anonymous shopper flows require.
--
--   Evidence — direct client reads (static scan of apps/shopper-web/src and
--   apps/shopper-native/src, 2026-10-18):
--     "Branch"              native branch list / web branch picker
--     products              native catalog + web offers/product pages
--     promotions, promotion_products      web /offers
--     product_reviews, review_helpful_votes, product_review_stats
--                                         web product reviews
--     available_inventory                 native stock reads
--
--   Evidence — anon-executable SECURITY INVOKER RPCs (pg_proc +
--   pg_get_functiondef):
--     resolve_delivery_zone      reads "Branch", "DeliveryZone"
--     get_category_counts        reads products
--     get_featured_products      reads products
--     get_related_products       reads products
--     get_trending_products      reads products
--     get_effective_product      reads product_effective_prices (view)
--     search_effective_products  reads products, product_effective_prices (view)
--   (SECURITY INVOKER functions execute with the caller's privileges, so the
--   relations they read must stay readable by anon.)
--
--   The SECURITY DEFINER catalog/search RPCs (get_catalog_light,
--   search_products, search_products_fuzzy, validate_inventory,
--   get_popular_searches) execute as the owner and are unaffected by anon
--   table grants. Function EXECUTE grants are intentionally untouched.
--
--   No anonymous write path exists: every INSERT/UPDATE/DELETE/ALL policy in
--   public is authenticated-scoped (verified 2026-10-18), and no client code
--   writes any table as anon.
--
-- Risk of applying: limited to the listed anonymous read surface above.
-- Anything else anon could previously reach through PostgREST (if a policy
-- ever allowed it) now fails closed with `permission denied`.
--
-- STATUS: APPLIED to production 2026-10-19 (session 13, direct authorized
-- apply) as remote version 20261019194854; canonical row 20261018120100 was
-- reconciled by 20261019210000_reconcile_session13_applied_versions.sql.
-- Rollback: docs/evidence/session-13/ROLLBACK_sec014_anon_grants.sql.
-- No data is modified. Review + post-apply verification: docs/SECURITY_REMEDIATION_PLAN.md §4.
-- =============================================================================

BEGIN;

-- 1) Strip the entire broad anonymous grant surface.
REVOKE ALL PRIVILEGES ON ALL TABLES    IN SCHEMA public FROM anon;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- 2) Re-grant the verified minimal anonymous storefront surface (SELECT only).
GRANT SELECT ON public."Branch"                 TO anon;
GRANT SELECT ON public."DeliveryZone"           TO anon;
GRANT SELECT ON public.products                 TO anon;
GRANT SELECT ON public.product_effective_prices TO anon;
GRANT SELECT ON public.promotions               TO anon;
GRANT SELECT ON public.promotion_products       TO anon;
GRANT SELECT ON public.product_reviews          TO anon;
GRANT SELECT ON public.review_helpful_votes     TO anon;
GRANT SELECT ON public.product_review_stats     TO anon;
GRANT SELECT ON public.available_inventory      TO anon;

COMMIT;

NOTIFY pgrst, 'reload schema';
