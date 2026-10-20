# SESSION 17 — BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-20 · **Status:** `NOT READY — BLOCKERS REMAIN` (no gate upgrade)
**Evidence:** `SESSION_17_EXECUTION_REPORT.md`, `docs/evidence/session-17/`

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

---

## 2. Open blockers (gate-relevant)

### `B-02` — no staging environment (unchanged, still the nearest blocker)

Options re-verified in session 17 and their true state:

- Docker / local Supabase / `psql` / `pg_dump`: **not available** on this host.
- The customer organization (`euolwlpvkrauyfqprqnl`) contains **exactly one** project: production.
- The two other Supabase projects that exist are **not ours**: `supabase-red-garden` (a
  Vercel-managed organization) and `jdkfqdzgphzqbbzmerzr` (the unrelated Noata learning platform —
  `courses`/`lessons`/`skills`/`ai_conversations` tables). Neither may be used for Cure Market.
- A Supabase **preview branch can incur hourly compute charges**, and the organization plan cannot
  be read with the available tooling, so the cost could not be confirmed before creation.

**Owner decision required (pick one):**

1. **Authorize a possibly billable preview branch / second project** (state the budget ceiling), or
2. **Authorize a local container/Postgres host** for an offline staging stack, or
3. **Accept production-with-synthetic-fixtures as the pre-release environment in writing**, which
   converts `B-02` from "no environment" to "accepted risk" for the demo/pilot gates only.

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
| Live bundle predates the fixes | `https://unitedpharmacy.net` still serves the old client bundle (no mobile assistant, old assets) | Publish the built bundle once the deployment gates are satisfied; the release artifact is `apps/shopper-web/dist` |

---

## 4. What is needed for a gate upgrade

1. `B-02` resolved by one of the three owner decisions above (the only true blocker for Gate 1).
2. `B-03`/`B-04`/`B-05` closed or accepted in writing by the product owner — **already closed or
   formally tracked**; record the acceptance with a date in `REMAINING_BLOCKERS_AND_RISKS.md`.
3. `R-01` — the workspace is committed locally; a push to the private repository is a normal
   fast-forward and can be done on request (verify the remote range first; no force-push).
4. `UJ-18` — staging dry-run + written approval before any destructive reset.
5. `R-10`/`SEC-019` and `AR-03` — operator-side, outside the codebase.

Until then: **no production deployment, no gate upgrade.**
