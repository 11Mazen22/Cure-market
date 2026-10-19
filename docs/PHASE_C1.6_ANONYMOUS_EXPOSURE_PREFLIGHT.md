# PHASE C1.6 — ANONYMOUS RPC & EDGE FUNCTION EXPOSURE PREFLIGHT

**Project:** `gntpxffonjvnvadjclpl` — "Motahheda Pharmacy"
**Date:** 2026-10-17
**Mode:** READ-ONLY. No `GRANT`/`REVOKE`, no DDL/DML, no Cron change, no deployment, no function invocation.

Evidence classes: **[LIVE]** live catalog/API read · **[DEPLOYED]** source downloaded from the deployed
function · **[CODE]** repository source · **[INFERRED]** conclusion from two verified facts · **[OPEN]** unverified.

---

## 1. Target verification

| Check | Result |
|---|---|
| Linked CLI ref (`supabase/.temp/project-ref`) | `gntpxffonjvnvadjclpl` |
| Live session | `postgres` on `postgres`, PostgreSQL 17.6 |
| Management API ref | `gntpxffonjvnvadjclpl` |

No other project was contacted. No re-authentication or MCP change was performed.

---

## 2. Effective privileges — all overloads

Each name resolves to **exactly one** overload; there are no duplicate signatures to miss.

| # | Signature | SECURITY DEFINER | PUBLIC has EXECUTE | anon | authenticated | service_role | Triggers attached |
|---|---|---|---|---|---|---|---|
| 1 | `public.auto_dispatch_tick()` | yes | no | **yes** | yes | yes | 0 |
| 2 | `public.expire_stale_reservations(integer)` | yes | no | **yes** | yes | yes | 0 |
| 3 | `public.cleanup_stale_driver_locations(integer, integer)` | yes | **YES** | **yes** | yes | yes | 0 |
| 4 | `public.append_search_session_query(uuid, text, text)` | yes | **YES** | **yes** | yes | yes | 0 |
| 5 | `public.guard_order_fulfillment_review()` | yes | no | **yes** | yes | yes | 0 |

Raw ACLs **[LIVE]**:

```
auto_dispatch_tick()                    postgres=X | anon=X | authenticated=X | service_role=X
expire_stale_reservations(integer)      postgres=X | anon=X | authenticated=X | service_role=X
cleanup_stale_driver_locations(i,i)     =X/postgres | postgres=X | anon=X | authenticated=X | service_role=X
append_search_session_query(uuid,t,t)   =X/postgres | postgres=X | anon=X | authenticated=X | service_role=X
guard_order_fulfillment_review()        postgres=X | anon=X | authenticated=X | service_role=X
```

The leading `=X/postgres` is the **PUBLIC** grant. For those two functions a
`REVOKE ... FROM anon` alone would not be sufficient — `PUBLIC` would still confer EXECUTE.

### 2.1 Root cause: default privileges, not deliberate grants **[LIVE]**

`pg_default_acl` for owner `postgres`, schema `public`, functions:

```
postgres=X/postgres | anon=X/postgres | authenticated=X/postgres | service_role=X/postgres
```

Every function created by `postgres` in `public` **automatically receives EXECUTE for `anon`**. No migration
grants anon explicitly on any of these five. `20260905012000_auto_dispatch_tick.sql` does
`revoke all on function public.auto_dispatch_tick() from public;` — which removes the `PUBLIC` grant but
leaves the separate `anon` default grant intact.

Consequence: per-function revokes fix today's surface; they do **not** stop the next migration from
recreating it. This is addressed separately in §6.4 and is deliberately **not** part of the minimal fix.

### 2.2 Body inspection — actual authorization, not name matching

Read from `pg_get_functiondef` in full.

**`auto_dispatch_tick()` — NO authorization check.** Body opens with
`if not pg_try_advisory_xact_lock(hashtext('auto_dispatch_tick')) then return; end if;`, then expires offers,
inserts `delivery_assignments`, updates `orders`, calls `transition_order(...)`, and enqueues notifications to
drivers and admins. Writes business data with no caller check whatsoever.

