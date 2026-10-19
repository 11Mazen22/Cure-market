# SESSION 14 BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-20
**Project:** `gntpxffonjvnvadjclpl` (region `eu-central-2`)
**Release status:** `NOT READY — BLOCKERS REMAIN`

This document lists only what still requires action, who owns it, and how to verify closure. Everything
completed this session is in `docs/SESSION_14_EXECUTION_REPORT.md`.

---

## 1. Priority table

| Priority | Item | Owner | Blocks release? |
| :--- | :--- | :--- | :--- |
| **P0** | `B-07` — new Edge Function artifacts never initialise (platform) | Supabase support + operator | **YES** |
| **P0** | `B-02` — no staging environment; 17-journey harness cannot run | Operator | **YES** |
| **P1** | Production notification fan-out guard (checkout/broadcast) | Engineering discipline + staging | YES until staged |
| **P1** | Deployed `track-order` revision drift (no-auth 404 vs repo 401) | Operator deploy after `B-07` | NO (no data exposure) but contract deviation |
| **P2** | Canary function removal (`session14-canary`) | Operator (dashboard) | NO |
| **P2** | Operator security housekeeping (`R-10`/`SEC-019`, `R-14`, leaked-password toggle) | Operator | YES for commercial gate |
| **P2** | Backup retention/offsite decision + credential rotation cadence | Operator | NO (evidence complete) |

---

## 2. `B-07` — Edge Function platform blocker (P0)

> **RESOLVED in Session 15 (2026-10-20).** Root cause was runtime handler registration, not a
> platform outage: new builds require `Deno.serve`; bare `export default` handlers never run.
> `cancel-order` v10, `process-return` v11, and `track-order` v16 are deployed and serving with
> handler-level proof. No support ticket is required. See
> `SESSION_15_EXECUTION_REPORT.md` and `SESSION_15_BLOCKERS_AND_REQUIRED_ACTIONS.md`.

### Status

**Confirmed platform-side. Not fixable from this workspace.** New artifacts are marked `ACTIVE` but
never execute the user handler; every request is killed at ~150 s (`WallClockTime`) and clients receive
504. Pre-2026-10-06 artifacts serve normally in the same project/region.

### Evidence to attach to the support ticket

| Item | Value |
| :--- | :--- |
| Project ref / region | `gntpxffonjvnvadjclpl` / `eu-central-2` |
| Affected function 1 | `cancel-order` id `e38fa087-9006-4d32-bd77-df7073406226`, version 8 |
| Affected function 2 | `process-return` id `a06c0be7-653c-4b12-a937-fe6be3395c14`, version 9 |
| Repro canary | `session14-canary` id `e21115ec-0685-4103-b0cc-210b728b4bbd`, v1, `verify_jwt=false`, ezbr `62aa6dbb9bae78db31fa34838dc432ebb2e665ca9a3f31cc4abf916596fd9a99` |
| Canary content | Zero imports/dependencies, trivial health response |
| Boot evidence | Boot logged 2026-10-19 21:33:46 / 21:34:15 UTC, `boot_time 18 ms`, region `eu-central-2`; then no handler log, request never returns |
| 504 signature | `function_edge_logs`: `cancel-order` v5 OPTIONS `ms=150174 sc=504` |
| Boundary window | Last known-good artifact 2026-10-06 19:19 (`capture-railway-openwebui-backup` v5); first known-bad 2026-10-17 17:35 (`process-return` v9); canary built 2026-10-20 also bad |
| Working controls | `capture-railway` 410 in 0.81 s; `resolve-permissions` 204 in 0.88 s; `track-order` 200 in 0.28 s; `create-order` 200 in 0.31 s |

### Ticket text (ready to paste)

> Since approximately 2026-10-06, any Edge Function artifact built in project `gntpxffonjvnvadjclpl`
> (region `eu-central-2`) initialises but never executes its handler. Requests hang until the ~150 s
> `WallClockTime` limit and return 504. Artifacts built before 2026-10-06 execute normally
> (<1.3 s). We reproduced this with a brand-new function record, new slug, zero dependencies and no
> imports (`session14-canary`, v1); its boot is logged (`boot_time 18 ms`) but no handler log appears and
> the request never returns. This is not function content, JWT config, secrets, region or record state.
> Please investigate the control-plane/artifact-runtime regression for this project and advise on
> recovery. We have not redeployed working functions to avoid taking them offline.

### Operator actions after the platform is fixed

1. Verify with the canary or an OPTIONS probe before touching production endpoints.
2. Redeploy, in this order, from the local authoritative sources:
   - `cancel-order` (secure RPC-delegating v8 source — the currently deployed artifact is the secure
     revision but non-serving);
   - `process-return` (local v9 source);
   - `track-order` (repo revision with the explicit `401` guard — see §5).
3. Do **not** redeploy `create-order`, `validate-coupon`, `driver-location`,
   `capture-railway-openwebui-backup`, `resolve-permissions`, `generate-embeddings` unless a change is
   required; they are serving correctly.
4. Re-run the UJ-08/UJ-09 HTTP flows and record results.
5. Delete the `session14-canary` function when no longer needed (no management-API delete tool is
   available here).

---

## 3. `B-02` — no staging environment (P0)

### Status

No staging project exists. The only other project visible to the available tooling is the unrelated
**Noata** project (`jdkfqdzgphzqbbzmerzr`), which is off-limits; `supabase-red-garden` is not authorized. The
formal 17-journey harness is staging-only by design and was **not** pointed at production.

