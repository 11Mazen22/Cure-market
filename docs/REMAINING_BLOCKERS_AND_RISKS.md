# REMAINING BLOCKERS AND RISKS

**As of:** 2026-10-19 (independent audit pass; session-2 addendum; session-3 continuation — credential
containment, migration preparation, staging plan; **session-5 addendum §6** — reconciliation, new
admin modules, reset-script staleness; **session-6 addendum** — reset r3 FK audit + stronger gates,
branch-scoped inventory phase 1 prepared, backup verification scripts, staging fixtures; **session-7
addendum** — credential census (fingerprint-only, no values), forged-token reclassification, repo
secrets gate wired into `lint`, operator checklist refined; **session-8 addendum** — repository
replacement executed (fresh private clean repository live; legacy archived; `R-01` closed; `R-10`
narrowed; **session-8 continuation (W2–W6)** — edge-drift matrix + `driver-location` restoration,
`track-order` 6/6 tests, `R-15`/`R-16` reviews, handoff classification, `commit_inventory` capture
prepared — deltas below; **session-9 addendum** — `track-order` 6→10 regression tests + `config.toml`
`verify_jwt` deploy-footgun fix, `cancel-order` deployed-vs-local disposition, SEC-012/014 + branch
staging test scaffolds, reset r4 target fingerprint, B-01 parity baseline + verifier script, journey
runbook — deltas below; **session-10 addendum** — session-9 work recovered and committed (`11207d7`)
after the session-9 environment reset discarded the original commit attempt; reset **r5** fail-closed
cron dependency guard + hardcoded-identity audit; `track-order` 10→14 tests; drift evidence re-hashed
16/16; security re-scan incl. git history + built assets; B-01 dump-time parity capture script; staging
smoke + journey automation; no gate upgrades)
**Overall status implication:** `NOT READY — BLOCKERS REMAIN` (see `PROJECT_MASTER_STATUS.md`)

Severities: **CRITICAL / HIGH / MEDIUM / LOW / INFO**.
Statuses: **CONFIRMED / FIXED / VERIFIED / BLOCKED / UNVERIFIED / OPEN / ACCEPTED**.

**Session-6 deltas (details in `SESSION_6_EXECUTION_REPORT.md`):** `B-01` — storage archive re-verified
as an exact multiset (22/22 hash+bytes; `scripts/backup/verify-backup-artifacts.ps1` PASS) and
`scripts/backup/new-verified-backup.ps1` prepared for the credential-holding operator; still **BLOCKED**
(no dump, no restore rehearsal). `B-02` — still **BLOCKED**; synthetic fixtures + branch verification
test prepared. `R-10`/`SEC-019` — counts-only re-scan; originals still token-bearing; revocation not
verifiable locally; **BLOCKED — operator action**. Reset script — revision r3 fixes the only two FK gaps
found live (`coupon_redemptions→orders`, `inventory_reservations→orders`); gates upgraded; deletion
manifest now emitted; still never executed/syntax-validated → **UNVERIFIED, gate-closed**. Branch scope —
Phase 1 prepared (additive columns + triggers + `branch_inventory_summary()`), admin orders branch filter
shipped with tests; live apply staged behind `B-02`. Journeys — still **0/17 executed** (staging absent).

**Session-7 deltas (details in `SECURITY_CONTAINMENT_STATUS.md`):** `R-10`/`SEC-019` — fingerprint-only
census of all four workspaces + read-only git queries: four distinct JWT-class strings confirmed
(current-project `anon` — public; `anon` of an unlocatable environment; `anon` of a project whose
domain no longer resolves — presumed deleted; one **forged `authenticated` test JWT** with a nil-UUID
subject and a self-declared invalid signature → replaces the session-3 “3 authenticated tokens”
reading); `.env.example` placeholders verified across all 11 revisions; strict scans of the read-only
copies: 11 / 6 / 11 files (13 / 7 / 13 findings); originals' history confirmed pushed (881 commits;
remote-tracking branches; anonymous fetch 404 — visibility UNVERIFIED); `SESSION_HANDOFF.md` remains
at-rest risk (3 copies; untracked/gitignored; values not inspected). New repo-side gate
`scripts/check-no-secrets.mjs` wired into `lint` (+ `scan:secrets`) — PASS here, `--strict` for legacy
verification. Revocation still **BLOCKED — operator action**.

**Session-8 deltas (details in `SESSION_8_EXECUTION_REPORT.md` §3; containment addendum
`SECURITY_CONTAINMENT_STATUS.md` §12):** the operator-approved repository replacement executed — the
fresh private repository `11Mazen22/White-ecommerce-project-clean` now holds the single initial commit
`9e02e813…` of the exact verified snapshot (1 460 files; tree `0fe139748779bba2a9f4ebdff7beb1b2d880e626`);
all four gates pass both pre-push (materialized from the index) and on a fresh clone (`check-no-secrets`
default + strict exit 0; `check-white-label` PASS; `check-no-console` exit 0); integrations verified
before and after the push (webhooks/deploy keys/deployments 0; Actions disabled pre-push → 0 workflow
runs). The legacy repository was renamed `White-ecommerce-project-legacy`, **archived** and
de-collaborated — no deletion; its PII-era history stays readable there until the operator deletes it.
Collaborator invite (write) re-sent to `mazenman890-ui` (acceptance pending). `R-01` closed; `R-10`
narrowed as in its row. No live-system mutation; no deploy.

**Session-9 deltas (details in `SESSION_9_EXECUTION_REPORT.md`):** `B-05` — `track-order` regression
suite expanded **6 → 10 tests** (driver-card first-name-only derivation, fresh ping returned, stale
ping suppressed with timestamp retained, guest and no-driver query discipline); local-vs-deployed v14
divergence characterized (ping window + unused `cancellation` projection; no client consumes it);
`supabase/config.toml` now pins `[functions.track-order] verify_jwt = false` — a real deploy footgun
(CLI default would be `true` and break guest QR tracking). `B-04` — deployed `cancel-order` v3
analyzed in full: service-role direct-write implementation (no RPC/idempotency, unchecked
`release_inventory` loop, driver can cancel **any** status, 404/403 existence oracle); the local
RPC-delegating revision is authoritative for any future authorized deploy. **No deploy performed.**
`B-03` — staging-only test scaffolds added for SEC-012 and SEC-014 (structural + behavioural
allowed/denied checks) plus a Part 3 hardening block in the branch test. `R-15` — reset script
revision **r4** adds a read-only TARGET FINGERPRINT NOTICE (db/addr/port/boot/counts); gates,
manifest and TRUNCATE logic unchanged. `R-16` — test hardened (trigger timing/pinning/recursion
guard/RPC ACLs/nullable-column invariant). `B-01` — committed counts-only parity baseline
(`scripts/backup/restore-parity-baseline.json`, captured read-only 2026-10-19) + operator
`verify-restore-parity.ps1`; the dump itself remains **BLOCKED** (no `pg_dump`/Docker/DB password on
this host). `R-10` — local `gh` token verified to lack `delete_repo`; `adi-registration.properties`
value confirmed single-occurrence/unreferenced; `SESSION_HANDOFF.md` 3 copies re-confirmed.
Journeys — runnable `STAGING_JOURNEY_RUNBOOK.md` added; **still 0/17 executed** (no staging). No
remote mutations, no migration, no reset, no deploy.

