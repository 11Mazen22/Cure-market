# SESSION 13 EXECUTION REPORT — Direct Production Completion

**Dates:** 2026-10-19 → 2026-10-20
**Mode:** direct production development (operator authorization: schema/migration repairs, RLS/grants,
function/RPC fixes, Edge Function repair + deploy, tenant isolation, inventory/catalog/order/return/
fulfillment/prescription/notification flows, AI gateway, read-only diagnostics, reversible config
corrections)
**Live project:** `gntpxffonjvnvadjclpl` — **verified live** (`https://gntpxffonjvnvadjclpl.supabase.co`)
**Not performed (by instruction):** Git push, Vercel/Git-connected deploys, account/repo/backup/user
deletions, GitHub visibility changes, unrelated credential rotation, database-wide reset, secret
material in output.

---

## 1. Outcome summary

| Area | Result |
| :--- | :--- |
| `B-01` — production dump + restore rehearsal | **DONE** — `pg_dump -Fc` (SHA-256 `fb769b29…5c2ce1`) → clean restore → **19/19 parity PASS** |
| `B-03` — SEC-012 / SEC-014 | **DONE** — applied to production, verified, with executable rollback SQL |
| `R-16` — branch-scoped inventory phase 1 | **DONE** — applied, verified (role checks + trigger stamping in rolled-back transactions) |
| `B-06` — returns repair | Verified standing (no reapply); `capture_inventory` DDL re-assert left the definition byte-identical |
| `B-04` — cancel-order correction | Secure import-free revision deployed (v8); **serving blocked by a new platform-level defect (`B-07`)** |
| Migration bookkeeping | Reconciled — canonical rows for all session-13 applies inserted (`20261019210000`, remote `20261019204031`) |
| Journeys | **0/17 formally executed** (harness is staging-only); safe read-only production probes recorded for `UJ-01/02/03/06/08/13`; cancellation RPC verified in rolled-back production transactions |
| Verification battery | All gates green (see §9) |
| Git | Local commit only; remote `main` untouched (`d3eaeab`) |

---

## 2. `B-01` — Backup first, then change (completed)

