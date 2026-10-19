# Security Remediation Plan — remaining live findings (session 3)

**Date:** 2026-10-18 (session 3 continuation program)
**Applies to:** live Supabase project `gntpxffonjvnvadjclpl` (read-only inspected; **nothing applied**)
**Status vocabulary:** PASS / FAIL / BLOCKED / NOT RUN / UNVERIFIED.
**Hard rule:** no live change ships until (a) `B-01` backup+restore proof exists, (b) dry-run in staging
(`STAGING_ENVIRONMENT_PLAN.md`), (c) the operator approves the exact files below (`B-03`).

---

## 1. Findings covered by this plan

| ID | Severity | Finding (live, 2026-10-18) | Deliverable | Status |
| --- | --- | --- | --- | --- |
| `SEC-012` | HIGH | Policy `coupons: authenticated read active` (SELECT, `{public}`) lets any signed-in user enumerate every active coupon code via PostgREST. Bonus: remote-only drift policy `coupon_batches public read` exposes active batch metadata anonymously. | `supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql` | **APPLIED + VERIFIED (2026-10-19, session 13; remote row `20261019194843`)** |
| `SEC-014` | HIGH | `anon` holds arwdDxtm-class grants on ~85 `public` tables (incl. **78 TRUNCATE** rows) + USAGE on 5 sequences. RLS blocks today's data access, but any future policy mistake becomes direct exposure. | `supabase/migrations/20261018120100_sec014_anon_least_privilege.sql` (+ anon-read follow-up `20261019120500`) | **APPLIED + VERIFIED (2026-10-19, session 13; remote rows `20261019194854` + `20261019194951`/`20261019195041`)** |
| `B-04`/`SEC-016` | MEDIUM | Edge-function source drift (remote vs repo) cannot be inspected without `deno`/access token. | Verification procedure §7 (no code change) | **UNVERIFIED** |
| `B-05` | MEDIUM | `track-order` handler auth. | Static review **PASS** (§7). No source change needed. Deployed-revision check remains blocked by `B-04`. | **REVIEWED (source); deployed UNVERIFIED** |
| `AR-04` (audit claim) | — | Prior audit claimed an anonymous insert path on `special_order_requests`. **Corrected:** the INSERT policy is `{authenticated}`-only (`WITH CHECK (auth.uid() IS NOT NULL AND (user_id IS NULL OR user_id = auth.uid()))`). | Correction recorded in `FINAL_INDEPENDENT_AUDIT.md` | **CORRECTED** |
| `DB-drift` | LOW | `coupon_batches` policies (`coupon_batches admin all`, `coupon_batches public read`) are not created by any tracked migration (remote-only; see `DATABASE_MIGRATION_RECONCILIATION.md`). The `public read` one is dropped by the SEC-012 migration. | Included in `…120000_…sql` | **ADDRESSED IN FIX** |

Evidence sources: live catalog queries (policies via `pg_policies`, grants via
`information_schema.role_table_grants`, function flags via `pg_proc` + `pg_get_functiondef`),
static client scans of `apps/shopper-web/src` + `apps/shopper-native/src` (2026-10-18).

---

## 2. Prepared change set (forward-only; APPLIED 2026-10-19 in session 13)

```
supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql
supabase/migrations/20261018120100_sec014_anon_least_privilege.sql
supabase/migrations/20261019120500_sec014_followup_anon_read_dependencies.sql   (added session 13)
```

Both original files: `BEGIN … COMMIT` + `NOTIFY pgrst, 'reload schema';`, header comments state
authorization gate + rationale + evidence, no data changes. Session 13 applied them directly to
production under the operator's direct-production authorization (with per-statement transactional
dry-runs and post-apply verification), followed by the anon-read follow-up grants for
`inventory_state` and `search_synonyms`, which are the two dependencies of intentional anonymous
read paths (`available_inventory`, `search_effective_products`). Canonical migration rows were
reconciled by `20261019210000_reconcile_session13_applied_versions.sql`; executable rollback SQL
lives in `docs/evidence/session-13/`. Historical staging gates (`B-01`/`B-02`) were satisfied
differently: `B-01` completed (dump + 19/19 restore rehearsal); `B-02` was waived by the operator's
direct-production authorization.

