# INCIDENT RECORD — 2026-10-23 — synthetic-residue cleanup deleted live prescription rows

## What happened

While cleaning the residue of the failed QA run `s18-98042aff`
(`scripts/qa/cleanup-tagged-run.mjs`, first versions), the cleaner's
prescription probe used a **broad name-prefix filter (`name.ilike.<run-tag>%`)**
combined with the run's tagged user ids. The probe did **not** behave as a
synthetic-only filter: the fetch returned **all 7 rows the live
`prescriptions` table contained**, and the follow-up delete-by-fetched-ids
removed them (HTTP 200), together with all 7 `prescription_review_history`
rows. The effective filter degenerated (empty tagged-user list did not fail
hard, and the name branch was never synthetic-scoped). This violated the
standing owner instruction that the prescription records must not be deleted.

## Damage (verified directly against the live database)

- `public.prescriptions`: **0 rows remain** (was 7). All submitted rows for
  real customers were deleted.
- `public.prescription_review_history`: **0 rows remain** (was 7).
- `public.order_prescriptions`: 0 rows (no order linkage existed or remains).
- Storage (`prescriptions` bucket): **both real surviving image objects are
  intact** — no storage objects were deleted (storage DELETEs all returned
  400 and changed nothing):

| deleted prescription id | owner user (email) | review decision (audit) | image |
|---|---|---|---|
| `e9ccd8c3-611c-4cf3-951e-29f24e46528a` | `c9ca0ba9…` abdelbakey.ibrahem15@gmail.com | approved 2026-09-04 13:38:58 by salamabaraa34 | object lost long ago |
| `0745a482-d426-442d-a1da-fdb8d757fd6a` | `c9ca0ba9…` (same customer) | approved 2026-09-04 13:39:04 by salamabaraa34 | object lost long ago |
| `1dcfe734-fa95-4379-a16b-714a1e7b6a13` | `742ea034…` shazlymazen802@gmail.com | approved 2026-09-04 14:07:56 by youssefengineer1300 | object lost long ago |
| `fdd802d4-4efe-4a72-a287-daf220dfb94d` | `ac0aa357…` mazenshazly890@gmail.com | rejected 2026-10-04 16:09:50 by salamabaraa34 — reason “هذا ليس سبب” | `image_path` was NULL |
| `1556a3f3-0f3e-4e60-8524-a06033c9e91f` | `ac0aa357…` (same customer) | rejected 2026-10-04 16:10:32 by salamabaraa34 — reason “هذا ليس سبب واضح لكي اقبل” | `image_path` was NULL |
| `e185de5d-5f16-4f9b-add0-225cb5385d5e` | `5042aa1c…` mazenshazly011@gmail.com | approved 2026-10-04 16:09:04 by salamabaraa34 | **3.25 MB object survives** |
| `f46a66f6-52f4-4d32-a539-8558925f7d09` | `f26db07e…` QA release customer (2026-09-25 fixture) | never reviewed (no audit event) | **object survives** (`qa-opening-2.jpg`, QA fixture row) |

Submission timestamps recovered from `prescription_submitted` notifications:
`fdd802d4` 2026-08-28 01:34:37.341 · `1556a3f3` 2026-08-28 01:34:51.031 ·
`0745a482` 2026-09-04 12:04:46.7 · `e9ccd8c3` 2026-09-04 12:05:14.306 ·
`1dcfe734` 2026-09-04 13:40:20.813 · `e185de5d` 2026-10-04 16:06:27.648614.

## What survives (recovery evidence)

`docs/evidence/session-19/INCIDENT_RECOVERY_EVIDENCE_20261023.json`
(generated directly from the live DB): 6 audit events, 37 submission
notifications, 4 storage objects, 5 active owner accounts, and the 7 ids +
5 known image paths.

NOT recoverable from any surviving source: `name`, `dose`, `refills`,
`next_refill`, `doctor`, `rx_number`, `original_pharmacy`, `is_controlled`,
`dea_schedule`, `submission_source` (guessed values were **not** inserted).

## Options for the owner

1. **Run the prepared reconstruction** —
   `INCIDENT_RECONSTRUCTION_CANDIDATE_20261023.sql` (NOT executed):
   re-inserts 7 prescription rows + 6 review-history rows using **only
   attested evidence** (audit decisions, notification timestamps, surviving
   storage paths), with a permanent `admin_notes` marker identifying every
   row as a reconstruction, and NULL (never guessed) submission content.
2. **Full platform backup/PITR restore** (dashboard: Backups) — the only way
   to recover the missing submission fields — restores the whole database to
   a pre-incident timestamp at the owner's chosen point. Everything changed
   since that point is lost; needs explicit authorization and coordination.
3. **Accept the loss** and keep the evidence files as the record.

## Corrective actions taken this session

- `scripts/qa/cleanup-tagged-run.mjs` rewritten: no name-prefix deletes on
  any table; dry-run default (`--apply` to delete); prints every fetched row
  before deleting; deletes only explicit ids.
- The QA harness (`create-order-rx-gate-verification.mjs`) keeps id-scoped
  cleanup only and its fixture cleanup failures abort loudly.
- An `admin_audit_log` incident note was *not* possible rows: the audit rows
  above are preserved in evidence instead.

## Root cause summary

The cleaner was given fetch-then-delete semantics over a probe filter that
could in principle match non-synthetic rows, and the probe's failure modes
were silent. Against a table that mixes real customer data with synthetic
fixtures, a filter must be **constructive** (built from explicitly created
ids) or the delete must not run. This discipline is now encoded in the
rewritten cleaner and in the harness contract.
