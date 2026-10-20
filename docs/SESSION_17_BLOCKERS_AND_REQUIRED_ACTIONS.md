# SESSION 17 — BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-20 · **Status:** `CONTROLLED DEMO AVAILABLE (B-02 deviation accepted in writing)` ·
commercial release still `NOT READY`
**Evidence:** `SESSION_17_EXECUTION_REPORT.md`, `docs/evidence/session-17/`

## 0. Owner decisions recorded (2026-10-20)

1. **`B-02` deviation accepted in writing** — production with synthetic fixtures is the authorized
   pre-release environment. Residual risk recorded: no staging isolation, so a writing bug can
   still touch real business rows. The destructive reset (`UJ-18`) stays closed.
2. **Live publication authorized** — the built storefront was published to
   `https://unitedpharmacy.net` (Hostinger FTP, `/domains/unitedpharmacy.net/public_html`).
   Rollback material and procedure: `HOSTINGER_RELEASE_RUNBOOK.md`.

---

## 1. Closed this session

| ID | Was | Now | Evidence |
| :--- | :--- | :--- | :--- |
| `B-08` | PostgREST schema-cache availability risk | **CLOSED** — the RPC surface was complete; the `PGRST202` responses came from probes using non-existent parameter names. A fresh synthetic checkout through the deployed `create-order` Edge Function returned 200 with correct server-side pricing and zero conflicts. | `B08_RPC_CACHE_VERIFICATION.json`, `CHECKOUT_FRESH.json`, `CLEANUP_VERIFICATION.json` |
| Mobile AI assistant | absent from the entire mobile DOM (separate mobile shell never mounted it) | **FIXED** and verified at 390x844 with a live 200 AI turn | `BROWSER_E2E.json`, `AI_BROWSER_CHAT_MOBILE.json` |
| Mobile hero / brand assets | duplicate, mismatched wordmark baked into the artwork | **FIXED** — artwork re-cropped, unused wordmark assets deleted | `BRANDING_AUDIT.json` |
| Branch brand leak | customer checkout rendered the legacy operator brand | **FIXED** — 6 branch display names re-branded (migration `20261020180000`) | `BRANDING_AUDIT.json` |
| Email brand | account-verification / reset templates carried the old Arabic brand | **FIXED** — re-branded to `كيور ماركت` | `BRANDING_AUDIT.json` |
| Cron backlog | 5 jobs inactive since 2026-10-17 | 4 safe jobs **re-enabled and verified**; `auto-dispatch-tick` deliberately left off (go-live action) | `CRON_JOB_AUDIT.json` |
| Edge-function inventory | report carried stale revisions | corrected to the live list (13 functions, all ACTIVE) | `EDGE_FUNCTION_INVENTORY.json` |
| Live bundle | the live site still served the previous bundle | **PUBLISHED** — 91 assets + static files uploaded, `index.html` switched last, 300 stale assets pruned, HTTP + browser verification green on desktop and mobile | `LIVE_DEPLOYMENT.json`, `LIVE_BROWSER_E2E.json` |

## 1a. New decision item from session 17 (high priority)

### `create-order` repo ↔ deployed drift — **the checkout prescription gate is absent in production**

| | Deployed v23 | Repository copy |
| :--- | :--- | :--- |
| Prescription gate | **absent** — "prescriptions are retired"; `prescriptionIds` is accepted and ignored, `p_prescription_ids` is always `[]` | present — `422 prescription_required` when a cart line has `requires_prescription = true` and no prescription is supplied; `422 prescription_not_approved` when the referenced prescription is not the caller's or not approved; approved ids are linked to `order_prescriptions` |

The database function `commit_checkout_order` links prescriptions but does not test
`requires_prescription`, so nothing else compensates. With the deployed build a
prescription-only product can be ordered without an approved prescription.

**Why it was not "fixed" silently:** the deployed variant may be a deliberate business decision to
retire the checkout prescription gate, and the repository variant has never been deployed or
regression-tested. Both readings need an owner decision.

**Options**

1. **Deploy the repository variant** (recommended): it is the stricter, clinically safer behaviour
   and matches the mission requirement for mandatory pharmacist review. Requires a regression run
   first — a fresh synthetic checkout **and** a `422 prescription_required` negative test with a
   synthetic prescription-required product — plus a rollback plan (previous revision re-deploy).
2. **Keep the deployed variant** and record the acceptance in writing, including the rationale for
   retiring the checkout gate.
3. **Close the gap in the database instead** (a `commit_checkout_order` guard that rejects
   prescription-only lines without an approved prescription) so the rule is enforced regardless of
   which edge revision is live.

