# AI USAGE AND COST CONTROLS

**Date:** 2026-10-18 (session 4) · **Scope:** how AI spend/quotas are bounded, what is measured, and what is honestly **not** yet durable.
**Design rule:** the platform's limits are **defense in depth in front of the provider's own limits** — Fanar's per-model quotas are the hard ceiling; the gateway's limits exist so a single caller can never exhaust them.

---

## 1. Provider-side limits (the real ceiling)

From the provider's documented rate-limit table (encoded per model in
`registry.ts`):

| Class | Provider limits | Consequence for routing |
| :--- | :--- | :--- |
| Chat models (S-1-7B, C-1, C-2-27B, Fanar, Sadiq, Islamic-RAG) | ~50 rpm each | cheap to route freely; priority-ordered |
| Vision (`Fanar-Oryx-IVU-2`) | **20 requests/day** | selected only for `needsVision` tasks; never a default |
| Specialist endpoints (translate, moderate, image, TTS, STT, poem, tokens) | per-endpoint daily quotas | **staff-only in v1** (customers get `403`), protecting the merchant's own operations |
| Validation (`Fanar-Sadiq-2-Validate`) | unauthorized | not callable at all |

Auto routing additionally reserves daily-quota models: the router refuses to
pick a `rpd`-class model for an interactive chat default when rpm-class models
are eligible.

## 2. Gateway-side controls (in front of the ceiling)

| Control | Default | Env | Notes |
| :--- | :--- | :--- | :--- |
| Per-user rate limit | 12 rpm / 150 rpd | `AI_USER_RPM` / `AI_USER_RPD` | token buckets keyed by salted caller identity |
| Anonymous limit | 6 rpm / 60 rpd | `AI_ANON_RPM` / `AI_ANON_RPD` | the tightest class; storefront visitors before sign-in |
| Admin limit | 30 rpm / 400 rpd | `AI_ADMIN_RPM` / `AI_ADMIN_RPD` | staff tooling headroom |
| Max output tokens | 1 024 | `AI_CHAT_MAX_TOKENS` | clamped 64–4 096 |
| Max history | 16 messages · 4 000 chars/message · 12 000 total | `AI_MAX_MESSAGES` etc. | history trimmed oldest-first (`trimHistory`) |
| Context block | ≤ 6 000 chars | `AI_CONTEXT_MAX_CHARS` | grounding is snippets, not table dumps |
| Request body | 64 KiB | fixed | rejects oversized payloads before any provider call |
| Retrieval tools per request | ≤ 2 | fixed | deterministic plan (`intent.ts`) |
| Provider retries | 1 | `AI_MAX_RETRIES` | exponential backoff 600 ms base, 8 s cap |
| Fallback models | ≤ 2 | fixed | same task class only |
| Timeouts | 45 s request / 120 s stream | `AI_REQUEST_TIMEOUT_MS` / `AI_STREAM_TIMEOUT_MS` | no runaway bills from hung calls |
| Specialist ops | staff-only | fixed (v1) | `media` action returns `403` for non-staff |

Every limit has a safe default and is clamped on read (`config.ts`) — a
misconfigured deployment degrades to *tighter* behavior, never unlimited.

## 3. What is measured (and where)

In-memory counters in the gateway container (`index.ts` usage object), exposed
via `action: "usage"` to admin/manager and drawn live on `/admin/ai`:

- chat: `requests`, `ok`, `errors`, `fallbackUsed`, `tokensIn`, `tokensOut`
- breakdowns: `byModel`, `byTask`, `toolCalls`
- operational: `rateLimitBuckets` (active bucket count), `registryRefreshedAt`,
  `lastProbe`

**Honest limitation:** these counters are **per container and reset when the
function restarts**. They are useful for live operations (is the assistant
healthy? is fallback firing? which task classes consume quota?), not for
month-end accounting. The admin page states this in plain language.

## 4. Durable ledger — planned, NOT written or applied

A durable quota/conversation ledger is **planned** as a forward migration but
has **not been written or applied** — it is pending operator approval on
conversation storage (same posture as all DB changes in this program: no live
migrations without authorization). Until it exists and the gateway writes to
it:

- cross-container quota accounting is **UNVERIFIED**,
- conversation persistence is **OFF** (stateless gateway — a privacy feature
  as much as a limitation),
- the provider's own per-model limits remain the enforcement boundary.

## 5. Operator runbook (current, in-memory era)

| Situation | Action |
| :--- | :--- |
| Provider key missing/rotated | set `FANAR_API_KEY` on the functions service; `action: "health"` flips `configured` back to true; no code change |
| A model should stop being used | add to `AI_DISABLED_MODELS` (registry keeps it visible as `disabled`) |
| Fanar grants access to a formerly-unauthorized model | add to `AI_FORCE_ENABLE_MODELS` OR rely on the next `GET /v1/models` refresh; no code change |
| Rate-limit tuning | env vars in §2; redeploy function; values are clamped |
| Vision quota exhausted | expected — vision is task-gated and 20/day; the assistant returns an honest fallback/no-eligible error rather than burning other classes |
| Suspected abuse | rate-limit buckets are keyed by salted identity hashes; correlate via `correlationId` in logs (content is never logged) |

## 6. Cost expectations (honest framing)

- Provider billing terms are per-endpoint and outside this repo; the platform
  cannot state a currency number it has not seen. What it *does* guarantee is
  the bounding behavior above — bounded tokens, bounded history, bounded
  tools, bounded retries, bounded fallbacks, and hard timeouts.
- The expensive-by-design items (image generation ~3.3 s, poetry ~16.7 s,
  translation, TTS/STT) are **staff-only** in v1 — they cannot be triggered by
  shopper traffic at all.
- The interactive default set (S-1-7B ≈ 0.75 s, C-2-27B ≈ 0.53 s in live
  probes) is the low-cost path Auto prefers; `Fanar-Sadiq`/`Islamic-RAG`
  (~2.5 s, reference-style) is never a commerce default.

## 7. Verification

| Claim | Evidence |
| :--- | :--- |
| Limits enforced with 429 + retryAfterMs | e2e rate-limit test (`AI_ANON_RPM=2`, green) |
| Retries/fallbacks bounded | e2e fallback test (`AI_MAX_RETRIES=0` variant, green) |
| Staff-only specialist ops | e2e tool/media gating tests (green) |
| Usage counters exposed + accurate shape | unit tests on usage increments + admin page field mapping |
| No key/content in logs or responses | log-privacy e2e + live smoke `key-never-in-results` |
| Provider daily-quota classes reserved | routing unit tests (rpd-class models never chosen as interactive defaults) |
