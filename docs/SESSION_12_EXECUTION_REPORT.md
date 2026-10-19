# Session 12 - Execution report (2026-10-19)

Scope: "EXECUTE THE REMAINING BLOCKERS" - complete as much of the actual release process as
possible via real execution (not further preparation): `B-06` repair, `B-01` backup + verified
restore, `B-02` staging, operator dependencies. Release status remains
**NOT READY - BLOCKERS REMAIN**.

Workspace: `I:\White-template-Implementation-Isolated` (the only writable workspace). `ORIG`,
`App-Redesign`, `Master-Audit` untouched (read-only). No deploys, no resets, no merges/rebases,
no pushes. Remote `main` verified unchanged at `d3eaeab` (local ahead 4 -> 5 with this commit;
nothing pushed).

## 1. Headline results

| Item | Result |
|---|---|
| `B-06` returns defect | **RESOLVED - repair applied + verified live** (operator-authorized) |
| `B-01` backup | Direct `pg_dump -Fc` toolchain installed + **entire chain validated end-to-end**; production dump pending operator credential handoff |
| Restore rehearsal | **PASS 19/19 parity** (real tools, scratch cluster); prod-dump rehearsal venue = staging (local scratch provably incompatible, see 3) |
| `B-02` staging | Operator chose: create new free project (pending project ref + password file) |
| Battery | All green (lint 0, strict scan 0, web 16/16, domain 15/15, gateway 117/117, track-order 14/14, journeys selftest 17/17, drift 16/16, backup 22/22, build 0) |
| Journeys | 0/17 executed (staging-gated; unchanged) |
| Push | Operator declined this session ("keep local") - remote untouched |

## 2. B-06 - production returns pipeline: FIXED (applied + verified)

Defect (found session 11, re-verified session 12 read-only): live
`public.get_return_eligibility(uuid)` executed a stale body reading a non-existent
`orders.delivered_at` -> `SQLSTATE 42703` on every call; `request_return` calls it internally,
so return submission failed too. Migration history recorded `20261011010000` as applied but
the body never took effect (drift). ACLs were already least-privilege (anon denied) -
availability defect, not confidentiality.

Execution (operator-authorized):

- Applied via Supabase MCP `apply_migration` (`name=repair_return_eligibility_body_drift`) ->
  `{"success": true}`. Remote history row: `20261019091555`.
- Post-apply checks (all read-only, all PASS):
  - body now contains `auth.uid()`, `order_status_history`, `NO_RETURNABLE_ITEMS`,
    `PRESCRIPTION_REVIEW_REQUIRED`; `pg_get_functiondef` md5 `a4a9f40fc431ba8c3af033f9da332582`
    (3,191 chars); `proconfig` `search_path=public, pg_temp`;
  - ACL unchanged: `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`;
  - service role, unknown order -> `{"eligible": false, "reason": "UNAUTHORIZED", "items": []}`;
  - simulated authenticated owner of a real delivered order -> structured JSON
    (`RETURN_WINDOW_EXPIRED` at order level; 5 item rows) - no 42703;
  - simulated cross-user -> `{"eligible": false, "reason": "ORDER_NOT_FOUND", "items": []}`.
- Rollback artifact captured **byte-exact** before the change: length 2471,
  md5 `39c8d3b14facce9d0ec725c8f8a92d1e`, file
  `docs/evidence/session-12-b06/ROLLBACK_get_return_eligibility_pre_repair.sql` (md5 verified
  against the live body). Re-applying it via the same mechanism restores the status quo ante.
- Full before/after analysis + verification set + rollback procedure:
  `docs/evidence/session-12-b06/B06_before_after_diff_and_rollback.md`.

Notes: the local migration file `20261019140000_repair_return_eligibility_body_drift.sql`
remains the source of truth; a future `db push` will treat it as unapplied and re-run it -
harmless (idempotent). A return SUBMISSION (`request_return`) end-to-end test writes business
rows and stays deferred to staging with a synthetic order.

## 3. B-01 - backup + verified restore: toolchain DONE and proven; prod dump pending credential

Real executions this session:

- Installed portable PostgreSQL 17.8 (EDB binaries zip, user-space, no admin install, no
  service) at `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\_tools\pgfull\pgsql`
  (`pg_dump`, `pg_restore`, `psql`, `initdb` all verified; a duplicate complete copy exists at
  `_tools\pgsql` and can be deleted).
- Created a scratch cluster (user-space `initdb`, `127.0.0.1:54329`, trust auth) with a
  purpose-built mini source database (133 tables, 120 functions, policies, migration rows).
- Executed the full chain end-to-end, all PASS:
  1. `capture-parity-baseline.ps1` (dump-time baseline) -> written;
  2. `new-verified-backup.ps1` -> `pg_dump -Fc` (548 TOC entries), SHA-256 recorded in README;
  3. `restore-rehearsal.ps1` -> hash verified, `pg_restore` exit 0 / 0 error lines,
     **19/19 parity items PASS**, evidence JSON written.
