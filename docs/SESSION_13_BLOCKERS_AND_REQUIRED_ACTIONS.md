# SESSION 13 — BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-20
**Context:** session 13 executed direct production work (schema fixes, RLS/grants, inventory,
migration bookkeeping, backup rehearsal, Edge Function repair). This file lists everything that
could **not** be completed from this environment and the exact operator action required.

---

## A. New — `B-07` Edge Function platform blocker (HIGH)

**Summary:** every newly built Edge Function artifact in this project boots an isolate but never
executes the handler; the request is killed at wall clock (~150 s) with ~5–36 ms CPU and no handler
or error logs. This affects any future function deployment.

**Evidence (all verified this session):**

| Signal | Detail |
| :--- | :--- |
| Four different `cancel-order` deployments (v5 v6 v7 v8 — library-based, import-free, `verify_jwt` true/false, CLI-style entrypoint) | Same hang; `Boot` logged, `Shutdown reason=WallClockTime`, no handler logs |
| Gateway checks | Missing/malformed auth rejected in <70 ms (`UNAUTHORIZED_NO_AUTH_HEADER` / `UNAUTHORIZED_INVALID_JWT_FORMAT`) |
| All eight older deployments (last updated ≤ 2026-10-06) | `OPTIONS` answered in ≤1.3 s, including cold boots |
| `process-return` v9 (last updated 2026-10-17, untouched this session) | Identical hang — **pre-exists this session** |
| Supabase status page | Functions listed operational (not a published incident) |

**Impact:** `cancel-order` (secure revision deployed) and `process-return` are non-serving.
The cancellation/returns RPCs work and are the correct integration path meanwhile
(`execute_order_cancellation` verified end-to-end inside rolled-back transactions).

**Required actions (operator):**

1. Open a Supabase support ticket quoting the evidence above (project `gntpxffonjvnvadjclpl`,
   function IDs `e38fa087-9006-4d32-bd77-df7073406226` (cancel-order) and
   `a06c0be7-653c-4b12-a937-fe6be3395c14` (process-return)).
2. Once the platform artifact pipeline is healthy, redeploy **from this repo** (dashboard paste or
   CLI `supabase functions deploy cancel-order` / `process-return`) and re-probe with
   `OPTIONS` + a no-auth `POST` (expect 200 / 401 in <2 s).
3. **Do not** redeploy the old service-role `cancel-order` revision (v4) — it is the defect
   (service-role direct writes).

---

## B. `B-02` — No staging environment → 17-journey harness not executable (HIGH, unchanged)

The formal journey runner (`scripts/journeys/run-journeys.mjs`) refuses to run against production by
design; it is staging-only. Effective status: **0/17 journeys executed** (six journeys carry
partial, read-only production probe results — see `CRITICAL_USER_JOURNEY_MATRIX.md`).

**Required actions:** provision the staging project (or approve a disposable local/cloud scratch),
then run the harness with fixtures per `STAGING_JOURNEY_RUNBOOK.md`; a second battery pass records
journey statuses. This is also the precondition for reset-script validation (`R-15`).

---

## C. Operator-only security housekeeping (unchanged, from sessions 11–12)

| Item | Status | Required action |
| :--- | :--- | :--- |
| GitHub repo deletion of the legacy repository | Blocked | `gh` token lacks `delete_repo` scope — re-auth with the scope or delete via GitHub UI |
| Legacy repo secret scanning | Disabled | Enable secret scanning + push protection in GitHub settings for the legacy repo |
| Legacy project for the old brand | Pending | Turn off public exposure / archive per `REMAINING_BLOCKERS_AND_RISKS.md` `R-10` list |
| Exposed legacy credentials | Pending | Rotate the affected credentials (the ones identified in session 11); update any consumer configs |
| GitHub leaked-password toggle | Pending | Enable in account security settings |
| `adi-registration.properties` origin | Pending | Confirm/remove the unexplained file origin |
| Pending collaborator invite `mazenman890-ui` | Pending | Confirm or rescind the invitation |

---

## D. Remnants / low priority

- **`R-13`/`R-15`/`R-16-phase-2`:** push-to-remote remains declined; no Vercel/Git deploys; branch
  reporting surfaces (phase 2) and the reset dry-run remain future work.
- **`R-14` workspace cleanup:** `tmp-npm-cache` (~3k files) and the duplicate portable PG
  (`_tools\pgsql`, ~350 MB, superseded by `_tools\pgfull`) can be deleted by the operator. Note:
  filesystem enumeration in `apps/` and `tmp-npm-cache` is pathologically slow on this host
  (~3.5–5 min per tree), so cleanup will also speed up future secret scans.
- **Local scratch resources from this session (safe to stop/delete):**
  - Scratch PostgreSQL on `127.0.0.1:54329` (`_tools\pgscratch\data-mini3`, databases
    `wti_rehearsal_prod3` — **keep as backup evidence**, `wti_rehearsal_mini`, `wti_rehearsal_mini2`,
    `wti_src_mini` — disposable).
  - Loopback file-server scripts in `%TEMP%\opencode` (`serve-cancel-order*.ps1`) — servers stopped;
    scripts are harmless and can be deleted.
- **Pooler auth flakiness:** the pooler intermittently reports `password authentication failed` then
  succeeds on retry — any scripted psql/pg_dump use should retry (already done in the session
  scripts).

---

## E. What is NOT blocked (for the record)

- Cancellation + returns DB/RPC paths: **working** (verified).
- Anonymous storefront (catalog, availability, search): **working** after the SEC-014 follow-ups.
- Backup/restore: **working and rehearsed** (`B-01` resolved).
- Migration history: **reconciled**; future `supabase db push` is safe.
