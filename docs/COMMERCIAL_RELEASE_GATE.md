# COMMERCIAL RELEASE GATE

**Decision date:** 2026-10-17 (independent audit pass) · re-affirmed 2026-10-18 (session 2: no gate
upgrade — blocking prerequisites unchanged) · re-affirmed session-3 continuation 2026-10-18 (fixes
prepared, evidence hardened; **no gate upgrade** — `B-01`/`B-02` still open) · re-affirmed session 4
2026-10-18 (AI platform built/tested; deployment NOT RUN) · re-affirmed session 5 2026-10-19
(reconciliation + new console modules; **no gate upgrade** — `B-01`/`B-02` still open) · re-affirmed
session 6 2026-10-19 (credential re-scan, reset r3 FK fixes, branch phase-1 prepared, admin branch
filter shipped; **no gate upgrade** — `B-01`/`B-02`/`R-10` still open) · re-affirmed session 7
2026-10-19 (fingerprint-only credential census, forged-token reclassification, repo secrets gate in
`lint`; **no gate upgrade** — `B-01`/`B-02`/`R-10` still open) · re-affirmed session-8 continuation
2026-10-19 (edge-function drift matrix + `driver-location` security regression restored; `B-05`
evidence completed with 6/6 tests; `R-15`/`R-16` reviews; **no gate upgrade** —
`B-01`/`B-02`/`R-10` still open) · re-affirmed session 9 2026-10-19 (`B-05` tests **10/10** +
`track-order` `verify_jwt=false` config pin; deployed `cancel-order` v3 disposition; SEC-012/014 +
branch staging test scaffolds; reset r4 target fingerprint; B-01 parity tooling; journey runbook;
**no gate upgrade** — `B-01`/`B-02`/`R-10` still open) · re-affirmed session 10 2026-10-19 (session-9
work recovered + committed `11207d7`; `B-05` tests **14/14**; reset r5 cron dependency guard; drift
evidence re-hashed 16/16; security re-scan incl. history + built assets; staging smoke + journey
automation prepared; **no gate upgrade** — `B-01`/`B-02`/`R-10` still open) · re-affirmed session 11
2026-10-19 (CLI dump path proven Docker-blocked (`DockerRunError`); `restore-rehearsal.ps1` +
`bootstrap-staging.ps1` prepared (guards verified); Docker-free `functions deploy --use-api` verified;
**new live defect `B-06`** — returns pipeline pre-fix body, repair migration prepared/unapplied;
legacy-repo secret scanning found disabled; **no gate upgrade** — `B-01`/`B-02`/`B-03`/`R-10` still
open) · re-affirmed session-12-13 continuation 2026-10-19 (direct-production completion: `B-01`
**RESOLVED** — production `pg_dump -Fc` + clean restore + **19/19 parity PASS** with SHA-256-anchored
evidence; `B-03` **RESOLVED** — `SEC-012`/`SEC-014` + anon-read follow-up applied and verified with
rollback SQL; branch inventory phase 1 applied (`R-16`); migration bookkeeping reconciled
(`20261019210000`); `cancel-order` secure revision deployed but **platform-blocked** (new edge
artifacts never boot — new `B-07`, with pre-existing `process-return` hang); journeys **0/17**
(staging-only, safe read-only production probes recorded); no push / no Vercel deploys;
**no gate upgrade** — `B-02`/`R-10`/`B-07` still open) · re-affirmed session 14 2026-10-20 (runtime
recovery: `B-07` proven platform-side via a zero-dependency canary; anonymous `get_catalog_light`
defect found and repaired (`20261019214920`, 200 / 8,283 products); production journeys verified at
safe tiers — 10 PASS, 5 PARTIAL (DB/RPC or contract), 2 NOT TESTED (UI), plus UJ-18 BLOCKED by
design and UJ-19 RESOLVED — **not 17/17**; controlled UJ-10/UJ-11 end-to-end passes; synthetic
fixtures fully removed;
full battery green; deployed `track-order` found to be an older revision, no data disclosed;
**no gate upgrade** — `B-02`/`R-10`/`B-07` still open) · re-affirmed session 15 2026-10-20
(`B-07` **root cause corrected and resolved**: new Edge Runtime builds require explicit
`Deno.serve`; `cancel-order` v10, `process-return` v11, `track-order` v16 serving with
handler-level proof + lint guard; `track-order` contract drift resolved (401/404/400, guest
status-only, owner full); UJ-08 PASS; 11/4/2 journey aggregate; canaries deleted; no database
changes; **no gate upgrade** — `B-02` staging and `R-10` housekeeping remain) · re-affirmed
session 16 2026-10-20 (`ai-gateway` deployed + `FANAR_API_KEY` configured; two live HTTP 200
chat turns with real Fanar output + catalog tool call; auth redirect allow-list pushed and
callback behavior verified; client auth errors handled honestly; operator confirmed
sign-in/sign-up; synthetic residue cleaned to zero; web typecheck/lint/build, native typecheck,
and API build pass; new `B-08` PostgREST schema-cache availability risk recorded; **no gate
upgrade** — `B-02` staging, `UJ-18`, `R-10`/`SEC-019`, and `AR-03` remain)
**Decision:** **GATE 1 GRANTED WITH A RECORDED DEVIATION (2026-10-20) — CONTROLLED DEMO; GATES 2 AND 3 DENIED — COMMERCIAL RELEASE `NOT READY`** (session 17: `B-08` **CLOSED**; mobile AI assistant fixed and verified at 390x844; the customer-visible branch names, the account emails and the brand artwork are all **Cure Market only**; cron jobs 6/9/10/11 re-enabled and verified while `auto-dispatch-tick` stays off as a go-live action; the first browser E2E ran on desktop **and** mobile — 12 PASS / 3 PARTIAL / 2 NOT TESTED; the built storefront was **published** to `https://unitedpharmacy.net` and verified in a browser; the repo↔deployed edge-function drift was narrowed to `create-order`, whose deployed build lacks the checkout prescription gate — that decision plus its regression run is the nearest commercial-release blocker; `AR-*` sign-off, `UJ-18`, `R-10`/`SEC-019`, `AR-03` and the `apps/api` credential remain open; no push, no force-push, no billable resource)
**Rule:** a gate may be granted only when every prerequisite row below shows Verified evidence
referenced in this docs set. No gate is granted on the basis of prior self-reported claims alone
(see `FINAL_INDEPENDENT_AUDIT.md` §3 for claims that proved inaccurate).

