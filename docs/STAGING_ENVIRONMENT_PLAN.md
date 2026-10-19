# Staging Environment Plan

**Date:** 2026-10-18 (session 3 continuation program) · **session-6 update 2026-10-19** (still no staging project found; synthetic fixtures + branch test prepared) · **session-8 update 2026-10-19** (re-verified: no staging project/branch; Docker/deno/psql still absent; `commit_inventory` capture migration prepared) · **session-10 update 2026-10-19** (re-verified via management API: still no staging project/branch — one `main` branch, `MIGRATIONS_FAILED`; session-10 automation prepared: `scripts/staging/staging-smoke.mjs`, `scripts/journeys/run-journeys.mjs`, `scripts/backup/capture-parity-baseline.ps1` — syntax-checked and fail-closed, none executed) · **session-11 update 2026-10-19** (a second account project `supabase-red-garden` (`qvfywwpoktmbjsunqizr`, Vercel-integration org, created 2026-10-08) was discovered but remains unclassified — **not** staging; `scripts/staging/bootstrap-staging.ps1` guarded one-command bring-up prepared (production + unclassified-project denies, `-DryRun` — all verified); `supabase functions deploy --use-api` verified Docker-free; journey harness upgraded: fixture-backed positive paths (UJ-09/11/15) + `--selftest` 17/17 OK)
**Purpose:** a safe, isolated environment where the `SEC-012`/`SEC-014` migrations, edge-function
verification, and the 17 user journeys can be executed and verified **before** anything touches the
live project `gntpxffonjvnvadjclpl`.
**Hard rule:** staging never points at, links to, or mutates the live project. Staging gets its own
project ref / local URL and its own keys. No live data with real PII is copied into staging without
anonymization.

---

## 1. Current prerequisites status

| Requirement | Status | Notes |
| --- | --- | --- |
| Supabase CLI | **PASS** | v2.121.0 installed and on PATH. |
| Node.js + npm | **PASS** | used for app builds/tests. |
| Docker (for local stack / `db dump` jobs) | **FAIL** | not installed (`docker` not found); **session 11: proven to block `supabase db dump` end-to-end (`DockerRunError`)** — the dump paths are native client tools + DB password, or Docker Desktop. |
| `deno` (edge-function static execution/tests) | **FAIL** | not installed. |
| `psql` / `pg_dump` client tools | **FAIL** | not installed; CLI can substitute for most flows. |
| Live DB credentials in this shell | **BLOCKED (by policy)** | env vars (`SUPABASE_DB_PASSWORD`, `DATABASE_URL`, `PGPASSWORD`) intentionally unset; operator holds them. |
| `B-01` verified backup | **BLOCKED** | see `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` — required *before* staging is seeded from live. |
| Staging project exists | **NOT FOUND (re-verified session 11, 2026-10-19)** | No local link, no `project_id` in `supabase/config.toml`, no staging env files; production branch list: only the default branch (`MIGRATIONS_FAILED`). **Session 11:** a second account project was found — `qvfywwpoktmbjsunqizr` ("supabase-red-garden", Vercel-integration org, created 2026-10-08, no branches) — purpose unknown; **not** authorized staging; operator decision required. Owner approval also required before provisioning any new project (possible paid resource). |
| Synthetic fixtures + branch test | **PREPARED (session 6; extended session 11)** | `supabase/seed/staging_fixtures.sql` (env-guarded, idempotent, synthetic-only; session-11 §5–§8 add price backfill, the `STAGING10` coupon, zone note, and gated delivered-order/assignment fixtures that print the UJ-09/UJ-15 ids) and `supabase/tests/branch_scoped_inventory_staging.sql` (rolls back). **NOT RUN.** |
| Smoke + journey automation | **PREPARED (sessions 10–11)** | `scripts/staging/staging-smoke.mjs` (read-only SEC-012/SEC-014 acceptance probe; `--dry-run` verified) and `scripts/journeys/run-journeys.mjs` (API-level UJ-01…UJ-16 executor; write journeys behind `--mutations`; fixture-backed positive paths for UJ-09/11/15; `--selftest` 17/17 OK). Both refuse the production ref. **NOT RUN** against any staging (none exists). |
| Dump-time parity capture | **PREPARED (session 10)** | `scripts/backup/capture-parity-baseline.ps1` (psql; counts-only baseline at dump time) pairs with `verify-restore-parity.ps1`. Fail-closed without client tools (verified exit 2). |
| Staging bootstrap | **PREPARED (session 11)** | `scripts/staging/bootstrap-staging.ps1` — operator-run bring-up after the dump-seed: link → `db push --linked --skip-vault` (on a seeded staging this lands only the unapplied delta) → optional `functions deploy --use-api` (Docker-free). Hard-denies production; denies the unclassified ambient project unless `-ApproveAmbientProject`; `-DryRun` plan verified; preserves/restores the workstation CLI link state. **NOT RUN.** |

