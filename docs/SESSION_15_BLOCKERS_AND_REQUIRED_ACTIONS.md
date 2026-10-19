# SESSION 15 BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-20
**Project:** `gntpxffonjvnvadjclpl` (Motahheda Pharmacy)
**Release status:** `NOT READY — BLOCKERS REMAIN`

---

## 1. Priority table

| Priority | Item | Owner | Blocks release? |
| :--- | :--- | :--- | :--- |
| **P0** | `B-02` — no staging project; 17-journey harness cannot run | Operator | **YES** |
| **P1** | `R-10`/`SEC-019` — legacy repository/history/credential housekeeping | Operator | YES for commercial gate |
| **P1** | `R-14` — cleanup approval (npm cache, retired Railway files) | Operator | NO (hygiene) |
| **P1** | Leaked-password protection decision (`AR-03`) | Operator | NO (advisor warning) |
| **P2** | `UJ-18` reset rehearsal | Operator + engineering | YES (gate-closed) |
| **P2** | Optional upstream report: default-export handlers hang on new runtime builds | Optional | NO |
| **—** | `B-07`, `track-order` drift | **RESOLVED this session** | — |

---

## 2. `B-07` — RESOLVED (runtime handler registration)

### Result

- Root cause: new Edge Runtime builds only dispatch requests to an explicitly registered
  handler (`Deno.serve` / std `serve`). A bare `export default` boots the isolate but never
  receives the request (150 s wall-clock kill → 504).
- Proof: paired canaries with identical infrastructure — default export hung; `Deno.serve`
  returned 200 in ~0.7 s; default + `Deno.serve` also returned 200.
- Fix: `cancel-order` v10 and `process-return` v11 now call `Deno.serve(handler)`;
  `track-order` v16 was already compliant.
- Handler proof: `cancel-order` → 400 `order_not_found`; `process-return` → 403/400;
  `track-order` → 401/404/400 and full guest/owner success paths. Handler logs confirm
  user code execution.
- Prevention: `scripts/check-edge-handlers.mjs` runs in `npm run lint` and fails any new
  entrypoint that relies on a default export without a registered server.
- Canaries: all four deleted and verified 404.

### Support ticket

No support ticket reference exists in the repository/docs, and none was submitted by this
agent. **A ticket is not required to unblock the app.** If the operator wants Supabase to
restore backward compatibility, send the optional note in §7.

---

## 3. `B-02` — staging project (P0, one operator action)

### Current state

- `supabase projects list`: only `Motahheda Pharmacy` (production, `eu-west-1`) and
  `supabase-red-garden` (Noata org, off-limits).
- `list_branches`: only `main`, status `MIGRATIONS_FAILED`; no preview/staging environment.
- No staging project was created because cost/plan and resource authorization were not
  confirmed. **Do not repurpose `supabase-red-garden`.**

### Exact action

1. Create a dedicated project in the **`Motahheda`** organization (suggested name
   `motahheda-staging`), region `eu-west-1` (closest to production DB) or `eu-central-2`
   (edge region). Stop if the plan/billing impact is not approved.
2. Record the new project ref **outside Git** (e.g., operator vault), generate a DB password,
   and store it in the operator vault.
3. Prepare the schema: restore the verified `B-01` dump with `pg_restore --schema-only`
   (the repository migration history is not replay-safe from zero — `R-13`), or apply the
   canonical migrations to a fresh database if that path has been rehearsed.
4. Seed **synthetic only** data using `supabase/seed/staging_fixtures.sql` conventions; do not
   copy unmasked production customers, prescriptions, orders, phones, or addresses.
5. Link locally (password via env var, never a command line) and verify the target ref:
   ```powershell
   $env:SUPABASE_DB_PASSWORD = (Get-Content <operator-vault-path> -Raw).Trim()
   supabase link --project-ref <staging-ref>
   ```
