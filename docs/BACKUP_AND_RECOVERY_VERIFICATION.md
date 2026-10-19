# BACKUP AND RECOVERY VERIFICATION REPORT (`D3` Gate)

**Verification Date:** 2026-10-17  
**Authorized Project:** `gntpxffonjvnvadjclpl` (`Motahheda Pharmacy`)  
**Local Backup Root:** `%LOCALAPPDATA%\WhiteTemplate-Backups\20261017-151911\`  
**Pre-Argon Merge Code Backup:** `%LOCALAPPDATA%\WhiteTemplate-Backups\20261017-pre-argon-merge\`

---

## 1. Recovery Gate Decision Summary

> [!IMPORTANT]
> **Hard Recovery Gate Enforced:**  
> While the **Supabase Storage Archive** is **100% complete and SHA-256 verified (`22/22` objects)**, a full **PostgreSQL Database Dump (`pg_dump`) and Test Restore (`pg_restore`)** could not be completed from this workstation due to two environmental constraints documented below.  
> In strict compliance with Phase 1 (`D3`) and Phase 8 of the Execution Contract (**"No verified backup + restore = no live destructive reset"**), **zero business rows or Storage objects were deleted from `gntpxffonjvnvadjclpl`**.

---

## 2. Supabase Storage Backup Verification (PASS — 100% Verified)

An automated cryptographic audit was executed against `%LOCALAPPDATA%\WhiteTemplate-Backups\20261017-151911\storage\` and its manifest (`storage-manifest.json`):

| Bucket ID | Archived Object Count | Archived Bytes | Missing Files | Size Mismatches | SHA-256 Hash Matches | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `noata-ai-migration-backups` | 2 | 4,056,162 | 0 | 0 | 2 / 2 | **VERIFIED** |
| `prescriptions` | 5 | 817,843 | 0 | 0 | 5 / 5 | **VERIFIED** |
| `receipts` | 15 | 1,304,276 | 0 | 0 | 15 / 15 | **VERIFIED** |
| `product-images` | 0 | 0 | 0 | 0 | 0 / 0 | **VERIFIED (Empty)** |
| **Total** | **22** | **6,178,281** | **0** | **0** | **22 / 22 (100%)** | **PASS** |

- All object paths and customer filenames are omitted from this report to preserve privacy and PII boundaries.
- Live `storage.objects` counts on `gntpxffonjvnvadjclpl` were cross-checked and match the local archive (`noata-ai-migration-backups`: 2, `prescriptions`: 5, `receipts`: 15, `product-images`: 0).

---

## 3. PostgreSQL Database Backup & Restore Verification Status (BLOCKED)

### 3.1 Root Causes Preventing Local `pg_dump` / `pg_restore`
1. **Temporary CLI Login Role Table Privilege Restriction**:
   - When `supabase db dump --linked` runs without `PGPASSWORD`, it provisions a temporary role `cli_login_postgres` that is **not** a member of `postgres`.
   - Because earlier security hardening revoked `PUBLIC` table privileges on 37 legacy/Prisma tables in `public`, `pg_dump` as `cli_login_postgres` fails with `permission denied for table ...`.
2. **No Direct `postgres` Database Password (`PGPASSWORD`) or Docker Engine on Host**:
   - Neither `SUPABASE_DB_PASSWORD` / `PGPASSWORD` nor Docker Desktop (`docker`) is present in the local environment, preventing a direct `pg_dump -U postgres -Fc` and a local ephemeral Postgres container test restore.

### 3.2 Operator Unblocking Runbook (To Complete `D3` Before Running Scope B Reset)

> **Session-9 addition (2026-10-19):** after the restore, run `scripts/backup/verify-restore-parity.ps1`
> against the scratch instance — it compares row/object counts with the committed counts-only baseline
> `scripts/backup/restore-parity-baseline.json` (exit 0 = parity, 1 = mismatch, 2 = setup error).
> Root cause 2 is unchanged: this host still has no `pg_dump`/Docker/DB password.
> **Session-10 addition (2026-10-19):** capture the comparison baseline at dump time with
> `scripts/backup/capture-parity-baseline.ps1 -PsqlHost <host>` (same JSON shape; psql; fail-closed
> without client tools — exit 2 verified) and pass it to `verify-restore-parity.ps1 -BaselinePath`.
> **Session-11 additions (2026-10-19):** the CLI dump path was probed end-to-end and **fails at the
> container-runtime layer** — `supabase db dump --project-ref …` exits 1 in ~4 s with
> `DockerRunError: docker: command not found (podman also not found)`; the CLI executes `pg_dump`
> inside a container runtime, so **native client tools + the DB password remain the operator path**
> (or install Docker Desktop). New `scripts/backup/restore-rehearsal.ps1` completes the chain:
> README SHA-256 cross-check + TOC gate + scratch-DB create (never reuses an existing name) +
> `pg_restore` + parity + machine-readable evidence JSON; it **refuses the production host** (exit 2,
> verified) and **refuses a pre-existing database name** (exit 2, verified). `verify-restore-parity.ps1`
> gains `-UseEnvironmentPassword` (single-prompt flow). Two latent script bugs were found and fixed
> while testing: `$PSScriptRoot` is empty inside `param()` defaults under `powershell -File`
> (PS 5.1) — affected `verify-restore-parity.ps1` + `capture-parity-baseline.ps1` (defaults now
> resolve in the body); and `new-verified-backup.ps1` contained UTF-8 em-dashes that PS 5.1
> (ANSI file read, no BOM) turns into smart quotes, breaking the parse — it now parses clean.
> **Session-12 update (2026-10-19):** the tooling gap is **solved and proven**. Portable
> PostgreSQL 17.8 (EDB binaries, user-space, no admin install, no service) is installed at
> `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\_tools\pgfull\pgsql`, and the full chain
> was executed end-to-end on a local scratch cluster (`initdb`, `127.0.0.1:54329`):
> `capture-parity-baseline.ps1` → `new-verified-backup.ps1` (`pg_dump -Fc`, 548 TOC entries,
> SHA-256 recorded) → `restore-rehearsal.ps1` (`pg_restore` exit 0, 0 error lines,
> **19/19 parity PASS**, evidence JSON written). A deliberately broken 0-byte bundle was
> rejected fail-closed by the hash/TOC gates (observed). One latent defect was found by
> execution and fixed: PS 5.1 array splatting passed the inner parity call positionally (now
> hashtable splatting); `-UseEnvironmentPassword` / `-BaselinePath` were added for the operator
> handoff flow. Remaining: the production DB password — the operator chose the secret-file
> handoff (`_secret\prod-db-password.txt`, outside the repo, name-only handling). Rehearsal
> venue note: the local scratch CANNOT restore the production dump (pgvector
> `products.embedding` + HNSW index, pg_cron / supabase_vault config-dump tables, pg_net are
> not installable from the EDB bundle) — the verified restore runs on the staging project. The
> destructive reset gate therefore **remains CLOSED** until the production dump + verified
> restore complete.

Once the operator provides the direct `postgres` password (`PGPASSWORD`) and runs against an isolated scratch database or local Postgres instance:

```powershell
# 1. Create custom-format full backup (schema + data) as role postgres
$BackupDir = "$env:LOCALAPPDATA\WhiteTemplate-Backups\20261017-151911\db"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

