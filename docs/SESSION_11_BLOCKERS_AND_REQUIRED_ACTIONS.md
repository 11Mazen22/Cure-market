# SESSION 11 BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-19 (session 11) · **Context:** `I:\White-template-Implementation-Isolated` ·
**Live project:** `gntpxffonjvnvadjclpl` (read-only throughout)
**Rule:** every status below reflects what was *actually attempted and observed this session*; nothing
is assumed from prior reports. Statuses: `PASS` / `FAIL` / `BLOCKED` / `NOT TESTED`. Per blocker: what
was attempted, exact evidence, what is missing, what was completed anyway, and the **smallest operator
intervention** that unblocks it.

---

## 1. `B-01` — complete database backup + verified restore

| Half | Status |
| :--- | :--- |
| Dump | **FAIL (live-probed)** — blocked at the container-runtime layer |
| Restore rehearsal | **BLOCKED** — no `pg_restore/psql`, no isolated destination |
| Automation | **PASS** — rehearsable chain prepared + all guards verified by execution |

**Attempted:** live `supabase db dump --project-ref gntpxffonjvnvadjclpl` probe (and `--dry-run`
inspection); tool inventory (`pg_dump`/`pg_restore`/`psql`/docker/podman absent); wrote/verified the
full rehearsal chain.

**Exact evidence:** `supabase db dump` → **exit 1 in 4.3 s**,
`DockerRunError: docker: command not found (podman also not found)`; dry-run shows the CLI provisions
an ephemeral login role `cli_login_postgres.<ref>` (via `aws-1-eu-west-1` pooler) then must execute
`pg_dump` in a container runtime the host lacks. Script guards (all executed): production-host deny
**exit 2**, missing-bundle **exit 2**, missing-pg-tools **exit 2**, no-psql fail-closed **exit 2**
(×2 scripts). 7/7 first-party PowerShell scripts parse clean (two latent bugs fixed — see session
report §3).

**Missing:** (a) either **Docker Desktop/Podman** *or* **PostgreSQL client tools 15+** on the
operator machine; (b) the **production DB password** (env var only); (c) a **scratch restore
destination** (isolated Supabase project preferred, or any local Postgres with free disk).

**Completed despite the blocker:** `restore-rehearsal.ps1` (end-to-end: SHA-256 + TOC gates →
scratch-DB create → `pg_restore` → parity → evidence JSON), `-UseEnvironmentPassword` parity mode,
two latent bug fixes, runbook/verification doc updates, storage archive **22/22** re-verified.

**Smallest operator intervention (either path; ~15 minutes when tools exist):**

1. Path A (no Docker): install PostgreSQL client tools → provide `PGPASSWORD` in the environment →
   `scripts/backup/new-verified-backup.ps1` → `scripts/backup/capture-parity-baseline.ps1 -PsqlHost <pooler host>` →
   `scripts/backup/restore-rehearsal.ps1 -BundleDir <bundle> -TargetHost <scratch host> -UseEnvironmentPassword`.
2. Path B (Docker): install Docker Desktop → `supabase db dump --project-ref gntpxffonjvnvadjclpl`
   (+ the same parity capture/rehearsal scripts).
3. Report the resulting bundle path + rehearsal evidence JSON; parity `exit 0` (or documented drift)
   closes the local half of `B-01`.

---

## 2. `B-02` — staging environment

**Status: BLOCKED** — no authorized staging exists.

**Attempted:** management-API project listing; branch listings (production: single `main` row,
`MIGRATIONS_FAILED`; second project: none); wrote and guard-tested the staging bootstrap; dry-run
executed.

**Exact evidence:** only **two** account projects exist — production and the unclassified
`qvfywwpoktmbjsunqizr` ("supabase-red-garden", Vercel-integration org, created 2026-10-08, no
branches, purpose unknown). `bootstrap-staging.ps1`: production deny **exit 2**, ambient-project deny
**exit 2**, `-DryRun` **exit 0**; `staging-smoke.mjs`: dry-run **exit 0**, prod-ref deny **exit 2**;
`functions deploy --use-api` **verified Docker-free**.

