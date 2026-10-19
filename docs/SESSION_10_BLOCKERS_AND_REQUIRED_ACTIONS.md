# SESSION 10 — BLOCKERS AND REQUIRED ACTIONS

**Status:** `NOT READY — BLOCKERS REMAIN` (unchanged) · **Date:** 2026-10-19 (session 10)
**Purpose:** for every blocked task, the owner, the **smallest intervention** that unblocks it, and the
acceptance evidence required. Ordered by dependency — `B-01`/`B-02` unlock the most.

---

## 1. Priority chain (do in order)

### 1.1 `B-01` — verified dump + restore rehearsal (owner: operator with DB password)

- **Smallest intervention:** on a machine with PostgreSQL client tools and the DB password:
  1. `scripts/backup/new-verified-backup.ps1 -PoolerHost <host>` → `pg_dump -Fc` + README with SHA-256;
  2. `scripts/backup/capture-parity-baseline.ps1 -PsqlHost <host>` → dump-time counts baseline;
  3. restore the dump into a scratch database;
  4. `scripts/backup/verify-restore-parity.ps1 -PsqlHost <scratch> -BaselinePath <captured.json>`.
- **Acceptance:** dump + README present; restore ends with parity exit 0; evidence stored out-of-band.
- **Unblocks:** `R-15` execution gates, production migration approval prerequisites, reset safety.

### 1.2 `B-02` — isolated staging environment (owner: operator; may incur cost — requires authorization)

- **Smallest intervention:** create a Supabase staging project (or preview branch — decide cost), apply
  migrations + the `config.toml` function pins, deploy the five functions under test, seed
  `supabase/seed/staging_fixtures.sql`.
- **Then:** `node scripts/staging/staging-smoke.mjs` (acceptance) → `node scripts/journeys/run-journeys.mjs`
  (read-only probes first; `--mutations` only on confirmed staging).
- **Acceptance:** smoke exit 0; journeys executed with recorded evidence; matrix updated from real runs only.
- **Unblocks:** `B-03` dry-run, `R-15` dry-run, `R-16` apply test, `B-05` runtime, and all 17 journeys.

### 1.3 `B-03` — SEC-012/SEC-014 migrations (owner: product owner + DBA)

- **After 1.2:** apply both migrations on staging; run `supabase/tests/sec012_coupon_scoping_staging.sql`
  and `supabase/tests/sec014_anon_least_privilege_staging.sql`; the smoke probe confirms the closed surfaces.
  Then, with a fresh 1.1 backup + written approval, apply to production and re-run the read-only probes.
- **Acceptance:** staging tests pass; production re-check shows closed surfaces.

### 1.4 `R-15` execution (after 1.1 + 1.2)

- Staging dry-run of revision **r5** (expect: guard passes — 0 active business jobs if paused; dependency
  report 1/1 identity resolved). Production only with `wt.confirm_recovery_sha256` +
  `wt.confirm_owner_approval`, per `RESET_DATA_MANIFEST.md`.

### 1.5 `R-16` apply (after 1.2)

- Apply `20261019120000` on staging; run `supabase/tests/branch_scoped_inventory_staging.sql` (incl. the
  Part-3 hardening checks). Production after approval.

### 1.6 `R-10` operator items

- **Legacy repo deletion:** `gh auth refresh -h github.com -s delete_repo` →
  `gh repo delete 11Mazen22/White-ecommerce-project-legacy --yes` (or web UI).
- **`adi-registration.properties`:** confirm origin; remove if it proves to be a live credential.
- **`SESSION_HANDOFF.md`** (3 copies): vault/rotate decision.
- **Credential rotation decisions** (incl. Fanar key handling — gateway not deployed).
- **Leaked-password protection (`AR-03`):** enable in Supabase Auth settings (dashboard toggle) — one
  click; brings the advisor set down by one WARN.

### 1.7 Push decision (owner: operator)

- Local `main` is ahead of remote (3 commits after this session: `4635061`, `11207d7`, session-10 commit;
  none pushed — remote stays `d3eaeab`). Collaborator invite (`mazenman890-ui`) acceptance pending.

### 1.8 Deploy / reconciliation decisions (owner: engineering + product)

- Local-ahead functions (create-order, track-order, cancel-order, sms) — reconcile + deploy decision.
- Remote-only functions (resolve-permissions dead endpoint — remove or backport; capture-railway
  tombstone; `customerCancellation.ts`; root `import_map.json`) — keep or delete.
- `commit_inventory` migration (`20261019130000`, prepared, no-op live) — apply decision.
- `notification-worker` (local-only, `SEC-016`) — deploy decision; `ai-gateway` — deploy decision.
- `track-order` ping-window product review (B-05 residual note).

## 2. What is NOT blocked (no action needed)

- Local quality gates, scans, drift verification, backup-artifact verification — all green on the final
  tree (`SESSION_10_EXECUTION_REPORT.md` §8).
- Reset r5 guard, track-order config pin, staging automation — done and verified as far as this
  environment allows.

## 3. Evidence rules (unchanged)

- Value-free evidence only; no secrets/PII/prescription data; no invented IDs/states; a journey counts
  only when it was actually executed on staging with recorded evidence.
