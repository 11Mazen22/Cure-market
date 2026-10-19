-- =============================================================================
-- Migration: 20261017202000_remediate_auth_users_blocking_fks.sql
-- Purpose:   Phase 4 (Section G) Auth User Lifecycle & Foreign-Key Integrity:
--            Remediates all 13 blocking (NO ACTION / RESTRICT) foreign keys
--            referencing auth.users(id) with domain-appropriate retention semantics:
--
--   A. Historical Audit, Order, Financial & Report Attribution (12 FKs -> ON DELETE SET NULL):
--      1. public.cancellations.actor_id (cancellations_actor_id_fkey)
--      2. public.order_status_history.actor_id (order_status_history_actor_id_fkey)
--      3. public.orders.cancelled_by (orders_cancelled_by_fkey)
--      4. public.prescription_review_history.actor_id (prescription_review_history_actor_id_fkey)
--      5. public.refunds.created_by (refunds_created_by_fkey)
--      6. public.delivery_completion_overrides.actor_id (delivery_completion_overrides_actor_id_fkey) [DROP NOT NULL]
--      7. public.delivery_issue_events.actor_id (delivery_issue_events_actor_id_fkey) [DROP NOT NULL]
--      8. public.delivery_pickup_overrides.actor_id (delivery_pickup_overrides_actor_id_fkey) [DROP NOT NULL]
--      9. public.notification_batches.admin_id (notification_batches_admin_id_fkey) [DROP NOT NULL]
--     10. public.customer_order_report_staff_notes.staff_id (customer_order_report_staff_notes_staff_id_fkey) [DROP NOT NULL]
--     11. public.customer_order_reports.owner_id (customer_order_reports_owner_id_fkey) [DROP NOT NULL]
--     12. public.return_requests.user_id (return_requests_user_id_fkey) [DROP NOT NULL]
--
--   B. Ephemeral Driver Telemetry (1 FK -> ON DELETE CASCADE):
--     13. public.driver_locations.driver_id (driver_locations_driver_id_fkey)
-- =============================================================================

BEGIN;

-- 1. Drop NOT NULL on attribution columns that must survive user deletion via SET NULL
ALTER TABLE public.delivery_completion_overrides ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.delivery_issue_events ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.delivery_pickup_overrides ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.notification_batches ALTER COLUMN admin_id DROP NOT NULL;
ALTER TABLE public.customer_order_report_staff_notes ALTER COLUMN staff_id DROP NOT NULL;
ALTER TABLE public.customer_order_reports ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.return_requests ALTER COLUMN user_id DROP NOT NULL;

-- Ensure customer_order_reports_check explicitly permits NULL owner_id after account deletion
ALTER TABLE public.customer_order_reports DROP CONSTRAINT IF EXISTS customer_order_reports_check;
ALTER TABLE public.customer_order_reports ADD CONSTRAINT customer_order_reports_check
  CHECK (
    evidence_path IS NULL
    OR owner_id IS NULL
    OR evidence_path ~ ('^' || owner_id::text || '/' || order_id::text || '/' || request_id::text || '\.(jpg|png|webp)$')
  );

-- 2. Replace 12 audit/financial/order/report FKs with ON DELETE SET NULL
ALTER TABLE public.cancellations
  DROP CONSTRAINT IF EXISTS cancellations_actor_id_fkey,
  ADD CONSTRAINT cancellations_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.order_status_history
  DROP CONSTRAINT IF EXISTS order_status_history_actor_id_fkey,
  ADD CONSTRAINT order_status_history_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_cancelled_by_fkey,
  ADD CONSTRAINT orders_cancelled_by_fkey
    FOREIGN KEY (cancelled_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.prescription_review_history
  DROP CONSTRAINT IF EXISTS prescription_review_history_actor_id_fkey,
  ADD CONSTRAINT prescription_review_history_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.refunds
  DROP CONSTRAINT IF EXISTS refunds_created_by_fkey,
  ADD CONSTRAINT refunds_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.delivery_completion_overrides
  DROP CONSTRAINT IF EXISTS delivery_completion_overrides_actor_id_fkey,
  ADD CONSTRAINT delivery_completion_overrides_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.delivery_issue_events
  DROP CONSTRAINT IF EXISTS delivery_issue_events_actor_id_fkey,
  ADD CONSTRAINT delivery_issue_events_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.delivery_pickup_overrides
  DROP CONSTRAINT IF EXISTS delivery_pickup_overrides_actor_id_fkey,
  ADD CONSTRAINT delivery_pickup_overrides_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.notification_batches
  DROP CONSTRAINT IF EXISTS notification_batches_admin_id_fkey,
  ADD CONSTRAINT notification_batches_admin_id_fkey
    FOREIGN KEY (admin_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.customer_order_report_staff_notes
  DROP CONSTRAINT IF EXISTS customer_order_report_staff_notes_staff_id_fkey,
  ADD CONSTRAINT customer_order_report_staff_notes_staff_id_fkey
    FOREIGN KEY (staff_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.customer_order_reports
  DROP CONSTRAINT IF EXISTS customer_order_reports_owner_id_fkey,
  ADD CONSTRAINT customer_order_reports_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.return_requests
  DROP CONSTRAINT IF EXISTS return_requests_user_id_fkey,
  ADD CONSTRAINT return_requests_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

-- 3. Replace ephemeral driver GPS telemetry FK with ON DELETE CASCADE
ALTER TABLE public.driver_locations
  DROP CONSTRAINT IF EXISTS driver_locations_driver_id_fkey,
  ADD CONSTRAINT driver_locations_driver_id_fkey
    FOREIGN KEY (driver_id) REFERENCES auth.users(id) ON DELETE CASCADE;

COMMIT;
