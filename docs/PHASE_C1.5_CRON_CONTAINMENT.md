# PHASE C1.5 — REVERSIBLE SUPABASE CLOUD CONTAINMENT

**Project:** `gntpxffonjvnvadjclpl` — "Motahheda Pharmacy"
**Window:** 2026-10-17 ~12:02–12:05 UTC
**Operation:** pause of 5 operational Cron jobs via `cron.alter_job(..., active := false)`
**Reversibility:** every job definition preserved; re-activation is one call per job (not performed)

---

## 1. Verified target project reference

| Check | Result |
|---|---|
| Linked CLI project ref (`supabase/.temp/project-ref`) | `gntpxffonjvnvadjclpl` |
| Management API ref | `gntpxffonjvnvadjclpl` ("Motahheda Pharmacy", ACTIVE_HEALTHY, eu-west-1) |
| Database session | `postgres` on `postgres`, network connection confirmed |
| `cron.alter_job` availability | present: `cron.alter_job(job_id bigint, schedule text, command text, database text, username text, active boolean)` |

The unrelated project `qvfywwpoktmbjsunqizr` was not contacted.

---

## 2. Jobs deactivated

| Job ID | Name | Schedule | Target function |
|---|---|---|---|
| 11 | `generate-embeddings-tick` | `*/2 * * * *` | `public.run_embeddings_if_pending()` |
| 7 | `auto-dispatch-tick` | `20 seconds` | `public.auto_dispatch_tick()` |
| 6 | `expire-stale-reservations` | `*/15 * * * *` | `public.expire_stale_reservations(500)` |
| 10 | `audit-prescription-storage-integrity` | `17 3 * * *` | `public.refresh_prescription_storage_integrity()` |
| 9 | `cleanup-stale-driver-locations` | `30 3 * * *` | `public.cleanup_stale_driver_locations()` |

Matched on **ID + name pair**, not ID alone, so a reused ID could not be hit by accident.
`cron.unschedule()` was not used; no job was deleted or recreated; no command string was rewritten.

---

## 3. Definitions preserved

For every job, the following were compared before and after and are **identical**:
`jobname`, `schedule`, `username`, `database`, `md5(command)`, `length(command)`.

Command text was compared by hash only — no job command, embedded identity value, or secret was printed.

**Definition drift occurrences: 0.**

| Job | `md5(command)` before | after |
|---|---|---|
| 6 | `616c42a2b31b5b4178cbeddb1d389372` | identical |
| 7 | `5f3523c85b6d5278f48b112e5ed9ddbd` | identical |
| 9 | `9693226ee4ea6dcceb38c1633fea7bef` | identical |
| 10 | `b35de46b7c1248f62893be2757fb8bb0` | identical |
| 11 | `71733e823f0e53b082b5d9c6e0b74d49` | identical |
| 12 | `17aae456a7512588d72c88f173c63e12` | identical |

Job count: 6 before, 6 after. Added: 0. Removed: 0.

---

## 4. Cleanup-history job unchanged

`cleanup-completed-cron-history` (job 12, `23 * * * *`) remains **active**, with an identical
definition and hash. No other job was modified, added, or removed.

---

## 5. Before / after active-state comparison

| Job ID | Name | Before | After |
|---|---|---|---|
| 6 | `expire-stale-reservations` | active | **inactive** |
| 7 | `auto-dispatch-tick` | active | **inactive** |
| 9 | `cleanup-stale-driver-locations` | active | **inactive** |
| 10 | `audit-prescription-storage-integrity` | active | **inactive** |
| 11 | `generate-embeddings-tick` | active | **inactive** |
| 12 | `cleanup-completed-cron-history` | active | active (unchanged) |

Inactive count after the change: **5** — exactly the intended set.

### 5.1 Timing verification

A run-history re-sample taken 75 seconds apart confirmed the pause actually stopped execution rather
than only changing the flag:

| Job | Last run (UTC) | Runs in final 2-min window |
|---|---|---|
| 6 | 12:00:00 | 0 |
| 7 | 12:03:02 | 0 |
| 11 | 12:02:00 | 0 |

