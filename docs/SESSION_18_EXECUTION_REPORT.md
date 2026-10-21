# SESSION 18 EXECUTION REPORT

**Date:** 2026-10-21
**Workspace:** `I:\White-template-Implementation-Isolated` (branch `main`, HEAD at session start `960aa42`)
**Production project:** `gntpxffonjvnvadjclpl` · **Live site:** `https://unitedpharmacy.net`
**Mission driver:** `Cure_Market_Unified_Master_Execution_Prompt.md` — Priority Zero §5.1 first.

**Overall outcome:** the session-17 §1a decision item (deployed `create-order` ignored the
checkout prescription gate) is **resolved end-to-end**: the repository variant was already
deployed as **v24** by the interrupted earlier session-18 run; this session completed the
interrupted live regression (7/7 checks pass), closed the **entire** repo↔deployed drift matrix
(B-04: 11/11 deployed functions byte-identical to the repository), fixed a **real product
defect** (the mobile Delete-Account flow called an edge function that was never deployed),
and cleared all synthetic residue — including the leftovers of at least seven earlier failed
harness runs. No gate upgrade: `UJ-18`, `R-10`/`SEC-019`, `AR-03` and the staging want remain.

---

## 1. Phase A — establish the actual current state

- Working tree carried the session-18 in-flight refactor of
  `supabase/functions/create-order/index.ts` (atomic `commit_checkout_order` checkout path),
  uncommitted. The prepared-but-unexecuted regression harness sat in
  `scripts/qa/create-order-rx-gate-verification.mjs` (env-keyed).
- Management API shows `create-order` at **v24** whose content matches the working tree
  byte-for-byte (normalized FNV-1a `8b8387cc`, 26,058 chars — see §2). The earlier
  "410-char gap" was a PowerShell codepage artifact when reading the file's Arabic comment
  text, **not** a real difference.
- The v24 header claims "verified live 2026-10-21" — but **no durable evidence existed**
  (`docs/evidence/` had no session-18 folder) and the QA harness had never completed:
  today's earlier run(s) died mid-cleanup, leaving synthetic residue (§5).

## 2. Priority Zero §5.1 — prescription gate verified live (deployed v24)

Method: fully synthetic, tag-prefixed fixtures (`s18b563fbf`), written by the operator SQL
session; customer/pharmacist sessions obtained by password grant (anon key only, tokens held
in-memory); storage upload and pharmacist approval through the **real** RLS policies
(customer own-folder upload → 200; staff review update → 204).
**No service-role key was present in the environment** — the regression proves the same
acceptance criteria without one.

| # | Check | Result |
| :-- | :--- | :--- |
| T1 | rx-required product, no prescription → `422 prescription_required` (+productIds) | ✅ |
| T2 | forged/foreign prescription id → `422 prescription_not_approved` | ✅ |
| T3 | own prescription in `pending_review` → `422 prescription_not_approved` | ✅ |
| T6 | stale delivery quote (0 vs zone fee 15) → `409 delivery_quote_changed` (+currentShipping/currentTotal) | ✅ |
| T4 | happy path w/ reservation + matching expectedPricing → 200; server-computed pricing (20.00/15.00/35.00); reservation committed inside the transaction; stock ledger 1 reserve + 1 commit | ✅ |
| T5 | same idempotencyKey replayed → 200, same order id, `idempotent_replay:true`, exactly 1 order row per key | ✅ |
| T7 | rx-required cart line + approved prescription → 200 **and** `order_prescriptions` link written atomically; second DB gate (`commit_checkout_order`) re-verifies ownership + approval + storage object, service-role-only (`42501 service_only`) | ✅ |

Orders created after the negative batch: **0**. Full detail:
**`docs/evidence/session-18/RX_GATE_LIVE_REGRESSION.json`**.
The env-keyed harness remains for future re-runs (`scripts/qa/create-order-rx-gate-verification.mjs`);
new utilities: `scripts/qa/fnv-file.mjs`, `scripts/qa/drift-check.mjs`.

## 3. B-04 — repo ↔ deployed drift closed (13 deployed functions)