### What staging must provide to close the remaining journeys

| Need | Journeys |
| :--- | :--- |
| Full checkout HTTP happy path (with notification fan-out to seeded staff devices) | `UJ-05`, `UJ-06`, `UJ-07`, `UJ-13` |
| Delivered-order fixture owned by a test customer (returns submit HTTP) | `UJ-09` |
| Prescription upload + staff review through the UI | `UJ-10` (already controlled-verified at API level) |
| Persistent driver/order/assignment fixture (accept → pickup → deliver) | `UJ-15` |
| Notification broadcast with seeded recipients and a test push worker | `UJ-16` |
| Manual payment proof upload + back-office verification | `UJ-07` |
| UI-level catalog/cart rendering and console-error checks | `UJ-01`, `UJ-02`, `UJ-03`, `UJ-05` |

### Recommended path

Create a dedicated staging project, seed it from the `B-01` dump (the local migration history is not
replay-safe from zero — `R-13`), and run `scripts/staging/bootstrap-staging.ps1` (guarded) followed by
`scripts/journeys/run-journeys.mjs --mutations` with the seeded credentials. Do not reuse production
keys or real customer data.

---

## 4. Production notification fan-out guard (P1)

The deployed `create-order` writes **notification rows and outbox rows for every staff user**, and
`broadcast_notification` writes one notification for **every auth user**. A real checkout or broadcast
against production therefore has external side effects (in-app/push) for real accounts. This session
deliberately did not execute those happy paths; they were verified at DB layer inside rolled-back
transactions instead.

**Rule until staging exists:** never run `create-order` happy path, `broadcast_notification`,
`enqueue_notification*`, or campaign/sms functions against production, even with synthetic customers.
Negative-path probes (401/400/409/422) are safe — they return before any write.

---

## 5. `track-order` deployed-revision drift (P1, deploy-blocked)

- Repo source requires authentication or a valid QR token and returns **401** when neither is present.
- Deployed v15 (2026-10-01) is an **older revision**: no-token and invalid-token requests both return
  **404 `Order not found`**.
- Verified against a real order id: no order data, no `qr_token`, no existence oracle distinction in
  the response body. **No data disclosure.**
- Action: after `B-07` is fixed, deploy the repo revision and re-run
  `track-order.test.cjs` + UJ-08. Until then, do not redeploy (a new artifact would not serve).
- The journey harness expectation (`401`) is correct for the repo revision; the live 404 is recorded as
  contract drift, not as a security failure.

---

## 6. Resolved this session (no action required)

| Item | Resolution |
| :--- | :--- |
| Broken anonymous catalog RPC | `get_catalog_light()` now returns 200 with 8,283 products; migration `20261019214920`; rollback in `docs/evidence/session-14/` |
| UJ-11 harness fixture | Phone corrected to Egyptian local format (`01000000000`); live insert 201; row cleaned up |
| `B-06` returns behaviour | Re-verified in a rolled-back transaction (eligibility, submit, replay, non-owner denial) |
| `B-03` SEC-012/014 | Verified standing (staff-only coupons; anon 12 SELECT-only objects) |
| `R-16` branch inventory phase 1 | Re-verified live (6 branch rows for staff; anon/customer denied) |
| Cancellation/refund/inventory release | Verified in a rolled-back transaction (refund PENDING 420; committed stock released; replay; authorization) |
| Synthetic fixtures | 4 users and all derived rows/objects deleted; residue counters all 0 |

---

## 7. Operator housekeeping (unchanged; required for the commercial gate)

| Item | Action |
| :--- | :--- |
| `R-10` / `SEC-019` | Delete or finalize the legacy PII-era repository (`gh auth refresh -h github.com -s delete_repo` → `gh repo delete 11Mazen22/White-ecommerce-project-legacy`), remove legacy token strings from read-only copies, and vault/rotate the handoff secrets per `SECURITY_CONTAINMENT_STATUS.md` §9. |
| `R-14` | Approve removal of `tmp-npm-cache\` (~291 MB) and retired `ollama/railway.toml` + `Dockerfile.ollama`; keep the 88 `apps/api` diagnostics quarantined. |
| Leaked-password protection (`AR-03`) | Decide whether to enable HaveIBeenPwned protection in Auth settings (currently disabled, shows as an advisor warning). |
| Reset (`UJ-18`) | Still gate-closed: requires `B-01` (done) + staging dry-run (`B-02`) + written approval before any execution. |
| Backups | Keep the verified dump bundle; decide retention/offsite policy and the DB credential rotation cadence per `SAFE_BACKUP_AND_RESTORE_RUNBOOK.md`. |
| Canary | Remove `session14-canary` after the platform issue is closed. |

---

## 8. Verification commands for closure

```powershell
# after platform fix
curl.exe -s -o NUL -w "%{http_code}" -X OPTIONS https://gntpxffonjvnvadjclpl.supabase.co/functions/v1/cancel-order
# expect 200/204 in well under 5 s

# journey harness (staging only)
node scripts/journeys/run-journeys.mjs --ref <staging-ref> --mutations

# regression battery
npm run lint
npm run test:shopper-web
npm run test:domain-prescriptions
npm run test:ai-gateway
node --test supabase/functions/track-order/track-order.test.cjs
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/security/verify-drift-evidence.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup/verify-backup-artifacts.ps1
```
