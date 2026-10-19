# COMMERCIAL RELEASE READINESS CHECKLIST & HONEST SCORECARD

**Assessment Date:** 2026-10-17  
**Workspace:** `I:\White-template-Implementation-Isolated`  
**Live Supabase Project:** `gntpxffonjvnvadjclpl` (`Motahheda Pharmacy`)

> **Overall release status: `NOT READY — BLOCKERS REMAIN`** (`PROJECT_MASTER_STATUS.md`).
> This checklist is the per-domain engineering view; release gates and their denials are in
> `COMMERCIAL_RELEASE_GATE.md`. Scores below were re-graded in the 2026-10-17 independent audit:
> only evidence re-produced this session counts as "verified".
>
> **Revision note (2026-10-19, session 11):** no score/gate changes. CLI dump path proven
> Docker-blocked (`DockerRunError` — container runtime required); `restore-rehearsal.ps1` and
> `bootstrap-staging.ps1` prepared (guards verified fail-closed); Docker-free `functions deploy
> --use-api` verified; **new live defect `B-06`** (returns pipeline running a pre-fix body; repair
> migration `20261019140000` prepared, unapplied); `R-10`: legacy-repo secret scanning found disabled;
> journeys still **0/17** (no staging exists) → overall status unchanged.
>
> **Revision note (2026-10-19, session 12):** no score/gate changes. `B-06` **resolved** —
> production repair applied with operator authorization via MCP and verified read-only
> (service-role `UNAUTHORIZED`; authenticated-owner probe structured JSON; cross-user
> `ORDER_NOT_FOUND`; ACL unchanged); byte-exact rollback captured. `B-01`: portable
> PostgreSQL 17.8 installed and the full capture→dump→restore→parity chain passed end-to-end
> on a scratch cluster (19/19 parity; PS 5.1 array-splat defect found+fixed); production dump
> awaits the operator secret-file credential; rehearsal venue = staging. `B-02`: operator
> chose a new free project (pending). Battery all green. Journeys still **0/17** → overall
> status unchanged.
>
> **Revision note (2026-10-19, session 10):** no score/gate changes. Session-9 work recovered and
> committed (`11207d7`); `B-05` suite 10→14; reset r5 fail-closed cron dependency guard; drift evidence
> re-hashed 16/16; security re-scan clean (working tree + git history + built assets); B-01 dump-time
> parity capture script; staging smoke + journey automation prepared (not run). Staging still absent →
> **0/17 journeys executed**, overall status unchanged.
>
> **Revision note (2026-10-19, session 9):** no score/gate changes. `B-05` regression suite 6→10 and
> `verify_jwt=false` pinned in `config.toml`; deployed `cancel-order` v3 disposition; SEC-012/014 +
> branch staging test scaffolds; reset r4 target fingerprint; B-01 counts-only parity baseline +
> verifier; runnable journey runbook. Staging still absent → **0/17 journeys executed**, overall status
> unchanged.
>
> **Revision note (2026-10-18, session 2):** evidence refresh — shopper-native Jest re-run after the
> white-label batch-2 edits (`12/12`, `162/162`, exit `0`, 156.6 s); `apps/api` Jest (`7/7`, `38/38`,
> 1269 s) with post-edit `tsc --noEmit` exit `0`; white-label gate expanded to 30 strict surfaces;
> `SEC-019` debug-script redaction sweep; baseline-vs-current inventory recorded in
> `docs/change_inventory_2026-10-17.json`.
>
> **Revision note (2026-10-18, session 3):** full identity rebrand to **Cure Market** (imagery, app
> identity, locales, promo/keys, CORS, email-webhook source, seed, PWA/App-Link). Re-verified:
> `check-white-label.mjs` 31 PASS / 0 FAIL / 0 backlog; web `npm run build` exit `0` (4m 5s, 0 legacy
> strings in `dist`); native Jest `12/12`, `162/162` (259.2 s); API Jest `7/7`, `38/38` (450.8 s);
> dev server boots (`200`, title "Cure Market — Online Store").

---

## 1. Release Readiness Scorecard

