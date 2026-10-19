# AI ROUTING ARCHITECTURE

**Status:** implemented in `supabase/functions/ai-gateway/` (uncommitted in this workspace) · **Date:** 2026-10-18 (session 4)
**Scope:** how AI requests are served — one gateway, Auto mode only, evidence-based routing.

---

## 1. One door for all AI traffic

```
shopper-web (browser)      shopper-native (Expo)      admin panel (browser)
        │                          │                          │
        └──────────────┬───────────┴──────────────┬───────────┘
                       ▼                          ▼
            POST supabase.functions.invoke("ai-gateway", { action, ... })
                       │            (caller JWT forwarded; body carries
                       │             surface: storefront | native | admin)
                       ▼
              ┌──────────────────────────────┐
              │         ai-gateway           │  Edge Function (self-hosted
              │  key held server-side only   │  edge-runtime compatible;
              │  FANAR_API_KEY env           │  entry: Deno.serve)
              └──────────────┬───────────────┘
                             ▼
                   https://api.fanar.qa   (Fanar / QCRI)
```

Rules enforced by construction:

- **No client ever talks to Fanar.** The browser and the app only know
  `ai-gateway`; the provider key exists only in the function's environment
  (`FANAR_API_KEY`, read once in `config.ts`, never echoed — see
  `AI_SECURITY_AND_PRIVACY.md`).
- **No model picker anywhere.** Clients send `{ action: "chat", messages,
  locale, surface, merchant }` — never a model id. The routing decision is a
  server concern (`router.ts`), surfaced to the caller only as route metadata
  in the response.
- **All five client entry points are one service module per app**
  (`apps/shopper-web/src/services/aiAssistantApi.ts`,
  `apps/shopper-native/src/features/assistant/api.ts`) so there is exactly one
  code path to audit.

## 2. Gateway actions

| Action | Who | Purpose |
| :--- | :--- | :--- |
| `chat` | everyone (anonymous allowed, tighter limits) | assistant pipeline (below) |
| `models` | everyone; staff get extra fields | registry view — every registered Fanar model + evidence-based availability |
| `health` | everyone (no secrets) | provider configured? routable model count, last probe |
| `usage` | admin / manager | in-memory usage counters (see `AI_USAGE_AND_COST_CONTROLS.md`) |
| `tool` | per tool access class | explicit tool execution for confirmation flows |
| `media` | **staff only in v1** | specialist endpoints: translate, moderate, image, poem, tokens, TTS, STT, Sadiq validation |

## 3. The `chat` pipeline (deterministic-first)

Implemented in `index.ts` (`handleChat`), composed of pure modules:

1. **Validate** — body size cap (64 KiB), `action` allowlist, message count /
   per-message chars / total chars limits, locale ∈ {ar, en}, surface
   allowlist (`types.ts`, `config.ts` clamps).
2. **Resolve caller** — JWT → user id + role via the caller-scoped supabase
   client; anonymous callers are a distinct, rate-limited class. The
   `x-ai-surface` body field is restricted to `storefront | native | admin`.
3. **Rate limit** — per-caller-class buckets (`ratelimit.ts`):
   user 12 rpm / 150 rpd, anonymous 6 rpm / 60 rpd, admin 30 rpm / 400 rpd
   (all env-tunable, clamped). Exceeding returns `429 rate_limited` with
   `retryAfterMs`.
4. **Deterministic retrieval planning** — `intent.ts` classifies the message
   with **rule-based** intent (order / prescription / branches / catalog /
   staff metrics) and produces a bounded tool plan (max 2 tools). This is
   deliberate: the tool-capable Fanar models are *not authorized* on this
   account (§5), so retrieval must never depend on a model choosing tools.
5. **Execute retrieval** — `tools-handlers.ts` runs each planned tool with the
   **caller-scoped** client (RLS applies as the caller) or, only for public
   catalog reads, the service client. Handlers are read-only in this release.
6. **Ground** — `prompts.ts` builds a system prompt + grounding block from tool
   results: real prices, stock, order states. The model is instructed to use
   only grounded figures for commerce facts and to defer medical questions to
   the pharmacist.
7. **Route (Auto)** — `router.ts` picks the primary model and up to **2
   fallbacks** from the registry, based on: availability state → task/kind
   match → required capabilities → rate-limit class → priority → deterministic
   tie-break. No eligible candidate ⇒ honest `no_eligible_model` error.
8. **Call provider** — `fanar.ts` (chat/completions, streaming and
   non-streaming), with bounded retries (default 1, `AI_MAX_RETRIES`) and
   exponential backoff. A failed primary falls through to the next candidate
   only on retryable provider failures; the response reports
   `route.fallbackUsed`.