---

## 1. Gate definitions and decisions

### Gate 1 — READY FOR CONTROLLED DEMO

| # | Prerequisite | Evidence status |
| :--- | :--- | :--- |
| 1.1 | Demo environment isolated from live pharmacy data (staging project or strictly read-only demo script) | **ACCEPTED DEVIATION (owner, 2026-10-20)** — no staging environment exists and none can be created without cost: no container runtime/`psql`/`pg_dump` on this host, the customer organization holds only production, the other two Supabase projects belong to a Vercel-managed organization and to the unrelated Noata platform, and a preview branch can incur hourly compute charges that cannot be pre-confirmed. The owner accepted **production with synthetic fixtures** as the authorized pre-release environment, in writing, on 2026-10-20. Residual risk, stated: there is no isolation, so a writing defect can still touch real business rows; every session-17 production write used synthetic fixtures and was verified to zero residue. `UJ-18` stays blocked because it needs a real staging dry-run. Evidence: `docs/evidence/session-17/STAGING_ASSESSMENT.json`, `CLEANUP_VERIFICATION.json` |
| 1.2 | Typechecks/builds/tests pass in the isolated workspace | **VERIFIED, re-run (session 17)**: shopper-web `tsc --noEmit` exit 0; `npm run lint` (typecheck + no-console + edge-handler + no-secrets + white-label) exit 0; `vite build` exit 0 (2 m 12 s); web tests **16/16**, domain-prescriptions **15/15**, AI gateway **117/117**; native `tsc --noEmit` exit 0; `apps/api` `nest build` exit 0. Prior runs in `IMPLEMENTATION_EXECUTION_REPORT.md` §Session 2 and `SESSION_16_EXECUTION_REPORT.md` |
| 1.3 | No live-merchant branding on demo-facing surfaces | **VERIFIED (2026-10-20, session 17)** — full rebrand to Cure Market **extended** this session: the raster artwork that carried a different wordmark was re-cropped and the unused full-wordmark assets deleted; the six `public."Branch"` display names that the **customer checkout renders** were re-branded (migration `20261020180000`); account-verification / password-reset email templates re-branded; a dynamic scan of every public text column in the production database and of the rendered DOM (desktop + mobile, 4 pages) found **0** legacy strings. `check-white-label.mjs` still exit 0 (40 strict surfaces). Evidence: `docs/evidence/session-17/BRANDING_AUDIT.json` |
| 1.4 | No open CRITICAL/HIGH security exploit path reachable in the demo flow | **VERIFIED for prior findings** (SEC-001…SEC-011 re-confirmed live); SEC-012/014 **applied to production + verified (2026-10-19, session 13)** — anonymous enumeration paths closed, anon reduced to 12 SELECT-only objects, write paths fail closed `42501`; no proven demo-flow exploit path via PostgREST |
| 1.5 | Rollback path for anything the demo writes | **AVAILABLE (2026-10-19, session 13)** — production dump (SHA-256 `fb769b29…5c2ce1`) + clean restore rehearsal **19/19 parity PASS**; rollback SQL for the session-13 schema changes in `docs/evidence/session-13/` (`B-01` resolved) |