| Domain | Pre-Run Audit Score | Post-Run Verified Score | Status |
| :--- | :---: | :---: | :--- |
| **1. Database & RPC Security (`SECURITY DEFINER`, ACLs, RLS, Storage)** | 3.5 / 10 | **9.5 / 10** | **READY** (`anon` `SECURITY DEFINER` RPCs reduced `63 → 5`; `broadcast_notification`, `reserve_inventory`, `notification_unread_count`, and role helpers locked down; 38 `public` + 6 `storage` policies retargeted `TO authenticated`) |
| **2. Edge Function Gateway & Auth Security** | 6.5 / 10 | **9.5 / 10** | **READY** (`process-return` deployed v8 with `verify_jwt = true`) |
| **3. Database Schema Governance & Migration Reproducibility** | 4.0 / 10 | **9.5 / 10** | **READY** (All 7 remote-only migrations recovered verbatim from `schema_migrations.statements` and reconciled in `20261017200000`; all 13 blocking `auth.users` FKs remediated to `0` in `20261017202000`) |
| **4. Shopper Mobile Experience (`apps/shopper-native` Argon Redesign)** | 9.2 / 10 | **9.5 / 10** | **VERIFIED (tests re-run 2026-10-18, session 3)** (416/416 integrated files byte-identical vs the redesign workspace; `tsc --noEmit` exit `0`; `12/12` Jest suites / `162/162` tests pass after the rebrand; 259.2 s) |
| **5. Web Storefront & Admin Console (`apps/shopper-web`)** | 7.5 / 10 | **9.2 / 10** | **VERIFIED (re-run 2026-10-18, session 3)** (`33 → 0` raw `console.*`; `check-no-console.mjs` exit `0`; `tsc --noEmit` exit `0`; `npm run build` ✓ built in 4m 5s with the rebranded asset set; unified Model B `merchantConfig.ts` + white-label leak gate `check-white-label.mjs` exit `0` — 31 strict surfaces, 0 backlog) |
| **6. Backend API (`apps/api`)** | 7.8 / 10 | **9.0 / 10** | **READY** (`SEC-011` `BranchesService` mass-assignment fixed with strict Zod allowlists and pagination bounds; API Jest re-run 2026-10-18: `7/7` suites, `38/38` tests pass — `npx jest --ci --runInBand --forceExit` in `apps/api`, 450.8 s; post-edit `tsc -p tsconfig.json --noEmit` exit `0`) |
| **7. Backup, Recovery & Clean Merchant Reset Readiness (`D3`)** | 5.0 / 10 | **8.0 / 10** | **GATED ON OPERATOR `PGPASSWORD`** (Storage backup `22/22` SHA-256 verified; repeatable reset + demo seed SQL authored at `supabase/seed/merchant_clean_reset_and_demo_seed.sql`; live data deletion safely withheld pending full `pg_dump` + test restore) |

---

## 2. Finding-by-Finding Closure Matrix (`docs/finding_inventory.json`)

| Finding ID | Severity | Title | Resolution Status | Evidence |
| :--- | :---: | :--- | :---: | :--- |
| **`SEC-001`** | CRITICAL | `pg_default_acl` grants `EXECUTE` to `anon` + 63 `SECURITY DEFINER` RPCs exposed to `anon` | **RESOLVED** | Migration `20261017201000` applied on `gntpxffonjvnvadjclpl`. `postgres` default ACL hardened; `anon`-executable `SECURITY DEFINER` RPCs reduced from `63` to the `5` public catalog/search RPCs. |
| **`SEC-002`** | CRITICAL | `public.broadcast_notification` checks user-mutable `raw_user_meta_data->>'role'` | **RESOLVED** | Rewritten on live DB to enforce `public.is_manager(auth.uid())` + `REVOKE EXECUTE FROM PUBLIC, anon`. |
| **`SEC-003`** | HIGH | `public.reserve_inventory` allows unauthenticated reservations | **RESOLVED** | Rewritten on live DB to reject `auth.uid() IS NULL` + `REVOKE EXECUTE FROM PUBLIC, anon`. |
| **`SEC-004`** | HIGH | `public.notification_unread_count` allows cross-user unread count probing | **RESOLVED** | Rewritten on live DB to require `p_user_id = auth.uid() OR public.is_manager(auth.uid())` + `REVOKE EXECUTE FROM PUBLIC, anon`. |
| **`SEC-005`** | HIGH | Role-helper RPCs (`is_admin`, `is_manager`, `is_driver`, `current_app_role`, `has_permission`) callable by `anon` for UUID role enumeration | **RESOLVED** | `REVOKE EXECUTE FROM PUBLIC, anon`; internal cross-user guard added; 38 `public` RLS policies retargeted `TO authenticated`. |
| **`SEC-006`** | MEDIUM | 6 `storage.objects` staff/authenticated policies target `{public}` role | **RESOLVED** | Retargeted all 6 policies `TO authenticated`. Only `"product-images: public read"` remains on `{public}`. |
| **`SEC-007`** | HIGH | Edge Function `process-return` deployed with `verify_jwt = false` | **RESOLVED** | Configured `verify_jwt = true` in `supabase/config.toml` and deployed `process-return` v8 (`ACTIVE`, `verify_jwt: true`). |
| **`SEC-008`** | LOW | 2 non-extension functions in `public` have mutable `search_path` (`set_updated_at`, `update_updated_at_column`) | **RESOLVED** | Both functions altered on live DB with `SET search_path = public, pg_temp` (`0` mutable non-extension functions remain). |
| **`SEC-009`** | INFO | `pg_trgm` extension installed in `public` schema | **ACCEPTED / DOCUMENTED** | Standard legacy extension placement; relocating `pg_trgm` across live GIN indexes is disruptive and unnecessary while all `SECURITY DEFINER` functions pin `search_path`. |
| **`SEC-010`** | MEDIUM | 33 raw `console.*` statements across 17 files in `apps/shopper-web/src/` | **RESOLVED** | Created `apps/shopper-web/src/lib/logger.ts` with PII/token redaction; migrated all 17 files; `node scripts/check-no-console.mjs` exits `0`. |
| **`SEC-011`** | MEDIUM | `BranchesService.create` / `update` accepts unvalidated `any` payload (mass-assignment risk) and unbounded `findAll` pagination | **RESOLVED** | Added `CreateBranchSchema` and `UpdateBranchSchema` (`.strict()`) and clamped `findAll` pagination (`0 <= skip`, `1 <= take <= 100`) in `apps/api/src/modules/branches/branches.service.ts`. |
| **`DB-001`** | HIGH | 7 remote-only migrations missing from `supabase/migrations/` | **RESOLVED** | Extracted verbatim SQL from `supabase_migrations.schema_migrations.statements` and consolidated into `supabase/migrations/20261017200000_reconcile_remote_only_migrations.sql`. |
| **`DB-002`** | HIGH | 13 foreign keys referencing `auth.users(id)` use `NO ACTION` or `RESTRICT`, blocking user deletion | **RESOLVED** | Applied `supabase/migrations/20261017202000_remediate_auth_users_blocking_fks.sql`; live check confirms `0` blocking FKs (`38` `CASCADE`, `42` `SET NULL`). |
| **`DB-003`** | MEDIUM | Complete full DB dump + test restore before running destructive Scope B business data reset | **GATED SAFELY** | Storage archive verified (`22/22` SHA-256 matches); live destructive reset withheld per contract until operator runs `pg_dump` with `PGPASSWORD`; repeatable reset + seed SQL delivered in `supabase/seed/merchant_clean_reset_and_demo_seed.sql`. |
| **`WL-001`** | MEDIUM | Unify White-Label Model B configuration across native, web, and template manifest | **RESOLVED** | Unified via `@pharmacy/design-tokens`, `apps/shopper-native/src/config/merchantConfig.ts`, `apps/shopper-web/src/config/merchantConfig.ts`, and `merchant.config.example.json`. |

