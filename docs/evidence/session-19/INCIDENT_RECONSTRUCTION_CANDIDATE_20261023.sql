-- =============================================================================
-- INCIDENT_RECONSTRUCTION_CANDIDATE_20261023.sql — PREPARED, NOT EXECUTED.
--
-- On 2026-10-23, during cleanup of synthetic residue of the failed QA run
-- s18-98042aff (scripts/qa/cleanup-tagged-run.mjs v1), a broad name-prefix
-- probe on prescriptions fetched and then deleted ALL 7 rows the live table
-- contained — including the three owner-gated 2026-09-04 records with lost
-- images (session-17/18 evidence) — and their 7 prescription_review_history
-- rows. The prescriptions table and prescription_review_history are now empty.
-- A full inventory of what survives is in
-- docs/evidence/session-19/INCIDENT_RECOVERY_EVIDENCE_20261023.json:
--
--   * 6 admin_audit_log `prescription_reviewed` events (real reviewer,
--     decision, rejection reason, target owner, timestamp)
--   * 37 notifications carrying `prescription_submitted` links for 6 of the
--     7 ids (real submission timestamps; f46a66f6 is the QA account fixture
--     and has none)
--   * 2 image objects survive in the prescriptions bucket:
--       f26db07e…/f46a66f6…/qa-opening-2.jpg (12.5 KB, QA fixture)
--       5042aa1c…/e185de5d…/image-de61f187-….jpg (3.25 MB, real upload)
--   * all 5 owner accounts are active
--
-- Fields that CANNOT be reconstructed from any surviving source (marked NULL
-- below, never guessed): name, dose, refills, next_refill, doctor, rx_number,
-- original_pharmacy, is_controlled, dea_schedule, submission_source.
--
-- This file MUST NOT be run without the owner's explicit instruction.
-- Alternative owner options: full backup/PITR restore (dashboard), or accept
-- the loss and keep this evidence.
-- =============================================================================

-- begin;  -- ← commented: execution is gated on the owner's decision