---

## 3. `SEC-012` — coupon read scoping

**Fix:** `DROP POLICY IF EXISTS "coupons: authenticated read active" ON public.coupons;` plus
`DROP POLICY IF EXISTS "coupon_batches public read" ON public.coupon_batches;`

**Why safe:**
- No client code reads `public.coupons` or `public.coupon_batches` directly (static scan); shopping
  flows validate coupons through the SECURITY DEFINER RPC `validate_coupon(...)` and the
  `validate-coupon` edge function — untouched.
- Managers keep full CRUD via `coupons: manager all` / `coupon_batches admin all` /
  `coupon_batches: manager all` (`{authenticated}` + `is_manager()`).
- Anonymous reads were already denied (qual required `auth.uid()`); only the authenticated-wide SELECT
  disappears.
- `coupon_batches public read` is unused + untracked (drift) — dropping it removes anonymous exposure
  of active-batch metadata without affecting clients.

**Rollback (exact as captured live 2026-10-18, roles were `{public}`):**

```sql
CREATE POLICY "coupons: authenticated read active" ON public.coupons
  FOR SELECT USING ((auth.uid() IS NOT NULL) AND (is_active = true));
CREATE POLICY "coupon_batches public read" ON public.coupon_batches
  FOR SELECT USING ((is_active = true) AND ((expires_at IS NULL) OR (expires_at > now())));
```

---

## 4. `SEC-014` — anonymous least-privilege (tables/views/sequences)

**Fix:** `REVOKE ALL PRIVILEGES ON ALL TABLES|SEQUENCES IN SCHEMA public FROM anon;` then re-grant the
**evidence-backed** anonymous storefront surface (SELECT only):

| Object | Why anon needs it |
| --- | --- |
| `"Branch"` | native branch list / web branch picker (direct reads) + `resolve_delivery_zone` body |
| `"DeliveryZone"` | `resolve_delivery_zone` body |
| `products` | direct client reads + `get_category_counts`, `get_featured_products`, `get_related_products`, `get_trending_products`, `search_effective_products` bodies |
| `product_effective_prices` (view) | `get_effective_product`, `search_effective_products` bodies |
| `promotions`, `promotion_products` | web `/offers` direct reads |
| `product_reviews`, `review_helpful_votes`, `product_review_stats` (view) | web product-review surfaces |
| `available_inventory` (view) | native stock reads |

Key insight: those catalog RPCs are **SECURITY INVOKER + anon-executable**, so they execute as `anon`
and their relations *must* stay readable — this is why "revoke everything" alone would break the
public storefront. The other anon-executable RPCs (`search_products`, `search_products_fuzzy`,
`get_catalog_light`, `get_popular_searches`, `validate_inventory`) are **SECURITY DEFINER** and are
unaffected by `anon` table grants.

**Why safe:** every INSERT/UPDATE/DELETE/ALL policy in `public` is authenticated-scoped (verified);
no anonymous write path exists; kept tables' policies only reference kept tables. Anything else `anon`
could previously have reached now **fails closed**.

**Deliberately NOT changed (documented decisions):**
- Function EXECUTE grants for helpers (`expand_search_query`, `find_synonym_terms`, `normalize_arabic`,
  `debug_search_relevance`, `set_product_embedding`, `search_products_semantic`,
  `append_search_session_query`, `point_in_polygon`, `haversine_km`): several were granted by tracked
  migrations (intentional or benign under invoker rights). After this migration they cannot exceed the
  new anon table surface. Optional future cleanup: revoke `ann anon EXECUTE` on
  `debug_search_relevance`, `set_product_embedding`, `search_products_semantic` — evaluate separately.
- The 5 anon `SECURITY DEFINER` catalog/search functions: intentional (storefront).
- Storage policies: already scoped to `authenticated` by applied `20261017201000`.

