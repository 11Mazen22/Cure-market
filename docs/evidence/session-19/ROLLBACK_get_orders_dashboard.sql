-- ROLLBACK artifact — the PREVIOUS `get_orders_dashboard()` body, captured
-- 2026-10-21 before session 19 replaced it (applied version
-- 20261021110622 financial_engine_dashboard_rewire).
--
-- To roll back the dashboard rewiring, re-apply exactly this body:
--
--   psql "$DATABASE_URL" -f docs/evidence/session-19/ROLLBACK_get_orders_dashboard.sql
--
-- Why it was replaced (do NOT roll back without a decision):
--   * total_sales summed EVERY order ever placed — the 8 cancelled orders
--     (1,366.50 EGP) counted as sales. In production the old figure was
--     4,285.41 against a true realized revenue of 466.00 (8.2x overstated).
--   * the 4 refunds were ignored.
--   * no branch scope.
--   * an all-time total was shown next to a 30-day chart.
--   * the money totals were returned to the pharmacist role, which must not
--     see them.
--
-- The replacement delegates to public.get_financial_summary() and keeps the
-- same function name and JSON shape, so the admin client keeps working.

CREATE OR REPLACE FUNCTION public.get_orders_dashboard()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (
    public.is_manager()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'pharmacist')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;

  RETURN (
    select json_build_object(
      'total_orders', (
        select count(*)::int from public.orders
      ),
      'total_sales', (
        select coalesce(sum(total), 0)::float from public.orders
      ),
      'orders_by_day', (
        select coalesce(json_agg(d order by d.day), '[]'::json)
        from (
          select
            (created_at at time zone 'Africa/Cairo')::date::text as day,
            count(*)::int                                         as orders,
            coalesce(sum(total), 0)::float                        as sales
          from public.orders
          where created_at >= now() - interval '30 days'
          group by (created_at at time zone 'Africa/Cairo')::date
        ) d
      )
    )
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_orders_dashboard() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.get_orders_dashboard() FROM public, anon;