**`cleanup_stale_driver_locations(integer, integer)` — NO authorization check.** Caller-supplied
`p_retention_days` and `p_batch_limit` feed directly into a `DELETE FROM public.driver_locations`.
A caller passing `p_retention_days = 0` would match every row. Destructive, caller-controlled, unauthenticated.

**`append_search_session_query(uuid, text, text)` — NO identity binding.** Writes `search_sessions` for
whatever `p_user_id` / `p_device_key` the caller supplies; the only validation is
"not both NULL". Integrity/privacy defect; no privilege escalation.

**`expire_stale_reservations(integer)` — GUARDED.**
```sql
if not public.is_admin() then
  raise exception using errcode = '42501', message = 'forbidden';
end if;
```
`is_admin()` resolves `coalesce(p_user_id, auth.uid())` against `profiles.role = 'admin'`. An anonymous
caller has `auth.uid() = NULL`, so the guard raises. **Not exploitable by anon**, despite holding EXECUTE.
The remaining anon grant is a defence-in-depth gap only.

**`guard_order_fulfillment_review()` — NOT A CALLABLE RPC.** It is declared `RETURNS trigger`. A trigger
function cannot be invoked as a normal function; a direct call fails with
`trigger functions can only be called as triggers`. It also has **0 triggers attached** and no callers —
it is currently dead code. The anon grant is inert, not an exposure.

### 2.3 Callers / dependencies **[LIVE] + [CODE]**

| Function | Depends on the grant? |
|---|---|
| `auto_dispatch_tick` | **Yes** — Cron job 7 runs `SET LOCAL ROLE authenticated; ... SELECT auto_dispatch_tick();`, so `authenticated` must keep EXECUTE. Also referenced by `apps/api/verify_auto_dispatch.js` (operator verification script). |
| `expire_stale_reservations` | **Yes** — Cron job 6 runs `SET LOCAL ROLE authenticated`. Its guard passes only because the injected claims identity `df4c117e-…` **exists in `profiles` and has role `admin`** (verified as booleans, no row data returned). |
| `cleanup_stale_driver_locations` | **No** — Cron job 9 runs as `postgres` without `SET ROLE`; no application or Edge caller found. |
| `append_search_session_query` | **No caller found** in apps or Edge functions (static search); defined by migration `20260826096000_product_intelligence_stage5_sessions.sql`. |
| `guard_order_fulfillment_review` | **No caller, no trigger.** |

---

## 3. Data API exposure

**What is verified [LIVE]:**

- `pg_default_acl` grants `anon` EXECUTE on new functions in `public`.
- `pg_db_role_setting` contains **no** `pgrst.db_schemas` for any role, so exposure is not set DB-side.
- `supabase config diff` / `config pull --dry-run` (authoritative remote config, read-only) report the API
  section's only delta as `api.max_rows` (remote 100000 vs default 1000). **`api.schemas` is not reported as a
  difference**, so the remote value equals the CLI schema default: `["public", "graphql_public"]`.
- The `public` and `graphql_public` schemas both exist.
- `authenticator` is a member of `anon`, `authenticated`, and `service_role` (`inherit_option = false`, i.e.
  PostgREST switches role per request rather than inheriting), so those roles are reachable through the
  gateway.

**Conclusion [INFERRED]:** functions in `public` with an `anon` EXECUTE grant are reachable at
`POST /rest/v1/rpc/<name>` for anyone holding the anon key, which ships inside the client apps.

**Caveat [OPEN]:** I did **not** issue an HTTP RPC call — the phase forbids it, and a probe of
`auto_dispatch_tick` would itself be the side effect under investigation. The schema conclusion rests on the
config tool reporting no override, not on an observed 200/404. Definitive confirmation is
`GET /v1/projects/{ref}/postgrest` via the Management API or Dashboard → Settings → API → Exposed schemas.

Net: **3 of 5 are reachable and unsafe or unguarded** (`auto_dispatch_tick`, `cleanup_stale_driver_locations`,
`append_search_session_query`), 1 is guarded (`expire_stale_reservations`), 1 is inert (`guard_order_fulfillment_review`).

---

## 4. Deployed Edge Functions

