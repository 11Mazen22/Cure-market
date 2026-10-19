# B-06 — get_return_eligibility body-drift repair: before/after, verification, rollback

Session 12 evidence package (read-only validation complete 2026-10-19).

## 1. Defect (verified live, read-only)

- Production `public.get_return_eligibility(uuid)` still executes a body that reads
  `orders.delivered_at` — a column that does not exist — so EVERY call fails with
  `SQLSTATE 42703` (confirmed by direct MCP probe).
- `supabase_migrations.schema_migrations` contains `20261011010000_guard_return_request_ownership`
  (recorded as applied), but the live function body is NOT the corrected one. This is a
  body-drift defect: history says applied, body says otherwise.
- Impact: the customer returns pipeline is broken on the live project. Direct calls fail,
  and `request_return` (whose live body IS the corrected one) calls this function
  internally, so return SUBMISSION fails too. ACLs are already least-privilege
  (`anon` denied) — this is an availability defect, not a confidentiality one.

## 2. Captured live BEFORE state (verbatim)

- Source: `select pg_get_functiondef(...)` via read-only MCP SQL, session 12.
- Length: 2471 chars; `md5(def)` = `39c8d3b14facce9d0ec725c8f8a92d1e`.
- Exact body: `docs/evidence/session-12-b06/ROLLBACK_get_return_eligibility_pre_repair.sql`.
- Live ACL: `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`
  (no `anon`, no `PUBLIC`).
- Live security: `SECURITY DEFINER`, `SET search_path TO 'pg_catalog','public','pg_temp'`.
- Live code notable traits: reads `orders.delivered_at`; NO `auth.uid()` check and NO
  ownership predicate (`WHERE id = p_order_id` only) despite SECURITY DEFINER; prose reason
  strings; no prescription handling in the item loop.

## 3. AFTER state (prepared repair; applied per section 9)

- File: `supabase/migrations/20261019140000_repair_return_eligibility_body_drift.sql`.
- Idempotent `CREATE OR REPLACE`; touches only this function; re-asserts the ACL
  (`REVOKE ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated`).

## 4. Precise behavioral diff (before -> after)

| Aspect | BEFORE (live) | AFTER (repair) |
|---|---|---|
| Availability | always `42703` error | returns JSON |
| Auth check | none (SECURITY DEFINER leak surface) | `auth.uid()` NULL -> `{eligible:false, reason:UNAUTHORIZED}` |
| Ownership | not checked | `WHERE o.id = p_order_id AND o.user_id = auth.uid()` -> else `ORDER_NOT_FOUND` |
| Delivered timestamp | `orders.delivered_at` (column absent) | derived: `max(order_status_history.created_at) WHERE new_status='delivered'` |
| Not delivered | prose reason | `ORDER_NOT_DELIVERED` |
| Window | 14 days (same) | 14 days (same); `DELIVERY_TIME_MISSING` / `RETURN_WINDOW_EXPIRED` codes |
| Item prescription | not considered | resolved via `products` (`id`/`Code`/`Barcode`); ineligible -> `PRESCRIPTION_REVIEW_REQUIRED` |
| Item already returned | prose reason | `QUANTITY_ALREADY_REQUESTED` |
| All items unreturnable | n/a | `NO_RETURNABLE_ITEMS` |
| Response shape | `{eligible, reason, items[7 fields]}` | same keys/fields (stable codes instead of prose) |
| search_path | `pg_catalog, public, pg_temp` | `public, pg_temp` (pg_catalog is still searched first implicitly; no resolution change) |
| ACL | anon denied | anon denied (unchanged) |
| Volatility/security | plpgsql, SECURITY DEFINER | same signature; same SECURITY DEFINER |

Callers: only `public.request_return` references this function (live check).

## 5. Execution mechanisms (authorization required)

| Mechanism | Status |
|---|---|
| MCP `apply_migration` (agent, single transaction) | AVAILABLE; requires operator authorization |
| Dashboard SQL editor (operator) | AVAILABLE to the operator |
| `supabase db push` | NOT available here (needs linked DB password; dump paths need Docker) |

## 6. Post-apply verification (smallest safe set; all read-only)