**Session-10 deltas (details in `SESSION_10_EXECUTION_REPORT.md`):** repository integrity — the
session-9 commit attempt had been discarded by the session-9 environment reset; all session-9 work was
recovered intact from the working tree and committed locally (**`11207d7`**; `main` = `4635061` →
`11207d7`, ahead of remote `d3eaeab`; the reported detached-HEAD commit `0b3d8b9` is proven
nonexistent). `R-15` — reset script revision **r5**: fail-closed **CRON DEPENDENCY GUARD** (refuses to
run while any business-mutating cron job is active; override documented) + hardcoded-identity audit —
jobs 6/7 (inactive) impersonate one fixed **admin** identity (preserved by Block D; never delete/demote
without re-pointing); protection rules in `RESET_DATA_MANIFEST.md` §1.2 + `POST_RESET_VALIDATION.md`
§0b; no TRUNCATE/gate changes. `B-05` — `track-order` suite **10 → 14** (OPTIONS preflight, 405,
malformed JSON, missing/malformed `order_id`). `B-04` — drift evidence re-hashed **16/16 OK** via new
`scripts/security/verify-drift-evidence.ps1` (tally unchanged: 8 identical / 4 differ / 4 remote-only).
`B-01` — new `scripts/backup/capture-parity-baseline.ps1` (dump-time counts-only baseline via psql;
fail-closed exit 2 verified without client tools). Security — full re-scan clean across working tree,
**git history**, and built assets (7 benign infos; zero service-role/private/provider keys in `dist`;
7 publishable-anon-key occurrences expected); advisors refreshed — identical to the § baseline
(11/5/5/96/1, incl. leaked-password `AR-03`). `B-02`/journeys — staging re-verified absent (single
`main` branch, `MIGRATIONS_FAILED`); automation added: `scripts/staging/staging-smoke.mjs` (read-only
SEC-012/014 acceptance) + `scripts/journeys/run-journeys.mjs` (API-level UJ executor; writes behind
`--mutations`; production-ref deny guard) — **none executed → 0/17**. Product audit — TODO scan
resolved (web/native hits are phone-placeholder false positives; only genuine stubs are two fail-closed
channel handlers in the auxiliary `apps/api` notifications module — documented, no fake success). No
remote mutations, no migration, no reset, no deploy.

**Session-11 deltas (details in `SESSION_11_EXECUTION_REPORT.md`):** Rule-1 re-verification — all tool
claims re-tested: `pg_dump`/`pg_restore`/`psql`/Docker/Podman/deno still absent; Supabase CLI token
still valid; **a second Supabase project was discovered** (`qvfywwpoktmbjsunqizr`, "supabase-red-garden",
Vercel-integration org, created 2026-10-08, no branches, purpose unknown) — recorded as an operator
decision item, **not** authorized staging (never written to). `B-01` — the CLI dump path was probed
end-to-end and **fails at the container-runtime layer**: `supabase db dump --project-ref` exits 1 in
~4 s with `DockerRunError: docker: command not found (podman also not found)` (the CLI executes
`pg_dump` in a container); the alternate operator path remains native client tools + DB password. New
`scripts/backup/restore-rehearsal.ps1` (guarded restore + parity + evidence JSON; production-host deny
verified) and a `-UseEnvironmentPassword` mode in `verify-restore-parity.ps1`; two latent bugs fixed
(`$PSScriptRoot` empty in `param()` defaults under `powershell -File`; `new-verified-backup.ps1`
em-dash parse break that PS 5.1 decodes as smart quotes). **NEW LIVE DEFECT `B-06`:** the returns
pipeline is broken on production — `get_return_eligibility` executes a pre-fix body
(`42703: column "delivered_at" does not exist`) even though migration `20261011010000` is recorded as
applied; `request_return` calls it internally, so return submission fails; repair migration
`20261019140000` prepared (**unapplied**). `B-02` — `scripts/staging/bootstrap-staging.ps1`
one-command staging bring-up (production deny + ambient-project deny + `-DryRun` plan; all verified);
`supabase functions deploy --use-api` verified Docker-free; journey harness upgraded (fixture-backed
UJ-09/11/15 positive paths, price/zone-aware UJ-01/06, `--selftest` 17/17 OK). `R-10` — legacy repo
**secret scanning is disabled** (pre-deletion scan impossible); clean repo admin/private re-confirmed;
collaborator invite still pending. Journeys — **still 0/17 executed** (no staging). No remote
mutations, no migration, no reset, no deploy.

---

## 1. Blockers (prevent a gate upgrade until resolved)

