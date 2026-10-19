# PHASE C1 — SUPABASE CLOUD STATE, SECURITY & RESET READINESS

**Project:** `gntpxffonjvnvadjclpl` — "Motahheda Pharmacy"
**Audit date:** 2026-10-17
**Mode:** READ-ONLY. No writes, grants, policies, cron changes, DDL, storage deletions, deployments or Git operations were performed.
**Status of this document:** planning artifact. Nothing in it has been applied.

---

## 0. METHOD, ACCESS AND EVIDENCE CLASSES

### 0.1 The MCP connection was NOT available in this session

The task assumed the previously authenticated Supabase MCP server was still reachable. It was not: this
session exposed no Supabase MCP tools at all. The MCP configuration lives in other clients
(`~/.codex`, `~/.claude`, `~/.gemini`) and its OAuth material is sealed (e.g. `~/.codex/secrets/mcp_oauth.age`).

Per the instruction not to restart OAuth or edit MCP configuration, **no re-authentication was attempted**.
Instead the already-authenticated **Supabase CLI v2.121.0** was used, which was already logged in and already
linked to this project (`supabase/.temp/project-ref` = `gntpxffonjvnvadjclpl`, recorded 2026-09-07).

Read-only surfaces used:

| Surface | Command | Result |
|---|---|---|
| Management metadata | `supabase projects list -o json` | OK |
| Organizations | `supabase orgs list` | OK |
| Physical backups | `supabase backups list -o json` | OK (empty) |
| Edge Functions | `supabase functions list` | OK |
| Edge secrets (names/digests only) | `supabase secrets list` | OK |
| Applied migrations | `supabase migration list` | OK |
| SQL (SELECT / catalog only) | `supabase db query --linked` | OK |
| Security + performance advisors | `supabase db advisors --linked` | OK |

