# AI PROVIDER INTEGRATION REPORT — Fanar (QCRI)

**Date:** 2026-10-18 (session 4) · **Provider base:** `https://api.fanar.qa` · **Status:** `INTEGRATED — EVIDENCE-BACKED`
**Evidence:** `docs/evidence/ai/fanar-live-probe-2026-10-18.json` (22 live probes) · `docs/evidence/ai/fanar-adapter-smoke-2026-10-18.json` (adapter smoke 6/6)

---

## 1. What was built

- **Credential handling:** the account key lives **only** in
  `supabase/functions/.env.local` (git-ignored) under `FANAR_API_KEY`; a real
  deployment reads it from the functions service environment. It is read once
  in `config.ts`, never logged, never returned, never in the repo.
- **Adapter:** `supabase/functions/ai-gateway/fanar.ts` — chat completions
  (JSON + SSE streaming), `GET /v1/models`, translation, moderation, poetry,
  image generation, TTS, STT, voices, tokenization, validation and deep
  research endpoint builders/normalizers.
- **Live smoke script:** `scripts/ai/fanar-adapter-smoke.mjs`
  (`npm run smoke:ai-fanar`) re-runs a real end-to-end adapter check against
  the provider with the configured key, writing a dated JSON evidence file.
- **Registry:** all 23 documented models registered with per-model live
  verdicts (see `AI_ROUTING_ARCHITECTURE.md` §4 and §3 below).

## 2. Adapter smoke — 6/6 PASS (live, 2026-10-18T20:09Z)

| Check | Verdict | Detail |
| :--- | :--- | :--- |
| `listModels` | PASS | HTTP 200 in 500 ms — **13** models listed by the provider |
| `chatCompletion` | PASS | HTTP 200 in 739 ms (default model Fanar-S-1-7B) |
| `streamChatCompletion` | PASS | HTTP 200, SSE deltas received, 906 ms |
| `unauthorized-model-classification` | PASS | 422 on `Fanar-2.0-Tools` mapped to `model_not_authorized` (508 ms) |
| `auth-failure-classification` | PASS | 401 mapped to `auth_failed` (607 ms) |
| `key-never-in-results` | PASS | the key appears in **no** response/error payload captured by the smoke |

## 3. Live probe verdicts (2026-10-18T19:58Z) — 22 probes

### 3.1 Available chat models (routable)

| Model | HTTP | Latency | Provider model echoed |
| :--- | ---: | ---: | :--- |
| `Fanar-S-1-7B` | 200 | 750 ms | `/fanar/Fanar-S-1-7B-20241231` (normalized by adapter) |
| `Fanar-C-1-8.7B` | 200 | 794 ms | `fanar-c-1-9b` |
| `Fanar-C-2-27B` | 200 | 529 ms | `Fanar-C-2-27B` |
| `Fanar` (alias) | 200 | 770 ms | routes server-side to `Fanar-C-2-27B` |
| `Fanar-Sadiq` | 200 | 2 501 ms | `Fanar-Sadiq` (reference-style Q&A; never a commerce default) |
| `Islamic-RAG` | 200 | 2 604 ms | `Fanar-Sadiq` |
| `Fanar-Oryx-IVU-2` (vision) | 200 | 451 ms | `qwen-vl` · **20 requests/day** — vision only |

> The response `model` field frequently differs from the request (aliases,
> date-stamped ids, backend names). The adapter normalizes this rather than
> trusting it — asserted in tests.

### 3.2 Registered but NOT AUTHORIZED (5) — kept visible with the reason

| Model | HTTP | Provider answer | Handling |
| :--- | ---: | :--- | :--- |
| `Fanar-2.0-Tools` | 422 | “Model not authorized” | registered, `not_authorized`, not routable |
| `Fanar-Agentic` | 422 | “Model not authorized” | same |
| `Fanar-Sadiq-Agentic` | 422 | “Model not authorized” | same |
| `Fanar-Sadiq-2` | 422 | “Model not authorized” | same |
| `Fanar-Sadiq-2-Validate` | 403 | `invalid_authorization` | same |