| ID | Sev | Blocker | Evidence | Status | Resolution owner |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `B-01` | **HIGH** | **No complete database backup + verified restore.** Storage archive (22/22 SHA-256) and migration/code snapshots exist, but no `pg_dump` of `gntpxffonjvnvadjclpl` and no restore rehearsal. Destructive merchant reset stays **gate-closed**. Re-confirmed 2026-10-18: `pg_dump`/`psql`/Docker absent, no DB credentials in this shell. | `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` §1–2; session-3 tool re-check; session-9 counts-only parity baseline `scripts/backup/restore-parity-baseline.json` (2026-10-19) + `scripts/backup/verify-restore-parity.ps1` prepared; session-10 `scripts/backup/capture-parity-baseline.ps1` (dump-time baseline capture; fail-closed exit 2 verified without client tools). **Session 11:** `supabase db dump --project-ref` probed live → fails at the container-runtime layer (`DockerRunError`; no Docker/Podman; exit 1 in 4.3 s) — native client tools + password remain the alternate path; new `scripts/backup/restore-rehearsal.ps1` (production-host deny, existing-DB refuse, README SHA-256 + TOC gates, evidence JSON — guards verified); `-UseEnvironmentPassword` parity flow; latent `$PSScriptRoot`-in-param-default and PS 5.1 em-dash parse bugs fixed in the backup scripts. **Session 12:** portable PostgreSQL 17.8 installed user-space (`_tools\pgfull`); full chain executed end-to-end on a scratch cluster — baseline capture → `pg_dump -Fc` (548 TOC entries) → `pg_restore` 0 errors → **19/19 parity PASS** (evidence JSON); deliberately broken 0-byte bundle rejected fail-closed (observed); latent PS 5.1 array-splat defect in `restore-rehearsal.ps1` found by execution + fixed; `-UseEnvironmentPassword` / `-BaselinePath` automation added (all scripts parse clean); operator chose the secret-file handoff (`_secret\prod-db-password.txt`, outside repo); prod dump + staging rehearsal next | **RESOLVED — BACKUP + RESTORE REHEARSAL PASS (2026-10-19, session 13)** | Routine re-verification; rotate credential file per runbook |
| `B-02` | **HIGH** | **No staging environment → no user journey has been executed end-to-end.** This repo has no E2E framework; running write-journeys against live pharmacy data is prohibited. Execution plan now written (`STAGING_ENVIRONMENT_PLAN.md`, recommended path: cloud staging seeded from the `B-01` dump — note the local migration history is **not replay-safe from zero**, see `R-13`). Docker/Deno still absent. | `CRITICAL_USER_JOURNEY_MATRIX.md` §2: 0 PASS, 17 NOT RUN, 2 BLOCKED; `STAGING_ENVIRONMENT_PLAN.md` §1–2; session-10 automation prepared (not run): `scripts/staging/staging-smoke.mjs` + `scripts/journeys/run-journeys.mjs` (production-ref deny guard; writes behind `--mutations`). **Session 11:** second Supabase project discovered (`qvfywwpoktmbjsunqizr` "supabase-red-garden", Vercel-integration org, no branches, purpose unknown) — **not** authorized staging; operator must designate/approve. New `scripts/staging/bootstrap-staging.ps1` (guarded one-command bring-up; production + ambient-project denies, `-DryRun` plan — all verified) and `supabase functions deploy --use-api` (Docker-free) verified; harness upgraded (fixture-backed UJ-09/11/15, `--selftest` 17/17 OK). **Session 12:** operator chose the **new free project** path (dashboard create + `_secret\staging-db-password.txt` + project ref; pending); staging is also the venue for the `B-01` prod-dump restore rehearsal (local scratch provably incompatible: pgvector `products.embedding`, pg_cron / supabase_vault config tables, pg_net) and the deferred `B-06` submission e2e | **BLOCKED** | Operator (create project + provide ref/password file) |
| `B-03` | **MEDIUM** | **Two live-DB security findings require an authorized migration** (cannot be fixed read-only from this workspace): `SEC-012` coupon-code enumeration by any authenticated user; `SEC-014` `anon` holds direct table grants (incl. TRUNCATE-class) on ~85 `public` tables (**555 grant rows, 78 TRUNCATE rows, 5 sequences** — session-3 count). **Both fixes are now prepared as unapplied forward migrations** (`supabase/migrations/20261018120000_sec012_coupon_read_scoping.sql`, `…120100_sec014_anon_least_privilege.sql`) with evidence, keep-list, rollback, and a test matrix (`SECURITY_REMEDIATION_PLAN.md`). Apply requires `B-01` backup + staging dry-run + written approval. | `FINAL_INDEPENDENT_AUDIT.md` §2; live `pg_policies` / `role_table_grants`; `SECURITY_REMEDIATION_PLAN.md` §3–6, §8 approval text; session-9 staging test scaffolds `supabase/tests/sec012_coupon_scoping_staging.sql` + `sec014_anon_least_privilege_staging.sql` (prepared, not run); session-10 read-only acceptance probe `scripts/staging/staging-smoke.mjs` (prepared, not run) | **RESOLVED — APPLIED + VERIFIED ON PRODUCTION (2026-10-19, session 13)** | Verification only (see §7 addendum) |
| `B-04` | **MEDIUM** | **Edge-function drift — matrix completed + repo-side consolidated (session 8).** All 12 deployed sources + helpers re-downloaded, SHA-256-verified (16/16 vs snapshot). Drift: **8 identical**; **4 differ** (create-order/track-order/cancel-order/sms — local ahead; sms comments-only); **4 remote-only** (`resolve-permissions` — calls an RPC absent from the live DB → dead endpoint; `capture-railway-openwebui-backup` — 410 tombstone; `customerCancellation.ts`; root `import_map.json`); local-only set documented. `driver-location` **restored to the production-proven `dd8e3b8` blob** (undoes the `9c8a73d6` regression); remote-only sources captured to the evidence dir (not added to repo — deploy decision pending); `commit_inventory` capture prepared (`20261019130000`, unapplied). Residual: `cancel-order` deployed blob exists nowhere in repo history (deployed from a working tree); reconciling the local-only functions remains a deploy decision (no deploy authorized). **Session 9:** deployed `cancel-order` v3 analyzed in full — service-role direct-write (no RPC/idempotency, unchecked `release_inventory` loop, driver can cancel any status, 404/403 existence oracle); the local RPC-delegating revision is authoritative for any future authorized deploy. `config.toml` now pins `[functions.track-order] verify_jwt = false` (deploy-footgun fix; CLI default would have broken guest tracking). **Session 10:** evidence package re-hashed **16/16 OK** via new `scripts/security/verify-drift-evidence.ps1`; drift tally unchanged. | `SESSION_8_EXECUTION_REPORT.md` §4.1; evidence dir `…\WhiteTemplate-Backups\github-replacement-20261019\edge-function-drift-20261019\` | **PARTIALLY REMEDIATED — cancel-order secure revision deployed but platform-blocked (2026-10-19, session 13, see §7)** | Supabase support (platform artifact boot) + operator (platform-side redeploy/CLI when healthy) |
| `B-05` | **MEDIUM** | **`track-order` deployed with `verify_jwt=false`; handler auth not re-verified** (`SEC-017`). **Session-3 static source review: PASS** — owner-JWT identity match OR 128-bit `qr_token` match; guest path returns status fields only. **Session-8: deployed v14 sources captured hash-anchored and re-reviewed** (same scoping; constant-time token compare; 90-second GPS staleness gate) — no auth divergence. **Session 9:** regression suite expanded to **10/10 PASS** (driver-card first-name-only derivation, fresh ping, stale-ping suppression, guest/no-driver query discipline); local-vs-deployed divergence fully characterized — deployed v14 permits pings for **any non-terminal status** (incl. `driver_accepted`) while local restricts to `out_for_delivery`, and deployed returns `cancellation.customer_note` + `access_scope: owner_live` (dropped locally; verified no web/native client consumes either, so contract-neutral). `supabase/config.toml` now pins `verify_jwt = false` for `track-order`. Residual: runtime rate-limit/abuse behavior untested (staging); the ping-window difference remains a product-review flag. **Session 10:** regression suite expanded to **14/14 PASS** (adds OPTIONS preflight, 405 method handling, malformed-JSON 400, and missing/malformed `order_id` 400 — all before any DB work); the drift evidence package was re-hashed **16/16 OK** (`scripts/security/verify-drift-evidence.ps1`, new). | `supabase/functions/track-order/index.ts` + `track-order.test.cjs`; evidence dir `…edge-function-drift-20261019\`; live column check | **SOURCE + TEST EVIDENCE COMPLETE — RUNTIME PENDING (B-02)** | Engineering (staging) |
| `B-06` | **HIGH** | **Returns pipeline broken live by function-body drift.** Live `get_return_eligibility(uuid)` executes a pre-fix body that reads a non-existent `orders.delivered_at` → `42703` on every call; `request_return` (live body corrected) calls it internally, so return submission fails too. Migration history records `20261011010000` as applied and its file body is correct — the live body is stale. ACLs are correct (anon denied) → **availability defect, not confidentiality**. | Live read-only probe: `select get_return_eligibility('000…0')` → `ERROR 42703: column "delivered_at" does not exist` (PL/pgSQL line 13); `pg_get_functiondef` live body vs `20261011010000` file body; session-11 repair migration `supabase/migrations/20261019140000_repair_return_eligibility_body_drift.sql`; **session 12 — repair APPLIED to production with operator authorization** via MCP `apply_migration` (remote history `20261019091555`); post-apply verification PASS (no `42703`; service-role `UNAUTHORIZED`; authenticated-owner probe structured JSON; cross-user `ORDER_NOT_FOUND`; ACL unchanged; body md5 `a4a9f40fc431ba8c3af033f9da332582`); byte-exact pre-repair rollback captured (`docs/evidence/session-12-b06/`, md5 `39c8d3b14facce9d0ec725c8f8a92d1e`) | **RESOLVED - APPLIED + VERIFIED (2026-10-19)** | Verification only: `request_return` submission e2e via `B-02` |

## 2. Risks (monitor / mitigate; not gate-blocking by themselves)

| ID | Sev | Risk | Why it matters | Mitigation |
| :--- | :--- | :--- | :--- | :--- |
| `R-01` | **HIGH** | **CLOSED (session 8, 2026-10-19)** — the isolated workspace is now a git repository (`main`, initial commit `9e02e813…`) pushed to the fresh private `White-ecommerce-project-clean` as the sanitized 1 460-file snapshot (tree `0fe139748779bba2a9f4ebdff7beb1b2d880e626`). Deliberately no common history with the original repository (original: 823 commits on `main`, pushed `origin` — unchanged). | Loss risk resolved; diff/rollback trail = the new repository + the sealed snapshot archive + the session-3 source archive. | Do **not** push from the read-only copies (`I:\White-template` origin redirects to the now-archived legacy repository; pushes are rejected by the archive); never reuse the `White-ecommerce-project` name (rename-redirect preservation). |
| `R-02` | LOW | **CLOSED (session 3, 2026-10-18)** — native locale JSON rebranded (ar/en + Arabic grammar fixes) and internal identifiers renamed (`curemarket-*`, `WELCOME10`). No legacy merchant copy remains in shipped surfaces. | Not applicable — remaining references are internal-only (audit docs, DB recovery archive, applied-migration comment, gitignored CLI state). | Documented in `WHITE_LABEL_MERCHANT_SETUP.md` §10/§12; no merchant-copy action remains. |
| `R-03` | LOW | `merchant.config.example.json` sample values (`Acme Care Store`, `#0F766E`) differ from runtime defaults (Cure Market, `#0E7E74`). | Cosmetic confusion for operators. | Documented in `WHITE_LABEL_MERCHANT_SETUP.md` §7 as illustrative-only. |
| `R-04` | LOW | `colors.accentLight` is not environment-configurable. | Merchants can't tune accent tints per-env. | Convert to env key if a merchant requests it. |
| `R-05` | MEDIUM | npm `allow-scripts` policy silently skipped 4 postinstall scripts (`@firebase/util`, `@tailwindcss/oxide`, `esbuild`, `protobufjs`). | CI freshness: builds may depend on optional-dep binaries instead of postinstall output. | Verified: esbuild win32 binary present; build/typecheck rerun in session log. Mirror the policy explicitly in CI documentation. |
| `R-06` | MEDIUM | Fresh `npm ci` takes ~39 min on this workstation (slow `I:` disk) and native Jest ~5 min (`--runInBand`). | CI/release engineering time; timeouts must be generous. | Consider caching + parallelism in CI; not a product defect. |
| `R-07` | MEDIUM | Automated tests cover stores/services/white-label but **not catalog fetch, checkout, payments, or RLS paths**. | Journeys graded NOT RUN rely on static evidence only. | Add integration tests against a staging DB once B-02 resolves. |
| `R-08` | INFO | Notifications worker (`notification-worker`) exists locally but is not deployed (part of B-04). | In-app notifications observed (924 rows) — push delivery path unverified. | Fold into B-04 reconciliation. |
| `R-09` | LOW | Prior reports contained inaccurate sub-claims (non-existent `format.test.ts`; wrong WL env table; "Argon Commerce" identity). | Trust in historical docs. | This audit's `FINAL_INDEPENDENT_AUDIT.md` §1/§3 records corrections; dated docs cross-referenced. |
| `R-10` | **MEDIUM** | API debug scripts (`apps/api/test_*.js`) previously carried a bearer JWT + user PII; redacted in this workspace (`SEC-019`). **Session-7 census (fingerprint-only):** read-only copies still carry 11 / 11 / 6 token-bearing script files (original / master-audit / app-redesign) with four distinct JWT-class strings — current-project `anon` (public, RLS-protected); `anon` of an unlocatable environment; `anon` of a project whose domain no longer resolves (presumed deleted); and **one forged `authenticated` test JWT** (nil-UUID subject; invalid-signature comment in source — replaces the “3 authenticated tokens” reading). No `service_role`/`sb_secret_*` values anywhere. The original repo is pushed (881 commits; `origin/main` + feature branches); anonymous fetch 404 → **private or removed (UNVERIFIED)**. | If any clone/fork exists, legacy strings + PII-era content are recoverable from history; all four strings are public-by-design or non-usable, so live-access impact is low; repository visibility remains the controlling factor. | Operator checklist: `SECURITY_CONTAINMENT_STATUS.md` §9 (repo visibility/history decision → deleted-project confirmation → environment contingency → file-by-file removal via `docs/security-evidence/sec7-remediation-map.txt` → `SESSION_HANDOFF.md` vault/rotate → re-scan). Repo gate `scripts/check-no-secrets.mjs` (+`--strict`) is the verification tool. **Session-8 execution:** legacy repository renamed + archived + de-collaborated; fresh private clean repository live + verified (`SESSION_8_EXECUTION_REPORT.md` §3). Remaining operator steps: legacy **deletion** (sole live copy of the PII-era history), §9-D read-only-copy string removal, §9-E `SESSION_HANDOFF.md` vault/rotate. **Session 9:** local `gh` token verified to lack `delete_repo` — deletion requires `gh auth refresh -h github.com -s delete_repo` + `gh repo delete 11Mazen22/White-ecommerce-project-legacy` (or the web UI); `adi-registration.properties` value confirmed single-occurrence/unreferenced; handoff 3 copies re-confirmed. **PARTIALLY CONTAINED — OPERATOR ACTION REMAINS.** |
| `R-11` | MEDIUM | `apps/shopper-native/google-services.json` is now a **neutral placeholder** (old Firebase project values and API key removed in session 3). Native push/Firebase features require the merchant to generate their own config. | Android builds/push notifications fail until the merchant supplies a real Firebase config — expected for a template, but must be documented. | Procedure in `WHITE_LABEL_MERCHANT_SETUP.md` §5; placeholder marked with `REPLACE_WITH_…` tokens. |
| `R-12` | LOW | Old-brand business artifacts (SOP docx, 2 presentations, 5 WhatsApp images, Gemini png) + a legacy PII archive remain inside `docs\` / `supabase\recovery_baseline\`. | Brand hygiene + PII at rest. | Quarantine proposal prepared (move, not delete): `WORKSPACE_AND_PRESERVATION_PLAN.md` §4 — awaiting user approval. |
| `R-13` | MEDIUM | **Local migration history is not replay-safe from zero** — applied migration `20261017201000` issues bare `ALTER POLICY` for policies that exist only in the live DB (remote-only drift). A fresh `db reset`/`db push` from scratch will fail mid-history. | Staging/restore procedures must seed from a dump (done in `STAGING_ENVIRONMENT_PLAN.md` §2); long-term reproducibility requires a baseline-repair workstream (use `supabase/recovery_baseline/02/03_*.sql` as pre-seed or guard the ALTERs). | Track in `DATABASE_MIGRATION_RECONCILIATION.md`; decision needed before any "replay from scratch" effort. |
| `R-14` | LOW | Legacy infra remnants: `ollama/railway.toml` + `Dockerfile.ollama` (retired Railway Ollama service), `tmp-npm-cache\` (291.4 MB), 88 `apps/api` diagnostic scripts. | Cleanup/carry-along weight at handoff. | Keep as history; exclude from public exports; delete `tmp-npm-cache` on approval (`WORKSPACE_AND_PRESERVATION_PLAN.md` §5). |
| `R-15` | MEDIUM | The reconciled reset script (`supabase/seed/merchant_clean_reset_v2_prepared.sql`) is **prepared but never executed or syntax-validated**; the original script is stale (24 legacy objects absent live). | A reset attempt without rehearsal could fail mid-procedure — mitigated by design: hard session-variable gate + TRUNCATE **without** CASCADE (fails loudly and atomically). **Session-8 non-destructive review:** gates/FK-hygiene/single-tx/no-`CASCADE` design re-read; live spot-checks pass (66/66 truncate targets resolve, 0 truncate triggers, business cron 6–11 inactive) — **not executed** (blocked by `B-01`/`B-02` by design); session-9 r4 adds a read-only TARGET FINGERPRINT notice (db/addr/port/boot/counts) for the run log — no gate, manifest, or TRUNCATE changes. **Session-10 r5:** fail-closed **CRON DEPENDENCY GUARD** (roles/active-check before any mutation; refuses while a business job is active; documented override) + hardcoded-identity audit — jobs 6/7 impersonate one fixed admin identity (preserved by Block D; re-point before deleting/demoting); docs `RESET_DATA_MANIFEST.md` §1.2 + `POST_RESET_VALIDATION.md` §0b; still **no gate/TRUNCATE changes**. | Dry-run on staging once `B-02` resolves; record results in `RESET_DATA_MANIFEST.md` §8. |
| `R-16` | MEDIUM | **No branch-scoped inventory** — stock/reservations are pharmacy-global while orders are branch-snapshotted. | Per-branch availability and fulfillment accuracy degrade as branch count grows. | Staged additive design in `BRANCH_AND_INVENTORY_ARCHITECTURE.md` §4 (Option A); **session 6/8:** migration + staging test authored and re-reviewed (`20261019120000`, additive triggers only; SECURITY DEFINER hardened; staff-gated read-only RPC) — **prepared, unapplied**; `commit_inventory` current definition captured to `20261019130000` (unapplied, no-op on live); apply gated on staging + approval; session-9: branch staging test extended with static hardening checks (trigger timing/pinning, recursion guard, RPC ACLs, nullable-column invariant). Session-10: no code changes; staging re-verified absent — execution pending. **Session 13:** Phase 1 APPLIED to production under direct-production authorization (`20261019195201`; canonical row reconciled as `20261019120000`); post-apply verification passed (2 columns/FKs/indexes/triggers/3 functions; `branch_inventory_summary()` denies anon/customer and returns 6 branch rows for admin; trigger branch stamping verified via rolled-back inserts) with rollback SQL in `docs/evidence/session-13/ROLLBACK_branch_scoped_inventory_phase1.sql`. |

## 3. Accepted risks (explicit decisions, not silent gaps)

| ID | Risk | Rationale | Since |
| :--- | :--- | :--- | :--- |
| `AR-01` | 5 catalog/search RPCs remain anon-executable `SECURITY DEFINER` (`get_catalog_light`, `get_popular_searches`, `search_products`, `search_products_fuzzy`, `validate_inventory`) | Public storefront must work anonymously; bodies verified read-only, no dynamic SQL, pinned search_path. **Session 14:** `get_catalog_light` was broken (42703) and has been repaired; it remains read-only with pinned `search_path` and the same anon ACL | SEC-001 remediation; session-14 repair |
| `AR-02` | `pg_trgm` extension remains installed in `public` schema (`SEC-009`) | Legacy placement; relocating across live GIN indexes is disruptive; all SECURITY DEFINER functions pin `search_path` | Accepted in prior report |
| `AR-03` | Leaked-password protection (HaveIBeenPwned) disabled | Auth setting change requires explicit product approval | Phase B §4.4 |
| `AR-04` | **CORRECTED (session 3, 2026-10-18)** — earlier text claimed `special_order_requests` allows anonymous INSERT (`WITH CHECK (true)`). Live policy evidence shows the INSERT policy is **`{authenticated}`-only** (`WITH CHECK (auth.uid() IS NOT NULL AND (user_id IS NULL OR user_id = auth.uid()))`). There is **no anonymous insert path**; the guest order-form path runs through authenticated sessions. No abuse-control action required for an anon surface that does not exist. | Original claim was inaccurate; corrected against live `pg_policies` + client scan (`specialOrdersApi.ts`). | SEC-3 review |
| `AR-05` | `generate-embeddings` (and `track-order`) run with `verify_jwt=false` | Cron/server-to-server caller; `generate-embeddings` fails closed via `CRON_SECRET` bearer check (claimed, not re-run); `track-order` **source reviewed (PASS)** — folded into `B-05` for the deployed-revision check | Phase B §3; session-3 review |
| `AR-06` | `append_search_session_query` callable by `authenticated` with arbitrary `p_user_id` (`SEC-013`, LOW) | No static caller found; revoking on static evidence alone rejected pending runtime data | Phase B §4.6 |

## 4. Closed / verified items (for the record)

- `SEC-001`…`SEC-011`, `SEC-008`, `SEC-009` — re-verified live in this audit (see
  `FINAL_INDEPENDENT_AUDIT.md` §1).
- `DB-001` (remote-only migrations reconciled), `DB-002` (auth.users FKs → 0 blocking) — re-verified.
- `WL-002`…`WL-006` — fixed in this workspace (uncommitted); `WL-007`/`WL-014` closed in session 3 (§2 R-02 CLOSED).
- `SEC-011` spec defect (broken `branches.service.spec.ts`) — spec rewritten against real service API;
  verification recorded in `IMPLEMENTATION_EXECUTION_REPORT.md` §Session 2 (API Jest run).

## 5. Recommended next actions (ordered)

1. **Operator:** satisfy `B-01` (dump + restore rehearsal) → closes the reset gate (also unblocks staging seed).
2. **Operator:** provision staging per `STAGING_ENVIRONMENT_PLAN.md` (cloud project preferred; seed from
   the `B-01` dump — do **not** replay migrations from zero, `R-13`), then execute the §4 test suite and
   `UJ-01…UJ-17` (`B-02`).
3. **Product owner:** approve the exact statement in `SECURITY_REMEDIATION_PLAN.md` §8 to apply the two
   prepared migrations (`B-03`) after staging verification.
4. **Operator (security):** continue `SECURITY_CONTAINMENT_STATUS.md` §9 — *(session 8 executed the
   repository side: fresh private clean repository live, legacy archived + de-collaborated; remaining:
   legacy deletion, §9-C environment contingency, §9-D string removal via
   `docs/security-evidence/sec7-remediation-map.txt`, §9-E `SESSION_HANDOFF.md` vaulting)* (`R-10`).
5. **Engineering:** reconcile edge-function drift (`B-04`) and close the deployed-revision check for
   `track-order` (`B-05`).
6. **User:** approve quarantine moves (`R-12`) and `tmp-npm-cache` cleanup (`R-14`); then re-run the
   straggler scan + `check-white-label.mjs` to confirm.
7. **Engineering:** archive the workspace (`WORKSPACE_AND_PRESERVATION_PLAN.md` §3) after all edits are
   final; keep the region as the recovery mechanism (`R-01`).
8. **Engineering (post-staging):** dry-run the reconciled reset v2 (`R-15`); author the branch-scoped
   inventory phase-1 additive migration (`R-16`); add the branch filter to `OrdersManager`.

## 6. Session-5 addendum (2026-10-19)

- Requirements reconciliation completed: `MASTER_REQUIREMENTS_RECONCILIATION.md` — every master-prompt
  area graded with evidence; no gate upgrade follows from it.
- New console modules (uncommitted, build-gated): returns, audit log, branches (read-only) + web
  customer prescriptions; 27 new tests (15 domain + 12 web logic) all green.
- Reset program: original seed script found **stale** (legacy schema) → `RESET_DATA_MANIFEST.md` +
  gated, never-executed v2 script + `POST_RESET_VALIDATION.md`; execution remains **BLOCKED** behind
  `B-01`/`B-02`.
- Live read-only evidence refresh (counts, enums, RPC signatures, advisors) — no DDL/DML, no deploys.
- No change to `B-01`–`B-05`, `R-01`, or any gate decision.

## 7. Session-13 addendum — direct production completion (2026-10-19)

Session 13 ran under the operator's **direct production development** authorization (staging
provisioning removed as a prerequisite; Git push and Vercel/Git deploys stayed off).

- `B-01` **RESOLVED.** Production dump captured (`gntpxffonjvnvadjclpl.dump`, SHA-256
  `fb769b29…5c2ce1`) with a dump-time parity baseline, then restored cleanly into a local
  scratch cluster (`pg_restore` exit 0, 0 errors, 11 platform-impossible platform-extension
  TOC entries excluded with a documented `-ExcludeExtension` filter) → **19/19 parity PASS**
  (restored size 81,204,915 bytes). Backup scripts hardened (`restore-rehearsal.ps1`
  extension filter; size-parse fixes in `capture-parity-baseline.ps1` /
  `verify-restore-parity.ps1`). Bundle: `…\WhiteTemplate-Backups\20261019-223318-live\`.
- `B-03` **RESOLVED.** `SEC-012` (`20261019194843`) and `SEC-014` (`20261019194854` + two
  anon-read follow-ups) applied to production with transactional dry-runs, verified
  (anonymous enumeration paths closed; anon reduced to 12 SELECT-only objects/0 sequences;
  write paths fail closed `42501`), with executable rollback SQL in
  `docs/evidence/session-13/`.
- `R-16` **Phase 1 applied** (branch attribution/reporting; migration `20261019195201`) and
  verified; rollback SQL captured.
- `B-04` **updated.** The authoritative RPC-delegating `cancel-order` revision was made
  import-free and deployed (v8, `verify_jwt=true`, CLI-layout entrypoint) because this
  project's edge runtime hangs while loading `esm.sh` module graphs for raw (non-bundled)
  deployments. A **new platform-level blocker (`B-07`)** was found while verifying: every
  newly built artifact for `cancel-order` (v5–v8) boots an isolate but never executes the
  handler, is killed at wall clock (`WallClockTime`) with ~5 ms CPU, and produces no handler
  logs; the loadable v4 artifact is superseded and no MCP deploy path restores service.
  `process-return` (last updated 2026-10-17) shows the identical signature **independent of
  this session**, while all eight older deployments answer in ≤1.3 s — the failure is
  platform-side and needs a Supabase-side redeploy/investigation.
- Migration bookkeeping reconciled: canonical rows (`20261018120000`, `20261018120100`,
  `20261019120000`, `20261019120500`, `20261019130000`, `20261019140000`) inserted by
  `20261019210000_reconcile_session13_applied_versions.sql` (applied, remote row
  `20261019204031`); applied files' headers now read APPLIED. See
  `DATABASE_MIGRATION_RECONCILIATION.md` §9.
- Journeys: read-only production probes executed for the safe subset (see
  `CRITICAL_USER_JOURNEY_MATRIX.md` and `SESSION_13_EXECUTION_REPORT.md`); the formal
  17-journey harness remains staging-only (`B-02`).

### `B-07` (NEW) - Edge Function deployment pipeline cannot serve newly built artifacts (platform) — **RESOLVED session 15 (runtime handler contract, not platform outage)**

- **Severity:** HIGH (availability of any future function change; `cancel-order` and
  `process-return` currently non-serving in production).
- **Observed:** any new deployment (four different contents/configs for `cancel-order`,
  including a zero-import handler) boots an isolate in <50 ms, then never runs the handler;
  the request is killed at `WallClockTime` (~150 s) with ~5–36 ms CPU and no console logs;
  the gateway's own 401s (missing/invalid JWT) answer in <70 ms, and all eight older
  deployments (last updated ≤ 2026-10-06) answer in ≤1.3 s. `process-return` hangs the same
  way with its 2026-10-17 deployment — a pre-existing symptom.
- **Impact:** the secure `cancel-order` revision is deployed but unreachable; rolling back
  to the old artifact does not restore service because rollback is also a new build.
  Callers that need cancellation should use the `execute_order_cancellation` RPC directly
  (verified working, including idempotent replay and cross-user denial).
- **Action (operator):** open a Supabase support ticket / redeploy `cancel-order` and
  `process-return` from the dashboard or CLI once the platform artifact pipeline is
  healthy; do **not** redeploy the old service-role `cancel-order` revision.
  Session-14 ticket text, artifact ids and closure steps: `SESSION_14_BLOCKERS_AND_REQUIRED_ACTIONS.md` §2.

## 8. Session-14 addendum — runtime recovery and end-to-end completion (2026-10-20)

- **`B-07` upgraded to a proven platform defect.** A brand-new function record with a new slug,
  zero dependencies and no imports (`session14-canary`, id `e21115ec-0685-4103-b0cc-210b728b4bbd`,
  v1, `verify_jwt=false`) was deployed and booted in `eu-central-2` (`boot_time 18 ms`) but never
  executed its handler; the request hung until the ~150 s wall-clock kill. This excludes function
  content, dependencies, imports, JWT config, secrets, region and record state. Boundary window:
  last known-good artifact 2026-10-06 19:19; first known-bad 2026-10-17 17:35; canary 2026-10-20.
  Pre-October artifacts in the same project answer in ≤1.3 s. The canary is retained as a health
  probe until the platform is fixed. `cancel-order` v8 and `process-return` v9 remain non-serving.
  **Status: BLOCKED (platform) — needs Supabase support + operator deploy path.**
- **New drift finding (B-04 residual) — deployed `track-order` is older than the repo source.**
  Live no-token and invalid-token requests against a real order id return `404 Order not found`;
  the repo revision returns `401 Authentication or valid QR token required`. Response bodies
  contain no order data, no `qr_token` and no existence oracle difference (verified live).
  Redeploy of the hardened revision is blocked by `B-07`; recorded as contract drift, not a
  confidentiality failure. `B-05` source/test evidence remains valid for the deployed revision’s
  scoping rules.
- **Resolved — broken anonymous catalog contract.** `get_catalog_light()` failed for anonymous
  callers with `42703 column p.code does not exist` (schema hints leaked in the error). Repaired
  by `supabase/migrations/20261019220000_fix_get_catalog_light_storefront_contract.sql`
  (remote `20261019214920`); anonymous HTTP now returns 200 with 8,283 products. Rollback:
  `docs/evidence/session-14/ROLLBACK_get_catalog_light.sql`. This was the only failed anon
  storefront RPC found.
- **Fixed — journey harness fixture defect (UJ-11).** The harness sent `+201000000000` while the
  live `special_order_requests_phone_check` enforces Egyptian local format (`01[0125]xxxxxxxx`);
  corrected to `01000000000`. Live customer insert then returned 201 and the synthetic row was
  deleted.
- **Re-verified live:** `B-06` returns body (md5 `a4a9f40fc431ba8c3af033f9da332582`) and behaviour
  (eligibility, submit, idempotent replay, non-owner `ORDER_NOT_FOUND`) in a rolled-back
  transaction; `B-03` SEC-012/014 (staff-only coupon policies; anon 12 SELECT-only objects);
  `R-16` branch inventory (4 branch columns/functions, 3 triggers, 6 FKs;
  `branch_inventory_summary` denies anon/customer, returns 6 branch rows for staff);
  cancellation/refund/inventory release (refund `PENDING 420`, committed stock released, replay,
  `42501` non-owner, `22023` double cancel); checkout DB chain (reserve/replay/commit, stock
  mirror, movements, notifications/outbox, over-reservation guard); driver acceptance (assignment
  accepted, order `driver_accepted`, dispatch `assigned`, non-driver denied); manager broadcast
  (31 notifications, no outbox, rolled back).
- **Journey ledger:** 10 PASS at the verified layer, 5 PARTIAL (DB/RPC or contract layer; HTTP
  happy path needs staging), 2 NOT TESTED (UI-only), 1 BLOCKED by design (`UJ-18`), 1 RESOLVED
  (`UJ-19`). **Not 17/17.** Evidence: `SESSION_14_EXECUTION_REPORT.md` §5–§6.
- **New operational guard:** a real production checkout or broadcast has external notification
  side effects (staff outbox fan-out / all-user notifications). Do not execute those happy paths
  against production; verify negative paths only, and run happy paths on staging.
- **Cleanup:** four synthetic auth users and all derived rows/objects deleted; every residue
  counter is 0 (profiles, identities, sessions, notifications, orders, reservations, returns,
  prescriptions, review history, storage objects).
- **Battery:** typecheck/lint gates PASS; web 16/16; domain 15/15; AI gateway 117/117;
  `track-order` 14/14; harness selftest 17/17 (registration only); drift evidence 16/16; backup
  storage artifacts 22/22; production build PASS.
- **Git:** local commit only; remote `main` remains `d3eaeab`. Release status unchanged:
  `NOT READY — BLOCKERS REMAIN`.

## 9. Session-15 addendum - runtime recovery and tracking contract (2026-10-20)

### `B-07` - **RESOLVED** (root cause corrected)

- **Corrected root cause:** the current Edge Runtime only dispatches requests to an explicitly
  registered handler (`Deno.serve` / std `serve`). A bare `export default` handler boots the
  isolate but is never invoked; requests die at the ~150 s wall clock (504). This is an
  application-compatibility regression for newly built artifacts, **not** a platform outage
  and not an MCP-specific upload defect. Pre-October artifacts that use default exports still
  serve on their legacy runtime isolates.
- **Proof (paired canaries, same infrastructure):** default-export canaries (`session14-canary`,
  `session15-default-canary`) booted in 17-32 ms but timed out; `Deno.serve` canary and
  default+`Deno.serve` canary returned **HTTP 200 in ~0.7 s** with handler logs.
- **Fix:** `cancel-order` v10 and `process-return` v11 now call `Deno.serve(handler)`;
  `track-order` v16 was already compliant. `cancel-order` authenticated probe -> 400
  `order_not_found`; `process-return` -> 403 `Forbidden` / 400 `Invalid action`; handler logs
  confirm execution. All previously serving functions remain healthy (0.26-0.40 s).
- **Prevention:** new `scripts/check-edge-handlers.mjs` runs in `npm run lint`; it fails any
  function entrypoint that relies on a default export without registering a server. All 14
  entrypoints pass.
- **Cleanup:** four diagnostic canaries deleted (verified 404).
- **Support ticket:** no ticket reference exists; none submitted by this agent. A ticket is not
  required to unblock the application; the optional upstream note is in
  `SESSION_15_BLOCKERS_AND_REQUIRED_ACTIONS.md` section 7.

### `track-order` deployed-revision drift - **RESOLVED**

- Deployed v16 is the hardened repo revision and preserves `verify_jwt=false` for guest QR.
- Live contract: no auth **401**, short token **401**, well-formed invalid token **404**,
  malformed JSON **400**, OPTIONS **200**, guest QR **200** (`destination:{}`, no driver/
  location/token, `access_scope:guest_status`), owner **200** with full tracking.
- `track-order` regression suite **14/14 PASS**; no order data/existence oracle disclosed.

### Other changes

- `process-return` now maps authorization failures to **403** and invalid actions to **400**
  instead of returning 500.
- **No database/schema/RLS changes** this session; the session-14 catalog repair stands.
- Journeys: **11 PASS / 4 PARTIAL / 2 NOT TESTED** within UJ-01..17 (UJ-08 is now PASS; UJ-09
  remains PARTIAL until the full staff refund lifecycle runs on staging). UJ-18 remains
  BLOCKED by design; UJ-19 RESOLVED.
- Battery (this session): lint/typecheck/edge-guard/secrets/white-label PASS; web 16/16;
  domain 15/15; AI gateway 117/117; `track-order` 14/14; harness selftest 17/17; build PASS.
- `B-02` remains the gating item: no staging project exists (only production and the unrelated
  `supabase-red-garden`); branch list shows only `main` with `MIGRATIONS_FAILED`. The exact
  one-step operator action is in `SESSION_15_BLOCKERS_AND_REQUIRED_ACTIONS.md` section 3.
- Git: local commit only; remote `main` remains `d3eaeab`. Release status unchanged:
  `NOT READY - BLOCKERS REMAIN`.

## 10. Session-16 addendum - AI gateway, auth configuration, cleanup (2026-10-20)

### Resolved this session

- **AI assistant ("connection issue")** - the `ai-gateway` Edge Function was not deployed (404).
  It is now deployed, the `FANAR_API_KEY` function secret is configured, health reports
  `configured:true` with 14 routable models, and two live storefront turns returned HTTP 200
  with real Fanar responses and successful `search_catalog` tool calls. Evidence:
  `docs/evidence/session-16/AI_GATEWAY_LIVE_SMOKE.json`. The key itself was never printed,
  committed, or passed as a CLI argument.
- **Auth redirect configuration** - `supabase/config.toml` now declares the production site URL
  and an explicit redirect allow-list (production, localhost/127.0.0.1 3000/5173/8081,
  `shopper://**`, `exp://**`); `supabase config push` applied 2 properties and preserved SMTP.
  Invalid-token callbacks to localhost and production both returned `303` with the expected
  `otp_expired` fragment, proving the allow-list is honored.