pg_dump `
  --host="aws-0-eu-central-1.pooler.supabase.com" `
  --port=5432 `
  --username="postgres.gntpxffonjvnvadjclpl" `
  --dbname="postgres" `
  --format=custom `
  --file="$BackupDir\gntpxffonjvnvadjclpl_full.dump"

# 2. Verify archive table of contents
pg_restore --list "$BackupDir\gntpxffonjvnvadjclpl_full.dump" > "$BackupDir\gntpxffonjvnvadjclpl_toc.txt"

# 3. Perform test restore into an isolated scratch Postgres database
pg_restore `
  --dbname="postgresql://postgres:postgres@localhost:54322/scratch_restore_verify" `
  --no-owner `
  --no-privileges `
  "$BackupDir\gntpxffonjvnvadjclpl_full.dump"
```

After verifying row counts in `scratch_restore_verify`, the operator can execute `supabase/seed/merchant_clean_reset_and_demo_seed.sql` with `SET LOCAL app.confirm_clean_merchant_reset = 'VERIFIED_BACKUP_AND_RESTORE_COMPLETE';`.

---

## Status Note — Independent Audit Pass (`2026-10-17`)

**This runbook has not yet been executable.** At audit time the workstation has no `pg_dump`,
`psql`, or Docker in `PATH` and no `PGPASSWORD` for the production project, so the
`gntpxffonjvnvadjclpl_full.dump` referenced above **does not exist yet**. What exists and is
verified: the storage archive (`22/22` SHA-256) — see `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` §1 for
the authoritative, current status and gate criteria. The destructive reset gate therefore remains
**CLOSED**.