Evidence: `docs/evidence/session-17/EDGE_FUNCTION_DRIFT.json`.

---

## 2. Open blockers (gate-relevant)

### `B-02` — no staging environment → **accepted deviation (owner, 2026-10-20)**

The owner accepted production-with-synthetic-fixtures as the authorized pre-release environment, in
writing, on 2026-10-20. The environment options were re-verified first:

- Docker / local Supabase / `psql` / `pg_dump`: **not available** on this host.
- The customer organization (`euolwlpvkrauyfqprqnl`) contains **exactly one** project: production.
- The two other Supabase projects that exist are **not ours**: `supabase-red-garden` (a
  Vercel-managed organization) and `jdkfqdzgphzqbbzmerzr` (the unrelated Noata learning platform —
  `courses`/`lessons`/`skills`/`ai_conversations` tables). Neither may be used for Cure Market.
- A Supabase **preview branch can incur hourly compute charges**, and the organization plan cannot
  be read with the available tooling, so the cost could not be confirmed before creation.

**Owner decision (recorded 2026-10-20):** option 3 was chosen — production with synthetic fixtures
is accepted in writing as the pre-release environment. `B-02` therefore moves from "no environment"
to "accepted deviation" for the demo/pilot gates; it is **not** closed, and the destructive reset
(`UJ-18`) remains blocked because it needs a real staging dry-run.

No cost was incurred in session 17. Evidence: `STAGING_ASSESSMENT.json`.

### `UJ-18` — destructive reset remains gate-closed

Unchanged: the reset needs a staging dry-run plus written approval. The reset script's cron
dependency guard is now satisfied by the re-enabled jobs being visible in `cron.job`.

### `R-10` / `SEC-019` — operator credential and history housekeeping

Unchanged; operator-side action (repository history, legacy tokens, `SESSION_HANDOFF.md` vaulting).

### `AR-03` — leaked-password protection

Still not enabled; no management-API token path is available from this host (the stored Supabase
credential is not a valid management PAT).

---

## 3. New findings that need an owner decision

| Finding | Detail | Recommended action |
| :--- | :--- | :--- |
| 3 prescription images lost | 3 of 7 prescriptions (all `scan`, 2026-09-04) reference storage objects that no longer exist; not recoverable by re-pointing | Decide whether to request the images from the customer or mark those rows `image_integrity_status='missing'` with an operational note. **No deletion performed.** |
| 3 orphan storage objects | 3 objects in the private `prescriptions` bucket are referenced by no prescription (1 follows the current path convention) | Confirm they are test residue, then delete through the same hardened path. **No deletion performed.** |
| `auto-dispatch-tick` disabled | auto-dispatch of real orders to real drivers is switched off | Re-enable at go-live (go-live runbook step), not before; it can notify real drivers |
| `apps/api` has no database credential | pooler reachable; no role/password exists | Either authorize a scoped `api_runtime` role (owner must approve the privilege level, since admin queries need BYPASSRLS-equivalent rights) or drop `apps/api` from the release gate — no shipped surface depends on it |
| `create-order` prescription gate absent in production | the deployed v23 ignores prescriptions; the repository copy enforces the gate (see §1a) | decide between deploying the repository variant (with a regression run) or accepting the deployed behaviour in writing — **highest clinical priority** |
| Hostinger first-visit interstitial | a fresh browser profile gets a 403 "Checking your browser…" page from the hosting edge before the app loads; server-side, not caused by the publication | operator to review the hPanel bot / AI-traffic filter for the domain |
| Live bundle predates the fixes | **RESOLVED 2026-10-20** — the built bundle was published to `https://unitedpharmacy.net` and verified in a browser on desktop and mobile | none; keep the runbook for the next release |

---

## 4. What is needed for the next gate upgrade

1. ~~`B-02`~~ — **resolved as an accepted deviation** (owner, 2026-10-20). A real staging
   environment is still wanted before the destructive reset and before a commercial release.
2. **`create-order` prescription gate** — the decision in §1a plus, if the repository variant is
   chosen, a regression run (fresh checkout + `422 prescription_required` negative test).
3. `B-04` — after the `create-order` decision, the repo↔deployed drift is closed for all four
   checked functions.
4. `AR-*` accepted risks — the owner has not signed them individually; a blanket acceptance with a
   date would close row 2.3.
5. `R-01` — the workspace is committed locally; a push to the private repository is a normal
   fast-forward and can be done on request (verify the remote range first; no force-push).
6. `UJ-18` — staging dry-run + written approval before any destructive reset.
7. `R-10`/`SEC-019` and `AR-03` — operator-side, outside the codebase.

Until then: **no further production deployment, and the commercial gate stays closed.**