**Rollback:**

```sql
GRANT ALL ON ALL TABLES    IN SCHEMA public TO anon;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon;
NOTIFY pgrst, 'reload schema';
```

---

## 5. Apply procedure (operator, after approvals)

Preconditions:
1. `B-01`: full `pg_dump --schema=public --schema=auth --schema=storage --schema=supabase_migrations`
   (+ roles/ACLs) completed and a test restore verified (`SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`).
2. Staging dry-run per `STAGING_ENVIRONMENT_PLAN.md` incl. the §6 test matrix.
3. Operator confirms approval in writing (B-03).

Steps (live): `supabase db push` (or apply the two files in order via SQL editor) →
run §6 verification SQL → run PostgREST probes → record results in `SECURITY_REMEDIATION_REPORT.md`.
Stop conditions: any unexpected `permission denied` on an anonymous storefront probe or any Manager-UI
(external admin app) regression → rollback immediately.

---

## 6. Test matrix (authorized vs unauthorized)

| # | Actor | Probe | Expected before | Expected after | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | anon | REST SELECT `products`, `promotions`, `promotion_products`, `product_reviews`, `review_helpful_votes`, `product_review_stats`, `available_inventory`, `Branch`, `DeliveryZone` | rows | rows (no change) | **NOT RUN** |
| 2 | anon | RPC `search_effective_products`, `get_category_counts`, `get_effective_product`, `get_related_products`, `get_trending_products`, `resolve_delivery_zone`, `get_featured_products` | rows | rows (no change) | **NOT RUN** |
| 3 | anon | REST SELECT `orders`, `order_items`, `profiles`, `addresses`, `coupons` | empty/deny (RLS) | **permission denied** | **NOT RUN** |
| 4 | anon | REST INSERT `special_order_requests` | deny (RLS) | **permission denied** | **NOT RUN** |
| 5 | authenticated shopper | direct SELECT `coupons` | returns active coupons | **empty** (only manager policy) | **NOT RUN** |
| 6 | manager (`is_manager()`) | SELECT/INSERT/UPDATE `coupons`, `coupon_batches` | works | works | **NOT RUN** |
| 7 | authenticated shopper | RPC `validate_coupon` + `validate-coupon` edge function checkout path | works | works | **NOT RUN** |
| 8 | anon | direct SELECT `coupon_batches` | active batches | **permission denied** (drift policy dropped) | **NOT RUN** |
| 9 | psql (superuser) | `SELECT has_table_privilege('anon','public.orders','SELECT')` | `true` | `false` | **NOT RUN** |
| 10 | psql (superuser) | count `anon` grants on `public` / TRUNCATE rows | 555 / 78 | 10 rows / 0 | **NOT RUN** |

Verification SQL (post-apply, read-only):

```sql
SELECT has_table_privilege('anon','public.orders','SELECT')        AS anon_orders_select,      -- false
       has_table_privilege('anon','public.products','SELECT')      AS anon_products_select,    -- true
       has_table_privilege('anon','public.products','TRUNCATE')    AS anon_products_truncate,  -- false
       has_table_privilege('anon','public."Branch"','SELECT')      AS anon_branch_select,      -- true
       (SELECT count(*) FROM information_schema.role_table_grants
         WHERE grantee='anon' AND table_schema='public')           AS anon_grant_rows;         -- 10
```

---

## 7. Edge functions (`B-04` / `B-05`)

- **`B-05` static verdict (PASS):** `supabase/functions/track-order/index.ts` enforces either an
  owner JWT identity match or a 128-bit `qr_token` match; the guest path returns status fields only.
  Live columns `orders.qr_token`, `customer_lat`, `customer_lng` confirmed present. Source needs no
  change; `verify_jwt=false` is required for the guest QR path and is safe given handler-level checks.