`verify_jwt` read from deployed function metadata **[LIVE]**; handler logic from source downloaded from the
deployed function into a temporary directory (**[DEPLOYED]**, repo untouched).

| Function | Deployed | `verify_jwt` | Handler authorizes caller? | Side effects | Assessment |
|---|---|---|---|---|---|
| `generate-embeddings` | ACTIVE v13 | **false** | **Yes** — requires `Authorization: Bearer ${CRON_SECRET}`, else `401 Unauthorized` | Paid embedding calls; mutates `products.embedding` | Protected by its own shared secret, not by the gateway |
| `process-return` | ACTIVE v7 | **false** | **Yes** — `auth.getUser()` with the caller's header → `401`; then `isStaff` / `actorType` checks throw `Forbidden` | Mutates `return_requests` | Protected in-handler |
| `sms-campaign-worker` | ACTIVE v8 | **true** | **Yes** — `getUser()` → `401`; admin check → `403 Insufficient privileges` | Sends SMS (paid), mutates campaign rows | Double-gated |
| `notification-worker` | **NOT DEPLOYED** | n/a | local source exists only | would send notifications | No deployed exposure |

Evidence quote, deployed `generate-embeddings`:

```ts
const CRON_SECRET = Deno.env.get("CRON_SECRET");
const authHeader = req.headers.get("Authorization") ?? "";
if (!CRON_SECRET || authHeader !== `Bearer ${CRON_SECRET}`) {
  return json({ error: "Unauthorized — this worker requires cron auth" }, 401);
}
```

Notes:

- `verify_jwt = false` on `generate-embeddings` and `process-return` is **intentional**, not a defect: both
  must be callable without a Supabase user JWT (cron and server-to-server), so they authenticate internally.
- The `CRON_SECRET` gate uses a plain string comparison, not a constant-time compare. Theoretical timing
  oracle only; low practical risk over a network, noted for completeness.
- If `CRON_SECRET` were unset, the handler fails **closed** (`!CRON_SECRET` short-circuits to 401).
- **Adjacent finding, outside scope:** `track-order` is also deployed with `verify_jwt = false`. Not assessed
  here; it should be added to the next preflight.

---

## 5. Correction to Phase C1

Phase C1 §E.2 listed `expire_stale_reservations(integer)` among functions with **no internal authorization
guard**. That was **wrong** — the body contains an `is_admin()` gate that raises `42501 forbidden`. The error
came from classifying by name/regex instead of reading the definition. It is corrected here and should be
carried into the Phase C1 report before any remediation is approved.

---

## 6. Minimal remediation proposal — **NOT EXECUTED**

Only functions proven unsafe to expose anonymously are revoked. Every statement names the full signature.
All of this is one transaction per group so a partial revoke cannot leave a half-applied policy.

### 6.1 Group A — close anonymous execution (3 functions)

```sql
BEGIN;

-- Unguarded, writes business data. Cron 7 needs `authenticated`, so that grant stays.
REVOKE EXECUTE ON FUNCTION public.auto_dispatch_tick() FROM PUBLIC, anon;

-- Unguarded, destructive, caller-controlled retention. Cron 9 runs as postgres (no SET ROLE),
-- and no application or Edge caller exists: authenticated can be revoked too.
REVOKE EXECUTE ON FUNCTION public.cleanup_stale_driver_locations(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.cleanup_stale_driver_locations(integer, integer)
  TO service_role;

-- No identity binding; caller supplies the user_id it writes for. No caller found, but the
-- `authenticated` revoke is deferred until runtime logs confirm zero use (see 6.2).
REVOKE EXECUTE ON FUNCTION public.append_search_session_query(uuid, text, text)
  FROM PUBLIC, anon;

COMMIT;
```

**Closes:** anonymous invocation of the dispatch engine, the driver-location reaper, and the search-session
writer — the three paths that survived the C1.5 Cron pause.
**Affected callers:** Cron 7 keeps working (only `anon` removed). Cron 9 keeps working (owner is `postgres`).
No application caller exists for either.
**Must remain:** `authenticated` on `auto_dispatch_tick` and `append_search_session_query`; `service_role` on all.