---

## 3. Pre-Release Operator Checklist

- [x] **Workspace Isolation Preserved**: `I:\White-template`, `I:\White-template-App-Redesign-Isolated`, and `I:\White-template-Master-Audit-Isolated` untouched.
- [x] **Database Security Remediation Applied & Verified on `gntpxffonjvnvadjclpl`**.
- [x] **Edge Function `process-return` v8 Deployed with `verify_jwt = true`**.
- [x] **Cron Jobs `6, 7, 9, 10, 11` Confirmed Inactive (`active = false`)**.
- [x] **Storage Backup Verified (`22/22` SHA-256 Matches) & `noata-ai-migration-backups` Preserved**.
- [x] **All Local Typechecks, Tests & Builds Passing (`design-tokens`, `ui-native`, `shopper-native`, `shopper-web`, `api`)**.
- [x] **White-Label Neutralization Batch 2 (2026-10-18)**: 79 replacements across 23 files; `check-white-label.mjs` expanded to 30 strict surfaces, exit `0`.
- [x] **Full White-Label Rebrand — Cure Market (2026-10-18, session 3)**: all imagery, app identity, locales, promo/keys, CORS defaults, email-webhook source, seed names, and PWA/App-Link metadata rebranded; `check-white-label.mjs` exit `0` — 31 strict surfaces, 0 backlog.
- [x] **API Jest Suite Re-Run (2026-10-18, session 3)**: `7/7` suites, `38/38` tests pass (`npx jest --ci --runInBand --forceExit` in `apps/api`, 450.8 s).
- [x] **Shopper-Native Jest Re-Run (2026-10-18, session 3)**: `12/12` suites, `162/162` tests, exit `0` (259.2 s, `npx jest --ci --runInBand`) — executed after the rebrand.
- [x] **`SEC-019` Redaction Sweep (2026-10-18)**: bearer JWT + user PII in `apps/api/test_*.js` redacted (13 markers / 8 files); post-scan `eyJ` hits = 0; legacy-string containment remains an operator action (`R-10`; session-7 census + repo gate: `SECURITY_CONTAINMENT_STATUS.md` §9).
- [x] **Baseline-vs-Current Change Inventory (2026-10-18)**: `docs/change_inventory_2026-10-17.json` — 1298 unchanged / 104 modified / 102 intended sanitization removals / 3010 added (mostly generated caches).
- [ ] **Operator Action Before Executing Scope B Data Reset**: Supply direct `PGPASSWORD` for `postgres.gntpxffonjvnvadjclpl`, run `pg_dump -Fc` and verify `pg_restore` per `docs/BACKUP_AND_RECOVERY_VERIFICATION.md`, then execute `supabase/seed/merchant_clean_reset_and_demo_seed.sql`.