➡️ **Decision: GRANTED WITH A RECORDED DEVIATION (2026-10-20).** Rows 1.2–1.5 are verified; row 1.1
carries the owner's written acceptance of the staging deviation. This authorises a **controlled
demo**, not a pilot and not a commercial release. The live storefront was published under this
decision (`docs/evidence/session-17/LIVE_DEPLOYMENT.json`).

### Gate 2 — READY FOR LIMITED PILOT

Adds to Gate 1:

| # | Prerequisite | Evidence status |
| :--- | :--- | :--- |
| 2.1 | All critical user journeys executed end-to-end in staging with recorded results | **NOT RUN in staging (0/17)** — production-with-synthetic-fixtures is the owner-authorized mitigation, not a closure: after session 17 the aggregate is **12 PASS / 3 PARTIAL / 2 NOT TESTED** (`UJ-06` upgraded to PASS at the HTTP layer after a fresh synthetic checkout; `UJ-01` now also exercised at the UI layer in a real browser on desktop and mobile). See `CRITICAL_USER_JOURNEY_MATRIX.md` §2a–§2d |
| 2.2 | Verified full backup + restore rehearsal | **RESOLVED (2026-10-19, session 13)** — dump + `pg_restore` exit 0 + 19/19 parity recorded (`SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`) |
| 2.3 | All MEDIUM findings either fixed or explicitly accepted in writing | **PARTIAL** — SEC-012/014 **applied + verified (session 13)**; `AR-*` accepted risks documented but not owner-signed |
| 2.4 | `track-order` handler auth reviewed | **VERIFIED (session 17)** — the deployed revision was pulled and compared with the repository: `track-order` v17 is **byte-identical** to the repository copy (9615 chars, FNV-1a `3de87cfd`); `cancel-order` v11 and `process-return` v12 are identical as well. The guest/owner contract (guest gets status only, owner gets full tracking) was regression-tested 14/14 in session 15. Evidence: `docs/evidence/session-17/EDGE_FUNCTION_DRIFT.json` |
| 2.5 | Edge-function repo/remote drift reconciled | **PENDING — narrowed to one function (`B-04`)** — `track-order`, `cancel-order`, `process-return` are identical; `ai-gateway` is a file-subset of the repository tree and is the live revision verified in sessions 16/17. **`create-order` differs behaviourally and is clinically relevant:** the deployed v23 is a "prescriptions are retired" build that ignores `prescriptionIds` and never checks `products.requires_prescription`, while the repository copy enforces the gate (`422 prescription_required` / `prescription_not_approved`, approved ids linked to `order_prescriptions`). The database function `commit_checkout_order` does not test `requires_prescription`, so nothing else compensates. An owner decision plus a regression run is required. Evidence: `docs/evidence/session-17/EDGE_FUNCTION_DRIFT.json` |