The CLI connected to the remote Postgres directly, so **server-side catalog evidence was obtained**, not just
management metadata. Every SQL statement issued was a `SELECT`, a `pg_get_*` catalog read, or an
`information_schema` read. No `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `GRANT`, `REVOKE`, `CREATE`, `DROP`,
`TRUNCATE` or `DO` block was executed. `supabase db dump` / `pull` / `push` / `reset` were **not** run.

### 0.2 Evidence classes used throughout

- **[LIVE]** — directly observed in this session against the live project.
- **[PRIOR]** — asserted in the previous run's brief; re-checked where possible.
- **[CODE]** — inferred from repository code; not proof of runtime behaviour.
- **[OPEN]** — could not be verified with the available tools.

### 0.3 Redaction

Function bodies were read from `pg_proc`; the only credential referenced there is fetched at runtime from
`vault.decrypted_secrets` and is **not** stored in the body. Cron `command` text was printed with JWT-shaped
strings and `apikey`/`Authorization`/`Bearer` fragments masked. No secret value, key, token, password or
connection string was read, printed or stored. Edge secret **names** are listed in §B.4; their values were not
retrievable (the CLI returns digests only) and were not requested.

---

## A. VERIFIED PROJECT IDENTITY AND CURRENT STATUS [LIVE]

| Field | Value |
|---|---|
| Project ref | `gntpxffonjvnvadjclpl` |
| Display name | Motahheda Pharmacy |
| Status | **ACTIVE_HEALTHY** |
| PostgreSQL | 17.6.1.084 (engine 17, release channel `ga`) |
| Region | `eu-west-1` — West EU (Ireland) |
| Created | 2026-03-30T00:34:31Z |
| Organization | `euolwlpvkrauyfqprqnl` ("Motahheda") |
| Database host | `db.gntpxffonjvnvadjclpl.supabase.co` |
| Table owner | `postgres` — all 94 public tables |
| Linked | yes (`linked: true`) |

The target was verified by **project reference**, not display name. A second, unrelated project
(`qvfywwpoktmbjsunqizr`, "supabase-red-garden", org `vercel_icfg_…`, PostgreSQL 17.11) exists in the same
account and was **not** touched.

**Reachability distinction:**

- Management metadata: verified.
- Database connectivity: verified via `db query` against `postgres` (`current_database()=postgres`).
- Advisors: verified.
- Backup API: verified (see §H).

**Organization plan / subscription tier: [OPEN].** The CLI exposes organization name and id only; no plan,
add-on or billing field was available through the permitted read-only commands. Do not infer the plan from
feature availability.

---

## B. LIVE MIGRATION, SCHEMA AND STORAGE INVENTORY

### B.1 Migration history [LIVE]

- **154** rows in `supabase_migrations.schema_migrations`.
- **147** local files in `supabase/migrations/`.
- **0** local-only (every local migration is applied).
- **7** remote-only (applied in production, no local migration file):

| Version | Name |
|---|---|
| `20261001091651` | `20261012000000_edge_only_driver_location_writes` |
| `20261001173949` | `customer_order_reports` |
| `20261004092530` | `temporary_cutover_pause_20261004` |
| `20261004093004` | `20261003103744_complete_delivery_review_workflows` |
| `20261004143225` | `release_temporary_cutover_pause_20261004` |
| `20261004154138` | `filter_ranked_driver_roles` |
| `20261013000000` | `retire_prescription_order_gating` |

Latest applied migration: `20261013000000 retire_prescription_order_gating`.

> Consequence: production schema cannot be rebuilt from `supabase/migrations/` alone. Seven
> migrations, including the most recent, exist only in the database.

### B.2 Schema object counts [LIVE]

| Object | Count |
|---|---|
| Tables (`public`) | **94** |
| Views | 7 |
| Materialized views | 0 |
| Functions (`prokind='f'`) | **406** |
| SECURITY DEFINER functions | **134** |
| Triggers (non-internal) | 29 |
| RLS policies | **182** |
| Foreign-key constraints (public → public/auth) | 145 |
| FK constraints from `public` → `auth.users` | **70** |
| ├ of those: `ON DELETE CASCADE` | 28 |
| ├ of those: `ON DELETE SET NULL` | 29 |
| └ of those: **blocking** (`NO ACTION` 11, `RESTRICT` 2) | **13** — see §I.2.1 |
| FK constraints with `ON DELETE CASCADE` (all public FKs) | 67 |
| Extensions installed | 12 (5 in `public`) |
| Total rows across `public` | **21,662** |

### B.3 Drift against the September recovery baseline [LIVE vs PRIOR]

`supabase/recovery_baseline/FINAL_baseline_manifest.md` (2026-09-23) records a replay verified as an
**exact match** to production: 94 tables, 7 views, 180 policies, 20 triggers, 381 functions.

| Metric | Baseline (2026-09-23) | Live (2026-10-17) | Delta |
|---|---|---|---|
| Tables | 94 | 94 | 0 |
| Views | 7 | 7 | 0 |
| Policies | 180 | 182 | **+2** |
| Triggers | 20 | 29 | **+9** |
| Functions | 381 | 406 | **+25** |

These counts are from different tooling (the baseline's own prose also cites 139 "live functions" under a
narrower definition), so treat the deltas as **indicative, not exact**. The direction is unambiguous: the
recovery baseline is **no longer an exact match** to production. It must be re-baselined before it can be
cited as a restore reference for a destructive reset.

> Note: **no Phase 3A report file exists in the repository.** `supabase/recovery_baseline/` is the only
> stored inventory. Prior-run claims could therefore not be re-verified against a stored artifact; they were
> re-derived from live catalogs instead.

### B.4 Edge Functions [LIVE]

Deployed (12): `create-order`, `resolve-permissions`, `admin-privileged-actions`, `driver-location`,
`track-order`, `sms-campaign-worker`, `validate-coupon`, `search-intelligence`, `generate-embeddings`,
`cancel-order`, `process-return`, `capture-railway-openwebui-backup`.

Local `supabase/functions/` (14) contains four that are **not deployed**: `delete-own-account`,
`email-webhook`, `main`, `notification-worker`.
Deployed but **not in the repo**: `resolve-permissions`, `capture-railway-openwebui-backup`.

Edge secret **names** (values not exposed): `CRON_SECRET`, `SUPABASE_ANON_KEY`, `SUPABASE_DB_URL`,
`SUPABASE_JWKS`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`, `SUPABASE_SERVICE_ROLE_KEY`,
`SUPABASE_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `VONAGE_FROM`.

> `SUPABASE_DB_URL` implies the Edge runtime holds direct database credentials. That is a rotation and
> least-privilege consideration for the white-label cutover, not a Phase C1 change.

### B.5 Storage buckets [LIVE]

| Bucket | Public | Size limit | MIME restriction | Objects | Bytes | In tracked migrations |
|---|---|---|---|---|---|---|
| `avatars` | **true** | none | none | 0 | 0 | not verified |
| `customer-order-reports` | false | 5 MiB | jpeg/png/webp | 0 | 0 | via `20261001173949` (remote-only) |
| `delivery-issue-photos` | false | none | none | 0 | 0 | partial (bucket policies exist) |
| `driver-documents` | false | 5 MiB | jpeg/png/jpg | 0 | 0 | yes (baseline manifest §G) |
| `noata-ai-migration-backups` | false | 100 MiB | gzip/octet-stream | **2** | 697,646 | no |
| `prescriptions` | false | 10 MiB | jpeg/png/webp/heic/heif | **5** | 3,301,723 | partial |
| `product-images` | **true** | none | none | 0 | 0 | not verified |
| `receipts` | false | 5 MiB | jpeg/png/webp/heic | **15** | 2,178,912 | yes; but baseline notes `public=true` historically — **live shows `public=false`** |

Totals: 8 buckets, 3 non-empty, **22 objects, ≈6.18 MB**. No object names or contents were listed or downloaded.

Storage objects (`storage.objects`) carry **28 policies**, and all of them that target the `public`
pseudo-role are still scoped by `auth.uid()` or a `profiles.role` subquery:

- `receipts: customer read own` → `bucket_id='receipts' AND (storage.foldername(name))[1] = auth.uid()::text`
- `receipts: staff read all` → `bucket_id='receipts' AND role IN (admin,manager,pharmacist)`
- `product-images: staff write/update/delete` → `bucket_id='product-images' AND role IN (admin,manager,pharmacist)`
- `product-images: public read` → `bucket_id='product-images'` (bucket is public anyway — intended)

**[LIVE] No anonymous read/write path to a private bucket was found.** The defect is hygiene: privileged
policies are attached to `public` rather than `authenticated`.

Migration drift in Storage: `customer-order-reports`, `noata-ai-migration-backups` and `avatars` are not
fully represented in tracked migrations. `noata-ai-migration-backups` is a **transient migration artifact
bucket** holding 2 gzip objects — unrelated to the business dataset, and a candidate for separate retirement.

### B.6 Data API / gateway exposure

**PostgREST exposed schemas: [OPEN].** The list of schemas published through the Data API
(`/rest/v1/`) is a Management API setting and was **not** readable through the permitted commands, and the
local `supabase/config.toml` declares no `[api]` section, so it proves nothing about the deployed project.

What can be said with evidence:

- `anon` holds table grants on **82** tables and `EXECUTE` on **68** SECURITY DEFINER functions. Those grants
  are only reachable through PostgREST if the `public` schema is exposed — which is the platform default.
  The size of that surface therefore **depends on this unverified setting** and must be confirmed before
  any claim about anonymous reachability is treated as final.
- If `public` is exposed (expected), every item in §E.2 is a callable anonymous endpoint, and every table
  with an `anon` grant + permissive policy (e.g. `special_orders`, §F.3) is anonymously readable.
- If `public` is *not* exposed, the anonymous risk collapses to whatever the Edge Functions expose.

**Edge gateway JWT verification: [CODE], needs confirmation.** The local `supabase/config.toml` sets
`verify_jwt = false` for `generate-embeddings` and `process-return`. If that matches the deployed
configuration, either function can be invoked by an unauthenticated caller at the gateway — and
`generate-embeddings` triggers paid embedding work. Deployment state was **not** verified and nothing was
changed. Treat as a high-priority verification item, not as a confirmed vulnerability.

---

## C. CRON / SCHEDULED JOB INVENTORY [LIVE]

Six jobs. All `active = true`. All run as `postgres` / database `postgres`. The six expected names are
confirmed — and they are the **complete** set.

| ID | Name | Schedule | Target | External endpoint? | Writes business data? | Hardcoded identity / URL |
|---|---|---|---|---|---|---|
| 6 | `expire-stale-reservations` | `*/15 * * * *` | `expire_stale_reservations(500)` | no | **yes** — inventory reservations/stock | **user UUID `df4c117e-38af-44a3-a227-77c883b74c10`** injected as `request.jwt.claims.sub`; runs `SET LOCAL ROLE authenticated` |
| 7 | `auto-dispatch-tick` | `20 seconds` | `auto_dispatch_tick()` | no | **yes** — assignments, order transitions, notification enqueue | **same user UUID**; `SET LOCAL ROLE authenticated` |
| 9 | `cleanup-stale-driver-locations` | `30 3 * * *` | `cleanup_stale_driver_locations()` | no | **yes** — deletes location rows | none |
| 10 | `audit-prescription-storage-integrity` | `17 3 * * *` | `refresh_prescription_storage_integrity()` | no (reads `storage.objects`) | **yes** — updates `prescriptions.image_integrity_*` | none |
| 11 | `generate-embeddings-tick` | `*/2 * * * *` | `run_embeddings_if_pending()` | **YES** — `net.http_post` to `https://gntpxffonjvnvadjclpl.supabase.co/functions/v1/generate-embeddings` | indirect (Edge Function updates `products.embedding`) | **hardcoded project URL**; bearer secret read from `vault` |
| 12 | `cleanup-completed-cron-history` | `23 * * * *` | `cleanup_completed_cron_history(interval '7 days', 5000)` | no | no (cron history only) | none |

Run history, last 7 days (aggregate only; payloads not read): **all succeeded**, zero failures.

| Job | Runs / 7d | Last run (UTC) |
|---|---|---|
| `auto-dispatch-tick` | 20,843 (~29 s cadence) | 2026-10-17 11:51:41 |
| `generate-embeddings-tick` | 3,483 | 2026-10-17 11:52:00 |
| `expire-stale-reservations` | 464 | 2026-10-17 11:45:00 |
| `cleanup-completed-cron-history` | 116 | 2026-10-17 11:23:00 |
| `audit-prescription-storage-integrity` | 5 | 2026-10-17 03:17:00 |
| `cleanup-stale-driver-locations` | 5 | 2026-10-17 03:30:00 |

### C.1 External-side-effect and cost assessment

- Only **one** job reaches outside the database: `generate-embeddings-tick`, at up to **720 calls/day** to the
  `generate-embeddings` Edge Function. Each call can consume third-party embedding quota. The bearer token is
  read from Vault (`cron_secret`), which is correct — but the **URL is hardcoded** to this project.
- **No** cron job was found calling Twilio/Vonage directly; SMS work happens inside `sms-campaign-worker`
  (Edge), not in Cron.
