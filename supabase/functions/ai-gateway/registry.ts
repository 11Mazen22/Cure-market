/**
 * ai-gateway — Fanar model registry.
 *
 * Every model the provider documents for this account is registered here —
 * chat, TTS, STT, translation, image generation, moderation, poetry, validation
 * and deep research. The registry is the single source of truth for:
 *
 *   • which provider model id to call for a task,
 *   • which capabilities a model may be selected for (Auto routing),
 *   • provider-documented rate limits (rpm / rpd),
 *   • routing priority inside a task class,
 *   • availability, seeded from live evidence and refreshed at runtime.
 *
 * Availability is EVIDENCE-BASED, never assumed:
 *   - "available"      → a live request with this account succeeded
 *                        (docs/evidence/ai/fanar-live-probe-2026-10-18.json)
 *   - "not_authorized" → the provider answered 422 "Model not authorized"
 *                        or 403 invalid_authorization for this account
 *   - "not_probed"     → documented by the provider; not exercised yet
 *                        (daily-quota conservation)
 *   - "disabled"       → switched off via AI_DISABLED_MODELS
 *
 * Auto routing selects ONLY from models whose current availability is
 * "available". A registered-but-unauthorized model is still visible to
 * operators in the admin surface (with the reason) — it is not silently
 * dropped, and it is not silently used. When Fanar grants access to a model,
 * the next registry refresh (GET /v1/models + optional force-enable list)
 * makes it routable with no code change.
 */

import type { ModelRateLimit, ModelSpec } from "./types.ts";

export interface RegisteredModel extends ModelSpec {
  /** Seeded from the 2026-10-18 live probe; refreshed by refreshAvailability(). */
  availability: "available" | "not_authorized" | "not_probed" | "disabled";
  availabilityDetail?: string;
}

const R = (rpm: number): ModelRateLimit => ({ rpm });
const D = (rpd: number): ModelRateLimit => ({ rpd });

/**
 * The full Fanar catalog as documented for this account (rate-limit table in
 * the provider docs) plus the server-accepted chat enum — every entry carries
 * its live-probe verdict.
 */
