/**
 * ai-gateway — shared types.
 *
 * Pure module: no Deno / Node / Supabase globals may be referenced here, so
 * this file (and registry/router/errors/fanar/redact/ratelimit/prompts/tools)
 * can be unit-tested with plain Node type-stripping (`node --test`) and
 * executed unchanged inside the Supabase Edge Runtime.
 */

export type Locale = "ar" | "en";

export type AiSurface = "storefront" | "native" | "admin" | "system";

export type CallerRole = "anonymous" | "customer" | "driver" | "pharmacist" | "manager" | "admin";

export interface CallerContext {
  kind: "anonymous" | "user";
  userId?: string;
  role: CallerRole;
  surface: AiSurface;
  /** Hashed, non-reversible identity fingerprint used only for rate-limit keys. */
  identityKey: string;
}

/** Task classes the router understands. */
export type AiTask =
  | "assistant_chat"
  | "product_discovery"
  | "order_support"
  | "prescription_support"
  | "admin_summary"
  | "translation"
  | "moderation"
  | "poetry"
  | "image_generation"
  | "tts"
  | "stt"
  | "sadiq_validate"
  | "deep_research";

export type ModelKind =
  | "chat"
  | "tts"
  | "stt"
  | "streaming_transcription"
  | "translation"
  | "image_generation"
  | "moderation"
  | "poetry"
  | "validation"
  | "deep_research";

export type ModelCapability =
  | "chat"
  | "tools"
  | "vision"
  | "thinking"
  | "streaming"
  | "arabic"
  | "english"
  | "references"
  | "tts"
  | "stt"
  | "streaming_transcription"
  | "translation"
  | "image_generation"
  | "moderation"
  | "poetry"
  | "sadiq_validation"
  | "deep_research";

/** Availability is evidence-based — see docs/evidence/ai/fanar-live-probe-2026-10-18.json. */
export type ModelAvailability =
  | "available"        // live-verified: request succeeded with this account
  | "not_authorized"   // live-verified: provider answered "not authorized" (403/422)
  | "not_probed"       // documented by the provider, not exercised yet (quota conservation)
  | "disabled";        // switched off by gateway config (e.g. AI_DISABLED_MODELS)

export interface ModelRateLimit {
  /** Requests per minute (provider-documented). */
  rpm?: number;
  /** Requests per day (provider-documented). */
  rpd?: number;
}

export interface ModelSpec {
  /** Stable registry id. */
  id: string;
  /** Model identifier sent to the provider API (usually === id). */
  apiModel: string;
  /** Human label for operator surfaces (never shown as a "choose model" control). */
  label: string;
  kind: ModelKind;
  capabilities: ModelCapability[];
  rateLimit: ModelRateLimit;
  /** Lower = preferred inside its task class when capabilities tie. */
  priority: number;
  /** Provider endpoint path for this model's primary task. */
  endpoint: string;
  /** Free-text operational notes (never contains secrets). */
  notes?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface NormalizedUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface NormalizedToolCall {
  id: string;
  name: string;
  /** Raw JSON string as produced by the provider (validated before use). */
  arguments: string;
}

export interface NormalizedChatResponse {
  requestedModel: string;
  providerModel: string;
  content: string;
  finishReason: string | null;
  toolCalls: NormalizedToolCall[];
  references: { number: number; source: string; content: string }[];
  usage: NormalizedUsage | null;
  created: number | null;
  providerRequestId: string | null;
}

export type FanarErrorCode =
  | "not_configured"
  | "auth_failed"
  | "forbidden"
  | "model_not_authorized"
  | "invalid_request"
  | "not_found"
  | "rate_limited"
  | "timeout"
  | "network_error"
  | "provider_error"
  | "invalid_provider_response"
  | "content_filtered"
  | "aborted";

export interface AiPublicError {
  code: FanarErrorCode | "internal" | "no_eligible_model";
  /** Safe, operator-reviewed message — never raw provider text. */
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
}
