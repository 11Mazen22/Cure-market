# SESSION 16 — BLOCKERS AND REQUIRED ACTIONS

**Date:** 2026-10-20
**Release status:** `NOT READY — BLOCKERS REMAIN`

| # | Priority | Item | Evidence / why it blocks | Action | Owner |
| --- | --- | --- | --- | --- | --- |
| 1 | HIGH | No staging environment (`B-02`) | All write journeys still run against production with synthetic data; the formal harness is staging-only. | Provision the approved staging project, restore the verified dump, then run `scripts/journeys/run-journeys.mjs` with `--mutations`. | Operator + engineering |
| 2 | HIGH | Destructive reset remains gate-closed (`UJ-18`) | Reset v2 is prepared but never executed; `B-02` is required for a dry run. | Do not execute until a staging rehearsal passes. | Operator |
| 3 | MEDIUM | Repository/history/credential cleanup (`R-10`, `SEC-019`) | Legacy repository deletion and read-only-copy string removal are operator-side. | Complete the checklist in `SECURITY_CONTAINMENT_STATUS.md` §9. | Operator |
| 4 | MEDIUM | Leaked-password protection not enabled (`AR-03`) | Approved for production but no management-API token path was available. | Enable Supabase Auth leaked-password protection in the dashboard or via a management token. | Operator |
| 5 | MEDIUM | PostgREST schema cache can go cold (`B-08`, new) | During session 16, ~230 role-scoped functions were temporarily invisible; `reserve_inventory` and checkout calls failed until a management-API `notify pgrst, 'reload schema'` healed them in ~5 s. Storage logs also show `Warp server error: Thread killed by timeout manager`. | Monitor function availability after deploys/cold starts; keep the manual reload runbook; raise with Supabase support if it recurs. | Engineering + Supabase support |
| 6 | MEDIUM | API runtime is unprovisioned | `apps/api` builds, but it has no reachable Postgres credentials in this workspace. | Provision `apps/api/.env` from `.env.example` when the API is needed; do not enable the notification worker before recipient verification. | Operator |
| 7 | MEDIUM | Browser E2E not run | Desktop browser was disconnected; auth was operator-confirmed and AI was verified at the HTTP layer, but UI rendering was not exercised. | Run the web UI smoke pass when a browser is connected: auth, AI bubble, checkout, admin. | Engineering |
| 8 | LOW | Client fixes are local only | No push/deploy was authorized; the live site will receive the gateway fix but not the client auth/AI copy fixes until deployed. | Deploy through the approved pipeline when authorized. | Operator |
| 9 | LOW | AI provider key hygiene | `FANAR_API_KEY` is now a Supabase function secret; it is not in the repo. | Record an owner and rotation date; rotate via `supabase secrets set --env-file`. | Operator |

## Confirmed working after session 16

- Sign-in / sign-up / Google sign-in / email confirmation flow (operator-confirmed).
- Auth redirect allow-list for production and localhost.
- `ai-gateway` deployed, configured, and answering with a real Fanar response and
  catalog tool call.
- Web typecheck, lint (40/40 white-label surfaces), and production build.
- Native typecheck.
- API production build.
- Synthetic residue removed; zero verification counts.

See `SESSION_16_EXECUTION_REPORT.md` and `docs/evidence/session-16/` for details.
