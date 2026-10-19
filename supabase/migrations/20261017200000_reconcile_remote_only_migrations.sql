-- =============================================================================
-- Migration: 20261017200000_reconcile_remote_only_migrations.sql
-- Purpose:   Forward, idempotent reconciliation of the 7 historical remote-only
--            migrations recorded in supabase_migrations.schema_migrations on the
--            authorized live project (gntpxffonjvnvadjclpl) that were absent from
--            local supabase/migrations/:
--
--   1. 20261001091651 (20261012000000_edge_only_driver_location_writes)
--      Source: Verbatim SQL recovered from supabase_migrations.schema_migrations.statements
--      Effect: Revokes direct INSERT on public.driver_locations from anon/authenticated
--              and drops policy "driver_locations: driver insert own".
--
--   2. 20261001173949 (customer_order_reports)
--      Source: Verbatim SQL recovered from supabase_migrations.schema_migrations.statements
--              + live pg_catalog verification.
--      Effect: Creates public.customer_order_reports, public.customer_order_report_staff_notes,
--              indexes, RLS policies, storage bucket 'customer-order-reports' + policies,
--              RPCs submit_customer_order_report & review_customer_order_report, and
--              adds customer_order_reports to supabase_realtime publication.
--
--   3. 20261004092530 (temporary_cutover_pause_20261004)
--      Source: Verbatim SQL recovered from supabase_migrations.schema_migrations.statements
--      Effect: Ephemeral cutover pause trigger (subsequently removed by 20261004143225).
--              Recorded for historical audit; net schema effect is zero.
--
--   4. 20261004093004 (20261003103744_complete_delivery_review_workflows)
--      Source: Verbatim SQL recovered from supabase_migrations.schema_migrations.statements
--              + live pg_catalog verification.
--      Effect: Creates delivery_issue_events, prescription_review_history,
--              mark_delivery_arrival, customer_can_read_delivery_fix,
--              report_delivery_issue, staff_handle_delivery_issue,
--              resolve_delivery_issue, guard_prescription_review_workflow,
--              audit_prescription_review_workflow, guard_fulfillment_prescription_link,
--              manual_assign_driver, review_prescription, admin_order_timeline.
--
--   5. 20261004143225 (release_temporary_cutover_pause_20261004)
--      Source: Verbatim SQL recovered from supabase_migrations.schema_migrations.statements
--      Effect: Drops temporary cutover pause triggers and function cutover_pause_20261004().
--
--   6. 20261004154138 (filter_ranked_driver_roles)
--      Source: Verbatim SQL recovered from supabase_migrations.schema_migrations.statements
--              + live pg_proc verification.
--      Effect: Updates public.rank_available_drivers(uuid) to filter by p.role = 'driver'.
--
--   7. 20261013000000 (retire_prescription_order_gating)
--      Source: Reconstructed from live pg_proc and pg_trigger catalogs (statements column NULL).
--      Effect: Retires prescription order gating trigger guard_order_required_prescription on
--              public.orders and updates public.commit_checkout_order to its live definition.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Reconcile 20261001091651: Edge-only driver_locations writes
-- -----------------------------------------------------------------------------
REVOKE INSERT ON TABLE public.driver_locations FROM anon, authenticated;
DROP POLICY IF EXISTS "driver_locations: driver insert own" ON public.driver_locations;

-- -----------------------------------------------------------------------------
-- 2. Reconcile 20261001173949: Customer Order Reports & Staff Notes
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_order_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  request_id uuid NOT NULL,
  category text NOT NULL CHECK (category IN ('DELIVERY_DELAY','WRONG_ITEM','MISSING_ITEM','DAMAGED_ITEM','PAYMENT','OTHER')),
  customer_note text CHECK (length(customer_note) <= 2000),
  evidence_path text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, request_id),
  CHECK (evidence_path IS NULL OR owner_id IS NULL OR evidence_path ~ ('^' || owner_id::text || '/' || order_id::text || '/' || request_id::text || '\\.(jpg|png|webp)$'))
);

CREATE INDEX IF NOT EXISTS customer_order_reports_order_idx ON public.customer_order_reports(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS customer_order_reports_owner_idx ON public.customer_order_reports(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS customer_order_reports_evidence_idx ON public.customer_order_reports(evidence_path) WHERE evidence_path IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.customer_order_report_staff_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.customer_order_reports(id) ON DELETE RESTRICT,
  staff_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  request_id uuid NOT NULL,
  previous_status text NOT NULL,
  new_status text NOT NULL,
  internal_note text NOT NULL CHECK (length(trim(internal_note)) BETWEEN 3 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, request_id)
);

CREATE INDEX IF NOT EXISTS customer_order_report_staff_notes_report_idx ON public.customer_order_report_staff_notes(report_id, created_at);

ALTER TABLE public.customer_order_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_order_report_staff_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.customer_order_reports, public.customer_order_report_staff_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_order_reports, public.customer_order_report_staff_notes TO authenticated;
GRANT ALL ON public.customer_order_reports, public.customer_order_report_staff_notes TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'customer_order_reports' AND policyname = 'customer_reports_owner_or_staff_read'
  ) THEN
    CREATE POLICY customer_reports_owner_or_staff_read ON public.customer_order_reports FOR SELECT TO authenticated
      USING ((owner_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.user_id = (SELECT auth.uid())))
        OR (SELECT public.current_app_role(auth.uid())) IN ('admin','manager','pharmacist'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'customer_order_report_staff_notes' AND policyname = 'customer_report_internal_staff_read'
  ) THEN
    CREATE POLICY customer_report_internal_staff_read ON public.customer_order_report_staff_notes FOR SELECT TO authenticated
      USING ((SELECT public.current_app_role(auth.uid())) IN ('admin','manager','pharmacist'));
  END IF;