- **Client auth behavior** - duplicate signups no longer report false success; timeouts,
  unconfirmed email, resend-confirmation, forgot-password delivery failure, and callback
  hash errors are handled honestly. The operator confirmed sign-in/sign-up work; no automated
  browser E2E was run (browser disconnected).
- **Synthetic residue** - all session-16 test users, prescriptions, storage objects, order,
  reservation, product, coupon, stock/inventory rows, and review history were deleted. A
  zero-residue query returned 0 for every identifier. Evidence:
  `docs/evidence/session-16/CLEANUP_VERIFICATION.json`. No pre-existing business data was
  touched.

### New blocker

**`B-08` - PostgREST schema-cache cold start can hide role-scoped functions (availability).**

- Observed at the start of the session-16 production phase: ~230 role-scoped functions were
  absent from PostgREST's cache, including `reserve_inventory`; checkout failed until a
  management-API `notify pgrst, 'reload schema'` healed the cache in about 5 s.
- Storage logs concurrently showed `Warp server error: Thread killed by timeout manager`.
- No data loss, auth bypass, or RLS finding; this is an availability/operational risk.
- Workaround: keep the manual reload runbook; monitor function availability after deploys and
  cold starts; raise with Supabase support if it recurs. `B-02` still prevents a formal
  staging-only mitigation test.