➡️ **Decision: DENIED (2026-10-20).** Nearest blockers: 2.5 (the `create-order` prescription-gate
decision and its regression run) and 2.3 (the `AR-*` accepted risks are not owner-signed). Row 2.1
carries the same accepted staging deviation as row 1.1, with the journey aggregate at
12 PASS / 3 PARTIAL / 2 NOT TESTED.

➡️ **Decision: DENIED.**

### Gate 3 — READY FOR COMMERCIAL RELEASE

Adds to Gate 2:

| # | Prerequisite | Evidence status |
| :--- | :--- | :--- |
| 3.1 | Gates 1–2 granted | DENIED |
| 3.2 | Backups: automated cadence + restore drill recorded (`SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` §7) | NOT IMPLEMENTED |
| 3.3 | Operator runbooks complete (merchant onboarding, backup/restore, incident rollback) | PARTIAL (`WHITE_LABEL_MERCHANT_SETUP.md`, `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` exist; incident process not written) |
| 3.4 | Business/legal requirements for pharmacy commerce in the target jurisdiction confirmed by the business (licensing, data protection, payment rules) | **OUT OF SCOPE of this audit — must be confirmed by the business; no compliance claim is made anywhere in this docs set** |
| 3.5 | Uncommitted workspace preserved in durable VCS (`R-01`) | NOT DONE — mitigation in progress: secret-scanned source archive plan (`WORKSPACE_AND_PRESERVATION_PLAN.md` §3) |

➡️ **Decision: DENIED.**

## 2. What would flips each gate (concrete, minimal evidence)

1. ~~`B-01` closed~~ **DONE (2026-10-19, session 13)**: dump hash + `pg_restore` exit 0 + parity counts recorded in
   `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md` appendix.
2. `B-02` closed: journey matrix updated from NOT RUN to executed results on a scratch instance.
3. `B-03`/`B-04`/`B-05` closed or formally accepted in writing by the product owner (record the
   decision and date in `REMAINING_BLOCKERS_AND_RISKS.md`).
4. `R-01` closed: workspace committed to a private repo or exported as a verified patch set.
5. `R-02` — **CLOSED** (2026-10-18, session 3): locale copy rebranded and internal identifiers
   renamed; no merchant-copy action remains for onboarding.

## 3. Master-prompt release gates A–H (session-5 mapping)

The master prompt's final gate set (A–H) reconciled in `MASTER_REQUIREMENTS_RECONCILIATION.md` §19 —
current standing against the evidence:

| Gate | Subject | Status | Blocking evidence |
| :--- | :--- | :--- | :--- |
| A | Architecture | **PARTIAL** | branch-scoped inventory not implemented (`BRANCH_AND_INVENTORY_ARCHITECTURE.md` §4); prescriptions base-DDL drift documented |
| B | Security & data protection | **FIX-PENDING** | `SEC-001…011` verified; `SEC-012`/`SEC-014` prepared, awaiting authorization (`B-03`) |
| C | Recovery | **BLOCKED** | `B-01` (no dump + verified restore) |
| D | Application functionality | **NOT RUN** | 0/17 journeys executed — staging required (`B-02`) |
| E | Intelligence & analytics | **PARTIAL** | AI platform provisionally accepted (session 4); analytics branch dimension pending |
| F | Greenfield readiness | **BLOCKED** | reset gate + reconciled v2 dry-run (staging) not yet performed |
| G | Controlled demo | **BLOCKED** | requires isolated demo environment (`B-01`/`B-02`) |
| H | Commercial release | **BLOCKED** | depends on A–G |

This mapping upgrades nothing — it exists so the manual's gate letters and the gate set above cannot
be confused.

## 4. Signature block (to be completed by humans; this audit cannot sign)

| Role | Name | Date | Decision |
| :--- | :--- | :--- | :--- |
| Engineering owner | ________ | ____ | ☐ approve / ☐ reject |
| Product owner | ________ | ____ | ☐ approve / ☐ reject |
| Security reviewer | ________ | ____ | ☐ approve / ☐ reject |