END $$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('customer-order-reports', 'customer-order-reports', false, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'customer_report_evidence_upload'
  ) THEN
    CREATE POLICY customer_report_evidence_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (
      bucket_id = 'customer-order-reports'
      AND split_part(name,'/',1) = (SELECT auth.uid())::text
      AND name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.(jpg|png|webp)$'
      AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id::text = split_part(name,'/',2) AND o.user_id = (SELECT auth.uid()))
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'customer_report_evidence_read'
  ) THEN
    CREATE POLICY customer_report_evidence_read ON storage.objects FOR SELECT TO authenticated USING (
      bucket_id = 'customer-order-reports'
      AND ((split_part(name,'/',1) = (SELECT auth.uid())::text AND EXISTS (
        SELECT 1 FROM public.orders o WHERE o.id::text = split_part(name,'/',2) AND o.user_id = (SELECT auth.uid())
      )) OR ((SELECT public.current_app_role(auth.uid())) IN ('admin','manager','pharmacist') AND EXISTS (
        SELECT 1 FROM public.customer_order_reports r WHERE r.evidence_path = name
      )))
    );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.submit_customer_order_report(
  p_order_id uuid, p_request_id uuid, p_category text, p_customer_note text DEFAULT NULL, p_evidence_path text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_report public.customer_order_reports%rowtype;
  v_note text := nullif(trim(p_customer_note),'');
  v_evidence text := nullif(trim(p_evidence_path),'');
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id=p_order_id AND user_id=v_uid) THEN RAISE EXCEPTION 'order_not_found'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'request_id_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || p_request_id::text,0));
  SELECT * INTO v_report FROM public.customer_order_reports WHERE owner_id=v_uid AND request_id=p_request_id;
  IF FOUND THEN
    IF v_report.order_id IS DISTINCT FROM p_order_id OR v_report.category IS DISTINCT FROM p_category
      OR v_report.customer_note IS DISTINCT FROM v_note OR v_report.evidence_path IS DISTINCT FROM v_evidence THEN
      RAISE EXCEPTION 'idempotency_conflict';
    END IF;
    RETURN to_jsonb(v_report);
  END IF;
  IF p_category IS NULL OR p_category NOT IN ('DELIVERY_DELAY','WRONG_ITEM','MISSING_ITEM','DAMAGED_ITEM','PAYMENT','OTHER') THEN RAISE EXCEPTION 'invalid_report_category'; END IF;
  IF length(v_note)>2000 THEN RAISE EXCEPTION 'report_note_too_long'; END IF;
  IF v_evidence IS NOT NULL AND (
    v_evidence !~ ('^' || v_uid::text || '/' || p_order_id::text || '/' || p_request_id::text || '\\.(jpg|png|webp)$')
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='customer-order-reports' AND name=v_evidence)
  ) THEN RAISE EXCEPTION 'report_evidence_unavailable'; END IF;
  INSERT INTO public.customer_order_reports(order_id,owner_id,request_id,category,customer_note,evidence_path)
    VALUES(p_order_id,v_uid,p_request_id,p_category,v_note,v_evidence) RETURNING * INTO v_report;
  RETURN to_jsonb(v_report);
END;
$$;

