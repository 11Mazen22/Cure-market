# PRESCRIPTION WORKFLOW DESIGN

**Status:** implemented across web / native / admin with the gaps below explicitly open.
**Assessment date:** 2026-10-19 (session 5; live read-only verification of schema, triggers, RPCs).
**Related:** `MASTER_REQUIREMENTS_RECONCILIATION.md` §7 · `CRITICAL_USER_JOURNEY_MATRIX.md` (UJ-08, UJ-14) ·
`SECURITY_REMEDIATION_REPORT.md` (storage + RLS hardening history).

---

## 1. Purpose and scope

The prescription (“روشتات”) module lets customers submit a prescription image, tracks it through
pharmacist review, links approved prescriptions to fulfillment, and supports refill requests. This
document is the canonical description of the implemented workflow, its invariants, and its known
gaps. OCR/AI interpretation is **out of scope for v1** (see §8).

## 2. Data model (live, read-only verified 2026-10-19)

| Object | Key facts |
| :--- | :--- |
| `public.prescriptions` | `id uuid PK`, `user_id uuid NOT NULL` (FK → `profiles`, `ON DELETE CASCADE` since `20260831000000`), `dependent_id uuid NULL`, `name/dose` text NOT NULL, `refills int`, `next_refill`, `doctor`, `rx_number`, `submission_source`; review fields `review_status` (text), `reviewed_by`, `reviewed_at`, `rejection_reason`, `admin_notes`; storage `image_path`, `image_integrity_status`/`checked_at`/`error`. **Two independent statuses:** `review_status` = the review workflow (below); `status` (`rx_status` enum: `ready, active, expiring, expired`) = medication lifecycle — the review guard does not touch it. Base table was created in Studio (DDL drift tracked in the status docs; behavior re-asserted by migrations, see §5). |
| `public.prescription_review_history` | Append-only audit of every review transition: `prescription_id`, `actor_id`, `old_status`, `new_status`, `old_image_path`, `new_image_path`, `rejection_reason`, `created_at`. **10 rows live.** |
| `public.prescription_storage_integrity_events` | Storage-vs-DB reconciliation findings: `issue_type`, `object_path`, `detail jsonb`, `detected_at`, `last_seen_at`, `resolved_at`. |
| `public.refill_requests` | Refill lifecycle; enum `refill_status` = `pending, preparing, ready, on_the_way, delivered, cancelled`; `refill_delivery` = `same_day, standard, pickup`. |
| `public.order_prescriptions` | Fulfillment linkage (`order_id` ↔ `prescription_id`); guarded by `guard_fulfillment_prescription_link()` trigger. |
| Storage bucket `prescriptions` | **Private.** Canonical object path: `{userId}/{prescriptionId}/image.{ext}`. Bucket is preserved by the reset program (definition kept, objects are merchant data). |

### State machine (enforced server-side)

```
                    +------------------+
  INSERT ----------> |  pending_review  |
                    +------------------+
                       |            |
        review_prescription          |  (image replaced on a decided record)
        decision='approved'          |  → status resets to pending_review,
                       v             |    reviewer fields cleared
                 +-----------+       |
                 | approved  | <-----+
                 +-----------+
                       |
        decision='rejected' → requires rejection_reason ≥ 3 chars
                       v
                 +-----------+
                 | rejected  |
                 +-----------+
```

Invariants enforced by `guard_prescription_review_workflow()` (BEFORE INSERT OR UPDATE on
`public.prescriptions`, defined in `20261017200000_reconcile_remote_only_migrations.sql` §§404–457):

1. `INSERT`/self-edits can never fabricate an `approved`/`rejected` state — attempts reset to `pending_review` with reviewer fields cleared.
2. `rejected` requires a meaningful `rejection_reason` (trimmed length ≥ 3).
3. `approved` requires `image_path` **and** that the object actually exists in the `prescriptions` bucket (storage-existence check inside the trigger).
4. Replacing `image_path` on a decided record re-opens review (`pending_review`).
5. Status/image changes are audited into `prescription_review_history` by the companion `audit_prescription_review_workflow()` trigger (actor = `auth.uid()`).

`review_prescription` has two live overloads (verified): the original 4-arg
`(p_prescription_id, p_decision, p_admin_notes, p_rejection_reason)` and the editable-fields 8-arg
version adding `p_name, p_dose, p_doctor, p_rx_number` (`20260904171500`). It is idempotent for a
repeated decision and only acts on `pending_review` records.

## 3. Customer surfaces

### 3.1 Native (established)

`apps/shopper-native/src/features/prescriptions/**` — image capture/pick, list/detail, submission
with the `notify_staff_prescription_submitted(p_prescription_id)` RPC after upload, refill request
submission (`refill_requests`), and realtime status updates. This is the reference implementation
the web surface mirrors.

### 3.2 Web (NEW — session 5)

`apps/shopper-web/src/app/pages/Prescriptions.tsx` + `src/services/prescriptionsApi.ts`, route
`/prescriptions` (gated by the `enablePrescriptions` white-label flag; quick-link from profile):

