# Backup & Recovery Report — 2026-10-17

**Project:** `gntpxffonjvnvadjclpl`
**Verdict:** Storage archive **verified**. Database backup **BLOCKED**. Recovery gate **NOT SATISFIED**.
Accordingly, **no destructive reset was performed** (see `PHASE_D` status in the readiness report).

---

## 1. Storage archive — VERIFIED

| Item | Value |
|---|---|
| Location | `%LOCALAPPDATA%\WhiteTemplate-Backups\20261017-151911\storage\` |
| Manifest | `storage-manifest.json`, stored **alongside** the archive (not in Git) |
| Buckets archived | 3 non-empty buckets (of 8) |
| Objects | **22** |
| Bytes | **6,178,281** |
| Download failures | 0 |
| Size mismatches vs `storage.objects` metadata | 0 |
| SHA-256 re-verification after write | **22 / 22 match** |
| Filesystem ACL | Inheritance removed; `SYSTEM`, `Administrators`, owning user only |

Method: enumerated `storage.objects` (bucket, name, size, mimetype) into a local file; downloaded each object
through the Storage REST API; wrote each file and recorded `sha256` plus byte length; then re-read every file
and recomputed the digest. Object names are deliberately **not** reproduced in this report.

Sensitivity: the archive contains prescription images and payment receipts. It must not be copied into the
repository, uploaded to a public location, or attached to tickets.

**Limitation:** this archive proves the *bytes* are recoverable. It does not by itself restore the database
rows that reference them.

## 2. Database backup — BLOCKED

Three supported routes were attempted; all failed for environmental reasons, not for lack of authority over
the project.

| Route | Result | Evidence |
|---|---|---|
| `supabase db dump --linked` (official CLI) | **Fails** | Requires Docker: `docker: command not found (podman also not found)` |
| `pg_dump` (portable PostgreSQL 17.6 binaries) as the CLI login role | **Fails** | `permission denied for schema auth`, then `permission denied for table public.favorites` |
| `pg_dumpall --roles-only` | **Fails** | `permission denied for table pg_authid` |

Root cause: the CLI connects with a generated role `cli_login_postgres` that has **no table-level `SELECT`
grants** in `public` and no read access to `auth`. `pg_dump` opens every table with `LOCK TABLE … IN ACCESS
SHARE MODE`, which requires that privilege. The Management API path used by `supabase db query` executes as
`postgres` server-side, so reads succeed there — but that session cannot stream a dump to disk.

No superuser or `postgres` database password is available in this environment, and none was extracted or
guessed. A `--dry-run` of the CLI's dump command printed its own generated `PGPASSWORD` to stdout; that value
was **not** reused, and is treated as exposed (see §4).

## 3. Consequences for the reset

Phase C is a hard gate: *do not reset data without a credible, verified recovery path.*

The strongest feasible recovery evidence today is:

- `public` schema + data: **not dumped** — the only stored copy is the September
  `supabase/recovery_baseline/public_schema_live_dump.sql`, which Phase C1 §B.3 proved **stale**
  (+25 functions, +9 triggers, +2 policies).
- `auth` schema: **not dumped**, and not reachable with the available role.
- Storage bytes: **verified** (§1).
- Platform backups: `backups: null`, `pitr_enabled: false` (Phase C1 §H).

Deleting business rows or Auth users under those conditions would be irreversible in practice. **The reset
was therefore not executed.** No rows were deleted, no Storage objects were removed.

## 4. Credential exposure — action required

`supabase db dump --linked --dry-run` printed a generated database password in cleartext to this session's
output. The value was not copied into any file, report, or command. It should still be treated as disclosed:

1. Rotate that login credential (regenerate the project's database password / CLI login role) from the
   dashboard.
2. Review whether `cli_login_postgres` should retain a long-lived password at all.

No other secret, token, or connection string was printed during this run.

## 5. How to unblock the gate (human action)

Any one of these produces a verified dump:

1. **Enable PITR** on the project (dashboard → Database → Backups), then take a restore point.
2. **Dump from a machine with Docker**, using the official CLI:
   `supabase db dump --linked --file db-full.sql` (schema) and
   `supabase db dump --linked --data-only --use-copy --file db-data.sql`.
3. **Dump with an elevated connection string**: `pg_dump` using the `postgres` role (or the pooler
   connection string from Dashboard → Database settings), e.g.
   `pg_dump -Fc --schema=public --file db-public.dump "$DB_URL"`.

Then restore that dump into a **disposable** project (not the linked one) and compare table counts before
authorising any deletion. The Phase C1 §I.4 ordering and §I.5 verification queries remain valid.

## 6. Artifacts produced

| Artifact | Status |
|---|---|
| Storage bytes + `storage-manifest.json` | verified, ACL-restricted |
| `db-*.dump` / `db-public.sql` | **absent** (zero-byte files were removed by the failed attempts) |
| Roles dump | absent (permission denied) |

Nothing in this report contains object names, connection strings, passwords, or record contents.