CREATE OR REPLACE FUNCTION public.review_customer_order_report(
  p_report_id uuid, p_request_id uuid, p_status text, p_internal_note text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_report public.customer_order_reports%rowtype;
  v_audit public.customer_order_report_staff_notes%rowtype;
BEGIN
  IF v_uid IS NULL OR coalesce(public.current_app_role(v_uid)::text,'') NOT IN ('admin','manager','pharmacist') THEN RAISE EXCEPTION 'staff_required'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'request_id_required'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('open','in_review','resolved') THEN RAISE EXCEPTION 'invalid_report_status'; END IF;
  IF p_internal_note IS NULL OR length(trim(p_internal_note)) NOT BETWEEN 3 AND 2000 THEN RAISE EXCEPTION 'staff_reason_required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || p_request_id::text,0));
  SELECT * INTO v_report FROM public.customer_order_reports WHERE id=p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'report_not_found'; END IF;
  SELECT * INTO v_audit FROM public.customer_order_report_staff_notes WHERE staff_id=v_uid AND request_id=p_request_id;
  IF FOUND THEN
    IF v_audit.report_id IS DISTINCT FROM p_report_id OR v_audit.new_status IS DISTINCT FROM p_status OR v_audit.internal_note IS DISTINCT FROM trim(p_internal_note) THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
    RETURN to_jsonb(v_report);
  END IF;
  IF v_report.status='resolved' AND p_status<>'resolved' THEN RAISE EXCEPTION 'report_already_resolved'; END IF;
  INSERT INTO public.customer_order_report_staff_notes(report_id,staff_id,request_id,previous_status,new_status,internal_note)
    VALUES(p_report_id,v_uid,p_request_id,v_report.status,p_status,trim(p_internal_note));
  UPDATE public.customer_order_reports SET status=p_status,updated_at=now() WHERE id=p_report_id RETURNING * INTO v_report;
  RETURN to_jsonb(v_report);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_customer_order_report(uuid,uuid,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_customer_order_report(uuid,uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_customer_order_report(uuid,uuid,text,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.review_customer_order_report(uuid,uuid,text,text) TO authenticated, service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'customer_order_reports'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.customer_order_reports;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Reconcile 20261004093004 & 20261013000000: Delivery/Review Workflows &
--    Advisory Prescription Checkout
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_delivery_arrival(
  p_assignment_id uuid, p_stage text, p_lat numeric, p_lng numeric
) RETURNS public.delivery_assignments
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, public AS $$
DECLARE
  a public.delivery_assignments; o public.orders; stop_lat double precision; stop_lng double precision;
  ping public.driver_locations; distance_m double precision; order_id_value uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='driver') THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE='42501';
  END IF;
  IF p_stage IS NULL OR p_stage NOT IN ('pharmacy','customer')
    OR p_lat IS NULL OR p_lng IS NULL OR NOT (p_lat BETWEEN -90 AND 90) OR NOT (p_lng BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'invalid_arrival_location' USING ERRCODE='22023';
  END IF;
  SELECT order_id INTO order_id_value FROM public.delivery_assignments WHERE id=p_assignment_id AND driver_id=auth.uid();
  IF order_id_value IS NULL THEN RAISE EXCEPTION 'assignment_not_found' USING ERRCODE='P0002'; END IF;
  -- All lifecycle RPCs lock order before assignment.
  SELECT * INTO o FROM public.orders WHERE id=order_id_value FOR UPDATE;
  SELECT * INTO a FROM public.delivery_assignments WHERE id=p_assignment_id FOR UPDATE;
  IF o.assigned_driver_id IS DISTINCT FROM auth.uid() OR a.driver_id IS DISTINCT FROM auth.uid()
    OR a.response_status <> 'accepted' OR a.superseded_at IS NOT NULL
    OR a.assignment_kind NOT IN ('assigned','reassigned') OR o.status::text NOT IN ('driver_accepted','out_for_delivery') THEN
    RAISE EXCEPTION 'assignment_not_active' USING ERRCODE='22023';
  END IF;
  -- Genuine milestone replay is a no-op, including a delayed pharmacy retry after pickup.
  IF (p_stage='pharmacy' AND a.arrived_at_pharmacy IS NOT NULL)
    OR (p_stage='customer' AND a.arrived_at_customer IS NOT NULL) THEN RETURN a; END IF;
  IF p_stage='pharmacy' THEN
    IF o.status::text <> 'driver_accepted' OR a.picked_up_at IS NOT NULL THEN
      RAISE EXCEPTION 'invalid_arrival_stage' USING ERRCODE='22023'; END IF;
    SELECT b.lat,b.lng INTO stop_lat,stop_lng FROM public."Branch" b WHERE b.id=o.branch_id;
  ELSE
    IF o.status::text <> 'out_for_delivery' OR a.picked_up_at IS NULL THEN
      RAISE EXCEPTION 'invalid_arrival_stage' USING ERRCODE='22023'; END IF;
    stop_lat:=o.customer_lat; stop_lng:=o.customer_lng;
  END IF;
  IF stop_lat IS NULL OR stop_lng IS NULL OR NOT (stop_lat BETWEEN -90 AND 90) OR NOT (stop_lng BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'destination_unavailable' USING ERRCODE='22023'; END IF;
  SELECT * INTO ping FROM public.driver_locations
    WHERE order_id=o.id AND driver_id=auth.uid() AND captured_at >= a.responded_at
    ORDER BY captured_at DESC,created_at DESC LIMIT 1;
  IF ping.id IS NULL OR ping.captured_at < now()-interval '30 seconds'
    OR ping.captured_at > now()+interval '5 seconds' OR ping.accuracy_meters IS NULL
    OR NOT (ping.accuracy_meters BETWEEN 0 AND 100) THEN
    RAISE EXCEPTION 'fresh_accurate_gps_required' USING ERRCODE='22023'; END IF;
  -- Coordinates supplied to the legacy signature must match the validated Edge fix.
  IF public.haversine_km(p_lat::double precision,p_lng::double precision,ping.lat,ping.lng)*1000 > 5 THEN
    RAISE EXCEPTION 'arrival_fix_mismatch' USING ERRCODE='22023'; END IF;
  distance_m:=public.haversine_km(ping.lat,ping.lng,stop_lat,stop_lng)*1000;
  IF distance_m > 200 THEN
    RAISE EXCEPTION 'too_far_from_destination' USING ERRCODE='22023', HINT='too_far_from_destination'; END IF;
  UPDATE public.delivery_assignments SET
    arrived_at_pharmacy=CASE WHEN p_stage='pharmacy' THEN now() ELSE arrived_at_pharmacy END,
    arrived_at_customer=CASE WHEN p_stage='customer' THEN now() ELSE arrived_at_customer END
    WHERE id=a.id RETURNING * INTO a;
  RETURN a;
END $$;

-- No customer may query pre-pickup, superseded-driver or terminal GPS directly.
-- Customers cannot SELECT the private assignment ledger; ownership is checked
-- inside this definer helper before reading it.
CREATE OR REPLACE FUNCTION public.customer_can_read_delivery_fix(p_order_id uuid,p_driver_id uuid,p_captured_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.orders o JOIN public.delivery_assignments a ON a.order_id=o.id
  WHERE o.id=p_order_id AND o.user_id=auth.uid() AND o.status::text='out_for_delivery'
   AND o.assigned_driver_id=p_driver_id AND a.driver_id=p_driver_id
   AND a.assignment_kind IN ('assigned','reassigned') AND a.response_status='accepted'
   AND a.superseded_at IS NULL AND a.picked_up_at IS NOT NULL AND a.delivered_at IS NULL
   AND p_captured_at>=greatest(a.responded_at,a.picked_up_at))
$$;
REVOKE ALL ON FUNCTION public.customer_can_read_delivery_fix(uuid,uuid,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.customer_can_read_delivery_fix(uuid,uuid,timestamptz) TO authenticated;
DROP POLICY IF EXISTS "driver_locations: customer select own order" ON public.driver_locations;
CREATE POLICY "driver_locations: customer select own order" ON public.driver_locations FOR SELECT TO authenticated
USING(public.customer_can_read_delivery_fix(order_id,driver_id,captured_at));

CREATE TABLE IF NOT EXISTS public.delivery_issue_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid NOT NULL REFERENCES public.delivery_issues(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  status text NOT NULL CHECK (status IN ('open','acknowledged','resolved')),
  note text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.delivery_issue_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS delivery_issue_events_authorized_read ON public.delivery_issue_events;
CREATE POLICY delivery_issue_events_authorized_read ON public.delivery_issue_events FOR SELECT TO authenticated
USING (EXISTS(SELECT 1 FROM public.delivery_issues i WHERE i.id=issue_id AND i.driver_id=(SELECT auth.uid()))
 OR EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.role IN ('admin','manager','pharmacist')));
REVOKE ALL ON public.delivery_issue_events FROM anon,authenticated;
GRANT SELECT ON public.delivery_issue_events TO authenticated;

-- Keep legacy rows exactly as-is; serialize new report creation against the order.
CREATE OR REPLACE FUNCTION public.report_delivery_issue(
 p_order_id uuid,p_reason_code text,p_note text DEFAULT NULL,p_photo_path text DEFAULT NULL
) RETURNS public.delivery_issues LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public AS $$
DECLARE o public.orders; i public.delivery_issues;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='driver') THEN
   RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE='42501'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=p_order_id FOR UPDATE;
 IF o.id IS NULL OR o.assigned_driver_id IS DISTINCT FROM auth.uid()
   OR o.status::text NOT IN ('driver_accepted','out_for_delivery') OR NOT EXISTS(
     SELECT 1 FROM public.delivery_assignments a WHERE a.order_id=o.id AND a.driver_id=auth.uid()
      AND a.assignment_kind IN ('assigned','reassigned') AND a.response_status='accepted' AND a.superseded_at IS NULL
   ) THEN RAISE EXCEPTION 'active_assignment_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.delivery_issues WHERE order_id=o.id AND driver_id=auth.uid()
   AND status IN ('open','acknowledged') ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF i.id IS NOT NULL THEN RETURN i; END IF;
 IF p_reason_code IS NULL OR p_reason_code NOT IN ('customer_unreachable','wrong_address','customer_refused',
   'item_damaged','item_missing','access_issue','vehicle_breakdown','other') OR length(coalesce(p_note,''))>2000 THEN
   RAISE EXCEPTION 'invalid_issue_report' USING ERRCODE='22023'; END IF;
 IF p_photo_path IS NOT NULL AND (
   split_part(p_photo_path,'/',1)<>auth.uid()::text OR split_part(p_photo_path,'/',2)<>o.id::text
   OR p_photo_path LIKE '%..%' OR position(chr(92) in p_photo_path)>0
   OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='delivery-issue-photos' AND name=p_photo_path)
 ) THEN RAISE EXCEPTION 'invalid_issue_evidence' USING ERRCODE='22023'; END IF;
 INSERT INTO public.delivery_issues(order_id,driver_id,reason_code,note,photo_url)
 VALUES(o.id,auth.uid(),p_reason_code,nullif(btrim(p_note),''),p_photo_path) RETURNING * INTO i;
 INSERT INTO public.delivery_issue_events(issue_id,actor_id,status,note) VALUES(i.id,auth.uid(),'open',i.note);
 RETURN i;
END $$;
-- Direct INSERT/UPDATE would bypass atomic duplicate handling and staff audit.
DROP POLICY IF EXISTS "delivery_issues: driver insert own" ON public.delivery_issues;
REVOKE INSERT,UPDATE,DELETE ON public.delivery_issues FROM authenticated,anon;

CREATE OR REPLACE FUNCTION public.staff_handle_delivery_issue(p_issue_id uuid,p_status text,p_note text)
RETURNS public.delivery_issues LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public AS $$
DECLARE i public.delivery_issues;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role IN ('admin','manager','pharmacist')) THEN
   RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE='42501'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('acknowledged','resolved') OR length(btrim(coalesce(p_note,'')))<3 OR length(p_note)>2000 THEN
   RAISE EXCEPTION 'resolution_note_required' USING ERRCODE='22023'; END IF;
 SELECT * INTO i FROM public.delivery_issues WHERE id=p_issue_id FOR UPDATE;
 IF i.id IS NULL THEN RAISE EXCEPTION 'issue_not_found' USING ERRCODE='P0002'; END IF;
 IF i.status=p_status THEN RETURN i; END IF;
 IF i.status='resolved' THEN RAISE EXCEPTION 'issue_already_resolved' USING ERRCODE='22023'; END IF;
 UPDATE public.delivery_issues SET status=p_status,
   resolved_by=CASE WHEN p_status='resolved' THEN auth.uid() ELSE NULL END,
   resolved_at=CASE WHEN p_status='resolved' THEN now() ELSE NULL END,
   resolution_note=CASE WHEN p_status='resolved' THEN btrim(p_note) ELSE resolution_note END
   WHERE id=i.id RETURNING * INTO i;
 INSERT INTO public.delivery_issue_events(issue_id,actor_id,status,note) VALUES(i.id,auth.uid(),p_status,btrim(p_note));
 RETURN i;
END $$;
CREATE OR REPLACE FUNCTION public.resolve_delivery_issue(p_issue_id uuid,p_resolution_note text)
RETURNS public.delivery_issues LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog,public AS $$
 SELECT public.staff_handle_delivery_issue(p_issue_id,'resolved',p_resolution_note)
$$;

CREATE TABLE IF NOT EXISTS public.prescription_review_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 prescription_id uuid NOT NULL REFERENCES public.prescriptions(id),
 actor_id uuid REFERENCES auth.users(id), old_status text, new_status text NOT NULL,
 old_image_path text, new_image_path text, rejection_reason text,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.prescription_review_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS prescription_review_history_authorized_read ON public.prescription_review_history;
CREATE POLICY prescription_review_history_authorized_read ON public.prescription_review_history FOR SELECT TO authenticated
USING (EXISTS(SELECT 1 FROM public.prescriptions r WHERE r.id=prescription_id AND r.user_id=(SELECT auth.uid()))
 OR EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.role IN ('admin','manager','pharmacist')));
REVOKE ALL ON public.prescription_review_history FROM anon,authenticated;
GRANT SELECT ON public.prescription_review_history TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_prescription_review_workflow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public AS $$
DECLARE staff boolean; changed boolean;
BEGIN
 staff:=EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role IN ('admin','manager','pharmacist'));
 IF TG_OP='INSERT' THEN
   IF auth.uid() IS NOT NULL AND NOT staff THEN
     IF NEW.user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE='42501'; END IF;
     NEW.review_status:='pending_review'; NEW.reviewed_by:=NULL; NEW.reviewed_at:=NULL;
     NEW.admin_notes:=NULL; NEW.rejection_reason:=NULL; NEW.is_controlled:=false; NEW.dea_schedule:=NULL;
   END IF;
 ELSE
   IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id THEN
     RAISE EXCEPTION 'prescription_identity_immutable' USING ERRCODE='42501'; END IF;
   IF auth.uid() IS NOT NULL AND NOT staff AND (
     NEW.review_status IS DISTINCT FROM OLD.review_status OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR NEW.admin_notes IS DISTINCT FROM OLD.admin_notes
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason OR NEW.is_controlled IS DISTINCT FROM OLD.is_controlled
     OR NEW.dea_schedule IS DISTINCT FROM OLD.dea_schedule
   ) THEN RAISE EXCEPTION 'staff_review_required' USING ERRCODE='42501'; END IF;
   changed:=NEW.image_path IS DISTINCT FROM OLD.image_path
     OR (NOT staff AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.dose IS DISTINCT FROM OLD.dose OR NEW.doctor IS DISTINCT FROM OLD.doctor OR NEW.rx_number IS DISTINCT FROM OLD.rx_number));
   IF changed THEN
     IF EXISTS(SELECT 1 FROM public.order_prescriptions l JOIN public.orders o ON o.id=l.order_id
       WHERE l.prescription_id=OLD.id AND o.status::text IN ('preparing','ready','driver_assigned','driver_accepted','out_for_delivery')) THEN
       RAISE EXCEPTION 'prescription_locked_for_fulfillment' USING ERRCODE='22023'; END IF;
     NEW.review_status:='pending_review'; NEW.reviewed_by:=NULL; NEW.reviewed_at:=NULL; NEW.rejection_reason:=NULL; NEW.admin_notes:=NULL;
   END IF;
 END IF;
 IF (TG_OP='INSERT' OR NEW.review_status IS DISTINCT FROM OLD.review_status) AND NEW.review_status IN ('approved','rejected') THEN
   IF auth.uid() IS NULL OR NOT staff OR NEW.reviewed_by IS DISTINCT FROM auth.uid() OR NEW.reviewed_at IS NULL THEN
     RAISE EXCEPTION 'staff_review_required' USING ERRCODE='42501'; END IF;
   NEW.reviewed_at:=now();
   IF NEW.review_status='rejected' AND length(btrim(coalesce(NEW.rejection_reason,'')))<3 THEN
     RAISE EXCEPTION 'rejection_reason_required' USING ERRCODE='22023'; END IF;
   IF NEW.review_status='approved' AND (NEW.image_path IS NULL OR NOT EXISTS(
     SELECT 1 FROM storage.objects WHERE bucket_id='prescriptions' AND name=NEW.image_path
   )) THEN RAISE EXCEPTION 'prescription_evidence_required' USING ERRCODE='23503'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_prescription_review_workflow ON public.prescriptions;
