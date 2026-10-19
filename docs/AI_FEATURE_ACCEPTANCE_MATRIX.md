# AI FEATURE ACCEPTANCE MATRIX

**Date:** 2026-10-18 (session 4) · **Legend:** `PASS` = verified in this workspace · `NOT RUN` = not executed (reason given) · `BLOCKED` = cannot proceed in this environment · `UNVERIFIED` = claimed but not independently checked

Scope: every AI deliverable of this session, against the master-prompt requirements
(real Fanar AI platform, gateway-only traffic, Auto mode with **all** models
registered, honest availability).

---

## A. Gateway (server)

| # | Requirement | Status | Evidence |
| :- | :--- | :--- | :--- |
| A-01 | Single server-side entry for all AI traffic | **PASS** | `supabase/functions/ai-gateway/index.ts` — actions `chat/models/health/usage/tool/media`; 3 client surfaces call it via `functions.invoke` |
| A-02 | Provider key server-side only | **PASS** | `config.ts` reads `FANAR_API_KEY`; live smoke `key-never-in-results` PASS; log-privacy e2e asserts |
| A-03 | Auto mode — no user model picker, anywhere | **PASS** | clients send no model field (native test asserts `body.model === undefined`); routing decided in `router.ts` |
| A-04 | **ALL documented models registered** (chat, vision, tools, translation, moderation, poetry, image, TTS, STT, validate, deep research) | **PASS** | `registry.ts` — 23 entries; admin page renders all with availability badges |
| A-05 | Evidence-based availability — only live-verified models routable | **PASS** | probe JSON verdicts seeded; runtime refresh cannot upgrade without evidence; 14/23 routable |
| A-06 | Unauthorized models stay registered + visible **with the reason** | **PASS** | `not_authorized` × 5 with `availabilityDetail`; shown in `/admin/ai` registry table |
| A-07 | Deterministic retrieval (rule-based intent + bounded tools) | **PASS** | `intent.ts` + `tools.ts` + `tools-handlers.ts`; tool-plan tests green |
| A-08 | Grounded commerce facts (no invented prices/stock/orders) | **PASS** | tools execute against caller-scoped DB; prompts instruct grounding; `num()` null-safety bug found+fixed by tests |
| A-09 | Bounded fallback (same task class only) | **PASS** | `router.ts` max 2 fallbacks; e2e fallback test asserts `fallbackUsed` |
| A-10 | SSE streaming with pre-stream fallback | **PASS** | `index.ts` streaming path; e2e streaming test green |
| A-11 | Native tool-calling path shipped, OFF by default | **PASS** | registry allowlist + strict arg validation + `AI_ENABLE_NATIVE_TOOLS=false`; activation requires an authorized tool model |
| A-12 | Rate limiting per caller class | **PASS** | `ratelimit.ts`; e2e rate-limit test (429 + `retryAfterMs`) |
| A-13 | Privacy-safe logging | **PASS** | `redact.ts`; e2e log-privacy assertions (no content, no key) |
| A-14 | Correlation ids on every response | **PASS** | `correlationId` field + `x-ai-correlation-id` header; asserted in smoke + tests |
| A-15 | Full gateway test suite | **PASS** | `npm run test:ai-gateway` — **117/117** (102 unit + 15 e2e) |
| A-16 | Live provider integration proof | **PASS** | adapter smoke 6/6 live (`docs/evidence/ai/fanar-adapter-smoke-2026-10-18.json`) |

## B. Shopper web

| # | Requirement | Status | Evidence |
| :- | :--- | :--- | :--- |
| B-01 | Assistant widget (storefront) | **PASS** | `src/app/components/AiAssistantFloat.tsx`, mounted in `layout.tsx` |
| B-02 | Feature-flagged (`enableAiAssistant`), hidden when unconfigured | **PASS** | design-tokens default + `VITE_MERCHANT_ENABLE_AI_ASSISTANT`; widget renders honest errors |
| B-03 | Admin AI Operations page (health, usage, full registry) | **PASS** | `src/app/admin/AiOperationsPage.tsx`; routed at `/admin/ai` under `ManagerAndAbove`; nav section added |
| B-04 | One audited client service | **PASS** | `src/services/aiAssistantApi.ts` |
| B-05 | No `console.*` in new web code | **PASS** | `node scripts/check-no-console.mjs` exit 0 |
| B-06 | White-label gate clean | **PASS** | `node scripts/check-white-label.mjs` — all strict surfaces PASS |
| B-07 | Typecheck clean | **PASS** | `npm run typecheck` exit 0 |
| B-08 | Production build includes the new surfaces | **PASS** | `npm run build` exit 0 (chunk `AiOperationsPage-*.js` emitted) |
| B-09 | Streaming adopted by the web widget | **NOT RUN (planned)** | widget uses non-streaming `functions.invoke` in v1; the gateway already supports SSE (documented in the architecture doc) |

