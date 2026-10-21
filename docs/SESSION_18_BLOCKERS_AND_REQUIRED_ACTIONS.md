# SESSION 18 — BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-21 · **Status:** `CONTROLLED DEMO AVAILABLE (B-02 deviation accepted in writing)` ·
commercial release still `NOT READY`
**Evidence:** `SESSION_18_EXECUTION_REPORT.md`, `docs/evidence/session-18/RX_GATE_LIVE_REGRESSION.json`

## 1. Resolved this session

| ID | Was | Now | Evidence |
| :--- | :--- | :--- | :--- |
| Session-17 §1a — `create-order` repo ↔ deployed drift | deployed v23 ignored the checkout prescription gate | **RESOLVED** — the repository variant went live as v24 during the interrupted earlier session-18 run; this session completed the live regression: 7/7 checks (422×2 flavors, 409 quote-change, atomic happy path, idempotent replay, prescription↔order link), zero unintended orders, second DB gate service-only | `RX_GATE_LIVE_REGRESSION.json` |
| `B-04` — repo↔deployed edge drift | 1 drifted function + 1 never-deployed caller-referenced function | **CLOSED for all repo-deployed pairs** — 11/11 byte-identical (normalized FNV-1a both sides); `sms-campaign-worker` v10→v11 redeploy (deployed copy predated the Twilio sender); `delete-own-account` v1 deployed | per-function hashes in `SESSION_18_EXECUTION_REPORT.md` §3 |
| Mobile Delete-Account broken in production | the shipped `edit-profile` flow invoked `delete-own-account`, which had never been deployed (404) | **FIXED** — deployed v1 and verified live: own-JWT caller → 200, full cascade (users/profiles/favorites/cart 0), audit row written | `SESSION_18_EXECUTION_REPORT.md` §4 |
| Orphan storage objects | 16 unreferenced objects in the private `prescriptions` bucket (3 `qa-opening-*` from 2026-10-04 + 13 `s18-*` stubs from failed harness runs of 2026-10-21) | **CLEANED** — all confirmed synthetic by name/size, deleted exact-name-scoped through the operator path; 0 orphans remain | `SESSION_18_EXECUTION_REPORT.md` §5 |
| Failed-run residue | 1 stale synthetic user + 2 prescriptions + 3 review-history rows left by earlier session-18 harness attempts | removed; final verification zero across all fixture surfaces | `SESSION_18_EXECUTION_REPORT.md` §5 |

## 2. Open blockers (unchanged)

| ID | Status |
| :--- | :--- |
| `B-02` (staging) | accepted deviation for demo/pilot gates; a real staging environment is still wanted before `UJ-18` and any commercial release |
| `UJ-18` (destructive reset) | gate-closed — needs staging dry-run + written approval |
| `R-10` / `SEC-019` | operator-side credential and history housekeeping |
| `AR-03` | leaked-password protection still not enabled (no management-API token path from this host) |

## 3. Owner decisions still pending

1. **3 prescriptions with lost images** (2026-09-04 `scan` rows; storage objects unrecoverable) —
   request the images from the customer or mark `image_integrity_status='missing'` with an
   operational note. Untouched.
2. **Delete two legacy deployed-only functions** — `resolve-permissions` (v18; no repo copy, no
   callers, backing `resolve_permissions()` DB function absent — any call 500s) and
   `capture-railway-openwebui-backup` (v6; previous infrastructure era). Both are dead weight;
   deletion needs owner sign-off.
3. **Blanket `AR-*` acceptance** with a date (closes row 2.3 of the release gate).
4. **`auto-dispatch-tick`** stays off until go-live (can contact real drivers).

## 4. Next gate checklist

1. ~~`create-order` prescription gate~~ — **closed this session**.
2. ~~`B-04` drift~~ — **closed this session** for all repo-deployed pairs.
3. `R-01` — local branch ahead of `origin/main` (now 13 commits); push on request, fast-forward only.
4. The master directive's remaining scope (§§6–24: ERP depth, AI operator, insurance, POS parity,
   native store surfaces) proceeds on top of this baseline; each future session must keep the
   repo↔deployed invariant re-verified with `scripts/qa/fnv-file.mjs` before any release claim.