- `auto-dispatch-tick` at a 20-second cadence is the highest-frequency write path in the system.
- The `df4c117e-…` UUID appears in two job commands. It is a **data-level identity dependency**: if that
  profile is deleted during the reset, jobs 6 and 7 will fail their RLS/audit attribution assumptions.
  This is a hard blocker that must be resolved before any user deletion.

### C.2 Safest containment order (for later, NOT executed)

1. `generate-embeddings-tick` — stops all external cost immediately; no business-data impact.
2. `auto-dispatch-tick` — highest write frequency; stops dispatch/notification churn.
3. `expire-stale-reservations` — stops reservation mutations (reservations will then accumulate).
4. `audit-prescription-storage-integrity` — stops writes to `prescriptions`.
5. `cleanup-stale-driver-locations` — informational deletes only; safely last.
6. `cleanup-completed-cron-history` — leave running; it keeps audit volume bounded.

Do not unschedule before step 1 of the approved runbook: use `cron.alter_job(job_id, active => false)` so the
job definition survives for re-activation.

---

## D. SECURITY AND PERFORMANCE ADVISOR FINDINGS — EXACT RECONCILIATION

### D.1 Security advisors [LIVE] — 186 findings

| Lint | Count | Level |
|---|---|---|
| `authenticated_security_definer_function_executable` | **110** | WARN |
| `anon_security_definer_function_executable` | **68** | WARN |
| `extension_in_public` | **5** | WARN |
| `function_search_path_mutable` | **2** | WARN |
| `auth_leaked_password_protection` | **1** | WARN |

### D.2 Performance advisors [LIVE] — 397 findings

| Lint | Count |
|---|---|
| `multiple_permissive_policies` | 272 |
| `auth_rls_initplan` | 125 |

`multiple_permissive_policies` is a direct consequence of overlapping policy sets (e.g. `products` carries
10 policies, `orders` and `delivery_assignments` 6 each). `auth_rls_initplan` means 125 policies call
`auth.uid()` per row instead of being wrapped in `(select auth.uid())` — a performance issue, not a security
one, but it will bite as the white-label dataset grows.

### D.3 Reconciliation with the previous report

| Prior claim | Verdict | Evidence |
|---|---|---|
| A. RLS enabled but no policies on 11 tables | **CONFIRMED as an object fact, MISLEADING as a risk** | 11 tables have `relrowsecurity=true` and 0 policies — but **none grant anything to `anon`/`authenticated`**; only `service_role` has grants. Effective privileges are `false` for both roles on SELECT/INSERT/DELETE. Deny-by-default, not exposed. See §F.2. |
| B. ~68 SECURITY DEFINER functions executable by anon | **CONFIRMED exactly** | 68 `anon_security_definer_function_executable`; 68 rows where `has_function_privilege('anon', oid, 'EXECUTE')`. 134 SECURITY DEFINER functions total in `public`. |
| C. Mutable search_path on two public functions | **CONFIRMED** | `public.get_return_eligibility(uuid)` — SECURITY DEFINER, **no** `proconfig`. `public._order_status_path(text,text)` — **not** SECURITY DEFINER, `IMMUTABLE`, no `proconfig`. |
| D. Five extensions in public schema | **CONFIRMED** | `pg_trgm 1.6`, `unaccent 1.1`, `btree_gin 1.3`, `vector 0.8.0`, `pg_net 0.20.0`. |
| E. Additional Storage / access-control concerns | **PARTIALLY CONFIRMED** | Storage policies are all `auth.uid()`/role-scoped (§B.5). The real access-control hygiene problem is policy **role targeting** (`public` instead of `authenticated`) and **fully permissive clauses** on pharmacy data (§F.3). |
| Leaked password protection disabled | **NEW, CONFIRMED** | `auth_leaked_password_protection` WARN — HaveIBeenPwned check is off. This is an Auth setting; it is **out of scope** for Phase C1 changes and must not be flipped without approval. |

**Not every SECURITY DEFINER function is exploitable.** The advisor flags *default EXECUTE grants*, not proven
vulnerabilities. §E classifies all 68 individually.

---

## E. FUNCTION-BY-FUNCTION EXECUTE PRIVILEGE PROPOSAL (NOT APPLIED)

134 SECURITY DEFINER functions exist in `public`; **68** are executable by `anon`, **110** by `authenticated`.
All 134 have a non-NULL ACL (none rely on the default NULL ACL), which means every grant in force was set
explicitly at some point.

Analysis basis: `pg_get_functiondef` body inspection, `has_function_privilege`, trigger attachment
(`pg_trigger`), intra-database caller graph (406 function bodies scanned for call sites), and static
repository search for `.rpc('…')`.

### E.1 Group 1 — Trigger functions (12): REVOKE from `anon` AND `authenticated`

Attached to triggers; direct invocation is never legitimate. All are already attached to at least one
non-internal trigger.

`assert_delivery_lifecycle`, `ensure_driver_profile`, `fn_award_loyalty_points_on_payment_verified`,
`fn_sync_product_stock`, `guard_fulfillment_prescription_link`, `handle_new_user`, `log_order_status_change`,
`post_driver_earning_on_delivery`, `profiles_guard_role_status`, `supersede_prior_delivery_assignments`,
`sync_profile_phone_from_auth`, `sync_role_on_driver_approval`.

Proposed: `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated; GRANT EXECUTE … TO service_role;`
Triggers execute as the table owner regardless, so this is non-breaking.

### E.2 Group 2 — No internal authorization guard (4): REVOKE from `anon`, review before anything else

Verified by body inspection: **no `auth.uid()` check, no role check, no `insufficient_privilege` raise.**

| Function | Signature | Effect if called by anon | Verdict |
|---|---|---|---|
| `auto_dispatch_tick` | `()` | Runs a dispatch cycle: expires offers, creates/updates `delivery_assignments`, transitions orders, enqueues notifications. Guarded only by `pg_try_advisory_xact_lock`. | **Real write-capable anon endpoint.** Revoke. |
| `cleanup_stale_driver_locations` | `(int, int)` | Deletes rows from `driver_locations`. Attacker-controlled retention window. | **Real destructive anon endpoint.** Revoke. |
| `append_search_session_query` | `(uuid, text, text)` | Inserts/updates `search_sessions` for **any** `p_user_id` supplied by the caller — no identity binding. | Data-integrity/privacy defect. Revoke; then fix the body or route through Edge. |
| `guard_order_fulfillment_review` | `()` | `RETURNS trigger` with **no trigger attached**; a direct call fails because trigger functions cannot be invoked as RPCs. | Inert, not an exposure. Revoke; decide attach-vs-drop. |

> **Correction (Phase C1.6, verified against the live definition):** `expire_stale_reservations(integer)`
> was originally listed in this group. It is **guarded** — the body raises `42501 forbidden` when
> `public.is_admin()` is false — so it belongs in Group 4 below, not here. It is not an anonymous write
> endpoint. See `PHASE_C1.6_ANONYMOUS_EXPOSURE_PREFLIGHT.md` §2.2 and §5.

### E.3 Group 3 — Intentionally public read helpers (5): KEEP `anon`

`get_catalog_light`, `search_products`, `search_products_fuzzy`, `get_popular_searches`, `validate_inventory`.

Bodies confirmed read-only against the active catalog (`products`, `inventory`, `search_events`). These back
the storefront. `validate_inventory` does disclose per-product stock to anonymous callers — acceptable for a
commerce catalogue, but it is a **business decision** for the white-label product, not a default.

### E.4 Group 4 — Authorization-guarded RPCs (47): REVOKE from `anon`, KEEP `authenticated`

Each body references `auth.uid()` and/or a role check. Four were read in full and confirmed:

- `adjust_inventory` → raises `authentication_required` if `auth.uid() IS NULL`, then requires role
  `admin|manager|pharmacist`.
- `review_prescription` (2 overloads) → same pattern.
- `set_pharmacist_branch` → requires caller role `admin|manager`; `NULL` uid cannot match, so it fails closed.
- `get_return_eligibility` → SECURITY DEFINER, returns order eligibility; identity-referencing.

Remaining 42 validated only at the **body-references-identity-check** level (regex), **not** line-by-line.
They must be individually reviewed before their grants are finalized — a body can reference `auth.uid()` and
still authorize incorrectly.

Representative set: `reserve_inventory`, `commit_inventory`, `release_inventory`,
`rollback_committed_reservation`, `extend_reservation`, `apply_coupon_checkout`, `earn_loyalty_points`,
`apply_campaign_bonus`, `create_referral_reward`, `process_cashback_reward`, `reverse_reward_transaction`,
`redeem_points_for_coupon`, `redeem_points_for_gift`, `release_gift_inventory`, `record_driver_earning`,
`set_driver_availability`, `register_push_token`, `register_device_push_token`, `review_refill_request`,
`advance_refill_request`, `broadcast_notification`, `enqueue_notification`, `enqueue_notification_batch`,
`insert_staff_notification`, `notify_*`, `get_marketing_targets`, `get_orders_dashboard`,
`notification_unread_count`, `log_search_event`, `get_loyalty_balance`, `rank_available_drivers`,
`get_order_actions`, `is_admin`, `is_manager`, `is_driver`, `is_promotion_manager`,
`is_customers_assigned_driver`, `has_permission`, `current_app_role`.

> **Note on `has_permission` / `is_admin` / `is_manager` / `current_app_role`:** these are helper predicates
> used inside 23/11/2 policy and RPC call sites. They are anon-executable, but they take an explicit
> `p_user_id`, so an anonymous caller can probe **whether a given UUID is an admin/manager**. That is a
> low-severity information leak, not an escalation. Consider restricting them to `authenticated` and
> re-pointing internal callers at `auth.uid()`.

### E.5 Dependency constraint before revoking

Two cron jobs use `SET LOCAL ROLE authenticated` and therefore **depend on `authenticated` having EXECUTE**
on `expire_stale_reservations` and `auto_dispatch_tick`. Revoking `authenticated` before changing the job
command will break them silently. Correct order:

1. Rewrite jobs 6 and 7 to run as `postgres` (remove `SET LOCAL ROLE`), **or** keep `authenticated` grants.
2. Then revoke from `authenticated`.
3. Verify with one manual `cron.job_run_details` cycle.

### E.6 Search-path corrections (proposed, not applied)

| Function | Fix |
|---|---|
| `public.get_return_eligibility(uuid)` | `ALTER FUNCTION … SET search_path = pg_catalog, public, pg_temp` |
| `public._order_status_path(text,text)` | `ALTER FUNCTION … SET search_path = pg_catalog, public, pg_temp` (not SECURITY DEFINER, so lower risk, but it is `IMMUTABLE` and used by status policies) |

Preferred form is `SET search_path` on the function, not a global `ALTER ROLE`. Neither function is currently
a proven privilege-escalation path; this is hardening.

---

## F. TABLE-BY-TABLE RLS AND ACCESS-CONTROL ASSESSMENT

### F.1 RLS posture [LIVE]

**0 of 94** public tables have RLS disabled. All 94 have `relrowsecurity = true`. **0 of 94** have
`relrowforce = true` (`FORCE ROW LEVEL SECURITY` is off everywhere — table owner bypasses RLS, as expected).
182 policies cover 83 tables.

Grant coverage: `service_role` holds full DML on every table; `anon` holds grants on 82 tables;
`authenticated` on 90.

### F.2 The 11 RLS-enabled, policy-less tables — assessed

| Table | Rows | RLS | Policies | anon SELECT/INSERT | authenticated SELECT/INSERT/DELETE | Nature |
|---|---|---|---|---|---|---|
| `notification_outbox` | 892 | on | 0 | false / false | false / false / false | Active queue, used by service-role Edge worker |
| `notification_delivery_attempts` | 988 | on | 0 | false / false | false / false / false | Active delivery log |
| `loyalty_point_awards` | 12 | on | 0 | false / false | false / false / false | Loyalty award ledger |
| `delivery_completion_overrides` | 1 | on | 0 | false / false | false / false / false | Staff override audit |
| `delivery_pickup_overrides` | 0 | on | 0 | false / false | false / false / false | Staff override audit |
| `_prisma_migrations` | 4 | on | 0 | false / false | false / false / false | Legacy Prisma bookkeeping |
| `DeliveryAssignment` | 0 | on | 0 | false / false | false / false / false | Legacy Prisma-era duplicate of `delivery_assignments` |
| `DriverLocation` | 0 | on | 0 | false / false | false / false / false | Legacy duplicate of `driver_locations` |
| `DriverSession` | 0 | on | 0 | false / false | false / false / false | Legacy, no snake_case twin |
| `NotificationLog` | 0 | on | 0 | false / false | false / false / false | Legacy duplicate of `notifications` |
| `NotificationToken` | 0 | on | 0 | false / false | false / false / false | Legacy duplicate of `notification_tokens` |

**Conclusion:** these tables are inaccessible to ordinary roles by **two independent mechanisms** — no
table grants, and no permissive policy. The absence of policies is consistent with deliberate
internal-only / service-role-only design. **They must not be labelled publicly exposed.**
The five PascalCase/notification duplicates plus `_prisma_migrations` are legacy remnants with 0–4 rows and
are candidates for retirement in a later, separately approved phase — not in the reset.

### F.3 Access-control defects that ARE real [LIVE]

| Finding | Evidence | Severity |
|---|---|---|
| `special_orders` readable by everyone | policy `Allow read access for all users`, `FOR SELECT USING (true)`, roles `{public}` | **High for a pharmacy product.** Table is currently empty, but the policy is wrong. Special orders are prescription-linked and must not be world-readable. |
| Anonymous writes to `special_order_requests` | policy `Anyone can insert special orders`, `FOR INSERT WITH CHECK (true)`, roles `{public}` | Medium — anonymous spam/abuse path. May be intentional for storefront enquiries; needs an explicit decision. |
| Anonymous inserts into `search_events` | policy `search_events_insert`, `WITH CHECK (true)`, roles `{public}` | Low — analytics pollution + PII in `query` text. |
| Duplicate/overlapping policies | `products` 10 policies, 3 of which are `SELECT USING (true)` for `public`/`anon,authenticated`; 272 `multiple_permissive_policies` advisories | Low security, real performance cost |
| Branch scoping largely absent | only **2** of 182 policies reference `branch` even though `profiles.branch_id` exists; staff policies test `role IN (admin,manager,pharmacist)` **globally** | **High for white-label.** "Branch-limited staff" does not exist today at the database layer. |
| Privileged policies attached to `public` | e.g. `audit_log: admin select`, `delivery_assignments: staff select all` | Low hygiene; the `USING` clause still gates on role |
| `inventory_state` world-readable | policy `inventory_state public read`, `USING (true)` | Business decision — exposes per-branch stock to anon |

> **RLS enabled + no applicable policy + no grant = deny.** That is the correct mental model and it is what
> §F.2 documents. Conversely, **absence of a UI control is not protection** — every item in §F.3 is enforced
> in Postgres and must be fixed in Postgres.

---

## G. EXTENSION AND SCHEMA-DEPENDENCY ANALYSIS