These cannot be made to work from the client side — authorization is a
provider/account decision. When Fanar grants access, the next registry refresh
makes them routable with **no code change**. Until then, Auto never selects
them and the admin page shows exactly why.

### 3.3 Available specialist endpoints (7 verified)

| Endpoint | Probe label | HTTP | Latency |
| :--- | :--- | ---: | ---: |
| Shaheen Translate | `translate:Fanar-3.0-Shaheen-Translate` | 200 | 429 ms |
| Shaheen MT-1 | `translate:Fanar-Shaheen-MT-1` | 200 | 909 ms |
| Guard-2 (moderation) | `moderation:Fanar-Guard-2` | 200 | 322 ms |
| Diwan (poetry) | `poem:Fanar-Diwan` | 200 | 16 694 ms (**slow by design**) |
| Oryx-IG-2 (image) | `image:Fanar-Oryx-IG-2` | 200 | 3 314 ms |
| Aura TTS-2 | `tts:Fanar-Aura-TTS-2` | 200 | 1 267 ms |
| Aura STT-1 | `stt:Fanar-Aura-STT-1` | 200 | 730 ms |
| Voices list | `voices:list` | 200 | 476 ms |
| Tokenization | `tokens:Fanar-S-1-7B` | 200 | 374 ms |

All are exposed via the gateway's `media` action — **staff-only in v1** to
protect per-day quotas (`AI_USAGE_AND_COST_CONTROLS.md`).

### 3.4 NOT PROBED (4) — documented, no live evidence

`Fanar-Sadiq-TTS-1`, `Fanar-3.0-Aura-Transcribe`, `Fanar-Aura-STT-LF-1`,
`Fanar-Sadiq-2-DeepResearch` (the deep-research probe was deliberately skipped
to conserve the daily quota; it returned no verdict and stays `not_probed`).

They remain **registered** so operators see the full catalog; Auto treats
`not_probed` as not routable.

## 4. Provider error shapes observed (and how they are handled)

| Shape | Example | Mapping |
| :--- | :--- | :--- |
| FastAPI-style validation error | `422 {"detail":[{"msg":"Model not authorized"}]}` | `model_not_authorized` → 422 to caller |
| Flat error object | `{"error":{"code":"unprocessable","message":"Model not authorized","status":422}}` | same |
| Invalid key | `401` / `403 invalid_authorization` | `auth_failed` — surfaced as a deployment health problem, never a user error |
| Success with alias `model` field | `"model": "/fanar/Fanar-S-1-7B-20241231"` | normalized; request↔response mismatch never trusted |

## 5. What this integration deliberately does NOT do

- **No fabricated capability claims.** Tool/agentic models are advertised by
  the provider but unauthorized for this account; the platform says so instead
  of routing around it.
- **No hidden fallback across task types.** Auto falls back only within the
  same task class and capability set (max 2 fallbacks).
- **No key rotation advice** was issued for this account (per operator
  instruction); the key is handled as a server-side secret.
- **No direct provider calls from any client** — enforced by code review and
  by the fact that no client module imports a provider URL (the base URL
  exists only in the edge function).

## 6. Reproduce

```powershell
# Live adapter smoke (spends a handful of provider requests)
npm run smoke:ai-fanar        # writes docs/evidence/ai/fanar-adapter-smoke-<date>.json

# Offline proof (no provider traffic): full gateway test suite
npm run test:ai-gateway       # 117 tests, mocked fetch
```

## 7. Honest status

| Item | Status |
| :--- | :--- |
| Key stored server-side, verified live | **PASS** |
| Adapter smoke (live) | **PASS 6/6** |
| 14 routable models verified by live evidence | **PASS** |
| 5 unauthorized models registered + visible with reason | **PASS (as designed)** |
| 4 specialist models probed | **NOT RUN (not_probed, quota conservation)** |
| Production deploy of the gateway | **NOT RUN — awaiting authorization (no production deploys this session)** |