Two viable paths; both end with the same test suite executing. Session-6 additions:

- **Fixtures first:** run `supabase/seed/staging_fixtures.sql` after restore/seed (idempotent) so the
  journeys have a clearly-synthetic catalog (`STAGING-SYNTH-*`) and the 6 official branch ids.
- **No real side effects on staging:** payment methods manual-only, do not deploy notification workers
  (no real SMS/push ever leaves the machine), keep the AI gateway disabled in staging (no provider key)
  so it fails closed, and never load live credentials into the staging project.
- **Branch phase-1 test:** apply `supabase/migrations/20261019120000_branch_scoped_inventory_phase1.sql`
  on staging only after the two SEC migrations are decided, then run the branch test and record the
  NOTICE evidence.

---

## 2. Option A (recommended): cloud staging project, seeded from the verified dump

**Why recommended:** no Docker needed, exercises the real PostgREST/GoTrue/Storage stack, and lets us
test like production. Costs one small Supabase project (free tier is fine; delete after).

1. **Create** a new Supabase project (any region close to operators), e.g. `white-template-staging`.
   Record its ref/key values in the operator vault — never in the repo.
2. **Wire the CLI:**
   ```powershell
   supabase link --project-ref <staging-ref>        # operator run; uses access token
   ```
3. **Seed from the `B-01` dump** (after backup verification passes):
   ```powershell
   psql "postgresql://postgres:<staging-db-password>@db.<staging-ref>.supabase.co:5432/postgres" `
        -f .\backups\prod_public_auth_storage.sql
   ```
   *(If a full restore via `psql` is impractical, use `supabase db dump` / `pg_restore` equivalents —
   see `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`. Storage objects: restore the code archive only; the
   22/22 Storage archive from `BACKUP_AND_RECOVERY_VERIFICATION.md` can be re-uploaded to staging
   Storage if journey tests need images.)*
   **Session-10 tip:** capture a counts-only baseline at dump time
   (`scripts/backup/capture-parity-baseline.ps1 -PsqlHost <host>`) and diff the staging restore with
   `scripts/backup/verify-restore-parity.ps1 -BaselinePath <captured.json>` — the automate-ready
   B-01 parity rehearsal.
   **Session-11 tip:** the rehearsal is now end-to-end scripted — `new-verified-backup.ps1` →
   `capture-parity-baseline.ps1` → `restore-rehearsal.ps1` (scratch-DB create + `pg_restore` + parity
   + evidence JSON; refuses the production host and existing DB names — guards verified). The CLI
   dump path itself **requires Docker/Podman** (`DockerRunError`), so use native client tools + DB
   password or install Docker Desktop. For the post-seed bring-up, `bootstrap-staging.ps1` automates
   link → `db push --skip-vault` → optional `functions deploy --use-api`.
4. **Important — do NOT replay migrations from scratch first:** the local history is **not
   replay-safe from zero** because the applied `20261017201000_…hardening.sql` issues bare
   `ALTER POLICY` statements for policies that exist only in the live DB (remote-only drift; tracked
   in `DATABASE_MIGRATION_RECONCILIATION.md`). Seeding from the dump reproduces live exactly, so
   `supabase db push` then applies **only** the new unapplied migrations
   (`20261018120000`, `20261018120100`, plus — once `R-16` is approved for staging — the branch
   phase-1 `20261019120000`; `20261019130000` captures `commit_inventory` and is a no-op against any
   project that already has it; `20261019140000` repairs the live `get_return_eligibility` body drift
   — `B-06`) — exactly the delta we need to test.
   *(A separate future workstream — "fresh replay validity" — should make the history replayable from
   zero using `supabase/recovery_baseline/02/03_*.sql` as a pre-seed; out of scope here.)*
5. **Apply the delta:** `supabase db push` (or SQL editor with the two files in order).
6. **Run the test suite** (§4) and record results.
7. **Teardown:** delete the staging project (or pause) once results are recorded.

## 3. Option B (local): `supabase start` stack

Requires Docker Desktop. Steps: install Docker → `supabase start` → seed with the same dump →
`supabase db push` → run tests with `http://127.0.0.1:54321` endpoints.
Pros: zero cloud cost, safest. Cons: Docker absent today; cannot exercise hosted-only behaviors; more
setup drift risk. **Choose this only if Docker is being installed anyway for other work.**