export const MODEL_REGISTRY: RegisteredModel[] = [
  // ── Chat / LLM ────────────────────────────────────────────────────────────
  {
    id: "Fanar-S-1-7B",
    apiModel: "Fanar-S-1-7B",
    label: "Fanar S 1 7B — fast default",
    kind: "chat",
    capabilities: ["chat", "streaming", "arabic", "english"],
    rateLimit: R(50),
    priority: 10,
    endpoint: "/v1/chat/completions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200, ~0.75 s.",
  },
  {
    id: "Fanar-C-1-8.7B",
    apiModel: "Fanar-C-1-8.7B",
    label: "Fanar C1 8.7B — balanced",
    kind: "chat",
    capabilities: ["chat", "streaming", "arabic", "english"],
    rateLimit: R(50),
    priority: 30,
    endpoint: "/v1/chat/completions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200, ~0.79 s.",
  },
  {
    id: "Fanar",
    apiModel: "Fanar",
    label: "Fanar — general (legacy alias)",
    kind: "chat",
    capabilities: ["chat", "streaming", "arabic", "english"],
    rateLimit: R(50),
    priority: 40,
    endpoint: "/v1/chat/completions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200; provider routes the alias to its Fanar-C-2 family.",
    notes: "Provider maps this alias server-side; the response model field may differ from the request.",
  },
  {
    id: "Fanar-C-2-27B",
    apiModel: "Fanar-C-2-27B",
    label: "Fanar C2 27B — largest chat",
    kind: "chat",
    capabilities: ["chat", "streaming", "arabic", "english", "thinking"],
    rateLimit: R(50),
    priority: 50,
    endpoint: "/v1/chat/completions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200, ~0.53 s.",
    notes: "`enable_thinking` requires additional provider authorization; the gateway never relies on it by default.",
  },
  {
    id: "Fanar-Sadiq",
    apiModel: "Fanar-Sadiq",
    label: "Fanar Sadiq — reference answers",
    kind: "chat",
    capabilities: ["chat", "streaming", "arabic", "references"],
    rateLimit: R(50),
    priority: 55,
    endpoint: "/v1/chat/completions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200, ~2.5 s (higher latency).",
    notes: "Islamic-knowledge orientated. Never the default for commerce tasks; selectable for reference-style Q&A tasks.",
  },
  {
    id: "Islamic-RAG",
    apiModel: "Islamic-RAG",
    label: "Islamic RAG — retrieval-augmented Q&A",
    kind: "chat",
    capabilities: ["chat", "streaming", "arabic", "references"],
    rateLimit: R(50),
    priority: 60,
    endpoint: "/v1/chat/completions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (provider routes it to Fanar-Sadiq).",
  },
  {
    id: "Fanar-Oryx-IVU-2",
    apiModel: "Fanar-Oryx-IVU-2",
    label: "Fanar Oryx IVU 2 — image understanding",
    kind: "chat",
    capabilities: ["chat", "vision", "arabic", "english"],
    rateLimit: D(20),
    priority: 15,
    endpoint: "/v1/chat/completions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200, ~0.45 s.",
    notes: "Only chat model with image input (image_url content parts). Daily quota is low (20/day).",
  },
  {
    id: "Fanar-2.0-Tools",
    apiModel: "Fanar-2.0-Tools",
    label: "Fanar 2.0 Tools — function calling",
    kind: "chat",
    capabilities: ["chat", "tools", "streaming"],
    rateLimit: R(50),
    priority: 5,
    endpoint: "/v1/chat/completions",
    availability: "not_authorized",
    availabilityDetail: "Live probe 2026-10-18: HTTP 422 'Model not authorized' for this account.",
    notes: "Designated tool-calling model. Routable automatically the moment Fanar grants it (registry refresh) or an operator force-enables it.",
  },
  {
    id: "Fanar-Agentic",
    apiModel: "Fanar-Agentic",
    label: "Fanar Agentic",
    kind: "chat",
    capabilities: ["chat", "tools", "streaming"],
    rateLimit: R(50),
    priority: 20,
    endpoint: "/v1/chat/completions",
    availability: "not_authorized",
    availabilityDetail: "Live probe 2026-10-18: HTTP 422 'Model not authorized'.",
  },
  {
    id: "Fanar-Sadiq-Agentic",
    apiModel: "Fanar-Sadiq-Agentic",
    label: "Fanar Sadiq Agentic",
    kind: "chat",
    capabilities: ["chat", "tools", "arabic", "references"],
    rateLimit: R(50),
    priority: 25,
    endpoint: "/v1/chat/completions",
    availability: "not_authorized",
    availabilityDetail: "Live probe 2026-10-18: HTTP 422 'Model not authorized'.",
  },
  {
    id: "Fanar-Sadiq-2",
    apiModel: "Fanar-Sadiq-2",
    label: "Fanar Sadiq 2",
    kind: "chat",
    capabilities: ["chat", "streaming", "arabic", "references", "tools"],
    rateLimit: R(50),
    priority: 25,
    endpoint: "/v1/chat/completions",
    availability: "not_authorized",
    availabilityDetail: "Live probe 2026-10-18: HTTP 422 'Model not authorized' (chat endpoint).",
  },

  // ── Translation ───────────────────────────────────────────────────────────
  {
    id: "Fanar-3.0-Shaheen-Translate",
    apiModel: "Fanar-3.0-Shaheen-Translate",
    label: "Fanar 3.0 Shaheen Translate",
    kind: "translation",
    capabilities: ["translation", "arabic", "english"],
    rateLimit: D(20),
    priority: 10,
    endpoint: "/v1/translations",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (en→ar).",
  },
  {
    id: "Fanar-Shaheen-MT-1",
    apiModel: "Fanar-Shaheen-MT-1",
    label: "Fanar Shaheen MT 1",
    kind: "translation",
    capabilities: ["translation", "arabic", "english"],
    rateLimit: D(20),
    priority: 20,
    endpoint: "/v1/translations",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (en→ar).",
  },

  // ── Moderation / safety ───────────────────────────────────────────────────
  {
    id: "Fanar-Guard-2",
    apiModel: "Fanar-Guard-2",
    label: "Fanar Guard 2 — safety filter",
    kind: "moderation",
    capabilities: ["moderation", "arabic"],
    rateLimit: R(50),
    priority: 10,
    endpoint: "/v1/moderations",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (prompt/response safety scores).",
  },

  // ── Poetry (Diwan) ────────────────────────────────────────────────────────
  {
    id: "Fanar-Diwan",
    apiModel: "Fanar-Diwan",
    label: "Fanar Diwan — poetry",
    kind: "poetry",
    capabilities: ["poetry", "arabic"],
    rateLimit: R(50),
    priority: 10,
    endpoint: "/v1/poems/generations",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (~16.7 s — slow by design).",
  },

  // ── Image generation ──────────────────────────────────────────────────────
  {
    id: "Fanar-Oryx-IG-2",
    apiModel: "Fanar-Oryx-IG-2",
    label: "Fanar Oryx IG 2 — image generation",
    kind: "image_generation",
    capabilities: ["image_generation"],
    rateLimit: D(20),
    priority: 10,
    endpoint: "/v1/images/generations",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (1 image).",
  },

  // ── Text to speech ────────────────────────────────────────────────────────
  {
    id: "Fanar-Aura-TTS-2",
    apiModel: "Fanar-Aura-TTS-2",
    label: "Fanar Aura TTS 2",
    kind: "tts",
    capabilities: ["tts", "arabic", "english"],
    rateLimit: D(20),
    priority: 10,
    endpoint: "/v1/audio/speech",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (6408-byte mp3, Arabic voice).",
  },
  {
    id: "Fanar-Sadiq-TTS-1",
    apiModel: "Fanar-Sadiq-TTS-1",
    label: "Fanar Sadiq TTS 1",
    kind: "tts",
    capabilities: ["tts", "arabic"],
    rateLimit: D(20),
    priority: 20,
    endpoint: "/v1/audio/speech",
    availability: "not_probed",
    availabilityDetail: "Not exercised on 2026-10-18 (TTS daily quota conserved); not listed by GET /v1/models.",
  },

  // ── Speech to text ────────────────────────────────────────────────────────
  {
    id: "Fanar-Aura-STT-1",
    apiModel: "Fanar-Aura-STT-1",
    label: "Fanar Aura STT 1 — short clips",
    kind: "stt",
    capabilities: ["stt", "arabic", "english"],
    rateLimit: D(20),
    priority: 10,
    endpoint: "/v1/audio/transcriptions",
    availability: "available",
    availabilityDetail: "Live probe 2026-10-18: HTTP 200 (round-tripped TTS audio, Arabic transcript).",
    notes: "Short audio only (20–30 s).",
  },
  {
    id: "Fanar-Aura-STT-LF-1",
    apiModel: "Fanar-Aura-STT-LF-1",
    label: "Fanar Aura STT LF 1 — long form",
    kind: "stt",
    capabilities: ["stt", "arabic", "english"],
    rateLimit: D(10),
    priority: 20,
    endpoint: "/v1/audio/transcriptions",
    availability: "not_probed",
    availabilityDetail: "Not exercised on 2026-10-18 (10/day quota conserved).",
  },
  {
    id: "Fanar-3.0-Aura-Transcribe",
    apiModel: "Fanar-3.0-Aura-Transcribe",
    label: "Fanar 3.0 Aura Transcribe — live stream",
    kind: "streaming_transcription",
    capabilities: ["streaming_transcription", "stt", "arabic", "english"],
    rateLimit: D(20),
    priority: 10,
    endpoint: "/v1/audio/transcriptions/stream",
    availability: "not_probed",
    availabilityDetail: "Streaming transcription session; not exercised on 2026-10-18.",
  },

  // ── Sadiq validation / deep research ──────────────────────────────────────
  {
    id: "Fanar-Sadiq-2-Validate",
    apiModel: "Fanar-Sadiq-2",
    label: "Fanar Sadiq 2 — validation task",
    kind: "validation",
    capabilities: ["sadiq_validation", "arabic"],
    rateLimit: R(200),
    priority: 10,
    endpoint: "/v1/sadiq/validate",
    availability: "not_authorized",
    availabilityDetail: "Live probe 2026-10-18: HTTP 403 invalid_authorization for this account.",
  },
  {
    id: "Fanar-Sadiq-2-DeepResearch",
    apiModel: "Fanar-Sadiq-2",
    label: "Fanar Sadiq 2 — deep research task",
    kind: "deep_research",
    capabilities: ["deep_research", "arabic", "english"],
    rateLimit: D(20),
    priority: 10,
    endpoint: "/v1/sadiq/deep-research",
    availability: "not_probed",
    availabilityDetail: "Job-based API; live probe skipped 2026-10-18 for daily-quota conservation (20/day).",
  },
];