- **Submission pipeline (RLS-direct, no service role — identical pattern to native):**
  1. client-side validation via the shared package (`packages/domain-prescriptions`:
     MIME allowlist `jpeg/png/webp/heic/heif`, ≤ 10 MiB, path-traversal-safe extension mapping);
  2. `INSERT` row (`pending_review` — server trigger confirms);
  3. upload object to `{userId}/{id}/image.{ext}`;
  4. persist `image_path` (re-opens review if replacing — irrelevant on fresh row);
  5. call `notify_staff_prescription_submitted`.
     **Failure cleanup:** any failed step deletes the row and the uploaded object, so no orphaned
     records/objects are left behind (same contract as native).
- **Privacy consent:** explicit checkbox required before submission. **Decision (session 5): consent is
  UI-level only — no DB column.** The accepted copy states the image is visible to pharmacy staff
  for review. If legal review later requires a persisted consent record, the follow-up is a small
  additive migration (see §8).
- **Submission reference:** displayed as `RX-XXXXXXXX` via
  `formatPrescriptionReference(id)` (first 8 alphanumerics of the UUID; **derived, not stored**).
  The native free-text `rx_number` field remains for the doctor-issued number and is unaffected.
- Status chips (`pending_review/approved/rejected`), rejection reason display, short-lived signed-URL
  preview (customer never reads `admin_notes` — the select list is explicit), delete-own-record
  (pending only), realtime refresh.

## 4. Staff surfaces

| Surface | Behavior |
| :--- | :--- |
| Web `/admin/prescriptions` (`PrescriptionsManager.tsx`, `PrescriptionReviewDialog.tsx`) | Queue with filters; review calls the 8-arg `review_prescription` collecting `admin_notes` or `rejection_reason`; result appears in review history + customer notification. |
| Native pharmacist views | Prescription review/inspection screens exercised by the native test suites. |
| Integrity audit | Admin API `auditPrescriptionStorageIntegrity` scans `image_path` values vs the bucket, writing/refreshing `prescription_storage_integrity_events` (`resolved_at` closes findings). |

## 5. Security and data protection

- RLS: customers act only on their own rows (`user_id = auth.uid()`); staff (admin/manager/pharmacist) policies repaired in `20260828160000`; storage policies hardened in `20260828180000`, `20260830150000`, and `20260923122438` (advisor fixes).
- The bucket is private; access is always short-lived signed URLs or the owner's upload path.
- The workflow guard (§2) is the authoritative gate — client code cannot bypass review invariants.
- Prescription image objects and `prescriptions` rows are classified **merchant business data** in `RESET_DATA_MANIFEST.md` (wiped on a clean reset; bucket definition preserved).

## 6. Notifications

Customer submission notifies staff through `notify_staff_prescription_submitted` (writes into the
notification pipeline; submission-notification migration `20260809103000`). Review decisions create
customer notifications through the standard pipeline (924 notification rows live at assessment time).
End-to-end submission→review→notification has **not been executed at runtime** (no staging — `B-02`).

## 7. Testing evidence

| Layer | Evidence | Status |
| :--- | :--- | :--- |
| Shared domain rules | `packages/domain-prescriptions/tests/prescriptions.test.ts` — **15/15 PASS** (MIME/size/path edge cases, extension mapping, reference formatting, workflow step mapping) | PASS (T3) |
| Native flow | 13 suites / 173 tests incl. prescription screens (prior session) | PASS (T3) |
| Web surface | build + typecheck + gates (session 5); no component runner exists (known gap) | PASS (T4) |
| End-to-end runtime | upload → review → decision → notification on staging | **NOT RUN** |

## 8. Known gaps and decisions (honest register)

| # | Gap | Decision / next step |
| :--- | :--- | :--- |
| P-1 | Consent not persisted | Accepted for v1 (UI-level only, this doc records it). Revisit if legal requires proof-of-consent; additive migration. |
| P-2 | Web refill requests | **Deferred** — refill flow is native-only for now; document in release notes. Requires auditing `refill_requests` write policies for web before offering it. |
| P-3 | Retention / erasure policy | **Doc-only.** Proposal: keep approved images for the business retention window; purge rejected images after N months (operator decision + migration). No automated job exists. |
| P-4 | Controlled-substance gating | Schema-level metadata exists; no dispensing-level UI gate verified. Do not claim regulatory enforcement beyond the review workflow. |
| P-5 | OCR / AI assistance | Not implemented; `AI_ENABLE_NATIVE_TOOLS=false`. Post-v1 candidate, only with clinical validation. |
| P-6 | Resubmission UX on web | Currently delete + new upload; native “replace image” re-opens review server-side. |
| P-7 | Prescriptions base-table DDL drift | Base `CREATE TABLE` lives remote-only; behavior re-asserted by migrations (`20261017200000` §404+). Fold into a baseline-repair migration (prepared only). |