### Still open

- `B-02` no staging environment; `UJ-18` destructive reset gate-closed.
- `R-10` / `SEC-019` operator repository/history/credential housekeeping.
- `AR-03` leaked-password protection approved but not enabled (no management-API token path).
- `apps/api` builds but has no reachable Postgres credentials in this workspace; notification
  worker remains disabled.
- Browser E2E for the web UI (AI bubble, checkout, admin) was not run because the desktop
  browser is disconnected. Auth was operator-confirmed; AI was verified at the HTTP layer.
- No push or Vercel/Git-connected deploy was performed. Client-side fixes remain local; the
  deployed site receives the gateway fix immediately but not the client changes.

Journey aggregate unchanged: **11 PASS / 4 PARTIAL / 2 NOT TESTED** within UJ-01..17;
UJ-18 BLOCKED, UJ-19 RESOLVED. Release status unchanged:
`NOT READY - BLOCKERS REMAIN`.

## 11. Session-17 addendum - mobile assistant, branding closure, `B-08` closed, cron backlog (2026-10-20)

### Resolved this session

- **`B-08` - CLOSED.** The PostgREST schema-cache availability risk did not reproduce and its
  original evidence was misread. The cache loads `101 Relations, 132 Relationships, 140 Functions`;
  the OpenAPI document exposes 241 paths / 139 RPC paths and includes `reserve_inventory`,
  `commit_inventory`, `review_prescription` and `create_checkout_order`. The `PGRST202` responses
  came from probes that sent **non-existent parameter names** (`p_branch_id`, `p_session_id`,
  `p_kind`, `p_ttl_secs`) and an invalid reservation kind - PostgREST correctly reported "no
  function matches that signature". With the real signature the same RPC returns `400`/`403`, and a
  fresh synthetic checkout through the deployed `create-order` Edge Function returned **200** with
  server-computed pricing (subtotal 1 + delivery 18.75 = 19.75), **0 conflicts** and no `PGRST202`.
  No cache-heal cron is required; keep a post-deploy RPC surface smoke check in the battery.
  Evidence: `docs/evidence/session-17/B08_RPC_CACHE_VERIFICATION.json`, `CHECKOUT_FRESH.json`,
  `CLEANUP_VERIFICATION.json` (12/12 tables at 0 rows).