CREATE TRIGGER guard_prescription_review_workflow BEFORE INSERT OR UPDATE ON public.prescriptions
FOR EACH ROW EXECUTE FUNCTION public.guard_prescription_review_workflow();

CREATE OR REPLACE FUNCTION public.audit_prescription_review_workflow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   INSERT INTO public.prescription_review_history(prescription_id,actor_id,new_status,new_image_path,rejection_reason)
   VALUES(NEW.id,auth.uid(),NEW.review_status,NEW.image_path,NEW.rejection_reason);
 ELSIF NEW.review_status IS DISTINCT FROM OLD.review_status OR NEW.image_path IS DISTINCT FROM OLD.image_path THEN
   INSERT INTO public.prescription_review_history(prescription_id,actor_id,old_status,new_status,old_image_path,new_image_path,rejection_reason)
   VALUES(NEW.id,auth.uid(),OLD.review_status,NEW.review_status,OLD.image_path,NEW.image_path,NEW.rejection_reason);
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS audit_prescription_review_workflow ON public.prescriptions;
CREATE TRIGGER audit_prescription_review_workflow AFTER INSERT OR UPDATE ON public.prescriptions
FOR EACH ROW EXECUTE FUNCTION public.audit_prescription_review_workflow();

-- Existing links are untouched. New edits cannot remove or replace evidence
-- underneath an order that has already entered fulfillment.
CREATE OR REPLACE FUNCTION public.guard_fulfillment_prescription_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public AS $$
DECLARE targets uuid[]; o public.orders;
BEGIN
 targets:=CASE WHEN TG_OP='INSERT' THEN ARRAY[NEW.order_id]
   WHEN TG_OP='DELETE' THEN ARRAY[OLD.order_id] ELSE ARRAY[OLD.order_id,NEW.order_id] END;
 -- A cross-order link edit must lock both orders in the same global order,
 -- regardless of which is OLD/NEW. ANY also avoids locking one order twice.
 FOR o IN SELECT * FROM public.orders WHERE id=ANY(targets) ORDER BY id FOR UPDATE LOOP
   IF o.status::text IN ('preparing','ready','driver_assigned','driver_accepted','out_for_delivery') THEN
     RAISE EXCEPTION 'prescription_locked_for_fulfillment' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_fulfillment_prescription_link ON public.order_prescriptions;