## C. Shopper native

| # | Requirement | Status | Evidence |
| :- | :--- | :--- | :--- |
| C-01 | Assistant service (gateway client, `surface: "native"`) | **PASS** | `src/features/assistant/api.ts` |
| C-02 | Assistant chat screen | **PASS** | `src/features/assistant/AssistantChatScreen.tsx`; route `app/(customer)/assistant.tsx` |
| C-03 | Entry points (home header + profile) | **PASS** | `DeliveryHeader.tsx` sparkles action; profile Support section row (both flag-gated) |
| C-04 | Localized copy in both languages (ar/en key parity) | **PASS** | `assistant.*` namespace; `check-i18n-coverage.mjs` exit 0 (1325 keys, sets match) |
| C-05 | Honest error states + retry (failed turn restored to input) | **PASS** | `describeAssistantError` localized copy; unit tests for all error mappings |
| C-06 | Native Jest suites kept green (incl. new service suite) | **PASS** | **13/13 suites, 173/173 tests** (was 12/12, 162 — added 11 tests) |
| C-07 | App + test typechecks clean | **PASS** | `tsc --noEmit` and `tsc -p tsconfig.test.json` both exit 0 |
| C-08 | No `console.*` in native additions | **PASS** | native `check-no-console.mjs` exit 0 |
| C-09 | Feature flag plumbed natively | **PASS** | `EXPO_PUBLIC_MERCHANT_ENABLE_AI_ASSISTANT` in `config/merchantConfig.ts` |

## D. Documentation

| # | Requirement | Status | Evidence |
| :- | :--- | :--- | :--- |
| D-01 | `AI_ROUTING_ARCHITECTURE.md` | **PASS** | this docs set |
| D-02 | `AI_PROVIDER_INTEGRATION_REPORT.md` | **PASS** | probe verdicts + smoke + error shapes |
| D-03 | `AI_SECURITY_AND_PRIVACY.md` | **PASS** | credential model, RLS usage, log hygiene, medical safety |
| D-04 | `AI_FEATURE_ACCEPTANCE_MATRIX.md` | **PASS** | this file |
| D-05 | `AI_USAGE_AND_COST_CONTROLS.md` | **PASS** | quotas, limits, ledger plan |
| D-06 | `PROJECT_MASTER_STATUS.md` updated | **PASS** | §1/§2/§3/§6/§7 updated with the AI platform rows and gate results this session |
| D-07 | Session report | **PASS** | `SESSION_4_EXECUTION_REPORT.md` |

## E. Not executed / blocked (honest)

| # | Item | Status | Why |
| :- | :--- | :--- | :--- |
| E-01 | Production deploy of `ai-gateway` | **NOT RUN** | no production deploys authorized this session; repo + tests complete |
| E-02 | Edge Function deploy verification against live project | **NOT RUN** | same; live project remains read-only |
| E-03 | Durable conversation/quota ledger | **NOT WRITTEN / NOT APPLIED** | planned only; pending operator approval on conversation storage |
| E-04 | Live end-to-end journey through the deployed gateway | **BLOCKED** | depends on E-01; blocked by the standing no-deploy rule |
| E-05 | Deep-research model live probe | **NOT RUN** | daily-quota conservation; model stays `not_probed` |
| E-06 | Tool/agentic models authorized | **BLOCKED (provider-side)** | account answers 422/403; platform keeps them registered + visible with reason |
| E-07 | Backup/restore (`B-01`) and staging (`B-02`) prerequisites | **BLOCKED** | carried over from prior sessions, unchanged |