| Extension | Version | Schema | Flagged |
|---|---|---|---|
| `pg_trgm` | 1.6 | **public** | yes |
| `unaccent` | 1.1 | **public** | yes |
| `btree_gin` | 1.3 | **public** | yes |
| `vector` | 0.8.0 | **public** | yes |
| `pg_net` | 0.20.0 | **public** | yes |
| `moddatetime` | 1.0 | extensions | no |
| `pg_stat_statements` | 1.11 | extensions | no |
| `pgcrypto` | 1.3 | extensions | no |
| `uuid-ossp` | 1.1 | extensions | no |
| `pg_cron` | 1.6.4 | pg_catalog | no |
| `plpgsql` | 1.0 | pg_catalog | no |
| `supabase_vault` | 0.3.1 | vault | no |

### G.1 Concrete dependencies [LIVE]

`products` carries **10 extension-dependent indexes**, including:

- `idx_products_embedding_hnsw` → `USING hnsw (embedding vector_cosine_ops)` — depends on `vector`.
- `idx_products_code_trgm`, `idx_products_barcode_trgm`, `idx_products_name_ar_trgm`,
  `idx_products_name_en_trgm`, `idx_products_search_trgm` → `gin_trgm_ops` — depend on `pg_trgm`.
- `idx_products_name_ar_gist`, `idx_products_name_en_gist`, `idx_products_name_ar_norm_trgm` →
  `gist_trgm_ops` — depend on `pg_trgm`.

Plus `products.embedding` (type `vector`), `products.search_doc` / `search_vector` (`tsvector`), and
`public.normalize_arabic(...)`, which is used inside a GiST index expression (so it is `IMMUTABLE` and part of
the index definition — it cannot be dropped or altered casually).

`pg_net` is called **unqualified** from `public.run_embeddings_if_pending()` whose `search_path` is
`pg_catalog, public, net, vault`. Moving `pg_net` out of `public` breaks that Cron job unless the call is
schema-qualified or `net` remains on the path.

### G.2 Recommendation

**Do not relocate any extension during the reset or the permission phase.** Relocating `vector`,
`pg_trgm`, or `btree_gin` requires dropping and rebuilding all dependent indexes and re-validating every
search function; relocating `pg_net` silently breaks Cron 11. The `extension_in_public` advisory is
**accepted risk to be revisited as its own migration** with a measured rebuild, not part of a data reset.

---

## H. BACKUP AND RECOVERY READINESS

### H.1 What the platform actually reports [LIVE]

`supabase backups list -o json` returned:

```json
{ "backups": null, "physical_backup_data": {}, "pitr_enabled": false,
  "walg_enabled": true, "region": "eu-west-1" }
```

`supabase backups list` (table form) reported `WALG=true`, `PITR=false`, `EARLIEST TIMESTAMP = 0`,
`LATEST TIMESTAMP = 0`.

| Item | Status |
|---|---|
| Restorable backup available **now** | **NO.** `backups: null` and empty `physical_backup_data` mean there is no backup set to restore from today. |
| PITR (point-in-time recovery) | **Disabled.** |
| WAL-G archiving | Reported enabled at the platform level; **this is not the same as a verified restore point** and does not prove a restorable base backup exists. |
| Supported features by plan | **[OPEN]** — organization plan is not exposed by the available read-only commands. |
| Manual export prerequisites | Need a credential capable of `pg_dump` (direct connection or pooler password). The CLI can connect, but `supabase db dump` was **not** run because Phase C1 forbids exporting data. |
| Storage object backup | **Separate concern and NOT covered by any database backup.** 22 objects across 3 buckets (`prescriptions` 5, `receipts` 15, `noata-ai-migration-backups` 2) must be copied independently before any object deletion. |
| Recovery metadata to preserve | `supabase/recovery_baseline/` (`public_schema_live_dump.sql` + SHA-256, Stage 1/Stage 3 SQL, provenance matrix, baseline manifest), the 7 remote-only migrations, the 12 deployed Edge Functions, Edge secret **names**, Cron job definitions, bucket configurations and policies. |

### H.2 Blocker

> **A destructive reset must not proceed while `backups` is `null` and PITR is disabled.**
> The only currently viable recovery path is the repo's September baseline — and §B.3 shows it has already
> drifted from production (+25 functions, +9 triggers, +2 policies). Using it as the sole recovery artifact
> would restore a schema that is *not* today's schema.

Prerequisites before any execution approval:

1. Take a fresh, verified `pg_dump` (schema + data) **and** verify a restore into a disposable project.
2. Copy all 22 Storage objects, or explicitly accept their loss in writing.
3. Re-baseline `supabase/recovery_baseline/` against today's live state, or enable PITR.
4. Capture `pg_dump --section=pre-data` of Storage schema (`storage.buckets`, `storage.objects` policies).

---

## I. DRAFT DATA-RESET MANIFEST — **DO NOT EXECUTE**

### I.1 Scope numbers [LIVE]

| Metric | Value |
|---|---|
| `auth.users` | **26** |
| `auth.identities` | 29 |
| `public.profiles` | 23 |
| `public.orders` | 30 |
| `public.products` | 8,283 |
| Total rows in `public` | 21,662 |
| Rows in the proposed DELETE set | **≈4,827** |
| Storage objects in the proposed delete set | **22** (≈6.18 MB) |

### I.2 Groups and dispositions

Legend: **D** = delete rows; **K** = keep (configuration/reference); **R** = replace with synthetic;
**H** = hold pending retention decision; **L** = legacy, leave empty (candidate for later drop).

#### Group 1 — Auth identities and user-owned data

| Table | Rows | Action | Notes |
|---|---|---|---|
| `auth.users` | 26 | **D** (Admin API only) | Never `TRUNCATE auth.users`. Delete via `auth.admin.deleteUser`. 70 FKs point here: only **28** cascade, 29 `SET NULL`, and **13 block deletion** (§I.2.1). |
| `auth.identities` | 29 | cascade | Follows `auth.users`. |
| `profiles` | 23 | **D** (after auth) | `profiles_id_fkey → auth.users` cascade. **Seed one admin profile afterwards.** |
| `addresses` | 13 | **D** | cascade from users; PII |
| `user_devices` | 7 | **D** | cascade; contains push tokens |
| `user_suspensions` | 1 | **D** | cascade |
| `cart_items` | 10 | **D** | cascade |
| `wishlist_items` | 4 | **D** | cascade |
| `favorites`, `dependents`, `allergies`, `conditions`, `insurance_cards`, `medication_reminders`, `dose_logs` | 0 | **D** | all cascade from users/prescriptions; medical PII schema |
| `user_deletion_log` | 16 | **H** | audit trail; retention review before purge |

#### Group 2 — Orders and fulfilment

| Table | Rows | Action |
|---|---|---|
| `orders` | 30 | **D** |
| `order_items` | 81 | **D** |
| `order_status_history` | 182 | **D** |
| `order_notes` | 1 | **D** |
| `cancellations` | 5 | **D** |
| `refunds` | 4 | **D** |
| `delivery_assignments` | 55 | **D** |
| `delivery_issues` | 5 | **D** |
| `delivery_issue_events` | 5 | **D** |
| `delivery_completion_overrides` | 1 | **D** |
| `delivery_pickup_overrides` | 0 | **D** |
| `return_requests`, `return_items`, `return_timeline` | 0 | **D** |
| `order_prescriptions` | 0 | **D** |

All cascade from `orders`; deleting `orders` alone removes 10+ tables' worth of children.

#### I.2.1 — Group 2a: `auth.users` deletion is NOT a single cascading call