Job 7 (20-second cadence) recorded one final tick at 12:03:02 — the in-flight cycle at the moment of
the change — and **none afterwards**. Job 11's next expected tick (12:04:00) did not occur. This is the
expected `pg_cron` behaviour: the flag change takes effect on the next scheduling decision.

---

## 6. Commands executed and results

Only one statement performed a mutation:

```sql
select jobid, jobname, cron.alter_job(jobid, active := false) is null as altered
from cron.job
where (jobid, jobname) in (
  (6,'expire-stale-reservations'),
  (7,'auto-dispatch-tick'),
  (9,'cleanup-stale-driver-locations'),
  (10,'audit-prescription-storage-integrity'),
  (11,'generate-embeddings-tick'))
order by jobid;
```

- Returned all 5 targeted rows with exit code 0.
- The `altered` column read `false` for each row. That is an artifact of the probe expression, not a
  failure: `cron.alter_job` returns `void`, and `void IS NULL` evaluates to `false`. State was therefore
  verified by re-reading `cron.job` directly, which shows all five `active = false`.
- No retry was attempted, and no alternative mutation was substituted.

Redaction: job commands were never selected as text in this phase, only `md5()` and `length()`.

---

## 7. Remaining external side-effect paths (NOT covered by this pause)

Pausing Cron is containment, **not** a security boundary. These paths remain open:

| Path | Status | Why it still matters |
|---|---|---|
| Direct RPC via Data API | **open** | `auto_dispatch_tick()`, `cleanup_stale_driver_locations(int,int)` and `append_search_session_query(...)` are still `EXECUTE`-granted to `anon` and have **no internal authorization guard**; an anonymous caller can invoke the dispatch and location-cleanup logic the pause was meant to quiet. `expire_stale_reservations(int)` is also anon-granted but **is** guarded by `is_admin()` (correction in Phase C1.6 §2.2), so it is a defence-in-depth gap only. |
| Edge Functions | **open** | 12 deployed functions remain invokable. `generate-embeddings` and `process-return` are declared `verify_jwt = false` in local config (deployment state unverified), so the paid embeddings path may still be reachable over HTTP even with Cron 11 paused. |
| Notification worker | **open if running** | `apps/api` worker and the `notification-worker` Edge function are not gated by Cron. If either is running with service credentials it can still drain `notification_outbox` and send push/SMS. |
| `sms-campaign-worker` | **open** | Invoked directly, not scheduled by pg_cron. |
| Storage-triggered or user-initiated writes | **open** | Ordinary application traffic remains fully functional. |

Re-activating any job is a separate, explicitly authorized action:

```sql
select cron.alter_job(<job_id>, active := true);
```

---

## 8. Safety confirmation

- **No business data deleted, truncated, or modified.** Global counters are identical to the Phase C1
  snapshot: 94 tables, 182 policies, 134 SECURITY DEFINER functions, 8 buckets, 22 Storage objects,
  26 auth users, 30 orders, 8,283 products, 154 migration rows.
- **The one in-flight `auto_dispatch_tick` cycle (12:03:02) wrote nothing.** Every table that function can
  touch was compared with the pre-change snapshot and is unchanged: `delivery_assignments` 55,
  `notifications` 924, `notification_outbox` 892, `inventory_reservations` 325, `orders` 30,
  `order_status_history` 182, `prescriptions` 7. This was checked because a 20-second job cannot be assumed
  to have been idle at the moment of the change.
- **No grants, function definitions, RLS policies, extensions, or role definitions changed.**
- **No DDL, no migrations created or modified, no schema change.**
- **No Storage object read, moved, or deleted.**
- **No Edge Function deployed or reconfigured; no project setting changed.**
- **No business function executed manually** — only the `cron.alter_job` control operation.
- **No job reactivated.**
- **No secrets, tokens, passwords, connection strings, customer rows, or payloads printed.**
- **No Git operation**: nothing fetched, pulled, pushed, staged, or committed.

**STOPPING HERE.** No backup export, data deletion, permission change, migration repair, or job
re-activation was started, and none will be without separate approval.