**Missing:** an **operator decision + authorization** — (a) a new dedicated staging project
(paid resource; free tier acceptable per plan), or (b) explicit written approval to repurpose
`supabase-red-garden`, or (c) a local Docker stack; plus staging API keys/DB password (operator
vault only).

**Completed despite the blocker:** `bootstrap-staging.ps1` one-command bring-up (link →
`db push --linked --skip-vault` → optional `functions deploy --use-api`; preserves/restores CLI link
state), smoke probe verified, journey harness upgraded (fixture-backed UJ-09/11/15 + `--selftest`
17/17), fixtures §5–§8, plan + runbook updates.

**Smallest operator intervention:** designate the staging ref (option a/b/c) → run
`powershell -File scripts/staging/bootstrap-staging.ps1 -StagingRef <ref> -DryRun` (inspect) then
without `-DryRun` (+ `-DeployFunctions` if functions should be exercised) → apply
`supabase/seed/staging_fixtures.sql` (staging SQL editor; it self-guards on
`wt.target_env='staging'`) → create the 5 synthetic accounts listed in its header.

---

## 3. `B-03` — SEC-012 / SEC-014 (and branch / capture / repair) migration rehearsal

**Status: BLOCKED** (staging-gated) — nothing applied anywhere; tests prepared.

**Attempted:** no new apply attempts (correctly); tests and probes re-verified as prepared.

**Exact evidence:** five prepared-unapplied migrations total (`20261018120000`, `20261018120100`,
`20261019120000`, `20261019130000`, `20261019140000`); `staging-smoke.mjs` implements the SEC-012/014
acceptance probes (anonymous `orders`/`coupons`/`profiles`/`notifications` denial + error hygiene).

**Missing:** `B-02` (staging), then the operator apply decision.

**Completed despite the blocker:** tests are runnable immediately after staging exists; the planner
list in `STAGING_ENVIRONMENT_PLAN.md` now includes the new `20261019140000` repair.

**Smallest intervention:** after `B-02` bring-up, run `db push --linked --skip-vault` (carries all five),
then `supabase/tests/sec012_coupon_scoping_staging.sql` + `sec014_anon_least_privilege_staging.sql`
(+ branch test if `R-16` approved) and `node scripts/staging/staging-smoke.mjs`.

---

## 4. `B-06` — **LIVE**: returns pipeline broken by function-body drift (new, 2026-10-19)

**Status: FAIL (live-verified availability defect)** — fix **prepared, unapplied**.

**Attempted:** read-only probe of the live RPC; compared live definition (`pg_get_functiondef`) with
migration files and history; traced `request_return`'s internal call; wrote the idempotent repair
migration.

**Exact evidence:** `select get_return_eligibility('<uuid>')` → `ERROR: 42703: column "delivered_at"
does not exist` (`PL/pgSQL function get_return_eligibility(uuid) line 13`); history records
`20261011010000` as applied; its file body is the corrected revision; the live body is the pre-fix
variant → `request_return` (corrected live) fails through it. ACLs correct (anon denied).

**Missing:** **authorization for a production DDL change** (deploy-gate class decision). Ideally the
`B-01` dump exists first (defense-in-depth), but a `CREATE OR REPLACE` of one function is low-risk and
reversible.

**Completed despite the blocker:** diagnosis, exact repro, and
`supabase/migrations/20261019140000_repair_return_eligibility_body_drift.sql` (idempotent; includes
ACL re-assertion and a post-apply verification query).

**Smallest operator intervention:** paste the migration file into the Supabase SQL editor (or run
`supabase db push --linked --skip-vault` once staging/link decisions allow) → run the file's
verification query → one end-to-end check that `request_return` no longer errors.

---

## 5. `R-15` — cron-containment rehearsal

**Status: BLOCKED** (staging-gated) — unchanged this session; no code changes.

**Evidence:** the prepared revision r5 fail-closed cron-dependency guard stands (any active business
job except `cleanup-completed-cron-history` aborts the reset); runtime rehearsal still requires a
staging clone where cron jobs 6/7 can be exercised safely.

**Smallest intervention:** after `B-02`, execute the r5 rehearsal block from
`SESSION_10_BLOCKERS_AND_REQUIRED_ACTIONS.md` on staging only.

---

## 6. `R-16` — branch-scoped inventory phase-1 apply decision