Of the 70 foreign keys from `public` to `auth.users`, only **28** cascade. The rest require explicit
child cleanup first, or they will silently null out attribution — or abort the delete.

**13 blocking constraints (11 `NO ACTION`, 2 `RESTRICT`).** `auth.admin.deleteUser` will **fail** while
rows remain in any of these:

| Child table | Constraint | Action |
|---|---|---|
| `cancellations` | `cancellations_actor_id_fkey` | NO ACTION |
| `customer_order_report_staff_notes` | `…_staff_id_fkey` | **RESTRICT** |
| `customer_order_reports` | `…_owner_id_fkey` | **RESTRICT** |
| `delivery_completion_overrides` | `…_actor_id_fkey` | NO ACTION |
| `delivery_issue_events` | `…_actor_id_fkey` | NO ACTION |
| `delivery_pickup_overrides` | `…_actor_id_fkey` | NO ACTION |
| `driver_locations` | `driver_locations_driver_id_fkey` | NO ACTION |
| `notification_batches` | `notification_batches_admin_id_fkey` | NO ACTION |
| `order_status_history` | `order_status_history_actor_id_fkey` | NO ACTION |
| `orders` | `orders_cancelled_by_fkey` | NO ACTION |
| `prescription_review_history` | `prescription_review_history_actor_id_fkey` | NO ACTION |
| `refunds` | `refunds_created_by_fkey` | NO ACTION |
| `return_requests` | `return_requests_user_id_fkey` | NO ACTION |

**29 `SET NULL` constraints — audit-attribution erasure.** Deleting an admin/actor will silently blank
their identity on historical records, including `admin_audit_log.admin_id`,
`reward_audit_logs.actor_id`, `order_notes.author_id`, `prescriptions.reviewed_by`,
`delivery_assignments.assigned_by`, `stock_movements.actor_id`. If any audit trail must remain legally
traceable, those `SET NULL` columns are a **reason not to delete those users**, and they must be captured
in the backup before any deletion.

#### Group 3 — Pharmacy / prescription data (highest sensitivity)

| Table | Rows | Action |
|---|---|---|
| `prescriptions` | 7 | **D** + **delete its 5 Storage objects** |
| `prescription_review_history` | 10 | **D** |
| `prescription_storage_integrity_events` | 6 | **D** |
| `refill_requests` | 0 | **D** |
| `special_orders` | 0 | **D** (and fix `USING (true)` policy in a later phase) |
| `special_order_requests` | 0 | **D** |
| `dose_logs` | 0 | **D** |

> **PII**: prescriptions, refill requests and special orders are health data. Their deletion needs an explicit
> written decision, and note that `audit-prescription-storage-integrity` (Cron 10) will immediately re-scan
> whatever remains.

#### Group 4 — Inventory, branch and driver operations

| Table | Rows | Action |
|---|---|---|
| `inventory_reservations` | 325 | **D** |
| `stock_movements` | 660 | **D** |
| `driver_locations` | 17 | **D** |
| `DriverProfile` | 6 | **D** (legacy + live duplicate pair) |
| `DriverEarning` | 3 | **D** |
| `DriverSession`, `DriverLocation`, `DeliveryAssignment` | 0 | **L** |
| `inventory_state` | 8,283 | **R** — reset quantities to 0 / synthetic |
| `inventory` | 0 | **L** — legacy twin of `inventory_state`; keep until proven dead |
| `Branch` | 6 | **K** — rename/replace for white-label |
| `DeliveryZone` | 24 | **K** |
| `pharmacies` | 0 | **K** / review |

#### Group 5 — Notifications and messaging (contains recipient PII)

| Table | Rows | Action |
|---|---|---|
| `notifications` | 924 | **D** |
| `notification_outbox` | 892 | **D** |
| `notification_delivery_attempts` | 988 | **D** |
| `notification_tokens` | 29 | **D** |
| `NotificationLog`, `NotificationToken` | 0 | **L** |
| `notification_deliveries`, `inbox_notifications`, `notification_batches` | 0 | **D** |
| `sms_campaigns`, `sms_campaign_recipients` | 0 | **D** |
| `sms_audit_log` | 0 | **H** |
| `notification_templates` | 0 | **K** — generic templates worth keeping |

> `notification_outbox` and `notification_delivery_attempts` have FK cascades from `notifications`/`users`.
> Deleting them silently empties the notification worker's queue — **pause Cron 7 and the notification worker
> first**, or it will repopulate.

#### Group 6 — Loyalty, coupons, promotions, referrals, gifts

| Table | Rows | Action |
|---|---|---|
| `loyalty_accounts` | 5 | **D** |
| `loyalty_wallets` | 5 | **D** |
| `loyalty_ledger` | 12 | **D** |
| `loyalty_point_awards` | 12 | **D** |
| `coupons` | 1 | **D** |
| `coupon_batches`, `coupon_redemptions` | 0 | **D** |
| `promotions` | 1 | **D** |
| `promotion_products` | 1 | **D** |
| `referral_codes`, `referral_rewards` | 0 | **D** |
| `gift_redemptions` | 0 | **D** |
| `reward_campaigns`, `reward_audit_logs`, `reward_idempotency_keys` | 0 | **D** / **H** for audit |
| `loyalty_config`, `reward_tiers`, `reward_rules`, `gift_catalog`, `gift_inventory` | 1 / 4 / 0 / 0 / 0 | **K** — configuration |

#### Group 7 — Search, analytics, audit

| Table | Rows | Action |
|---|---|---|
| `search_events` | 416 | **D** — query text is user-generated content |
| `search_sessions` | 0 | **D** |
| `anti_fraud_events` | 0 | **D** |
| `integration_events` | 0 | **D** |
| `admin_audit_log` | 96 | **H** — audit retention |
| `_prisma_migrations` | 4 | **L** — schema history marker, not business data |

#### Group 8 — Catalog (the future White-Label skeleton)

| Table | Rows | Action |
|---|---|---|
| `products` | 8,283 | **K** structure / **R** data — this is the generic catalog schema; the 8,283 pharmacy SKUs are store-specific |
| `search_synonyms` | 201 | **K** or review — Arabic/English normalization data is arguably reusable |
| `drug_interactions` | 0 | **K** generic reference |
| `product_reviews`, `review_helpful_votes` | 0 | **D** |
| `customer_order_reports`, `customer_order_report_staff_notes` | 0 | **D** + **delete `customer-order-reports` objects** |

#### Group 9 — Storage objects

| Bucket | Objects | Action |
|---|---|---|
| `prescriptions` | 5 | **delete objects** (health data) |
| `receipts` | 15 | **delete objects** (payment evidence, PII) |
| `customer-order-reports` | 0 | no-op |
| `driver-documents` | 0 | no-op |
| `delivery-issue-photos` | 0 | no-op |
| `avatars`, `product-images` | 0 | no-op |
| `noata-ai-migration-backups` | 2 | **DELETE OBJECTS, KEEP BUCKET** — unrelated migration artifact |
| **All 8 bucket definitions, size limits, MIME rules and 28 policies** | — | **PRESERVE** |

> Deleting Storage objects is **not** the same as deleting bucket definitions/policies. Buckets and policies
> are configuration and must survive the reset.

### I.3 Preserved by default (do not touch)

Schema objects; all 134 SECURITY DEFINER functions and 29 triggers; the 12 extensions and their schemas;
all RLS policies until a separately approved change; `app_role` enum; migration history
(154 rows incl. the 7 remote-only migrations); 8 bucket definitions + 28 storage policies; Cron definitions;
Edge Functions and secret **names**; the 7 views; the generic catalog/reference tables in Groups 6 and 8.

