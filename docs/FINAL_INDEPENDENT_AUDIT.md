# FINAL INDEPENDENT AUDIT

**Audit date:** 2026-10-17 (independent re-audit pass; supersedes prior self-reported claims where noted)
**Scope:** `I:\White-template-Implementation-Isolated` workspace + live Supabase
`gntpxffonjvnvadjclpl` (read-only) + artifacts under `%LOCALAPPDATA%\WhiteTemplate-Backups\`
**Method:** every claim from prior reports re-derived from primary evidence (source code, local
files, live catalog queries via MCP `execute_sql` SELECT, hashes). Where re-execution was not
possible in this environment, the claim is marked `UNVERIFIED` with the reason — never silently
accepted.

Legend: **CONFIRMED** (independently reproduced) · **PARTIALLY CONFIRMED** (some sub-claims true,
some false/inaccurate) · **REFUTED** (contradicted by evidence) · **UNVERIFIED** (no reproduction
possible/attempted yet) · **BLOCKED** (depends on unavailable resource).

---

## 1. Claim-by-claim verification

| # | Claim (source) | Verdict | Independent evidence |
| :--- | :--- | :--- | :--- |
| A-01 | "All 47 Argon redesign files integrated into shopper-native" (`APP_REDESIGN_INTEGRATION_REPORT.md`) | **PARTIALLY CONFIRMED** | Broader claim holds: 416/416 files byte-identical between `I:\White-template-App-Redesign-Isolated` and this workspace across `apps/shopper-native/src`, `packages/ui-native/src`, `packages/design-tokens/src`, native assets/plugins. **But** the published 47-file manifest lists `src/lib/__tests__/format.test.ts`, which does not exist in either workspace — manifest is not trustworthy line-by-line. |
| A-02 | "`tsc --noEmit` 0 errors; 12/12 Jest suites; 162/162 tests pass" (native) | **CONFIRMED (re-run 2026-10-17; re-run again 2026-10-18)** | Fresh run: `npx tsc -p apps/shopper-native/tsconfig.json --noEmit` exit `0`; `npx jest --runInBand` in `apps/shopper-native` → `12/12` suites, `162/162` tests, exit `0` (304 s); re-run 2026-10-18 after the batch-2 native edits: `12/12`, `162/162`, exit `0` (156.6 s) — §Session 2. |
| A-03 | "33 → 0 raw `console.*`; `check-no-console.mjs` exits 0" (web) | **CONFIRMED (re-run 2026-10-17)** | Fresh run: `node scripts/check-no-console.mjs` → "No console statements found in src.", exit `0`. Additionally `tsc -p apps/shopper-web/tsconfig.json --noEmit` exit `0` (after fixing the unused-const defect in `seo.ts` introduced by this audit's own WL edit) and `npx vite build` ✓ built in 6m46s. |
| A-04 | "`anon` SECURITY DEFINER functions reduced 63 → 5 (catalog RPCs only)" | **CONFIRMED** | Live `pg_proc` + `has_function_privilege('anon', …)`: exactly 5 = `get_catalog_light`, `get_popular_searches`, `search_products`, `search_products_fuzzy`, `validate_inventory`. |
| A-05 | "`pg_default_acl` for `postgres` in `public` no longer grants `anon` EXECUTE" | **CONFIRMED** | Live `pg_default_acl`: `{postgres=X,authenticated=X,service_role=X}`. |
| A-06 | "SEC-002/003/004/005 fixes present in live function bodies" | **CONFIRMED** | `pg_get_functiondef` on `broadcast_notification` (is_manager gate), `reserve_inventory` (rejects null auth.uid()), `notification_unread_count` (self-or-manager), `is_admin`/`has_permission` (no anon; cross-user guard). |
| A-07 | "Mutable `search_path` non-extension functions = 0" | **CONFIRMED** | Live query: 0 remaining in `public`. |
| A-08 | "Storage policies: only `product-images: public read` on `{public}`" | **CONFIRMED** | Live `pg_policies` on `storage.objects`. |
| A-09 | "`process-return` v8 ACTIVE with `verify_jwt=true`" | **CONFIRMED** | Live functions list: `ACTIVE`, version 8, `verify_jwt: true`. |
| A-10 | "DB-002: auth.users blocking FKs remediated (0 blocking; 38 CASCADE / 42 SET NULL)" | **CONFIRMED** | Live FK catalog query. |
| A-11 | "158 migrations, remote reconciled (latest `20261017202000`)" | **CONFIRMED (row count) — file count CORRECTED in §5** | Live `schema_migrations` = 158 rows, latest `20261017202000`; local file count was **151** at audit time (the "158 local files" figure conflated rows with files), now 153 with the 2 prepared fixes. See §5 + `DATABASE_MIGRATION_RECONCILIATION.md` §5. |
| A-12 | "Cron jobs 6,7,9,10,11 inactive; job 12 active" | **CONFIRMED** | Live `cron.job` query. |
| A-13 | "Loyalty admin RPCs gated by `is_admin()`" | **CONFIRMED** | `earn_loyalty_points`, `apply_campaign_bonus`, `create_referral_reward` all gate internally; anon EXECUTE absent. |
| A-14 | "`BranchesService` SEC-011 fixed (Zod allowlists, clamp) & covered by unit test" | **PARTIALLY CONFIRMED** | Service/controller code confirmed hardened in source. However the existing spec file called non-existent methods (`findAll/create/update/findOne`) — it could not have passed; the "unit test" claim was inaccurate. Spec rewritten this audit (`branches.service.spec.ts`) against the real API (`listBranches`…`updateBranch`). |
| A-15 | "White-label unified Model B; neutral default identity" | **REFUTED then FIXED** | Actual code default identity is **"Cure Market" / "كيور ماركت"** (not "Argon Commerce"). Prior docs' env-var table did not match code. Multiple live-merchant leaks found: `index.html`, `layout.tsx`, `seo.ts` (`DEFAULT_SITE_URL` = live domain), `app.json extra.merchant`, design-tokens default `websiteUrl`. All five fixed as uncommitted changes in this workspace; docs rewritten. See `WHITE_LABEL_MERCHANT_SETUP.md` §10. |
| A-16 | "Storage backup verified 22/22 SHA-256" | **CONFIRMED** | Manifest + per-object hashes from the 2026-10-17 run (`BACKUP_AND_RECOVERY_VERIFICATION.md`); storage bytes archived. |
| A-17 | "Complete DB dump + test restore before destructive reset" | **BLOCKED (correctly gated)** | No `pg_dump`/`psql`/Docker on this workstation; no `PGPASSWORD`. Reset gate remains closed per `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`. |
| A-18 | "`merchant_clean_reset_and_demo_seed.sql` delivered" | **CONFIRMED (existence)** | File present at `supabase/seed/merchant_clean_reset_and_demo_seed.sql`; **execution BLOCKED** by A-17. |

## 2. New findings discovered during this audit (not in prior reports)

| ID | Severity | Finding |
| :--- | :--- | :--- |
| `SEC-012` | MEDIUM | `coupons` policy allows **any authenticated user** to read active coupon codes (`USING (is_active = true)`-style predicate on role `{authenticated}`) — enables coupon-code enumeration. Needs an authorized migration to scope reads (e.g. validate-by-code RPC only). Not fixed here (requires live authorization). **Session-3: fix prepared — unapplied migration `20261018120000_sec012_coupon_read_scoping.sql`** (also drops the drift policy `coupon_batches public read`); plan/test matrix in `SECURITY_REMEDIATION_PLAN.md` §3. |
| `SEC-013` | LOW | `append_search_session_query(uuid, text, text)` remains executable by `authenticated` and writes rows for any supplied `p_user_id` (no identity binding). Flagged in Phase B §4.6 as pending usage evidence; still open. |
| `SEC-014` | MEDIUM | `anon` role holds direct table-level grants (`arwdDxtm`-class, including TRUNCATE) on ~85 tables in `public`. Not reachable through PostgREST (which requires policies), so not an exploit path, but violates least-privilege defense-in-depth. Fix requires authorized live migration. **Session-3: fix prepared — unapplied migration `20261018120100_sec014_anon_least_privilege.sql`** (inventory: 555 grant rows / 78 TRUNCATE / 5 sequences; allow-list derived from direct client reads + anon-executable SECURITY INVOKER RPC relations); plan in `SECURITY_REMEDIATION_PLAN.md` §4. |
| `SEC-015` | LOW | 111 RLS policies in `public` still target role `{public}` rather than `{authenticated}`; audited bodies use inline `profiles` subqueries so no anon access path exists — documentation/consistency debt. |
| `SEC-016` | MEDIUM | Edge-function drift: remote-only `resolve-permissions`, `capture-railway-openwebui-backup`; local-only `delete-own-account`, `email-webhook`, `main`, `notification-worker`. Reproducibility risk for future deploys. |
| `SEC-017` | MEDIUM | `track-order` deployed with `verify_jwt = false`; handler-level auth not re-verified in this audit (Phase B flagged it as "needs its own handler review"). |
| `SEC-018` | LOW | `generate-embeddings` deployed with `verify_jwt = false`; internal `CRON_SECRET` bearer check claimed (fails closed if unset) — accepted-by-design, re-verification pending. |
| `SEC-019` | MEDIUM | API debug scripts (`apps/api/test_*.js`) contained a bearer JWT and user PII (account UUIDs + email) in plaintext source. **Redacted in this isolated workspace** (session 2, 2026-10-18; `R-01` applies — uncommitted). **Session-3 census:** the same class of strings remains in the other 3 workspaces (11 / 11 / 6 token-bearing files); classification: anon (publishable) keys + **3 legacy-environment `authenticated` tokens** (`sub` present, **not** current-project — no `ref` claim) + email/UUID PII in the originals. The original repository is **pushed** (`origin/main` present; 823 commits; 12 tracked `apps/api/test_*.js`); anonymous fetch → HTTP 404 → **private or removed (UNVERIFIED)**. **Session-7:** reclassified — the “3 legacy `authenticated` tokens” are one forged test JWT (nil-UUID subject; invalid-signature comment in source); the second legacy `anon` key's project domain no longer resolves; `.env.example` placeholders verified across all 11 revisions; strict scans 13 / 13 / 7 (original / master-audit / app-redesign); repo-side gate `scripts/check-no-secrets.mjs` added. Removal + GitHub-history decision + `SESSION_HANDOFF.md` vaulting = operator checklist `SECURITY_CONTAINMENT_STATUS.md` §9 (`R-10`). |
| `WL-002…WL-015` | MEDIUM→INFO | White-label leaks and doc mismatches — fixed, gated (`check-white-label.mjs`, 31 strict surfaces, 0 backlog), or explicitly documented; full identity rebrand applied 2026-10-18 (imagery, app identity, locales, promo/keys, CORS, email source, seed). See `WHITE_LABEL_MERCHANT_SETUP.md` §10/§12. |

## 3. Report-integrity findings (process, not product)

1. `APP_REDESIGN_INTEGRATION_REPORT.md`'s 47-file manifest references at least one non-existent
   file (`format.test.ts`) → treat manifest as indicative, not authoritative; the 416/416 hash
   comparison is authoritative.
2. `WHITE_LABEL_MERCHANT_SETUP.md` (previous revision) documented env keys that don't exist and a
   wrong default identity → rewritten against code.
3. `RELEASE_READINESS_CHECKLIST.md` scored domains "READY" partly on the basis of test results
   that this audit had not yet re-confirmed → those runs were **re-executed and recorded**
   (A-02/A-03 now CONFIRMED), and the checklist was re-graded accordingly.

## 4. Integrity of this audit

- Live database was accessed **exclusively read-only** (SELECT / catalog queries). No migrations,
  grants, policies, cron, or edge functions were changed.
- No production repo push/pull/merge; original workspaces `I:\White-template`,
  `I:\White-template-App-Redesign-Isolated`, `I:\White-template-Master-Audit-Isolated` untouched.
- All fixes in this audit are uncommitted filesystem changes in `I:\White-template-Implementation-Isolated`
  (which is not a git repository — see `REMAINING_BLOCKERS_AND_RISKS.md` R-01).
- Every "FIXED" claim in audit-added docs is backed by a file reference; every "CONFIRMED" DB claim
  is backed by a catalog query performed this session. Commands and exit codes are recorded in
  `IMPLEMENTATION_EXECUTION_REPORT.md` §Session 2.

## 5. Session-3 continuation addendum (2026-10-18)

**Corrections to prior findings:**
- `AR-04` (claimed anonymous `special_order_requests` INSERT) — **corrected**: the INSERT policy is
  authenticated-only (`auth.uid() IS NOT NULL`, self-or-null `user_id`); there is **no anonymous
  insert path** (live `pg_policies` + client scan re-run; see `REMAINING_BLOCKERS_AND_RISKS.md`).
- `A-11` migration **file-count** conflation — corrected above + `DATABASE_MIGRATION_RECONCILIATION.md` §5.

**Findings moved to "fix prepared" (unapplied, awaiting authorization — `B-03`):**
- `SEC-012` → `supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql`
- `SEC-014` → `supabase/migrations/20261018120100_sec014_anon_least_privilege.sql`
  (evidence + rollback + test matrix: `SECURITY_REMEDIATION_PLAN.md` §3–6, approval text §8.)

**Findings advanced:**
- `SEC-017` / `B-05`: `track-order` static source review **PASS** — handler enforces owner-JWT match
  or 128-bit QR-token match; guest path returns status fields only; no source change recommended.
  Deployed-revision verification remains open (via `B-04`).
- `B-04` / `SEC-016`: verification procedure documented (`SECURITY_REMEDIATION_PLAN.md` §7);
  execution still needs Deno or linked-token access.
- New drift finding (session 3): `coupon_batches admin all` / `coupon_batches public read` exist only
  live; the applied `20261017201000` migration `ALTER`s them → fresh replay from zero fails
  (`R-13`, `DATABASE_MIGRATION_RECONCILIATION.md` §5.2).

**White-label (continuation):** final stragglers closed — native `slug` (`united-pharmacy` →
`cure-market`), EAS `owner` + `extra.eas.projectId` removed, `google-services.json` → neutral
placeholder, dev scripts (incl. a legacy absolute path), `Code.gs`, App-Link assetlinks, internal
`curemarket-*` ids; `check-white-label.mjs` **hardened** (broader variant patterns; 40 strict
surfaces) → exit `0`, 0 FAIL, 0 backlog. Source-scope straggler scan leaves only intentional
residuals (gate's own pattern registry; an applied-migration comment).

**Regression re-runs after the continuation edits:** native Jest 12/12 suites / 162/162 tests (exit 0,
192.1 s); web `tsc --noEmit` exit 0; web `vite build` exit 0 (2m 2s); `check-no-console` exit 0.
Live DB stayed read-only; no deployment, push, or migration took place in this continuation.
