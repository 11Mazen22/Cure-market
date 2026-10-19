# Security Remediation Report — 2026-10-17

> **Status: Phase B record — SUPERSEDED by the final hardening.** This document captures the first
> hardening phase (`20261017152000_security_anon_execute_hardening.sql`, anon-executable
> SECURITY DEFINER functions 68 → 63). The canonical, current-state report is
> [`SECURITY_REMEDIATION_REPORT.md`](./SECURITY_REMEDIATION_REPORT.md), which covers the follow-up
> migration `20261017201000_complete_security_definer_rls_and_acl_hardening.sql` (63 → 5) and all
> SEC-00x closures. Read this file as historical phase evidence, not as current posture.

**Project:** `gntpxffonjvnvadjclpl`
**Scope:** Phase B — close verified anonymous execution paths and guest-PII exposure.
**Migration:** `supabase/migrations/20261017152000_security_anon_execute_hardening.sql` (forward-only)

---

## 1. Applied changes

### 1.1 Anonymous EXECUTE removed (5 functions)

| Function | Before | After | Rationale |
|---|---|---|---|
| `public.auto_dispatch_tick()` | anon ✚ | anon ✖, auth ✔, service ✔ | No internal authorization; writes assignments, orders, notifications. Cron job 7 runs as `authenticated`, so that grant was preserved. |
| `public.cleanup_stale_driver_locations(integer, integer)` | anon ✚ **PUBLIC ✚** | anon ✖, auth ✖, service ✔ | Destructive `DELETE` with caller-controlled retention and no guard. Cron job 9 runs as the function owner, so `authenticated` was unnecessary. |
| `public.append_search_session_query(uuid, text, text)` | anon ✚ **PUBLIC ✚** | anon ✖, auth ✔, service ✔ | No identity binding — writes `search_sessions` for any supplied `user_id`. `authenticated` kept pending runtime-usage evidence. |
| `public.expire_stale_reservations(integer)` | anon ✚ | anon ✖, auth ✔, service ✔ | Guarded by `is_admin()` (raises 42501); grant was redundant. Cron 6 needs `authenticated`. |
| `public.guard_order_fulfillment_review()` | anon ✚ | anon ✖, auth ✖, service ✔ | `RETURNS trigger` with no trigger attached — not callable as an RPC. |

PUBLIC was revoked explicitly where it existed; revoking `anon` alone would have left those two functions
reachable.

### 1.2 RLS — `special_orders`

`special_orders` stores guest request data (name, phone, email, notes) and has **no owner column**, so
per-customer scoping is impossible. It was readable by every role via `USING (true)`, and updatable by any
authenticated user.

- Removed policies `Allow read access for all users` and `Allow update for authenticated users`.
- Added `special_orders: staff read` (SELECT) and `special_orders: staff update` (UPDATE), both
  `TO authenticated USING (public.is_manager())`.
- INSERT (`auth.role() = 'authenticated'`) left unchanged — submitter flow preserved.

## 2. Verification evidence

Effective privileges, read back from the catalog after applying:

```
append_search_session_query(uuid,text,text)   anon=false  authenticated=true   service_role=true
auto_dispatch_tick()                          anon=false  authenticated=true   service_role=true
cleanup_stale_driver_locations(integer,int)   anon=false  authenticated=false  service_role=true
expire_stale_reservations(integer)            anon=false  authenticated=true   service_role=true
guard_order_fulfillment_review()              anon=false  authenticated=false  service_role=true
```

Security advisors, before → after:

| Finding | Before | After |
|---|---|---|
| `anon_security_definer_function_executable` | 68 | **63** |
| `authenticated_security_definer_function_executable` | 110 | **108** |
| `function_search_path_mutable` | 2 | 2 (unchanged, out of scope) |
| `extension_in_public` | 5 | 5 (unchanged, out of scope) |
| `auth_leaked_password_protection` | 1 | 1 (Auth setting, requires approval) |
| **Total** | 186 | **179** |

Policy count stayed at 182 (two replaced by two). Cron jobs remain 6 total, 1 active — jobs 6, 7, 9, 10, 11
stay inactive as required.

## 3. Edge Functions — verified, no change required

`verify_jwt` read from deployed metadata; handler logic read from source downloaded **from the deployment**.

| Function | Deployed | `verify_jwt` | Independent handler authorization |
|---|---|---|---|
| `generate-embeddings` | yes | false | `Authorization: Bearer ${CRON_SECRET}` else 401 (fails closed if unset) |
| `process-return` | yes | false | `auth.getUser()` → 401, then `isStaff` / `actorType` checks |
| `sms-campaign-worker` | yes | true | `getUser()` → 401, admin check → 403 |
| `notification-worker` | **no** | n/a | not exposed |

No deployment was required or performed. `verify_jwt = false` on the first two is intentional (cron and
server-to-server callers), and both authenticate internally.

## 4. Remaining, explicitly unresolved

1. **63 anon-executable SECURITY DEFINER functions remain.** Each was verified to perform an internal
   `auth.uid()`/role check or to be a read-only catalogue helper. They are defense-in-depth gaps, not
   demonstrated exploits. See `PHASE_C1.6_ANONYMOUS_EXPOSURE_PREFLIGHT.md` §E.4.
2. **Root cause not yet fixed.** `pg_default_acl` grants EXECUTE to `anon` on every new `public` function, so
   the next migration can re-open this. Fixing it (`ALTER DEFAULT PRIVILEGES … REVOKE … FROM anon`) is a
   global change that needs its own review and a rehearsal.
3. **`track-order` is deployed with `verify_jwt = false`.** Out of this phase's scope; needs its own handler
   review.
4. **Leaked-password protection disabled** (HaveIBeenPwned). Auth setting, requires explicit approval.
5. **`special_order_requests` still allows anonymous INSERT** (`WITH CHECK (true)`) — a public enquiry form.
   Abuse control (rate limiting/captcha) is a product decision, not a silent policy change.
6. **`append_search_session_query` still grants `authenticated`** — no static caller found, but runtime usage
   is unproven; revoking on static evidence alone was rejected.

## 5. Rollback

Grants are additive; the prior state can be restored exactly:

```sql
GRANT EXECUTE ON FUNCTION public.auto_dispatch_tick() TO anon;
GRANT EXECUTE ON FUNCTION public.expire_stale_reservations(integer) TO anon;
GRANT EXECUTE ON FUNCTION public.cleanup_stale_driver_locations(integer, integer) TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.append_search_session_query(uuid, text, text) TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_order_fulfillment_review() TO anon, authenticated;

DROP POLICY IF EXISTS "special_orders: staff read"   ON public.special_orders;
DROP POLICY IF EXISTS "special_orders: staff update" ON public.special_orders;
CREATE POLICY "Allow read access for all users" ON public.special_orders FOR SELECT USING (true);
CREATE POLICY "Allow update for authenticated users" ON public.special_orders FOR UPDATE USING (auth.role() = 'authenticated');
```

## 6. Safety

No business rows were read, modified, or deleted. No DDL on tables. No Cron change. No Edge deployment.
No secret printed. Migration history gained one accurate row (`20261017152000`); the seven remote-only
migrations were left untouched.