---

## 4. Test suite to run in staging (exit criteria)

### 4.1 Security regression matrix
Execute every row of `SECURITY_REMEDIATION_PLAN.md` §6 (anonymized REST/RPC probes for the kept
surface; denial probes for `orders`/`profiles`/`coupons`; manager CRUD; `validate_coupon` flow;
`has_table_privilege` verification SQL). All rows must match "Expected after".

### 4.2 Edge functions
1. `supabase functions serve --env-file supabase/.env.staging` with `deno` installed **or** install
   the CLI's local runtime components; invoke each function with staged inputs — specifically
   `track-order` (owner JWT path + guest QR-token path + bogus token denial),
   `validate-coupon` (valid/invalid/expired codes), `process-return`, `generate-embeddings`
   (fail-closed `CRON_SECRET` check).
2. `B-04` drift check: `supabase functions download <slug>` for the deployed live functions and diff
   against `supabase/functions/**` (read-only; no deploy).

### 4.3 The 17 critical user journeys (`CRITICAL_USER_JOURNEY_MATRIX.md`)
Run each journey end-to-end in staging (web build against staging env + native app against staging
env). Record PASS/FAIL per journey with evidence (screenshots/log references). Journeys currently
**0/17 executed**; this is where they become executable. Runnable procedures: `STAGING_JOURNEY_RUNBOOK.md`
(session 9 — steps, negative checks, fixtures, evidence/cleanup, recording template). Session-10
automation: `scripts/journeys/run-journeys.mjs` executes the API-level checks read-only by default and
reports `BLOCKED` with the remaining manual step per journey; `scripts/staging/staging-smoke.mjs` covers
the §4.1 anonymous least-privilege acceptance read-only. Journeys remain **0/17** until an actual
staging run is recorded.

### 4.4 App-level gates
`node scripts/check-white-label.mjs` (PASS expected), `node scripts/check-no-console.mjs`,
web `tsc --noEmit` + `npm run build`, native `jest`, API `jest` — against staging env wiring where
relevant.

### 4.5 Safe-reset evidence
On staging only: reset/restore drill (destroy + restore from dump) to prove the runbook works.

---

## 5. Environment wiring for tests

| App | Variable | Staging value |
| --- | --- | --- |
| `apps/shopper-web` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE`, `VITE_SITE_URL` | staging project URL + anon key; `http://localhost:5173` |
| `apps/shopper-native` | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_APP_LINK_BASE` | staging URL/keys |
| Edge functions | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (function env), `CRON_SECRET`, CORS origins | staging values only |

Rules: staging keys never committed; `.env.local` files stay gitignored; test accounts are seeded
fixtures, not real users.

---

## 6. Status

- Plan: **PASS (this document)**
- Prerequisites: **BLOCKED** (Docker/deno absent; B-01 backup missing; operator credentials needed;
  re-verified 2026-10-19 session 9 — the management API lists no staging project/branch)
- Execution: **NOT RUN** (0/17 journeys remain unexecuted until staging exists; runbook ready —
  `STAGING_JOURNEY_RUNBOOK.md`; session-10 smoke/journey harnesses prepared + syntax-checked,
  fail-closed on the production ref, still unexecuted)

Required from operator to unblock: (1) authorize creating the staging project; (2) run `B-01` backup
so staging can be seeded; (3) provide staging DB password to the person running the seed (vault →
shell env, never pasted into the repo); (4) approve the `SEC-012`/`SEC-014` delta for staging apply.