- Failure-path behavior observed for real: a deliberately broken bundle (0-byte dump) was
  correctly rejected by the hash/TOC gates (fail-closed confirmed by execution).
- Defect found BY EXECUTION and fixed: PowerShell 5.1 array splatting in
  `restore-rehearsal.ps1` passed the inner parity call's `-Name value` pairs positionally
  (latent - guard-only testing could never expose it). Replaced with hashtable splatting.
- Automation switches added so the operator-handoff flow runs headless:
  `-UseEnvironmentPassword` on `new-verified-backup.ps1`, `capture-parity-baseline.ps1` and
  `restore-rehearsal.ps1`; `-BaselinePath` passthrough on `restore-rehearsal.ps1`. All backup
  scripts parse clean.

Blocked on: the production DB password. Operator chose the secret-file handoff. Target file:
`C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\_secret\prod-db-password.txt` (not present
at session close). Agent flow once present (verified pieces): session pooler
`aws-1-eu-west-1.pooler.supabase.com:5432` as `postgres.gntpxffonjvnvadjclpl` ->
`new-verified-backup.ps1 -UseEnvironmentPassword` -> immediate dump-time baseline capture ->
restore rehearsal -> parity gate.

Rehearsal venue constraint (evidence, read-only probes): the local scratch can NOT rehearse
the production dump - the live schema uses **pgvector** (`products.embedding` column + HNSW
index + `search_products_semantic`/~35 vector functions), **pg_cron** and **supabase_vault**
(config-dump tables), and **pg_net**; none are installable from this EDB bundle, and `vault`
data would raise hygiene issues in a local DB. The verified restore therefore runs on the
staging project (full extension set) once `B-02` exists.

Also re-confirmed: `supabase db dump` remains unusable from this host (bash+sed script behind
a Docker gate) and is incomplete by design (excludes `auth`, `storage`,
`supabase_migrations`) - the direct `pg_dump -Fc` remains the B-01 artifact.

## 4. B-02 - staging: decision made; provisioning pending

Operator decision (this session): create a **new free Supabase project** and provide
(a) its project ref and (b) the DB password via
`...\_secret\staging-db-password.txt`. Pending at session close (file absent).

On arrival: guarded `scripts/staging/bootstrap-staging.ps1` (production + ambient-project
denies), synthetic fixtures, `staging-smoke.mjs`, the prepared SEC-012/014 staging suites,
then `scripts/journeys/run-journeys.mjs` (0/17 -> results). Staging is also the venue for the
B-01 prod-dump restore rehearsal and the deferred B-06 submission e2e.

## 5. Battery (executed this session)

- `npm run lint` -> exit 0 (typecheck + no-console + no-secrets + white-label clean).
- `node scripts/check-no-secrets.mjs --strict` -> exit 0 (same 7 non-failing infos as session 11).
- `npm run test:shopper-web` -> 16/16 PASS; `test:domain-prescriptions` -> 15/15 PASS;
  `test:ai-gateway` -> 117/117 PASS; `track-order.test.cjs` -> 14/14 PASS.
- `node scripts/journeys/run-journeys.mjs --selftest` -> 17/17 registered (execution still 0/17).
- `scripts/security/verify-drift-evidence.ps1` -> verified=16, mismatch=0, missing=0.
- `scripts/backup/verify-backup-artifacts.ps1` -> 22/22 multiset (sha256 + bytes) exact match.
- `npm run build` -> exit 0.

## 6. R-10 / security operability (operator-only; unchanged)

- `gh` account `11Mazen22` scopes unchanged (still no `delete_repo`); legacy-repo secret
  scanning still disabled; vault/rotate + leaked-password toggle + `adi-registration.properties`
  origin + invite `mazenman890-ui` still pending - all operator actions, carried from session 11.
- Hygiene this session: no secret values printed, echoed, or stored in the repository. New
  secret convention created outside the repo:
  `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\_secret\`. All backup artifacts remain
  under the backup root.

## 7. Git state (session close)

- One session commit on top of `a2df643`: script hardening (3 backup scripts), B-06 evidence
  package, session-12 reports, canonical doc updates. Local `main` ahead 5; remote `main`
  untouched (`d3eaeab`), verified via `git ls-remote` (read-only).
- No deletions, no merges, no rebases, no force operations, no pushes.

## 8. What happens next (ordered)

1. Operator: drop `_secret\prod-db-password.txt` (B-01) and create the staging project +
   `_secret\staging-db-password.txt` + ref (B-02).
2. Agent (B-01): production dump + dump-time baseline + restore rehearsal on staging -> closes
   the reset gate.
3. Agent (B-02): bootstrap staging -> smoke -> SEC-012/014 suites -> 17 journeys.
4. Operator: B-03 apply decision (after staging dry-run evidence) + R-10 pack + push decision.