**Status: BLOCKED** (staging-gated + product decision) — unchanged.

**Evidence:** `20261019120000` + `supabase/tests/branch_scoped_inventory_staging.sql` prepared;
production branches confirmed single `main` (`MIGRATIONS_FAILED`) — no branch feature active.

**Smallest intervention:** after `B-02`, apply the branch migration **on staging only**, run the
branch test, and record the NOTICE evidence → decide approve/reject for production.

---

## 7. `R-10` — operator-only account / repo items

**Status: BLOCKED** (operator scope/credentials only). Read-only checks performed; **no account
setting changed**.

**New evidence this session:**

- `White-ecommerce-project-legacy` is **archived** and **secret scanning is DISABLED** on it — with
  current capabilities the token-bearing history **cannot be scanned**; the deletion remains the
  mitigation (decision: delete or consciously accept). `United-Motaheda` also archived.
- Clean repo `White-ecommerce-project-clean`: **private, not archived, admin+push**; sole
  collaborator `11Mazen22`; invitation to `mazenman890-ui` (write) still **pending**.
- `gh` still lacks `delete_repo`.

**Open items + smallest one-liners:**

1. **Legacy repo deletion** (after the accept/scan decision):
   `gh auth refresh -h github.com -s delete_repo` → `gh repo delete White-ecommerce-project-legacy`.
2. **`SESSION_HANDOFF` docs** — vault them or rotate the referenced material (operator vault action).
3. **Leaked-password toggle** — flip in the dashboard if the credential is still live (operator).
4. **`adi-registration.properties` origin** — operator confirms how it entered the tree; decide
   rotate-or-accept for its content.
5. **Invitation** — `mazenman890-ui` accepts (or it is withdrawn) — collaborator's action.
6. **Push decision** — the branch is now **ahead 4 local commits** (`d3eaeab` → session-8/9/10/11);
   nothing has been pushed; operator decides when the clean history goes to the remote.
7. **Deploy/reconciliation decisions** — `B-04`/`B-05` runtime dispositions and any production
   deploy remain operator-gated (see session-10 doc).

---

## 8. Journeys — **0/17 executed**

**Status: BLOCKED** (depends on `B-02`) — automation **PASS** (selftest 17/17; dry-runs verified;
production-ref deny verified).

**Smallest intervention:** once staging exists — `staging-smoke.mjs` → `run-journeys.mjs --selftest`
→ read-only pass → `run-journeys.mjs --mutations` on the confirmed isolated staging → record results
in `CRITICAL_USER_JOURNEY_MATRIX.md` (in place) with evidence paths.

---

## 9. What was completed this session despite the blockers

- Full re-verification of every capability claim (nothing assumed): tools, CLI token, projects,
  branches, GitHub scopes/state.
- `B-01`: complete rehearsable chain scripted + guard-tested; two latent script bugs fixed
  (`$PSScriptRoot`-in-param-default; PS 5.1 em-dash parse break); storage archive 22/22 re-verified.
- `B-02`: guarded one-command staging bootstrap; Docker-free `functions deploy --use-api` verified;
  smoke + journey harness upgraded (fixture-backed positive paths; `--selftest` 17/17).
- **`B-06`**: live returns defect found, diagnosed, repair migration prepared (unapplied).
- Full local battery green (§7 of the execution report) + doc set updated
  (`REMAINING_BLOCKERS_AND_RISKS.md` now carries the `B-06` row).

## 10. Suggested order of execution (operator)

1. **Pick the dump path** (PostgreSQL client tools + password, or Docker) → complete `B-01`
   (dump + parity capture + rehearsal evidence). *This protects every later step.*
2. **Apply `B-06` repair** (`20261019140000`) — small, reversible, restores a live customer flow.
3. **Designate staging** → `bootstrap-staging.ps1` → fixtures + accounts → `staging-smoke.mjs`.
4. **Staging rehearsals**: SEC-012/014 tests, branch test (`R-16`), cron containment (`R-15`).
5. **Journeys on staging** (read-only first, then `--mutations`) → update the matrix.
6. **`R-10` operator items** (deletion, vaulting, invite, push decision) in parallel whenever the
   operator is at the console.
7. Re-run the battery on the post-change tree before any release-gate re-evaluation.