- **Mobile AI assistant - FIXED.** `layout.tsx` renders two shells and the mobile one never mounted
  `AiAssistantFloat`; the launcher was absent from the whole mobile DOM. It now renders in
  `ShopperMobileLayout` with an offset that clears the fixed bottom navigation, and a live 200 AI
  turn was captured at `390x844` (`docs/evidence/session-17/AI_BROWSER_CHAT_MOBILE.json`).
- **Mobile hero / brand assets - FIXED.** The shipped artwork carried a different wordmark baked
  into the raster image, which produced the duplicated, mismatched wordmark on mobile. The logo
  region was cropped out of every affected illustration (backup kept outside the repository) and
  the four unused full-wordmark assets were deleted; the storefront now uses the clean mark plus
  live brand text.
- **Customer-visible branch brand - FIXED.** The shopper checkout renders `Branch.nameAr/nameEn`
  to the customer, and those six rows still carried the legacy operator brand. Migration
  `supabase/migrations/20261020180000_rebrand_branches_to_cure_market.sql` re-brands the display
  names only (no id, address, coordinates, zone mapping, order or staff change) and is applied and
  verified in production.
- **Email branding - FIXED.** Account-verification and password-reset templates
  (`supabase/functions/email-webhook/index.ts`) now use `كيور ماركت` in every subject, header,
  body and footer.