CREATE TRIGGER guard_fulfillment_prescription_link BEFORE INSERT OR UPDATE OR DELETE ON public.order_prescriptions
FOR EACH ROW EXECUTE FUNCTION public.guard_fulfillment_prescription_link();

CREATE INDEX IF NOT EXISTS prescription_review_history_by_prescription ON public.prescription_review_history(prescription_id,created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_issue_events_by_issue ON public.delivery_issue_events(issue_id,created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_issues_active_by_order ON public.delivery_issues(order_id,driver_id) WHERE status IN ('open','acknowledged');

-- Preserve the live assign implementation; only same-driver accepted replay changes.
CREATE OR REPLACE FUNCTION public.manual_assign_driver(p_order_id uuid, p_driver_id uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_old_status text;
  v_active public.delivery_assignments;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'manager')
  ) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."DriverProfile" AS driver
    JOIN public.profiles AS profile ON profile.id = driver."userId"
    WHERE driver."userId" = p_driver_id
      AND driver.status IN ('APPROVED', 'ACTIVE')
      AND profile.role = 'driver'
  ) THEN
    RAISE EXCEPTION 'invalid_driver' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  v_old_status := v_order.status::text;
  IF v_old_status NOT IN ('ready', 'driver_assigned', 'driver_accepted') THEN
    RAISE EXCEPTION 'order_not_assignable' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_active FROM public.delivery_assignments
  WHERE order_id = p_order_id AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status IN ('offered', 'accepted')
  FOR UPDATE;
  IF v_active.id IS NOT NULL AND v_active.picked_up_at IS NOT NULL THEN
    RAISE EXCEPTION 'custody_handoff_required' USING ERRCODE = '22023';
  END IF;
  IF v_old_status = 'driver_accepted'
     AND (v_active.id IS NULL OR v_active.response_status <> 'accepted') THEN
    RAISE EXCEPTION 'assignment_state_inconsistent' USING ERRCODE = '22023';
  END IF;
  IF v_active.id IS NOT NULL AND v_active.driver_id = p_driver_id THEN
    IF v_active.response_status = 'offered' THEN
      RETURN v_order; -- replay of the same offer, no second active row
    END IF;
    RETURN v_order; -- same accepted driver replay: no mutation, offer or timeline event
  END IF;

  UPDATE public.delivery_assignments
  SET response_status = 'superseded', superseded_at = now()
  WHERE order_id = p_order_id AND assignment_kind IN ('assigned', 'reassigned')
    AND response_status IN ('offered', 'accepted');

  INSERT INTO public.delivery_assignments
    (order_id, driver_id, assigned_by, assignment_kind, response_status)
  VALUES (p_order_id, p_driver_id, auth.uid(),
    CASE WHEN v_order.assigned_driver_id IS NULL THEN 'assigned' ELSE 'reassigned' END,
    'offered');

  UPDATE public.orders
  SET assigned_driver_id = p_driver_id,
      dispatch_status = 'assigned',
      status = CASE WHEN v_old_status = 'driver_accepted'
        THEN 'driver_assigned'::public.order_status ELSE status END,
      last_status_at = CASE WHEN v_old_status = 'driver_accepted' THEN now() ELSE last_status_at END,
      updated_at = now()
  WHERE id = p_order_id RETURNING * INTO v_order;

  IF v_old_status = 'ready' THEN
    v_order := public.transition_order(p_order_id, 'driver_assigned');
  END IF;
  RETURN v_order;
