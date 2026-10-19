-- Rollback for SEC-012/SEC-014 (session 13, 2026-10-19) - captured from a schema-only pg_dump
-- (ACLs included) taken from production BEFORE the forward migrations were applied.
-- Source dump: pre-sec012-014-schema.sql (bundle 20261019-223318-live).
-- Re-run only if the forward migrations must be undone.

CREATE POLICY "coupon_batches admin all" ON public.coupon_batches TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "coupon_batches public read" ON public.coupon_batches FOR SELECT USING (((is_active = true) AND ((expires_at IS NULL) OR (expires_at > now()))));
CREATE POLICY "coupon_batches: manager all" ON public.coupon_batches TO authenticated USING (public.is_manager()) WITH CHECK (public.is_manager());
CREATE POLICY "coupons: authenticated read active" ON public.coupons FOR SELECT USING (((auth.uid() IS NOT NULL) AND (is_active = true)));
CREATE POLICY "coupons: manager all" ON public.coupons TO authenticated USING (public.is_manager()) WITH CHECK (public.is_manager());