- **Cron backlog - AUDITED, SAFE JOBS RE-ENABLED.** Jobs 6, 9, 10 and 11 were re-enabled and
  verified (`expire-stale-reservations` ran successfully; `cleanup_stale_driver_locations`
  removed 8 rows past the 7-day retention window; `refresh_prescription_storage_integrity`
  reported its audit; `generate-embeddings-tick` ran 9 times - embeddings are computed locally in
  the Edge Runtime, so there is no provider cost). Job 7 `auto-dispatch-tick` is deliberately left
  **disabled**: it assigns real orders to real drivers and can notify real drivers, which crosses
  the "no real customer / third-party contact" boundary of this test phase. All five jobs stopped
  at the same moment (2026-10-17 ~12:03 UTC) and no migration disables them - the pause is
  operator-driven, consistent with the reset-rehearsal guidance.
  Evidence: `docs/evidence/session-17/CRON_JOB_AUDIT.json`.
- **Edge-function inventory - CORRECTED.** The revisions in earlier reports were stale; the live
  list is in `docs/evidence/session-17/EDGE_FUNCTION_INVENTORY.json` (13 functions, all ACTIVE).
- **Browser E2E - EXECUTED.** Desktop `1440x900` and mobile `390x844`: home, products, register and
  a full AI round trip; 0 legacy brand strings in the DOM, 0 console errors, 0 failed requests.