- **`B-04` procedure (UNVERIFIED → needs operator):** install Deno or use `supabase functions download
  <slug> --project-ref gntpxffonjvnvadjclpl` (linked auth) to retrieve deployed sources for the 14
  functions, then diff against `supabase/functions/**`. Record any drift in
  `DATABASE_MIGRATION_RECONCILIATION.md` (edge-function table) and remediate by redeploying from the
  rebranded sources — **deploy is out of scope without authorization**.

---

## 8. Approvals required (B-03) — GRANTED AND EXERCISED (2026-10-19)

> *Authorize applying `20261018120000_sec012_coupon_read_scoping.sql` and
> `20261018120100_sec014_anon_least_privilege.sql` to the live project `gntpxffonjvnvadjclpl`, after a
> verified backup (B-01) and a successful staging dry-run, with the §6 verification matrix executed
> and recorded.*
>
> **Session-13 disposition:** the operator authorized direct production completion (staging dry-run
> waived); the backup half was completed in full (`B-01`: dump + 19/19 restore rehearsal). Both
> migrations plus the anon-read follow-up were applied and verified on 2026-10-19 — see
> `SESSION_13_EXECUTION_REPORT.md` and `DATABASE_MIGRATION_RECONCILIATION.md` §9 for the recorded
> verification matrix. Staging-only test items replaced by live verification are noted there.

Nothing in this plan may be applied until that statement is confirmed. All items above remain
**BLOCKED** on this approval (and `B-01`, `B-02`).
→ **Superseded on 2026-10-19:** approval was granted and the fixes were applied under session 13;
this closing gate text is retained for history only.

## 9. Session-14 addendum — storefront catalog RPC repair (2026-10-20)

- **Finding (availability + minor information disclosure):** anonymous
  `POST /rest/v1/rpc/get_catalog_light` returned `400 / 42703 column p.code does not exist` with a
  schema hint. The remote-only function body referenced lowercase columns that do not exist on the
  legacy `public.products` table. No customer data was exposed; the defect broke the anonymous
  catalog contract and leaked column-name hints to unauthenticated callers.
- **Repair:** `20261019220000_fix_get_catalog_light_storefront_contract.sql` (remote
  `20261019214920`) re-implements the declared response using the patterns proven by the live
  `search_products()` RPC, keeps `SECURITY DEFINER` + pinned `search_path`, is read-only, and
  re-asserts the existing anon/authenticated EXECUTE ACL. Verified anonymously: **200 / 8,283
  products**. Rollback: `docs/evidence/session-14/ROLLBACK_get_catalog_light.sql`.
- **Residual accepted risk:** `AR-01` remains in force — the five public catalog/search RPCs are
  intentionally anon-executable SECURITY DEFINER functions. The repaired function adds no write
  capability and no dynamic SQL.
- **Anon privilege state re-verified:** still 12 SELECT-only objects in `public`, 0 non-SELECT
  (SEC-014 standing). Coupon policies still staff-only (SEC-012 standing).

## 10. Session-15 addendum - edge runtime and tracking authorization (2026-10-20)

- **`track-order` deployed revision now matches the hardened repo source (v16).** The live
  contract was verified: no auth / short token **401**, well-formed invalid token **404**,
  malformed JSON **400**, OPTIONS **200**, guest QR **200 status-only** (`destination:{}`, no
  driver/location/token, `access_scope:"guest_status"`), owner **200 full tracking**.
  `verify_jwt=false` is intentional and documented: the handler performs its own owner/QR
  authorization. No data or existence oracle was observed.
- **`B-07` runtime fix:** `cancel-order` v10 and `process-return` v11 now register
  `Deno.serve(handler)`; a bare default export is no longer sufficient for new artifacts.
  `scripts/check-edge-handlers.mjs` runs in `npm run lint` to prevent regressions. No
  authorization or JWT setting was weakened.
- **`process-return` error mapping:** authorization failures now return **403**, invalid
  actions **400**, instead of a misleading 500. No write behavior changed.
- **No database, RLS, grant, or secret changes** this session. The session-14 anon catalog
  repair and the `AR-01` accepted-risk posture remain in force.