1. **Dump** — portable PostgreSQL 17.8 (`_tools\pgfull\pgsql`) + operator's pooler credential file
   (never printed): `pg_dump -Fc` → `gntpxffonjvnvadjclpl.dump`
   SHA-256 `fb769b292483bea16839c1f9c647293e7d6d544317639d0425a067e1255c2ce1`, 548 TOC entries.
   Bundle: `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261019-223318-live\`.
2. **Dump-time parity baseline** captured (`baseline-captured.json`) alongside a pre-apply ACL schema
   dump (`pre-sec012-014-schema.sql`, SHA-256 `20da16c5…da7f6ba`).
3. **Restore rehearsal** — clean restore into a local scratch cluster (`127.0.0.1:54329`,
   `wti_rehearsal_prod3`): `pg_restore` **exit 0, 0 errors**, **19/19 parity PASS**, restored size
   81,204,915 bytes.
   - Windows-impossible platform extensions (`pg_cron`, `pg_net`, `supabase_vault`) excluded via a
     new, documented `-ExcludeExtension` TOC filter (11 entries: extension objects + their COMMENT/
     TABLE DATA/SEQUENCE SET rows). All application objects restored and parity-checked.
4. **Tooling hardening validated by execution** — `restore-rehearsal.ps1` (`-ExcludeExtension`);
   size-parse bug fixed in `capture-parity-baseline.ps1` / `verify-restore-parity.ps1` (multi-digit
   sizes were truncated to one character).
5. `pgvector 0.8.0` compiled (VS 18 BuildTools; tag `v0.8.0`, commit `2627c5ff`) and installed into
   the portable server so the rehearsal could restore vector columns.

---

## 3. `SEC-012` / `SEC-014` — applied and verified (`B-03` resolved)

Each migration was applied through a transactional DO-block dry run (forced rollback), then applied
via the management API, then verified read-only. Remote apply-time rows: `20261019194843` (SEC-012),
`20261019194854` (SEC-014), `20261019194951` + `20261019195041` (anon-read follow-ups).

| Migration | Effect | Verification | Rollback |
| :--- | :--- | :--- | :--- |
| `20261018120000_sec012_coupon_read_scoping.sql` | Dropped `coupons: authenticated read active` and remote-only `coupon_batches public read`; 3 manager/admin policies retained | Live catalog: only the 3 staff policies remain; anonymous/authenticated enumeration path closed | `docs/evidence/session-13/ROLLBACK_sec012_policies.sql` (recreates the 5 original policies) |
| `20261018120100_sec014_anon_least_privilege.sql` | Revoked anon's blanket table/sequence grants | **anon holds exactly 12 SELECT-only objects in `public` and 0 sequence privileges in `public`** (re-verified 2026-10-20; the only remaining anon sequence grant is the platform-managed `realtime.subscription_id_seq`); `orders`, `profiles`, `notifications`, `prescriptions`, `coupons`, `coupon_batches`, `return_requests` all fail closed `42501` | `docs/evidence/session-13/ROLLBACK_sec014_anon_grants.sql` (392 GRANT lines) |
| `20261019120500_sec014_followup_anon_read_dependencies.sql` (new) | Re-granted the two objects behind intentional anonymous reads: `inventory_state` (for `available_inventory`) and `search_synonyms` (for `search_effective_products`) | Anonymous storefront stock + catalog search re-verified working | idempotent GRANTs |

No other anon grants were reintroduced; public catalog/availability/search paths were re-probed HTTP
200 via PostgREST after the revokes.

---

## 4. `R-16` — Branch-scoped inventory phase 1 (applied)

Remote `20261019195201` (canonical repo version `20261019120000`): additive change — 2 columns
(+FKs/indexes), branch-stamping triggers, 3 functions including `branch_inventory_summary()`.

Post-apply verification (all in rolled-back transactions or role simulation):

- `branch_inventory_summary()` denies `anon` and `customer`; returns 6 branch rows for `admin`.
- Trigger branch stamping verified with synthetic inserts inside a rolled-back transaction.
- Rollback SQL: `docs/evidence/session-13/ROLLBACK_branch_scoped_inventory_phase1.sql`.

Phase 2 (reporting surfaces consuming the branch dimension) is not part of this apply; see the
blockers doc.

---

## 5. Returns / inventory definition re-asserts (`B-06`)

- `get_return_eligibility` (session-12 repair): re-verified standing — post-repair definition md5
  `a4a9f40fc431ba8c3af033f9da332582`; no re-apply (the repair row already exists: `20261019091555`).
- `capture_commit_inventory_ddl.sql` applied as an idempotent `CREATE OR REPLACE` re-assert:
  definition md5 unchanged `ccd27efd86e03cc1888a462fd46033cd` (2,796 chars), ACLs unchanged
  (`anon_exec=f auth_exec=t`).

---

## 6. Cancellation path — RPC verified; Edge Function platform-blocked (`B-04`, new `B-07`)

### 6.1 RPC (works; verified live in rolled-back transactions)

`execute_order_cancellation(uuid,text,text,text)` — SECURITY DEFINER, `search_path=public, pg_temp`,
authenticated-only (definition md5 `2190b91ceffc2c9883002e2581feb73d`):

- As the order owner (`f26db07e-…` on order `7399813b-…`): cancel allowed, success with
  `refund_status=PENDING`, order status `cancelled` inside the transaction; replay with the same
  idempotency key returned `replay=true`.
- As a different customer (`c9e11ac6-…`): denied (`DENIED_AS_EXPECTED`), no state change.
- Everything rolled back; production data untouched.

### 6.2 Edge function `cancel-order` — deployed, but new artifacts never serve

The previously deployed revision (v4) contained the confirmed defect (service-role direct writes).
The authoritative repo revision (RPC-delegating) was made **import-free** (plain `fetch` to GoTrue
`/user` + PostgREST RPC) so it does not depend on remote module bundles, and was deployed via the
management API in four configurations:

| Version | Content / config | Result |
| :--- | :--- | :--- |
| v5 | Original library-based revision (`esm.sh` import) | Isolate boots; handler never runs; killed at wall clock ~150 s, ~22–36 ms CPU |
| v6 | Import-free, `index.ts` entrypoint, `verify_jwt=true` | Same signature (~5 ms CPU, no handler logs) |
| v7 | Import-free, `verify_jwt=false` (discriminating test) | Same — not a JWT issue |
| v8 | Import-free, CLI-style entrypoint path, `verify_jwt=true` | Same — current live version |

Gateway-level behavior is healthy: requests without/with malformed auth are rejected in <70 ms
(`UNAUTHORIZED_NO_AUTH_HEADER`, `UNAUTHORIZED_INVALID_JWT_FORMAT`). The failure is at artifact
load/execute time.

### 6.3 `B-07` — platform-level blocker (new)

- **All eight older deployments** (last updated ≤ 2026-10-06) answer in ≤1.3 s, including cold
  boots.
- **`process-return`** (v9, last updated 2026-10-17, untouched this session) shows the identical
  hang — so the condition pre-dates session 13.
- Supabase status page shows Functions operational; the defect requires Supabase-side investigation
  or a dashboard/CLI redeploy once the platform artifact pipeline is healthy.
- Net effect: `cancel-order` and `process-return` are non-serving; callers should use the RPCs
  directly until then. Rolling back to the old artifact is **not** a remediation (also a new build,
  and it is the defect).
- Repo state now matches the deployed secure revision: `supabase/functions/cancel-order/index.ts`
  (import-free; sha256 `91e15db4…efd494`, 4,094 bytes).

Playbook: see `SESSION_13_BLOCKERS_AND_REQUIRED_ACTIONS.md` (`B-07`).

---

## 7. Read-only production journey probes (safe tier)

| Probe | Result |
| :--- | :--- |
| `products` / `Branch` / `available_inventory` (anon PostgREST) | HTTP 200 |
| `search_effective_products` / `get_category_counts` (RPC) | HTTP 200, correct results (5,295 Medications) |
| `track-order` | `OPTIONS` 200; guest `GET` 405 (no write) |
| `create-order` (anon) | 401 rejected |
| `validate-coupon` (anon) | 401 rejected |
| `execute_order_cancellation` | rolled-back tx verification (owner success + replay; cross-user denial) |

Formal 17-journey harness execution stays blocked (`B-02`, no staging); see
`CRITICAL_USER_JOURNEY_MATRIX.md` for per-journey statuses (`0/17` executed; six journeys carry the
partial probe results above).

---

## 8. Migration bookkeeping reconciliation

- Applied files' headers updated from "PREPARED — NOT APPLIED" to APPLIED with remote row IDs and
  rollback pointers.
- New `20261019120500_sec014_followup_anon_read_dependencies.sql` consolidates the two follow-up
  applies.
- New `20261019210000_reconcile_session13_applied_versions.sql` applied via the management API
  (remote row `20261019204031`) — inserts canonical rows (`20261018120000`, `20261018120100`,
  `20261019120000`, `20261019120500`, `20261019130000`, `20261019140000`) copying the exact
  statements from the apply-time rows, `on conflict (version) do nothing`. Future
  `supabase db push` runs will skip these files; re-runs are idempotent regardless.
- Full mapping table: `DATABASE_MIGRATION_RECONCILIATION.md` §9.

---

## 9. Verification battery (end of session)

| Gate | Command | Result |
| :--- | :--- | :--- |
| Lint (typecheck + no-console + no-secrets + white-label) | `npm run lint` | **PASS** (0 findings) |
| Secrets strict scan | `node scripts/check-no-secrets.mjs --strict` | **PASS** (0 findings) |
| Shopper web logic | `npm run test:shopper-web` | **16/16 PASS** |
| Domain prescriptions | `npm run test:domain-prescriptions` | **15/15 PASS** |
| AI gateway | `npm run test:ai-gateway` | **117/117 PASS** |
| Track-order handler | `node --test supabase/functions/track-order/track-order.test.cjs` | **14/14 PASS** |
| Journey harness sanity | `node scripts/journeys/run-journeys.mjs --selftest` | **17/17 journeys registered, IDs unique** |
| Edge drift evidence | `scripts/security/verify-drift-evidence.ps1` | **16/16 verified, 0 mismatches** |
| Backup artifacts | `scripts/backup/verify-backup-artifacts.ps1` | **22/22 exact multiset match** |
| Web build | `npm run build` | **PASS** (`✓ built in 3m 22s`) |

Note: the secrets scan walks the whole workspace; on this host, enumeration of the large trees
(`apps` ≈ 46.8k files, `tmp-npm-cache` ≈ 3k files) is unusually slow (~3.5–5 min each), so lint runs
take ~10+ minutes. This is an environment/disk characteristic, not a code issue.

---

## 10. Authorization ledger (constraints honored)

- **No Git push** — all work committed locally only; remote `main` verified unchanged (`d3eaeab`).
- **No Vercel/Git-connected deploys** — none triggered.
- **No deletions** of accounts/repos/backups/user records; no GitHub visibility changes; no
  unrelated credential rotation; no database-wide reset.
- **Secrets** — the DB credential lives only in the operator's secret file
  (`…\WhiteTemplate-Backups\_secret\prod-db-password.txt`); it was never printed, logged, or written
  to source/args. Edge function secrets are server-side via the established gateway.
- **Prescriptions** — untouched clinically; no autonomous AI decisions executed.
- **Every production change** was preceded by a dry-run or a rolled-back transaction and followed by
  verification; all reversible changes have executable rollback SQL in `docs/evidence/session-13/`.

---

## 11. Evidence index

- Backup bundle: `C:\Users\mazen\AppData\Local\WhiteTemplate-Backups\20261019-223318-live\`
  (`gntpxffonjvnvadjclpl.dump`, `baseline-captured.json`, `pre-sec012-014-schema.sql`, rehearsal
  evidence JSONs, filtered TOC).
- Rollback SQL: `docs/evidence/session-13/` (`ROLLBACK_sec012_policies.sql`,
  `ROLLBACK_sec014_anon_grants.sql`, `ROLLBACK_branch_scoped_inventory_phase1.sql`).
- Migration mapping: `docs/DATABASE_MIGRATION_RECONCILIATION.md` §9.
- Blockers/actions: `docs/SESSION_13_BLOCKERS_AND_REQUIRED_ACTIONS.md`.