### New findings (need an owner decision, nothing was deleted)

- **3 prescription images are lost**: 3 of 7 prescriptions (all `submission_source='scan'`,
  dated 2026-09-04) reference storage objects that no longer exist; they are not recoverable by
  re-pointing. **3 orphan objects** remain in the private `prescriptions` bucket (1 follows the
  current `<user_id>/<prescription_id>` convention). No prescription row and no storage object was
  deleted or modified. Private access control was re-verified (bucket private, customer policies
  owner-scoped, staff read-all present).
- **`apps/api` has no database credential.** The Supavisor pooler is reachable, so the missing
  piece is a role/password, not connectivity. The API's Prisma queries hit RLS-protected tables, so
  a usable role needs BYPASSRLS-equivalent rights over tables that also hold private prescription
  data - that is a security expansion requiring owner approval, not a configuration fix. No role was
  created; `apps/api` is optional and no shipped surface depends on it.
  Evidence: `docs/evidence/session-17/API_DB_CONNECTIVITY.json`.

### Still open

- `B-02` no staging environment - re-verified: no container runtime locally, the customer
  organization holds only production, the other two Supabase projects belong to a Vercel-managed
  organization and to the unrelated Noata platform, and a preview branch can incur hourly compute
  charges that cannot be pre-confirmed with the available tooling. No cost was incurred.
  **Owner decision recorded 2026-10-20:** production with synthetic fixtures is accepted in
  writing as the pre-release environment (`B-02` becomes an accepted deviation for the demo/pilot
  gates; `UJ-18` still needs a real staging dry-run).
  Evidence: `docs/evidence/session-17/STAGING_ASSESSMENT.json`.
- **`B-04` narrowed to one function - `create-order` (NEW, high priority).** The deployed bundles
  were pulled and compared with the repository: `track-order` v17, `cancel-order` v11 and
  `process-return` v12 are **byte-identical** to the repository copies. `create-order` v23 is a
  *"prescriptions are retired"* build that ignores `prescriptionIds`, never checks
  `products.requires_prescription` and always passes `p_prescription_ids: []` to
  `commit_checkout_order`; the repository copy enforces the checkout prescription gate
  (`422 prescription_required` / `422 prescription_not_approved`, approved ids linked to
  `order_prescriptions`). The database function does **not** test `requires_prescription`, so
  nothing else compensates. **Consequence:** with the deployed build a prescription-only product
  can be ordered without an approved prescription. Nothing was changed; an owner decision plus a
  regression run (fresh checkout + a `422` negative test) is required.
  Evidence: `docs/evidence/session-17/EDGE_FUNCTION_DRIFT.json`.
- `UJ-18` destructive reset gate-closed; `R-10`/`SEC-019` operator housekeeping; `AR-03`
  leaked-password protection not enabled (no management-API token path).
- `apps/api` has no database credential (pooler reachable; a usable role needs
  BYPASSRLS-equivalent rights over private prescription data, so it needs owner approval). The
  service is optional and no shipped surface depends on it.
- Hostinger serves a bot/AI-traffic interstitial (HTTP 403, "Checking your browser before
  accessing…") to the **first** request from a fresh browser profile; the challenge then completes
  and the app loads. It is generated at the hosting edge (it is also served for static assets) and
  is not caused by the published bundle - the operator should review the hPanel filter.
  Evidence: `docs/evidence/session-17/LIVE_DEPLOYMENT.json`.

### Closed by publication this session

- **Live bundle published (owner-authorized, 2026-10-20).** 91 hashed assets + the static files
  were uploaded to `/domains/unitedpharmacy.net/public_html/`, `index.html` was switched last and
  300 stale assets of the previous build were pruned. HTTP verification: `/` and all 11 referenced
  chunks 200, SPA routes 200. Browser verification on the live URL (desktop 1440x900 and mobile
  390x844): title `Cure Market`, **AI launcher present on both viewports**, a live AI turn per
  viewport returning HTTP 200 with the reply `The store name is "Cure Market".`, 0 legacy brand
  strings in the DOM. Rollback material and procedure: `docs/HOSTINGER_RELEASE_RUNBOOK.md`.

Journey aggregate after session 17: **12 PASS / 3 PARTIAL / 2 NOT TESTED** within UJ-01..17
(`UJ-06` upgraded to PASS at the HTTP layer after the fresh checkout; `UJ-09`, `UJ-15`, `UJ-16`
remain PARTIAL; `UJ-05` and `UJ-07` remain NOT TESTED). UJ-18 BLOCKED, UJ-19 RESOLVED. Release
status after session 17: **Gate 1 GRANTED WITH A RECORDED DEVIATION (controlled demo); Gates 2 and
3 DENIED — commercial release `NOT READY`.**