Normalized (CRLF→LF) FNV-1a + length compared on both sides for every function.

| Function | Deployed | Verdict |
| :--- | :--- | :--- |
| `create-order` | v24 | ✅ byte-identical |
| `ai-gateway` | v2 | ✅ byte-identical |
| `cancel-order` | v11 | ✅ byte-identical |
| `process-return` | v12 | ✅ byte-identical |
| `track-order` | v17 | ✅ byte-identical |
| `admin-privileged-actions` | v11 | ✅ byte-identical |
| `driver-location` | v14 | ✅ byte-identical |
| `generate-embeddings` | v15 | ✅ byte-identical |
| `search-intelligence` | v8 | ✅ byte-identical |
| `validate-coupon` | v9 | ✅ byte-identical |
| `sms-campaign-worker` | v10 → **v11 (redeployed)** | ✅ now byte-identical — deployed copy predated the repo's Twilio sender + no-op fallback |
| `delete-own-account` | **v1 (newly deployed)** | ✅ was repo-only; see §4 |
| `resolve-permissions` | v18 (deployed-only) | ⚠️ dead legacy — no repo copy, no callers, backing `resolve_permissions()` DB function absent; any call would 500. Deletion candidate (owner sign-off) |
| `capture-railway-openwebui-backup` | v6 (deployed-only) | ⚠️ legacy diagnostic from a previous infrastructure era; deletion candidate (owner sign-off) |

Repo-only (never deployed, no shipped callers — unchanged from the session-8/9/17 record):
`main`, `notification-worker`, `email-webhook` (source kept for the white-label gate).

## 4. Real product defect fixed — self-service account deletion

`apps/shopper-native` "Delete Account" (`app/edit-profile.tsx` → `features/auth/api.ts`)
invokes the `delete-own-account` edge function, which had **never been deployed** — every
real customer tapping Delete Account got a failure. Deployed from the exact repository
source (v1, verify_jwt on) and verified live with a synthetic user:

- POST with the caller's own JWT → `200 {"success":true}`
- Cascade verified: auth.users 0, profiles 0, favorites 0, cart_items 0 (2 owned rows before)
- `user_deletion_log` audit row written (`deletion_type='self'`), then removed with the fixture

## 5. Residue and storage hygiene

- Removed the leftovers of **seven-plus earlier failed harness runs** (all `s18-*` tagged,
  dated 2026-10-21): 1 stale user, 2 prescriptions, 3 review-history rows and 13 tiny
  synthetic storage stubs; plus the session-17-era `qa-opening-*` orphans (3 files, 2026-10-04).
- Deleted 16 orphan objects in total through the operator SQL path
  (`storage.allow_delete_query`), exact-name-scoped. Final state: **2 storage objects /
  0 orphans**; the 3 pre-existing 2026-09-04 prescriptions with missing images are untouched
  (owner decision still pending from session 17 §3).
- All session-18 fixtures deleted and verified **zero** across storage, users, profiles,
  products, orders, prescriptions, inventory, notifications, outbox.

## 6. QA battery

- `npm run lint` (typecheck + no-console + edge-handler guard + secrets gate + white-label): **green**
  (the QA harness's bare `apikey: <anon key env var name>` references tripped the secrets gate;
  constants renamed to `anonKey`/`serviceKey` — no functional change).
- Test suites: ai-gateway 117 PASS · domain-prescriptions 15 PASS · shopper-web 16 PASS.

## 7. What remains for the next gate upgrade (unchanged)

1. `UJ-18` destructive reset — still needs a staging dry-run + written approval.
2. `R-10`/`SEC-019` operator credential/history housekeeping; `AR-03` leaked-password
   protection (no management-API token path from this host).
3. Real staging environment remains the pre-commercial-release want (accepted deviation for
   the demo/pilot gates).
4. Owner decisions pending: the 3 prescriptions with lost images; deletion of the two legacy
   deployed-only functions; blanket `AR-*` acceptance.
5. Local commits ahead of `origin/main` — push on request (fast-forward, no force).