END;
$function$
;
REVOKE ALL ON FUNCTION public.mark_delivery_arrival(uuid,text,numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_delivery_arrival(uuid,text,numeric,numeric) TO authenticated;
REVOKE ALL ON FUNCTION public.report_delivery_issue(uuid,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.report_delivery_issue(uuid,text,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.staff_handle_delivery_issue(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.staff_handle_delivery_issue(uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.resolve_delivery_issue(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.resolve_delivery_issue(uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.guard_prescription_review_workflow(),public.audit_prescription_review_workflow() FROM PUBLIC,anon,authenticated;
-- Keep the deployed eight-argument signature and make a review replay a no-op.
CREATE OR REPLACE FUNCTION public.review_prescription(p_prescription_id uuid, p_decision text, p_admin_notes text DEFAULT NULL::text, p_rejection_reason text DEFAULT NULL::text, p_name text DEFAULT NULL::text, p_dose text DEFAULT NULL::text, p_doctor text DEFAULT NULL::text, p_rx_number text DEFAULT NULL::text)
 RETURNS prescriptions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_row public.prescriptions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'manager', 'pharmacist')
  ) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'invalid_review_decision' using errcode = '22023';
  end if;

  select * into v_row
    from public.prescriptions
   where id = p_prescription_id
   for update;
  if not found then
    raise exception 'prescription_not_found' using errcode = 'P0002';
  end if;
  if v_row.review_status <> 'pending_review' then
    if v_row.review_status = p_decision then return v_row; end if;
    raise exception 'prescription_already_reviewed' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and coalesce(nullif(trim(p_rejection_reason), ''), '') = '' then
    raise exception 'rejection_reason_required' using errcode = '22023';
  end if;

  update public.prescriptions
     set review_status = p_decision,
         admin_notes = p_admin_notes,
         rejection_reason = case when p_decision = 'rejected' then nullif(trim(p_rejection_reason), '') else null end,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         updated_at = now(),
         name = coalesce(nullif(trim(p_name), ''), name),
         dose = coalesce(p_dose, dose),
         doctor = coalesce(p_doctor, doctor),
         rx_number = coalesce(nullif(trim(p_rx_number), ''), rx_number)
   where id = p_prescription_id
   returning * into v_row;
  return v_row;
end;
$function$
;
REVOKE ALL ON FUNCTION public.review_prescription(uuid,text,text,text,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_prescription(uuid,text,text,text,text,text,text,text) TO authenticated;

-- Ensure retired prescription order gating trigger is absent (20261013000000)
DROP TRIGGER IF EXISTS guard_order_required_prescription ON public.orders;
DROP FUNCTION IF EXISTS public.guard_order_required_prescription();

CREATE OR REPLACE FUNCTION public.commit_checkout_order(p_order jsonb, p_items jsonb, p_prescription_ids uuid[], p_reservation_ids uuid[], p_coupon_code text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE o public.orders; columns_sql text; reservation public.inventory_reservations; rx uuid; prior_claims text; prior_sub text;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN
   RAISE EXCEPTION 'service_only' USING ERRCODE='42501'; END IF;
 o:=jsonb_populate_record(NULL::public.orders,p_order);
 IF o.id IS NULL OR o.user_id IS NULL OR length(coalesce(o.idempotency_key,''))<16
   OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 THEN
   RAISE EXCEPTION 'invalid_checkout_commit' USING ERRCODE='22023'; END IF;
 -- Serialize the unique command before writing anything. Defaults on omitted
 -- columns (including QR token) are deliberately preserved.
 PERFORM pg_advisory_xact_lock(hashtextextended(o.user_id::text||':'||o.idempotency_key,0));
 IF EXISTS(SELECT 1 FROM public.orders WHERE user_id=o.user_id AND idempotency_key=o.idempotency_key) THEN
   RETURN (SELECT id FROM public.orders WHERE user_id=o.user_id AND idempotency_key=o.idempotency_key); END IF;
 IF cardinality(coalesce(p_reservation_ids,'{}'::uuid[])) <> jsonb_array_length(p_items)
   OR (SELECT count(DISTINCT id) FROM unnest(p_reservation_ids) AS id) <> jsonb_array_length(p_items)
   OR (SELECT count(DISTINCT i->>'product_id') FROM jsonb_array_elements(p_items) AS i) <> jsonb_array_length(p_items) THEN
   RAISE EXCEPTION 'inventory_reservation_required' USING ERRCODE='22023'; END IF;
 SELECT string_agg(format('%I',key),',' ORDER BY key) INTO columns_sql FROM jsonb_object_keys(p_order) AS key;
 EXECUTE format('INSERT INTO public.orders(%s) SELECT %s FROM jsonb_populate_record(NULL::public.orders,$1)',columns_sql,columns_sql) USING p_order;
 INSERT INTO public.order_items(order_id,product_id,quantity,unit_price,line_total,product_snapshot)
 SELECT o.id,i.product_id,i.quantity,i.unit_price,i.line_total,i.product_snapshot
 FROM jsonb_to_recordset(p_items) AS i(product_id text,quantity numeric,unit_price numeric,line_total numeric,product_snapshot jsonb);
 -- Consistent Rx order across distinct checkout commands prevents opposite
 -- caller lists from taking the same row locks in opposite order.
 FOR rx IN SELECT value FROM unnest(coalesce(p_prescription_ids,'{}'::uuid[])) AS input(value) ORDER BY value LOOP
   PERFORM 1 FROM public.prescriptions r WHERE r.id=rx AND r.user_id=o.user_id AND r.review_status='approved'
     AND EXISTS(SELECT 1 FROM storage.objects s WHERE s.bucket_id='prescriptions' AND s.name=r.image_path) FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'prescription_evidence_required' USING ERRCODE='23503'; END IF;
   INSERT INTO public.order_prescriptions(order_id,prescription_id) VALUES(o.id,rx);
 END LOOP;
 -- Keep the existing reservation RPC/ledger, now inside this transaction.
 prior_claims:=current_setting('request.jwt.claims',true); prior_sub:=current_setting('request.jwt.claim.sub',true);
 PERFORM set_config('request.jwt.claim.sub',o.user_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',o.user_id,'role','authenticated')::text,true);
 IF (SELECT count(*) FROM public.inventory_reservations WHERE id=ANY(p_reservation_ids)) <> jsonb_array_length(p_items) THEN
   RAISE EXCEPTION 'inventory_reservation_required' USING ERRCODE='22023'; END IF;
 FOR reservation IN SELECT * FROM public.inventory_reservations WHERE id=ANY(p_reservation_ids) ORDER BY product_id,id FOR UPDATE LOOP
   IF reservation.user_id IS DISTINCT FROM o.user_id OR reservation.state::text <> 'reserved' OR reservation.expires_at<=now()
     OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_items) item WHERE item->>'product_id'=reservation.product_id
       AND (item->>'quantity')::numeric=reservation.quantity) THEN
     RAISE EXCEPTION 'invalid_checkout_reservation' USING ERRCODE='22023'; END IF;
   PERFORM public.commit_inventory(reservation.id,o.id,'order:'||o.id::text||':commit:'||reservation.id::text);
 END LOOP;
 IF p_coupon_code IS NOT NULL THEN
   PERFORM public.record_coupon_redemption(p_coupon_code,o.user_id,o.id,o.subtotal);
 END IF;
 PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);
 RETURN o.id;
END $function$;

REVOKE ALL ON FUNCTION public.commit_checkout_order(jsonb,jsonb,uuid[],uuid[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_checkout_order(jsonb,jsonb,uuid[],uuid[],text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_order_timeline(p_order_id uuid)
 RETURNS TABLE(event_at timestamp with time zone, event_type text, actor_id uuid, detail jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role IN ('admin','manager','pharmacist')) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE='42501';
  END IF;
  IF (SELECT role FROM public.profiles WHERE id = auth.uid()) NOT IN ('admin', 'manager', 'pharmacist') THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT o.created_at, 'order_created'::text, NULL::uuid,
         jsonb_build_object('total', o.total)
  FROM public.orders o WHERE o.id = p_order_id

  UNION ALL
  SELECT a.offered_at, 'assignment_offered'::text, a.assigned_by,
         jsonb_build_object('assignmentId',a.id,'driverId',a.driver_id,'kind',a.assignment_kind)
  FROM public.delivery_assignments a WHERE a.order_id = p_order_id

  UNION ALL
  SELECT a.responded_at, CASE WHEN a.response_status IN ('declined','expired') OR a.decline_reason IS NOT NULL THEN 'assignment_declined' ELSE 'assignment_accepted' END, a.driver_id,
         jsonb_build_object('assignmentId',a.id,'driverId',a.driver_id,'declineReason',a.decline_reason,'responseStatus',a.response_status)
  FROM public.delivery_assignments a WHERE a.order_id = p_order_id AND a.responded_at IS NOT NULL AND (a.response_status IN ('accepted','completed','declined','expired') OR a.picked_up_at IS NOT NULL OR a.decline_reason IS NOT NULL OR (a.response_status='superseded' AND a.responded_at < a.superseded_at))

  UNION ALL
  SELECT a.picked_up_at, 'picked_up'::text, a.driver_id, jsonb_build_object('assignmentId',a.id,'driverId',a.driver_id)
  FROM public.delivery_assignments a WHERE a.order_id = p_order_id AND a.picked_up_at IS NOT NULL

  UNION ALL
  SELECT a.delivered_at, 'delivered'::text, a.driver_id, jsonb_build_object('assignmentId',a.id,'driverId',a.driver_id)
  FROM public.delivery_assignments a WHERE a.order_id = p_order_id AND a.delivered_at IS NOT NULL

  UNION ALL
  SELECT a.superseded_at, 'assignment_superseded'::text, a.driver_id, jsonb_build_object('assignmentId',a.id,'driverId',a.driver_id,'replacementDriverId',(SELECT next.driver_id FROM public.delivery_assignments next WHERE next.order_id=a.order_id AND next.id<>a.id AND next.offered_at>=a.superseded_at ORDER BY next.offered_at LIMIT 1))
  FROM public.delivery_assignments a WHERE a.order_id = p_order_id AND a.superseded_at IS NOT NULL

  UNION ALL
  SELECT i.created_at, 'issue_reported'::text, i.driver_id,
         jsonb_build_object('reasonCode', i.reason_code, 'note', i.note, 'issueId', i.id)
  FROM public.delivery_issues i WHERE i.order_id = p_order_id

  UNION ALL
  SELECT i.resolved_at, 'issue_resolved'::text, i.resolved_by,
         jsonb_build_object('reasonCode', i.reason_code, 'resolutionNote', i.resolution_note, 'issueId', i.id)
  FROM public.delivery_issues i WHERE i.order_id = p_order_id AND i.resolved_at IS NOT NULL

  UNION ALL
  SELECT n.created_at, 'note_added'::text, n.author_id, jsonb_build_object('body', n.body, 'noteId', n.id)
  FROM public.order_notes n WHERE n.order_id = p_order_id

  ORDER BY 1 DESC NULLS LAST;
END;
$function$
;
REVOKE ALL ON FUNCTION public.admin_order_timeline(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_order_timeline(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Reconcile 20261004154138: filter_ranked_driver_roles
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rank_available_drivers(p_order_id uuid)
 RETURNS TABLE(driver_user_id uuid, driver_profile_id uuid, full_name text, phone text, vehicle_type text, rating double precision, distance_to_branch_km double precision, active_deliveries integer, score double precision, is_recommended boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_branch_lat double precision;
  v_branch_lng double precision;
BEGIN
  -- Only staff (admin/manager) may call this â€” same role gate the rest of
  -- the dispatch surface uses. SECURITY DEFINER is required because it
  -- reads DriverProfile rows across all drivers, which no driver-facing RLS
  -- policy grants to a caller who isn't that driver.
  IF (SELECT role FROM public.profiles WHERE id = auth.uid()) NOT IN ('admin', 'manager') THEN
    RAISE EXCEPTION 'Not authorized to rank drivers';
  END IF;

  SELECT b.lat, b.lng INTO v_branch_lat, v_branch_lng
  FROM public.orders o
  JOIN public."Branch" b ON b.id = o.branch_id
  WHERE o.id = p_order_id;

  IF v_branch_lat IS NULL THEN
    -- Order has no resolved branch (shouldn't happen for a real order past
    -- create-order, but a bad/legacy row must not crash the whole ranking
    -- with a null-coordinate distance calculation) -- return no candidates
    -- rather than a misleading distance-free ranking.
    RETURN;
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT
      dp."userId"                                AS driver_user_id,
      dp.id                                       AS driver_profile_id,
      COALESCE(p."full_name", p.email, 'Driver')  AS full_name,
      p.phone                                     AS phone,
      dp."vehicleType"                            AS vehicle_type,
      dp.rating                                   AS rating,
      CASE
        WHEN dp."currentLat" IS NOT NULL AND dp."currentLng" IS NOT NULL
        THEN public.haversine_km(v_branch_lat, v_branch_lng, dp."currentLat", dp."currentLng")
        ELSE NULL
      END AS distance_to_branch_km,
      (
        SELECT count(*)::integer FROM public.delivery_assignments da
        WHERE da.driver_id = dp."userId" AND da.response_status IN ('offered', 'accepted')
      ) AS active_deliveries
    FROM public."DriverProfile" dp
    JOIN public.profiles p ON p.id = dp."userId"
    WHERE dp.status IN ('APPROVED', 'ACTIVE')
      AND dp."isOnline" = true
      AND p.role = 'driver'
      AND (p.status IS NULL OR p.status = 'Active')
  )
  SELECT
    c.driver_user_id, c.driver_profile_id, c.full_name, c.phone, c.vehicle_type, c.rating,
    c.distance_to_branch_km, c.active_deliveries,
    -- Explainable, deterministic score: start at 100, lose points for
    -- distance (2 pts/km, capped so a far driver never goes negative) and
    -- for each active delivery already in hand (15 pts -- a driver with
    -- zero active deliveries should almost always outrank one with two,
    -- even if slightly farther). Unknown distance (no live GPS fix) is
    -- penalized like a moderate-distance driver rather than either winning
    -- by default or being excluded outright -- the driver is still online
    -- and eligible, just less precisely placed.
    round(
      (100
        - LEAST(COALESCE(c.distance_to_branch_km, 8) * 2, 60)
        - (c.active_deliveries * 15)
      )::numeric, 1
    )::double precision AS score,
    false AS is_recommended
  FROM candidates c
  ORDER BY score DESC, distance_to_branch_km ASC NULLS LAST;
END;
$function$;

REVOKE ALL ON FUNCTION public.rank_available_drivers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rank_available_drivers(uuid) TO authenticated, service_role;

COMMIT;