```sql
-- a) service-role call: body must run (no 42703) and refuse unauthenticated callers
select public.get_return_eligibility('00000000-0000-4000-8000-000000000000'::uuid);
-- expected: {"eligible": false, "reason": "UNAUTHORIZED", "items": []}

-- b) simulate an authenticated call for a REAL delivered order (read-only):
with s as (select set_config('request.jwt.claims', '{"sub":"<order.user_id>"}', true))
select public.get_return_eligibility('<delivered_order_id>'::uuid) from s;
-- expected: JSON with eligible true/false and per-item rows (no error)

-- c) cross-user access must not disclose the order:
with s as (select set_config('request.jwt.claims', '{"sub":"<other_user_id>"}', true))
select public.get_return_eligibility('<delivered_order_id>'::uuid) from s;
-- expected: {"eligible": false, "reason": "ORDER_NOT_FOUND", ...}

-- d) ACL unchanged:
select proacl::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname='public' and p.proname='get_return_eligibility';
-- expected: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}

-- e) body hash recorded post-apply for evidence (pg_get_functiondef md5).
```

A return SUBMISSION end-to-end test (`request_return`) writes business rows; it requires a
designated synthetic order and is deferred to isolated staging (B-02). It is NOT part of the
production verification set.

## 7. Rollback / recovery procedure (minimal)

Trigger: any unexpected regression observed after applying the repair.

1. Re-apply the captured pre-repair body exactly:
   - File (verbatim capture, md5 `39c8d3b14facce9d0ec725c8f8a92d1e`):
     `docs/evidence/session-12-b06/ROLLBACK_get_return_eligibility_pre_repair.sql`.
   - Apply via the same mechanism used for the repair (MCP `apply_migration` with
     `name='rollback_get_return_eligibility_pre_repair'`, or the SQL editor).
2. `CREATE OR REPLACE` preserves ACLs; no grant changes needed.
3. Verify: `select md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n ...`
   equals `39c8d3b14facce9d0ec725c8f8a92d1e`.
4. Note: rolling back restores the PRE-EXISTING outage (42703 on every call). It is a
   status-quo-ante reset, not a fix. Only use it to stop unanticipated NEW breakage.

## 8. Provenance note

- The captured live body matches NO committed migration file: `20260830123500` (the original
  file) contains a `LEFT JOIN products` + prescription branch in the item loop that the live
  body does not have, and no other committed migration rewrites this function body.
- `20261017201000_complete_security_definer_rls_and_acl_hardening.sql` only runs
  `ALTER FUNCTION public.get_return_eligibility(uuid) SET search_path = pg_catalog, public, pg_temp;`
  (this explains the live search_path value); it does not touch the body.
- Conclusion: the live body is a remote-side revision that was never captured as a file, and
  although `20261011010000` is recorded as applied, its corrected body never took effect live
  (verified by the 42703 probe). The local repair migration (20261019140000) is ordered after
  all of these, so a future `db push` replay also converges to the corrected body.

## 9. POST-APPLY RECORD (2026-10-19, done)

- Applied with operator authorization via Supabase MCP `apply_migration`
  (`name=repair_return_eligibility_body_drift`) -> `{"success": true}`.
- Remote history row: `version=20261019091555, name=repair_return_eligibility_body_drift`
  (the local file remains `20261019140000_...`; a future `db push` will treat it as unapplied
  and re-run it - harmless, the body is idempotent).
- Post-apply `pg_get_functiondef`: md5 `a4a9f40fc431ba8c3af033f9da332582`, length 3191;
  contains `auth.uid()`, `order_status_history`, `NO_RETURNABLE_ITEMS`,
  `PRESCRIPTION_REVIEW_REQUIRED`.
- ACL unchanged: `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`;
  `proconfig` now `search_path=public, pg_temp`.
- Verification probes executed (read-only):
  - service role, unknown order -> `{"eligible": false, "reason": "UNAUTHORIZED", "items": []}` PASS
  - simulated authenticated owner, delivered order -> structured JSON with per-item rows
    (`RETURN_WINDOW_EXPIRED` at order level; 5 items with quantities) PASS (no 42703)
  - simulated cross-user -> `{"eligible": false, "reason": "ORDER_NOT_FOUND", "items": []}` PASS
- The 42703 availability defect is resolved live. A return SUBMISSION (`request_return`)
  write-path test still requires a synthetic order and stays deferred to staging.