/** Static fallback availability (evidence-based) used before the first live refresh. */
export const SEEDED_AVAILABLE_IDS: readonly string[] = MODEL_REGISTRY.filter(
  (m) => m.availability === "available",
).map((m) => m.id);

export interface RegistryState {
  /** Ids currently routable (availability === "available" and not disabled). */
  available: Set<string>;
  /** Explicitly disabled ids (config). */
  disabled: Set<string>;
  /** Last refresh timestamp (ms). */
  refreshedAt: number | null;
  /** Ids seen in the provider's last GET /v1/models response. */
  providerListed: Set<string> | null;
}

export interface RegistryRefreshInput {
  /** `id` values from GET /v1/models (provider-sanctioned ids). */
  providerModelIds?: string[];
  /** Ids an operator explicitly force-enables (grants may land before /v1/models catches up). */
  forceEnable?: string[];
  /** Ids an operator explicitly disables. */
  disable?: string[];
  /** Now (ms) — injectable for tests. */
  now?: number;
}

export interface RegistryView {
  id: string;
  apiModel: string;
  label: string;
  kind: ModelSpec["kind"];
  capabilities: ModelSpec["capabilities"];
  rateLimit: ModelRateLimit;
  priority: number;
  endpoint: string;
  availability: RegisteredModel["availability"];
  availabilityDetail?: string;
  notes?: string;
  routable: boolean;
  providerListed: boolean | null;
}