-- 1) Prescription rows — attested fields only.
with rows_to_insert(id, user_id, added_at, review_status, reviewed_by, reviewed_at,
                    rejection_reason, image_path) as (
  values
    -- 2026-09-04 pair for customer abdelbakey.ibrahem15 — BOTH images lost long ago
    ('e9ccd8c3-611c-4cf3-951e-29f24e46528a'::uuid,
     'c9ca0ba9-f4c8-41a4-98ce-64b0394ccac2'::uuid,
     '2026-09-04 12:05:14.306+00'::timestamptz,
     'approved', '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid,
     '2026-09-04 13:38:58.378+00'::timestamptz,
     null::text,
     'c9ca0ba9-f4c8-41a4-98ce-64b0394ccac2/e9ccd8c3-611c-4cf3-951e-29f24e46528a/image.jpg'),
    ('0745a482-d426-442d-a1da-fdb8d757fd6a'::uuid,
     'c9ca0ba9-f4c8-41a4-98ce-64b0394ccac2'::uuid,
     '2026-09-04 12:04:46.7+00'::timestamptz,
     'approved', '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid,
     '2026-09-04 13:39:04.176+00'::timestamptz,
     null::text,
     'c9ca0ba9-f4c8-41a4-98ce-64b0394ccac2/0745a482-d426-442d-a1da-fdb8d757fd6a/image.jpg'),
    -- 2026-09-04 for customer shazlymazen802 — image lost long ago
    ('1dcfe734-fa95-4379-a16b-714a1e7b6a13'::uuid,
     '742ea034-3051-451e-a156-a871e56c357c'::uuid,
     '2026-09-04 13:40:20.813+00'::timestamptz,
     'approved', 'df4c117e-38af-44a3-a227-77c883b74c10'::uuid,
     '2026-09-04 14:07:56.41+00'::timestamptz,
     null::text,
     '742ea034-3051-451e-a156-a871e56c357c/1dcfe734-fa95-4379-a16b-714a1e7b6a13/image.jpg'),
    -- 2026-08-28 pair for customer mazenshazly890 — image_path was already NULL
    ('fdd802d4-4efe-4a72-a287-daf220dfb94d'::uuid,
     'ac0aa357-9568-4fd1-b00d-479e9f900e72'::uuid,
     '2026-08-28 01:34:37.341+00'::timestamptz,
     'rejected', '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid,
     '2026-10-04 16:09:50.150776+00'::timestamptz,
     'هذا ليس سبب', null::text),
    ('1556a3f3-0f3e-4e60-8524-a06033c9e91f'::uuid,
     'ac0aa357-9568-4fd1-b00d-479e9f900e72'::uuid,
     '2026-08-28 01:34:51.031+00'::timestamptz,
     'rejected', '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid,
     '2026-10-04 16:10:32.111749+00'::timestamptz,
     'هذا ليس سبب واضح لكي اقبل', null::text),
    -- 2026-10-04 real upload for customer mazenshazly011 — IMAGE OBJECT SURVIVES
    ('e185de5d-5f16-4f9b-add0-225cb5385d5e'::uuid,
     '5042aa1c-390b-40e3-a56b-edac1a5e76f6'::uuid,
     '2026-10-04 16:06:27.648614+00'::timestamptz,
     'approved', '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid,
     '2026-10-04 16:09:04.764789+00'::timestamptz,
     null::text,
     '5042aa1c-390b-40e3-a56b-edac1a5e76f6/e185de5d-5f16-4f9b-add0-225cb5385d5e/image-de61f187-2b7e-4f7b-8124-d6abd0886b77.jpg'),
    -- QA fixture (f26db07e…, "qa.release.customer.20260925") — object survives;
    -- added_at is provisional (from the surviving object's created_at) and the
    -- row never had a recorded review event.
    ('f46a66f6-52f4-4d32-a539-8558925f7d09'::uuid,
     'f26db07e-4ef6-4d14-bd35-6695a7053796'::uuid,
     '2026-10-04 14:53:20.854883+00'::timestamptz,
     'pending', null::uuid, null::timestamptz,
     null::text,
     'f26db07e-4ef6-4d14-bd35-6695a7053796/f46a66f6-52f4-4d32-a539-8558925f7d09/qa-opening-2.jpg')
)
insert into public.prescriptions
      (id, user_id, dependent_id, name, dose, refills, next_refill, doctor, status,
       is_controlled, dea_schedule, rx_number, original_pharmacy, added_at, review_status,
       submission_source, reviewed_by, reviewed_at, admin_notes, rejection_reason, image_path)
select r.id, r.user_id, null, null, null, null, null, null, null,
       null, null, null, null, r.added_at, r.review_status,
       'upload', r.reviewed_by, r.reviewed_at,
       'RECONSTRUCTED 2026-10-23: row was deleted by session-19 cleanup incident; fields restored only from admin_audit_log + notifications + storage evidence; submission content (name/dose/etc.) is NOT recoverable.',
       r.rejection_reason, r.image_path
from rows_to_insert r;

-- 2) Review-history rows — one per review event captured in admin_audit_log.
--    old_status is attested as 'pending' only by inference from the review
--    flow; the reconcile script verifies before running.
with events(id, prescription_id, actor_id, new_status, rejection_reason, created_at) as (
  values
    ('31543a1c-09cb-4605-a6ef-64146841c205'::uuid, 'e9ccd8c3-611c-4cf3-951e-29f24e46528a'::uuid,
     '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid, 'approved', null::text, '2026-09-04 13:38:58.378+00'::timestamptz),
    ('7792f14d-dc53-46b5-9b8c-4fc9725e4e3f'::uuid, '0745a482-d426-442d-a1da-fdb8d757fd6a'::uuid,
     '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid, 'approved', null::text, '2026-09-04 13:39:04.176+00'::timestamptz),
    ('cc6a1364-943f-477f-9e86-e93cf13c2c08'::uuid, '1dcfe734-fa95-4379-a16b-714a1e7b6a13'::uuid,
     'df4c117e-38af-44a3-a227-77c883b74c10'::uuid, 'approved', null::text, '2026-09-04 14:07:56.41+00'::timestamptz),
    ('7f1f789f-38c4-414d-ae7d-349351ad6464'::uuid, 'fdd802d4-4efe-4a72-a287-daf220dfb94d'::uuid,
     '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid, 'rejected', 'هذا ليس سبب', '2026-10-04 16:09:50.150776+00'::timestamptz),
    ('0575944b-fd9e-4876-9483-4effc3eeb580'::uuid, '1556a3f3-0f3e-4e60-8524-a06033c9e91f'::uuid,
     '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid, 'rejected', 'هذا ليس سبب واضح لكي اقبل', '2026-10-04 16:10:32.111749+00'::timestamptz),
    ('a2779e61-8212-4e03-b4bd-e707f7d6b701'::uuid, 'e185de5d-5f16-4f9b-add0-225cb5385d5e'::uuid,
     '600b2a79-e716-40b0-b36a-949ff766e7bd'::uuid, 'approved', null::text, '2026-10-04 16:09:04.764789+00'::timestamptz)
)
insert into public.prescription_review_history
      (id, prescription_id, actor_id, old_status, new_status, old_image_path, new_image_path,
       rejection_reason, created_at)
select e.id, e.prescription_id, e.actor_id, 'pending', e.new_status, null, null,
       e.rejection_reason, e.created_at
from events e;

-- commit;  -- ← commented: execution is gated on the owner's decision