### I.4 Execution ordering (proposal only)

1. Pause Cron 11 → 7 → 6 → 10 (in that order); let in-flight runs finish.
2. Verify + restore-test the fresh backup.
3. Copy/verify Storage objects to an archive location.
4. Delete leaf business rows in dependency order:
   `notification_delivery_attempts → notification_outbox → notification_batches → notifications →
   sms_campaign_recipients → sms_campaigns → return_timeline → return_items → return_requests →
   refunds → cancellations → delivery_issue_events → delivery_issues → delivery_completion_overrides →
   delivery_pickup_overrides → delivery_assignments → order_status_history → order_notes → order_items →
   order_prescriptions → orders → prescription_review_history → prescriptions → refill_requests →
   dose_logs → medication_reminders → customer_order_report_staff_notes → customer_order_reports →
   loyalty_* → reward_* → coupon_* → promotions → referral_* → gift_* → cart_items → wishlist_items →
   addresses → driver_locations → DriverEarning → DriverProfile → user_suspensions → user_devices →
   search_events → search_sessions → anti_fraud_events → integration_events → inventory_reservations`
   *(every one of the 13 blocking constraints from §I.2.1 must be empty before step 5)*
5. Delete `auth.users` via Admin API in batches (cascades the remaining per-user tables).
   Verify afterwards that no `SET NULL` attribution column was blanked unexpectedly (§I.2.1).
6. Delete Storage objects (never bucket definitions).
7. Re-seed: 1 admin profile, branch config, catalog, synthetic demo data.
8. Re-enable Cron 10 → 6 → 7 → 11 and watch one cycle each.

**Never** `TRUNCATE … CASCADE` a root table: it bypasses the FK order work above, silently truncates
unrelated referencing tables, and is not transactional in the way a reset wants.

### I.5 Verification queries (to run after the approved reset)

```sql
-- row counts per table (expect only config + synthetic rows)
SELECT c.relname, (xpath('/row/c/text()',
  query_to_xml(format('select count(*) as c from public.%I', c.relname), false, true, '')))[1]::text::bigint AS rows
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' ORDER BY 2 DESC;

-- no orphaned profiles
SELECT count(*) FROM public.profiles p LEFT JOIN auth.users u ON u.id=p.id WHERE u.id IS NULL;

-- RLS still fully enabled, policy count unchanged (182)
SELECT count(*) FILTER (WHERE relrowsecurity) AS rls_on, count(*) AS tables
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r';
SELECT count(*) FROM pg_policies WHERE schemaname='public';

-- cron survived
SELECT jobid, jobname, schedule, active FROM cron.job ORDER BY jobid;

-- storage buckets survived, objects cleared
SELECT id, public FROM storage.buckets ORDER BY id;
SELECT bucket_id, count(*) FROM storage.objects GROUP BY 1;
```

### I.6 Recovery procedure (if the approved reset goes wrong)

No procedure below was executed. Ordered by increasing blast radius:

1. **Abort, do not improvise.** Stop the reset script. Leave Cron paused — restarting write jobs against
a half-cleared dataset creates inconsistent state faster than it repairs it.
2. **Confirm what actually happened.** Compare live row counts with §I.1 and inspect the migration/DDL log of
the run. A data-only reset should show `policies = 182`, `tables = 94`, `secdef_fns = 134` — if any of those
changed, schema work escaped its boundary and step 3 is mandatory.
3. **Restore from the pre-reset dump** (taken per §H.2). Restore into a **disposable** project first, validate
with §I.5, then promote — never restore directly over production as the first attempt.
4. **If no verified dump exists, do not proceed at all.** This is exactly why §H.2 is a gate: the September
recovery baseline is stale (§B.3) and PITR is off, so there is no second line of defence.
5. **Storage is restored separately.** Re-upload archived objects to the same bucket paths; the 28 policies
and 8 bucket definitions were never dropped, so no policy rebuild is required.
6. **Cron recovery** is `cron.alter_job(job_id, active => true)` — definitions survive pausing. Re-enable in
reverse containment order (10 → 6 → 7 → 11) and check one `cron.job_run_details` cycle per job.
7. **Auth recovery:** deleted `auth.users` rows cannot be re-created with their original UUIDs from an
exported password hash alone without the matching dump. This is why deleting users is the last step, and
why the specific user `df4c117e-38af-44a3-a227-77c883b74c10` must be preserved (Cron 6/7 dependency).

---

## J. ROLE-BASED PERMISSIONS MATRIX (PROPOSAL — NOT APPLIED)

Role basis: `app_role` enum = `manager`, `pharmacist`, `driver`, `admin`, `customer`. `profiles.branch_id`
exists but is enforced by only 2 policies today.

Legend: **S** ELECT, **I** NSERT, **U** PDATE, **D** ELETE, **X** EXECUTE, **—** explicitly revoked,
**own** = row-scoped to `auth.uid()`, **br** = branch-scoped, **asg** = assigned-delivery-scoped.

| Table / function | anon | customer | branch staff | driver | admin | service_role |
|---|---|---|---|---|---|---|
| `products` | S | S | S, I, U, D | S | S, I, U, D | all |
| `inventory_state` | S (decision) | S | S, I, U, br | S | S, I, U, D | all |
| `stock_movements` | — | — | S, br | — | S | all |
| `Branch`, `DeliveryZone`, `pharmacies` | S | S | S | S | S, I, U | all |
| `profiles` | — | S own, U own (no role/status/branch_id) | S br, U br (no role escalation) | S own | S, U, D | all |
| `addresses` | — | S/I/U/D own | S br | S asg | S, U, D | all |
| `orders` | — | S own, I own (via RPC) | S br, U br | S asg, U asg (status only) | S, U | all |
| `order_items` | — | S own | S br | S asg | S, U | all |
| `order_status_history` | — | S own | S br, I br | S asg | S | all |
| `prescriptions` | — | S/I/U own | S/I/U br | — | S, U, D | all |
| `prescription_review_history` | — | S own | S/I br | — | S | all |
| `special_orders`, `special_order_requests` | **I only** (if enquiry flow approved) | S own | S br, U br | — | S, U, D | all |
| `refill_requests` | — | S/I own | S br, U br | — | S, U | all |
| `delivery_assignments` | — | S own (summary only) | S br, I br, U br | S asg, U asg (response fields only) | S, I, U, D | all |
| `driver_locations` | — | — | S br | I/U own only | S | all |
| `DriverProfile`, `DriverEarning` | — | — | S br | S own | S, U, D | all |
| `notifications`, `inbox_notifications` | — | S own, U own (read flag) | S own | S own | S | all |
| `notification_tokens`, `user_devices` | — | I/U/D own | I/U/D own | I/U/D own | S | all |
| `notification_outbox`, `notification_delivery_attempts` | — | — | — | — | — | all |
| `loyalty_accounts`, `loyalty_wallets`, `loyalty_ledger` | — | S own | S br | S own | S | all |
| `coupons`, `promotions`, `promotion_products` | — | S (active only) | S | — | S, I, U, D | all |
| `cart_items`, `wishlist_items`, `favorites` | — | S/I/U/D own | — | — | S | all |
| `search_events`, `search_sessions` | I only | I own | S br | — | S | all |
| `admin_audit_log`, `user_deletion_log`, `reward_audit_logs`, `sms_audit_log` | — | — | — | — | S (I via RPC) | all |
| `_prisma_migrations`, legacy `DeliveryAssignment`/`DriverLocation`/`DriverSession`/`NotificationLog`/`NotificationToken` | — | — | — | — | — | all |
| **Functions** | | | | | | |
| Catalog reads (`search_products*`, `get_catalog_light`, `get_popular_searches`) | **X** | X | X | X | X | X |
| Cart/inventory (`reserve_*`, `commit_*`, `release_*`, `validate_inventory`) | — | X | X | — | X | X |
| Staff RPCs (`adjust_inventory`, `review_prescription`, `set_pharmacist_branch`, `admin_*`) | — | — | X (guarded) | — | X | X |
| Driver RPCs (`set_driver_availability`, `record_driver_earning`, `driver_*`) | — | — | — | X | X | X |
| Cron-only (`auto_dispatch_tick`, `expire_stale_reservations`, `cleanup_stale_driver_locations`, `run_embeddings_if_pending`, `refresh_prescription_storage_integrity`) | — | — | — | — | — | **X only** |
| Trigger functions (12 in §E.1) | — | — | — | — | — | X (owner executes anyway) |
| `has_permission`, `is_*`, `current_app_role` | — | X | X | X | X | X |