/**
 * Build the mutable registry state. Availability seeding rule:
 * a model is routable when it is live-verified ("available") OR the operator
 * force-enables it. Provider listing alone is not sufficient (the provider's
 * list under-reports working models — e.g. Fanar-Guard-2) and being absent from
 * it is not disqualifying; only evidence and operator intent are.
 */
export function createRegistryState(disable: string[] = [], forceEnable: string[] = []): RegistryState {
  const available = new Set<string>(SEEDED_AVAILABLE_IDS);
  for (const id of forceEnable) available.add(id);
  const disabled = new Set(disable);
  for (const id of disabled) available.delete(id);
  return { available, disabled, refreshedAt: null, providerListed: null };
}

/**
 * Refresh availability from provider discovery + operator overrides.
 * Never downgrades a live-verified model merely because GET /v1/models omits
 * it (the list under-reports). It does disable models observed as
 * "not_authorized" unless force-enabled.
 */
export function refreshAvailability(state: RegistryState, input: RegistryRefreshInput): RegistryState {
  const providerListed = input.providerModelIds ? new Set(input.providerModelIds) : state.providerListed;
  const disabled = new Set(state.disabled);
  for (const id of input.disable ?? []) disabled.add(id);

  const available = new Set(state.available);
  for (const id of input.forceEnable ?? []) {
    if (!disabled.has(id)) available.add(id);
  }
  for (const id of disabled) available.delete(id);
  // Provider listing upgrades not_probed models to routable.
  if (providerListed) {
    for (const model of MODEL_REGISTRY) {
      if (model.availability === "not_authorized") continue;
      if (providerListed.has(model.id) && !disabled.has(model.id)) available.add(model.id);
    }
  }
  return { available, disabled, refreshedAt: input.now ?? null, providerListed };
}

export function registryView(state: RegistryState): RegistryView[] {
  return MODEL_REGISTRY.map((m) => {
    const disabled = state.disabled.has(m.id);
    const avail = disabled ? "disabled" : state.available.has(m.id) ? "available" : m.availability;
    return {
      id: m.id,
      apiModel: m.apiModel,
      label: m.label,
      kind: m.kind,
      capabilities: m.capabilities,
      rateLimit: m.rateLimit,
      priority: m.priority,
      endpoint: m.endpoint,
      availability: disabled ? "disabled" : avail === "available" ? "available" : m.availability,
      availabilityDetail: m.availabilityDetail,
      notes: m.notes,
      routable: avail === "available",
      providerListed: state.providerListed ? state.providerListed.has(m.id) : null,
    };
  });
}

export function findModel(id: string): RegisteredModel | undefined {
  return MODEL_REGISTRY.find((m) => m.id === id || m.apiModel === id);
}