6. Run the harness, read-only first, then mutations after target verification. The harness
   reads staging credentials from environment variables (never command-line arguments):
   ```powershell
   $env:STAGING_SUPABASE_URL = "https://<staging-ref>.supabase.co"
   $env:STAGING_ANON_KEY = (Get-Content <operator-vault-anon-key-path> -Raw).Trim()
   node scripts/journeys/run-journeys.mjs --selftest
   node scripts/journeys/run-journeys.mjs --list
   node scripts/journeys/run-journeys.mjs
   node scripts/journeys/run-journeys.mjs --mutations
   ```
   Add the `STAGING_CUSTOMER_*`, `STAGING_STAFF_*`, `STAGING_DRIVER_*`,
   `STAGING_FIXTURE_ORDER_ID`, and `STAGING_FIXTURE_ASSIGNMENT_ID` variables printed by
   `supabase/seed/staging_fixtures.sql` for the authenticated journeys.
7. Run security acceptance, branch-inventory checks, and the reset guard rehearsal against
   staging before any production reset approval.

### Journeys that need staging

`UJ-05`, `UJ-06` HTTP happy path, `UJ-07`, `UJ-09` full return lifecycle, `UJ-13` checkout
coupon redemption, `UJ-15` persistent driver fixture, `UJ-16` HTTP broadcast fan-out, and all
UI-level checks.

---

## 4. Production notification fan-out guard (unchanged)

A real checkout or broadcast against production notifies real staff/users (outbox/in-app).
Never run `create-order` happy path, `broadcast_notification`, or campaign/SMS functions
against production. Negative-path probes are safe; happy paths belong in staging.

---

## 5. `track-order` drift — RESOLVED

- Deployed v16 is the hardened repo revision: no-auth/short token **401**, well-formed invalid
  token **404**, malformed JSON **400**, OPTIONS **200**, guest QR **200 status-only**, owner
  **200 full tracking**.
- `verify_jwt=false` preserved intentionally; the handler performs its own authorization.
- Regression suite 14/14 passes; no data disclosure was observed.

---

## 6. Operator housekeeping (unchanged)

| Item | Action |
| :--- | :--- |
| `R-10` / `SEC-019` | Finalize legacy repository handling and handoff-secret vaulting/rotation per `SECURITY_CONTAINMENT_STATUS.md` §9. |
| `R-14` | Approve removal of `tmp-npm-cache\` (~291 MB) and retired `ollama/railway.toml` + `Dockerfile.ollama`; keep `apps/api` diagnostics quarantined. |
| Leaked-password protection (`AR-03`) | Decide whether to enable HaveIBeenPwned protection in Auth settings. |
| Reset (`UJ-18`) | Remains gate-closed: requires staging rehearsal + written approval. |
| Backups | Keep the verified bundle; decide retention/offsite and DB credential rotation cadence. |

---

## 7. Optional upstream note (no ticket required)

> Newly built Edge Function artifacts in project `gntpxffonjvnvadjclpl` no longer invoke a
> bare `export default` handler. A zero-dependency canary with `export default` boots
> (`boot_time` 17–32 ms) but never executes; adding `Deno.serve(handler)` makes it serve in
> ~0.7 s. Pre-2026-10-06 artifacts that use default exports still serve. If backward
> compatibility is intended, please document or restore default-export dispatch for new
> builds. We have migrated our functions to `Deno.serve` and added a lint guard.

---

## 8. Verification commands

```powershell
# Functions
supabase functions list --project-ref gntpxffonjvnvadjclpl
curl.exe -s -o NUL -w "%{http_code} %{time_total}" -X OPTIONS https://gntpxffonjvnvadjclpl.supabase.co/functions/v1/cancel-order
node --test supabase/functions/track-order/track-order.test.cjs

# Regression/battery
npm run lint
npm run test:shopper-web
npm run test:domain-prescriptions
npm run test:ai-gateway
npm run build

# Drift/backup evidence
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/security/verify-drift-evidence.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup/verify-backup-artifacts.ps1
```
