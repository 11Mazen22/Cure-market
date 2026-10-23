# SESSION 19 — BLOCKERS AND REQUIRED OWNER ACTIONS
(recorded 2026-10-23; supersedes the 2026-10-21 list where touched)

## 0. INCIDENT — immediate owner attention (2026-10-23)

**Synthetic-residue cleanup deleted ALL live prescription rows.** During
cleanup of the failed QA run `s18-98042aff`, this session's
`scripts/qa/cleanup-tagged-run.mjs` (v1/v2) fetched prescriptions with a
broad name-prefix probe and deleted by fetched ids. The probe matched all 7
rows in the live `prescriptions` table — including the three owner-gated
2026-09-04 detections with lost images — and their 7 review-history rows.
`prescriptions` and `prescription_review_history` are now **empty**.
No storage objects were touched: the 3.25 MB `e185de5d…` upload and the
`qa-opening-2.jpg` object still exist; the three 2026-09-04 images were
already lost before this session.

Full inventory, per-row evidence, and the owner's three options are in:
- `docs/evidence/session-19/INCIDENT_RECORD_20261023.md`
- `docs/evidence/session-19/INCIDENT_RECOVERY_EVIDENCE_20261023.json`
- `docs/evidence/session-19/INCIDENT_RECONSTRUCTION_CANDIDATE_20261023.sql`
  (**prepared, NOT executed** — re-insertion from audit/notification/storage
  evidence only; unrecoverable submission fields stay NULL, never guessed)

**Required from owner**: choose reconstruction / backup-restore / accept.
The cleaner was rewritten (dry-run default, explicit ids only) and no further
cleanup ran after the deletion was discovered.

## 1. Previously standing items (unchanged by the incident)

| Item | Status | Required operator/owner action |
|---|---|---|
| 3 owner-gated prescriptions (2026-09-04) | **EXACERBATED by the incident above** — rows deleted, review decisions + submission timestamps recoverable | owner ruling per the incident section |
| Orphan storage objects | 2 s18-98042aff synthetic stubs (53/30 B) remain (owners deleted) | delete by explicit name (list in incident evidence) |
| `apps/api` DB credential | BLOCKED | owner approval |
| UJ-18 staging dry-run | BLOCKED | staging access |
| R-10 / SEC-019 / AR-03 | open | owner |
| Hostinger bot-filter review | open | owner |
| Supabase MCP tooling | gone from tool catalog; Supabase CLI v2.121.0 linked instead | none (informational) |
