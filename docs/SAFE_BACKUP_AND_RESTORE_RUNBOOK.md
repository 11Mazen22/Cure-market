# SAFE BACKUP AND RESTORE RUNBOOK

**Scope:** `gntpxffonjvnvadjclpl` (`Motahheda Pharmacy` — live business data) and the
`I:\White-template-Implementation-Isolated` workspace.
**Status: RESET GATE CLOSED — BLOCKED.** (Backup half satisfied in session 13 — production dump
+ 19/19 restore rehearsal PASS, see §5/§8; reset execution itself is still blocked pending
staging.) Neither the original
(`supabase/seed/merchant_clean_reset_and_demo_seed.sql` — stale schema, see `RESET_DATA_MANIFEST.md` §4)
nor the current prepared script (`supabase/seed/merchant_clean_reset_v2_prepared.sql`, revision **r5**)
may execute until every gate item in §5 is satisfied and signed off. Session-6 re-verification
(2026-10-19): no `pg_dump`/`pg_restore`/`psql`/Docker on this host and no DB credentials in this shell;
the storage archive was re-verified as an **exact multiset match** (22/22, SHA-256 + byte length,
duplicates included) by the new `scripts/backup/verify-backup-artifacts.ps1`; the credential-holding
operator can produce the missing dump with the prepared `scripts/backup/new-verified-backup.ps1`.
**Session-9 addition (2026-10-19):** a committed counts-only parity baseline
(`scripts/backup/restore-parity-baseline.json`, captured read-only via the management API) plus
`scripts/backup/verify-restore-parity.ps1` (SecureString prompt; exit 0 = parity, 1 = mismatch,
2 = setup error) make the restore-rehearsal acceptance step mechanical.
**Session-10 addition (2026-10-19):** `scripts/backup/capture-parity-baseline.ps1` captures the
counts-only baseline at dump time (same JSON shape; runs psql over the operator's connection), so the
rehearsal can be diffed against a baseline captured immediately around the `pg_dump` instead of the
fixed session-9 snapshot; the stub run without client tools fails closed (exit 2, verified).
**Session-11 addition (2026-10-19):** the CLI dump path was probed end-to-end and fails at the
container-runtime layer (`supabase db dump --project-ref` exits 1 in ~4 s with `DockerRunError: docker:
command not found (podman also not found)` — the CLI executes pg_dump in a container). The rehearsable
chain is now complete: dump (`new-verified-backup.ps1`, operator credentials) → dump-time parity
baseline (`capture-parity-baseline.ps1`) → `scripts/backup/restore-rehearsal.ps1` (scratch-DB create
with existing-DB refuse, `pg_restore`, parity diff, evidence JSON; production-host deny verified
exit 2, missing-tools fail-closed verified exit 2). Two latent script bugs were fixed: `$PSScriptRoot`
is empty in `param()` defaults under `powershell -File` (affected `verify-restore-parity.ps1` +
`capture-parity-baseline.ps1`; defaults now resolve in the body) and a PS 5.1 em-dash parse break in
`new-verified-backup.ps1`.

---

## 1. What exists today (verified in this audit)

| Artifact | Location | What it protects | Verification |
| :--- | :--- | :--- | :--- |
| Storage archive (22 objects: `prescriptions`=5, `receipts`=15, `noata-ai-migration-backups`=2) + manifest | `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261017-151911\` (`storage-manifest.json`) | Private storage-bucket objects (this row's earlier "public `product-images`" description was wrong) | Re-verified 2026-10-19 as an **exact multiset match** (SHA-256 + byte length, duplicates included) via `scripts/backup/verify-backup-artifacts.ps1` — **PASS** |
| Code snapshot (pre-Argon-merge) | `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261017-pre-argon-merge\` | `apps/` + `packages/` source before redesign merge | Directory inventories recorded |
| Migration history | `supabase/migrations/` (158 files) + live `supabase_migrations.schema_migrations` (latest `20261017202000`) | Schema evolution | Recomputed this audit; remote/local reconciled (`DATABASE_MIGRATION_RECONCILIATION.md`) |
| Baseline file manifest | `docs/baseline_file_hashes_2026-10-17.json` (1,504 entries) | Detects file-level drift in the workspace | Used for change inventory |

## 2. What does **not** exist (the blocker)

| Missing artifact | Why it matters |
| :--- | :--- |
| **Full logical database dump (`pg_dump -Fc`) of `gntpxffonjvnvadjclpl`** | Storage + migrations + code cannot reconstruct business rows (orders=30, products=8283, profiles=23, prescriptions=7, notifications=924 and all related rows). Without it, a destructive reset is unrecoverable. |
| **Verified restore rehearsal (`pg_restore` into a scratch instance)** | An untested dump is not a backup. Row-count/policy/function parity must be demonstrated. |
| **Auth schema backup** (`auth.users` etc.) | User identities cannot be reconstructed from `public` data alone. Supabase dashboards do not export passwords; document the accepted limitation. |

Environment fact: this audit workstation has **no `pg_dump`, `psql`, or Docker** in `PATH`, and
**no `PGPASSWORD`** for the production database. Therefore this runbook cannot be executed here;
it is written for the operator who holds credentials.

## 3. Prerequisites for the operator

- [ ] PostgreSQL client tools major version **≥ server major version** (`pg_dump`, `pg_restore`).
- [ ] Database password for user `postgres` on `gntpxffonjvnvadjclpl` (Supabase Dashboard →
      Project Settings → Database). Provide it **only** via environment variable; never paste it
      into a file, report, or shell history.
- [ ] A scratch restore target: an isolated Supabase project (preferred) or local Postgres with
      enough disk (≥ observed DB size; check `SELECT pg_database_size(current_database())`).
- [ ] Connectivity through the **session pooler** host (required for `pg_dump` on hosted
      Supabase; the direct `db.<ref>.supabase.co` host needs the IPv4 add-on).
- [ ] Enough local disk: `I:` drive had ~150 GB free at audit time.

## 4. Operator procedure

### 4.1 Dump (read-only on production)

```powershell
# PowerShell (Windows). Replace <POOLER_HOST> with the session-pooler hostname from the dashboard.
$env:PGPASSWORD = Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText   # or paste in-session
pg_dump -Fc --no-owner --no-privileges `
  -h <POOLER_HOST> -p 5432 -U postgres -d postgres `
  -f "C:\Users\<user>\AppData\Local\WhiteTemplate-Backups\2026-XX-XX-live\gntpxffonjvnvadjclpl.dump"
Remove-Item Env:\PGPASSWORD
```

Record metadata (append to the backup folder `README.md`):

```powershell
Get-FileHash "<dump>" -Algorithm SHA256    # record hash + file size + UTC timestamp
pg_dump --version                          # record tool version
```

### 4.2 Verify the dump without restoring

```powershell
pg_restore -l "<dump>" | Select-Object -First 40     # TOC must list public schema + tables
pg_restore -l "<dump>" | Measure-Object -Line        # sanity: thousands of entries, not 0
```

### 4.3 Restore rehearsal (into scratch instance)

```powershell
$env:PGPASSWORD = "<scratch-db-password>"
pg_restore --no-owner --no-privileges -h <SCRATCH_HOST> -p 5432 -U postgres -d postgres "<dump>"
Remove-Item Env:\PGPASSWORD
```

Then verify parity (read-only SQL in the scratch instance):

```sql
SELECT count(*) FROM public.orders;        -- compare with live count captured before reset
SELECT count(*) FROM public.products;      -- live reference at audit time: 8283
SELECT count(*) FROM public.profiles;      -- 23
SELECT count(*) FROM public.prescriptions; -- 7
SELECT count(*) FROM public.notifications; -- 924
SELECT count(*) FROM pg_policies WHERE schemaname IN ('public','storage');
SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public';
```

Acceptance: table row counts match the pre-reset snapshot, policy/function counts are within the
expected reconciliation envelope, and `pg_restore` exits `0`.

### 4.4 Storage parity

Extension objects (`storage.objects` metadata) live in the database; the **bytes** live in the
storage backend. The 22-object archive in §1 covers bytes. After restore, re-verify the manifest:

```powershell
# For each entry in storage-manifest.json compare sha256 against the archived file (existing script pattern from the 2026-10-17 run)
```

## 5. Gate criteria — destructive reset may proceed only when ALL are true

1. Dump file exists, SHA-256 recorded, size > 0, and `pg_restore -l` lists `public` schema.
2. Restore rehearsal completed with exit code `0` into an isolated target.
3. Parity checks in §4.3 pass against the pre-reset snapshot (counts captured immediately before
   any write).
4. Storage manifest re-verified (22/22 SHA-256).
5. Operator explicitly authorizes the reset in writing (change ticket / written confirmation).
6. Reset executes via `supabase/seed/merchant_clean_reset_and_demo_seed.sql` **inside a
   transaction** wherever possible, with a post-reset count report appended to the backup folder.

**Current state against the gate (updated session 13, 2026-10-19):** items **1–3 are now
DEMONSTRATED** on the live project — production `pg_dump -Fc` with SHA-256 recorded (bundle
`C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261019-223318-live\`, dump SHA-256
`fb769b292483bea16839c1f9c647293e7d6d544317639d0425a067e1255c2ce1`), `pg_restore` exit 0 into a
local scratch cluster, and **19/19 parity PASS** against a dump-time baseline (restored size
81,204,915 bytes). Item 4 (storage 22/22) remains verified by `verify-backup-artifacts.ps1`;
item 5 (written reset authorization) is **not granted**; item 6 (reset execution) stays blocked
until staging exists and the reset script is dry-run there. → **Backup half of the gate: PASS.
Reset itself remains CLOSED/BLOCKED.**

## 8. Session-13 completion record — production dump + restore rehearsal (2026-10-19)

Executed end-to-end against the live project with the operator's credentials (secret file, never
printed):

| Step | Result |
| :--- | :--- |
| `pg_dump -Fc` (portable PG 17.8, pooler) | exit 0 — `gntpxffonjvnvadjclpl.dump`, SHA-256 `fb769b29…5c2ce1`, 548 TOC entries |
| Dump-time parity baseline | `baseline-captured.json` captured immediately around the dump |
| Pre-apply ACL schema dump | `pre-sec012-014-schema.sql`, SHA-256 `20da16c5…da7f6ba` |
| Restore into scratch cluster (`127.0.0.1:54329`, `wti_rehearsal_prod3`) | `pg_restore` exit 0, **0 errors**, 11 TOC entries excluded |
| Parity verification | **19/19 PASS** (counts + key invariants), restored size 81,204,915 bytes |

Tooling changes validated by execution: `restore-rehearsal.ps1` gained `-ExcludeExtension`
(excludes extension objects — plus their `COMMENT`, `TABLE DATA`, `SEQUENCE SET` entries — with
evidence fields) because `pg_cron`, `pg_net`, and `supabase_vault` have no Windows builds; a
string-index size-parse bug was fixed in `capture-parity-baseline.ps1` and
`verify-restore-parity.ps1` (previously truncated multi-digit sizes to one character). The
remaining Windows rehearsal limitation is documented: platform extensions cannot be installed
locally, so their objects are excluded from the rehearsal while all application objects are
restored and parity-checked.

Rollback SQL for the session-13 schema changes (independent of this dump) lives in
`docs/evidence/session-13/`.

## 6. Rollback plan if a reset was wrongly executed

1. Stop writes to the instance (maintenance banner / disable deploys).
2. Restore from the most recent verified dump per §4.3 (production target this time).
3. Re-verify row counts and RLS policies; re-run the security invariant checks referenced in
   `SECURITY_REMEDIATION_REPORT.md`.
4. Record incident + evidence in `docs/REMAINING_BLOCKERS_AND_RISKS.md`.

## 7. Cadence recommendation (not yet implemented)

- Daily automated `pg_dump` to encrypted off-site storage (operator-owned scheduler).
- Weekly restore rehearsal into a scratch project.
- On every backup: SHA-256 + timestamp appended to a machine-readable manifest; alert on failure.