### 6.2 Group B — defence in depth (2 functions)

```sql
BEGIN;

-- Guarded by is_admin(); anon gets EXECUTE but the guard raises 42501. Remove the redundant grant.
REVOKE EXECUTE ON FUNCTION public.expire_stale_reservations(integer) FROM PUBLIC, anon;

-- RETURNS trigger: not callable as an RPC, and has no trigger attached. Inert grant.
REVOKE EXECUTE ON FUNCTION public.guard_order_fulfillment_review() FROM PUBLIC, anon, authenticated;

COMMIT;
```

**Affected callers:** Cron 6 keeps working — it runs as `authenticated`, which is preserved.
**Note:** `guard_order_fulfillment_review` should get a separate decision — attach the missing trigger or drop
it as dead code. Revoking EXECUTE neither fixes nor breaks that.

### 6.3 Verification after applying

```sql
-- expect: anon=false for all five; authenticated=true for auto_dispatch/expire/append; service_role=true everywhere
SELECT p.oid::regprocedure::text,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS svc_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('auto_dispatch_tick','expire_stale_reservations',
                    'cleanup_stale_driver_locations','append_search_session_query',
                    'guard_order_fulfillment_review')
ORDER BY 1;
```

- `supabase db advisors --type security` — `anon_security_definer_function_executable` should drop
  **68 → 63** (five functions lose anon).
- After re-enabling Cron (separate approval), confirm one successful cycle each for jobs 6, 7, 9 via
  `cron.job_run_details` — status `succeeded`.

### 6.4 Rollback

Restore the exact prior grants:

```sql
GRANT EXECUTE ON FUNCTION public.auto_dispatch_tick() TO anon;
GRANT EXECUTE ON FUNCTION public.expire_stale_reservations(integer) TO anon;
GRANT EXECUTE ON FUNCTION public.cleanup_stale_driver_locations(integer, integer)
  TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.append_search_session_query(uuid, text, text)
  TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_order_fulfillment_review() TO anon, authenticated;
```

Grants are additive, so rollback is safe and immediate. Re-verify with the §6.3 query and re-run the advisor.

### 6.5 Separately scoped work (NOT in this phase)

| Item | Why separate |
|---|---|
| Change Cron 7/6 to run as `postgres` and drop `SET LOCAL ROLE authenticated` | Lets `authenticated` EXECUTE be revoked too. Requires editing `cron.job.command` — a Cron change, out of scope. |
| `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon` | Stops the **next** migration from re-opening the hole. Global effect on future objects; needs its own review and a test-project rehearsal. |
| Revoke `authenticated` on `append_search_session_query` | Needs evidence it is unused at runtime (logs), not just static search. |
| `guard_order_fulfillment_review` | Decide attach-vs-drop; it is dead code today. |
| `track-order` `verify_jwt=false` review | Adjacent Edge surface not in this phase's scope. |

---

## 7. Uncertainties

1. **HTTP reachability not observed.** Established by inference (schema exposure + EXECUTE), not by an actual
   request. §3 states the definitive check.
2. **`api.schemas` evidence is indirect.** `config pull --dry-run` reports only differences; the absence of an
   `api.schemas` line implies equality with the `["public","graphql_public"]` default. If the tool omits that
   field from its comparison, the conclusion would be unsupported.
3. **Runtime callers of `append_search_session_query`** are unknown beyond static search of the repo.
4. **Deployed handler source** was downloaded during this phase and reflects the current deployment; it is not
   guaranteed to match the repo working tree.

---

## 8. Safety confirmation

- No `GRANT` or `REVOKE` was executed; no DDL, DML, migration, or Cron change.
- No function was invoked, directly or indirectly; no business logic was exercised.
- No data, Auth user, Storage object, or bucket was modified.
- No Edge Function was deployed, reconfigured, or invoked.
- No secret, token, credential, customer record, or payload was printed. Deployed function source was
  downloaded to a **temporary directory outside the repository**; the repository was not modified by it.
- No Git operation was performed.

**STOPPING HERE.** The proposal in §6 is not applied. Backup, reset, and permission work remain gated on
separate approval.