### J.1 Notes that matter for white-label

1. **Branch scoping is new work, not a permission tweak.** Adding `br` requires `profiles.branch_id` in every
   staff policy plus a `branches` concept in the product. Do it as a designed migration, not ad hoc.
2. **`profiles.role` must never be customer-updatable.** Today `profiles_update` is
   `USING ((auth.uid() = id) OR is_manager())` with no column restriction — a customer can update their own
   row, so column-level grants (or a trigger) are required to protect `role`, `status`, `branch_id`, `is_active`.
   There are guards (`profiles_guard_role_status`) — verify they cover the whole set before trusting them.
3. **Service role bypasses RLS entirely.** Every backend/Edge path that uses `SUPABASE_SERVICE_ROLE_KEY`
   must do its own authorization. `SUPABASE_DB_URL` in Edge secrets is equivalent to `postgres`.
4. **Do not blanket `GRANT`.** Supabase's default grants are already broad; the work is revoking and scoping,
   not adding.

---

## K. THREE RESET SCOPES

### Scope A — Minimal (identified test/user/order data only)

- 26 auth users, 23 profiles, 30 orders and their cascades (~4.8k rows), 22 Storage objects.
- Keeps catalog (8,283 products), configuration, all audit logs, all schema.
- **Risk:** lowest. **Recovery:** fresh dump + object copy.
- **Problem:** it leaves a half-branded system — the catalog, branches and promotions still describe the
  former pharmacy, so it does not actually deliver a clean white-label baseline.

### Scope B — Full business-data reset (recommended)

- Everything in A **plus** catalog data replacement (`products` 8,283, `inventory_state` 8,283), synthetic
  demo data, reference tables reviewed, audit tables held pending retention decision.
- Preserves: all schema objects, 134 functions, 29 triggers, 182 policies, 12 extensions, 8 bucket
  definitions + 28 storage policies, 154-row migration history, Cron definitions, Edge Functions.
- **Risk:** medium — the main dangers are (i) resetting before a verified backup, (ii) the `df4c117e-…`
  hardcoded identity in Cron 6/7, (iii) the notification worker repopulating `notification_outbox`.
- **Why recommended:** it produces a genuinely generic starting point while keeping every hard-won schema
  object (search, loyalty, dispatch, prescription integrity) intact — and it is reversible with a dump.

### Scope C — Rebuild from scratch

- Drop/recreate `public`, replay migrations, reconfigure Storage/Cron/Edge/secrets.
- **Highest risk.** **Not recommended**, because:
  - 7 migrations exist **only** in the database (§B.1) — a from-scratch replay cannot reproduce today's schema;
  - the September baseline already drifts by +25 functions / +9 triggers / +2 policies (§B.3);
  - the baseline replay already needed hand-authored fixes for 51 tables' RLS, `coupon_batches` drift, 2 ghost
    overloads, and 57 functions missing from migrations.
- **Only** justified if the current schema is judged unsafe to preserve — it is not.

**Recommendation: Scope B**, gated on §H.2 prerequisites.

---

## L. EXACT NEXT-STEP SEQUENCE AND REMAINING BLOCKERS

### Blockers (must clear before execution approval)

1. **No restorable backup exists** (`backups: null`, PITR off). Take and *restore-test* a dump.
2. **Organization plan unknown** — determines whether PITR/manual backups are even purchasable/available.
3. **Hardcoded identity `df4c117e-38af-44a3-a227-77c883b74c10`** in Cron 6 and 7 will break if that user is
   deleted. Decide: keep that profile, or re-plumb the jobs to run as `postgres`.
4. **Storage objects are not backed up** by any database mechanism.
5. **Recovery baseline is stale** — re-baseline or enable PITR.
6. **7 remote-only migrations** must be exported into `supabase/migrations/` before any rebuild scenario.
7. **42 of 46 guarded RPCs** need line-by-line authorization review before grants are finalized.
8. **Legal/retention decision** on `admin_audit_log`, `user_deletion_log`, `sms_audit_log`,
   `reward_audit_logs`, and on health data in `prescriptions`.
9. **Auth deletion is not one call.** 13 FK constraints block it and 29 more silently `SET NULL`
   attribution columns (§I.2.1). The child-cleanup order must be scripted and rehearsed first.
10. **Data API schema exposure is unverified** (§B.6). Confirm which schemas PostgREST publishes before
    treating the 68 anon-executable functions as reachable.
11. **Edge `verify_jwt = false`** on `generate-embeddings` and `process-return` in local config (§B.6) —
    confirm deployed state. Not changed.

### Proposed sequence (each step separately approved)

| Phase | Work | Writes? |
|---|---|---|
| C1 | This report. | none |
| C2 | Export 7 remote-only migrations to the repo; refresh `recovery_baseline/`; take + verify dump; set up object archive. | repo only |
| C3 | Cron containment drills: pause/resume each job, confirm the app degrades gracefully. | cron flags |
| C4 | Function privilege migration: Groups 1, 2, 4 revokes; search-path pins; verify via advisors + app smoke test. | grants |
| C5 | RLS hardening: `special_orders` read policy, `special_order_requests` insert policy, `search_events` insert, policy role retargeting, `auth_rls_initplan` wrapping. | policies |
| C6 | Reset execution per Scope B, in the §I.4 order. | data |
| C7 | Synthetic demo seed + verification queries + one Cron cycle per job. | data |
| C8 | White-label branch scoping + permissions matrix implementation. | schema/policies |
| C9 | Link HIBP (leaked password protection) — Auth setting, needs explicit approval. | auth config |

---

## M. SAFETY CONFIRMATION

Confirmed for this Phase C1 run:

- **No Cron job was disabled, altered or unscheduled.** All 6 remain `active = true`.
- **No grants or policies were created, changed or revoked.** Policy count remains 182.
- **No data was deleted, truncated, or modified.** No DML was executed at all.
- **No schema changes, DDL, or migrations were applied.**
- **No Storage objects were deleted, moved, or downloaded.** No object contents were read.
- **No credentials were exposed.** No key, token, password, connection string or secret value was printed,
  stored, or written to disk. Secret values were not retrievable; only names and digests were shown.
- **No Edge Function was deployed** and no function secret was set.
- **No backup was created, restored, or reconfigured**; PITR and backup settings were only read.
- **No Git operations occurred**: nothing staged, committed, stashed, pushed or branched. The only file
  written is this new, untracked report.
- The unrelated project `qvfywwpoktmbjsunqizr` was never contacted.

**STOPPING HERE.** The reset manifest (§I) and permissions matrix (§J) are proposals. Neither will be applied
without separate, explicit approval — and not before the §H.2 backup prerequisites are satisfied.