9. **Normalize + log** — response shape (`reply`, `route`, `tools`,
   `correlationId`), `x-ai-correlation-id` / `x-ai-model` headers, and a single
   structured log line carrying **counts, ids and timings only** — never
   message content, never the key (`redact.ts`; asserted by tests).

Streaming (`stream: true`) uses SSE passthrough with a **pre-stream fallback**:
the model attempt happens before any bytes are flushed, so fallback still
works; once the first token has shipped, a mid-stream provider failure is
surfaced, not silently restarted mid-answer.

## 4. The registry — evidence-based availability

`registry.ts` registers **all 23 documented Fanar models** (chat, vision,
tool/agentic, translation, moderation, poetry, image, TTS, STT, validation,
deep research). Each carries:

- `capabilities[]` (used by Auto to satisfy `needsVision`/`needsTools`),
- provider-documented `rateLimit` (e.g. the vision model's 20/day),
- `priority` within its task class,
- `availability` with the **evidence verdict**:

| availability | meaning | routable by Auto |
| :--- | :--- | :--- |
| `available` | a live request with this account succeeded (probe evidence) | ✅ yes |
| `not_authorized` | provider answered 422 “Model not authorized” / 403 | ❌ no — **stays registered and visible with the reason** |
| `not_probed` | documented by the provider, not exercised yet (quota conservation) | ❌ no |
| `disabled` | operator-disabled via `AI_DISABLED_MODELS` | ❌ no |

A runtime refresh (`refreshAvailability`, 5-minute TTL) reconciles the seeded
verdicts against `GET /v1/models` and an explicit `AI_FORCE_ENABLE_MODELS`
allowlist — the only ways a model state may be *upgraded*; nothing is ever
flipped to “available” without provider evidence. When Fanar grants access to
a currently-unauthorized model, it becomes routable with no code change.

Current registry state (2026-10-18): **23 registered · 14 routable** — 7 chat
(including the vision model), 7 specialist endpoints; 5 registered-but-
unauthorized (tools/agentic/Sadiq-2 chat+validate); 4 not probed
(Sadiq-TTS-1, STT-LF-1, Aura-Transcribe, Sadiq-2-DeepResearch).

## 5. Why retrieval is deterministic, not “agentic”

The provider account is **not authorized** for any tool-calling chat model
(verified live: `Fanar-2.0-Tools`, `Fanar-Agentic`, `Fanar-Sadiq-Agentic`,
`Fanar-Sadiq-2` → 422/403). Claiming an agent loop would be dishonest, so v1:

- performs retrieval **before** the model call, driven by rules — bounded,
  testable, no quota surprises;
- still ships the native tool-calling path (registry allowlist, strict arg
  validation, max 3 calls, max 2 rounds) behind `AI_ENABLE_NATIVE_TOOLS=false`
  so it activates the moment an authorized tool model appears;
- keeps every tool read-only; a future write tool requires
  `consequential: true` **and** an explicit confirmation token — the gateway
  refuses to execute it otherwise.

## 6. Failure vocabulary (what clients see)

| Condition | Status | Gateway error code | Client copy (both locales) |
| :--- | :--- | :--- | :--- |
| key absent | 503 | `not_configured` | “assistant not enabled on this deployment” |
| over quota | 429 | `rate_limited` (+`retryAfterMs`) | “too many requests — try again shortly” |
| no eligible model | 503 | `no_eligible_model` | “no model currently available — try rephrasing” |
| model not authorized | 422→ | `model_not_authorized` | mapped to a generic retry copy |
| provider timeout | 504 | `timeout` | “took too long — try again” |
| bad provider payload | 502 | `bad_response` | “answer could not be read” |

Clients map these to typed errors (`AiAssistantError` / `AssistantError`) and
localized strings — never raw provider payloads.

## 7. Surfaces

| Surface | Entry point | Notes |
| :--- | :--- | :--- |
| storefront | floating assistant widget (`AiAssistantFloat.tsx`), flag-gated | hides when unconfigured; honest inline errors |
| native | assistant screen (`features/assistant/AssistantChatScreen.tsx`), route `/(customer)/assistant`; header + profile entries | same service contract, `surface: "native"` |
| admin | AI Operations page (`/admin/ai`) | read-only: health, usage, full registry incl. unauthorized models + reasons |

All three share the same gateway actions. Admin surface is deliberately
**read-only** — no settings writes from a browser in v1; routing and quotas
are server-side configuration.

## 8. Test coverage of the routing core

`npm run test:ai-gateway` — **117 tests green** (102 unit + 15 e2e) covering:
validation limits, rate limiting, intent→tool planning, tool access matrix,
argument validation, routing decisions (incl. no-eligible-model), bounded
fallback, SSE streaming with pre-stream fallback, tool/media staff gating,
telemetry counters and the log-privacy assertions (no message content, no key
in any log line, no key in any response).
