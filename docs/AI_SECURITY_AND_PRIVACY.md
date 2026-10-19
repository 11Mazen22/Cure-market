# AI SECURITY AND PRIVACY

**Date:** 2026-10-18 (session 4) · **Scope:** the `ai-gateway` Edge Function, its clients (`shopper-web`, `shopper-native`, admin page) and the Fanar provider credential.
**Rule applied throughout:** the AI provider key is a **deployment secret**, and customer data is **only ever read through row-level security as the caller**.

---

## 1. Credential handling

| Property | How it is guaranteed |
| :--- | :--- |
| Key exists server-side only | read once from `FANAR_API_KEY` in `ai-gateway/config.ts`; the value never leaves the module |
| Never in a response | `health`/`models` report booleans/counts only; asserted by tests and live smoke check `key-never-in-results` (PASS) |
| Never in logs | every log line is built via `redact.ts#buildEvent`; e2e tests assert no log line contains the key or message content |
| Never in the repo | stored in `supabase/functions/.env.local` (git-ignored); repository scans (`check-white-label.mjs`) also forbid the live project ref and merchant domains |
| Never in the clients | no client module contains a provider URL; the only base URL default (`https://api.fanar.qa`) lives in the edge function config |
| No key-rotation demand | per operator instruction this session, no rotation advice was issued; if the key ever leaks, rotation is the provider-account action, not a code change |

## 2. Data-flow privacy

- **Client → gateway:** the assistant payload contains the user's messages, the
  locale, the surface tag and a small **display-only merchant block** (shop
  names, currency symbols, support phone/WhatsApp/website). No emails, no
  tokens, no order payloads are *sent up* — order/prescription data is fetched
  server-side.
- **Gateway → provider:** system prompt + grounding block + conversation
  history (bounded: ≤ 16 messages, ≤ 12 000 total chars by default). The
  grounding block contains catalog/order facts needed for the answer, not the
  caller's identity.
- **Grounding data provenance:** every commerce fact in a grounded answer
  (price, stock, order status, branch info) originates from a server-side tool
  execution over real store data — the model is instructed to never invent
  such values, and tool handlers exist precisely so the pipeline never needs
  to.
- **Conversation storage:** the gateway is **stateless** in v1 — messages are
  not persisted server-side. A durable conversation/quota ledger is **planned**
  (not written, not applied) and pending operator approval on conversation
  storage (`AI_USAGE_AND_COST_CONTROLS.md` §4).

## 3. Authorization model

| Layer | Enforcement |
| :--- | :--- |
| Function entry | Supabase Edge Function JWT verification (function-level auth enabled) + caller resolution server-side |
| Tools | static registry with access classes: `public` (same as the storefront), `authenticated` (own rows only), `staff` (admin/manager) — re-checked **server-side** on every execution, even for native model tool calls |
| RLS | tool handlers execute with the **caller-scoped** client; RLS applies exactly as it would for that user in the app. The service client is used only for explicitly public, non-sensitive catalog reads |
| Specialist media ops | staff-only in v1 (`403 forbidden` for customers) — protects daily quotas and avoids exposing raw provider endpoints |
| Admin surface | `usage` and registry extras require admin/manager; the admin page itself sits behind the existing role guard |
| Writes | **none** — every registered tool is read-only; the gateway refuses `consequential` tools without an explicit confirmation token, and no such tool is registered |

## 4. Log hygiene (asserted, not assumed)

`redact.ts` guarantees:

- no prompt/completion content, no personal data, no keys in any event;
- identities (user ids, IPs) reduced to a **16-hex-char salted SHA-256
  fingerprint** before leaving the process;
- free text values length-capped (160 chars) and whitespace-collapsed.

Every `chat` outcome emits exactly one structured line
(`event, correlationId, ts, outcome, code?, callerRole, surface, model?,
task?, latencyMs, fallbackUsed, toolCount?`). The e2e suite asserts the
absence of message content and the key in all captured log output
(`supabase/functions/ai-gateway/tests/` — log-privacy tests).

## 5. Abuse and quota protection

- Per-class rate limiting (user / anonymous / admin) with `429` +
  `retryAfterMs`; anonymous callers get the tightest buckets.
- Bounded request size (64 KiB body), bounded history, bounded retrieval
  (≤ 2 tools/request), bounded retries (default 1), bounded fallbacks (≤ 2).
- Daily-quota models (vision `Fanar-Oryx-IVU-2` 20/day; specialist endpoints)
  are never chosen as defaults; vision requires a vision task, specialists are
  staff-only, and the registry encodes each provider-documented limit.

## 6. Medical-safety posture

- The system prompt forbids medical advice, dosage guidance and prescription
  decisions; prescription questions are answered with status/review-process
  facts only (via `get_prescription_status`, own rows, **no clinical
  details**) and always defer to pharmacist review.
- The admin Operating-notes block and the native disclaimer surface the same
  policy to operators and customers.

## 7. Residual risks / open items

| Item | Status |
| :--- | :--- |
| Production deployment of `ai-gateway` | **NOT RUN** — no production deploys authorized this session; the function is repo-complete + test-complete |
| Durable quota ledger | **NOT WRITTEN / NOT APPLIED** — planned only |
| Usage counters durability | in-memory per container (reset on restart) — documented in `AI_USAGE_AND_COST_CONTROLS.md` |
| Live DB writes from AI | none — no migrations, no grants, no RLS changes applied |

## 8. Verification map

| Claim | Evidence |
| :--- | :--- |
| Key never in responses | live smoke `key-never-in-results` PASS; unit tests on `errors.ts`/`fanar.ts` |
| Key/content never in logs | e2e log-privacy assertions (green) |
| Tools enforce access classes | unit tests: “access classes gate tools per caller”, “toolsForCaller mirrors the access matrix” |
| Caller-scoped RLS execution | `tools-handlers.ts` uses the resolved caller client; e2e tool/media gating tests |
| No client→provider path | code review of the three client service modules; provider base URL only in `config.ts` |
