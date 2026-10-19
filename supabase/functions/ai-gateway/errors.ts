/**
 * ai-gateway — provider error classification and safe client-facing mapping.
 *
 * Rules enforced here:
 *   • Raw provider error bodies are NEVER echoed to clients (they can carry
 *     internal details); clients get a stable code + a reviewed safe message
 *     + the correlation id an operator can use to find the full context.
 *   • Retry eligibility is decided once, here, so no caller can invent an
 *     unbounded retry loop.
 *   • Timeouts and aborts are first-class outcomes, not "something failed".
 */

import type { AiPublicError, FanarErrorCode } from "./types.ts";

export class FanarProviderError extends Error {
  readonly code: FanarErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  /** Sanitized, length-capped provider detail — for server-side logs only. */
  readonly providerDetail: string | null;

  constructor(init: {
    code: FanarErrorCode;
    message: string;
    status?: number | null;
    retryable?: boolean;
    retryAfterMs?: number | null;
    providerDetail?: string | null;
  }) {
    super(init.message);
    this.name = "FanarProviderError";
    this.code = init.code;
    this.status = init.status ?? null;
    this.retryable = init.retryable ?? false;
    this.retryAfterMs = init.retryAfterMs ?? null;
    this.providerDetail = init.providerDetail ? init.providerDetail.slice(0, 300) : null;
  }
}

const SAFE_MESSAGES: Record<FanarErrorCode, string> = {
  not_configured: "The AI provider is not configured on this deployment.",
  auth_failed: "The AI provider rejected the server credential.",
  forbidden: "The AI provider denied access to this capability for this account.",
  model_not_authorized: "The requested model is not authorized for this deployment's provider account.",
  invalid_request: "The AI request was rejected as invalid.",
  not_found: "The requested AI capability was not found at the provider.",
  rate_limited: "The AI provider is rate limiting this deployment. Try again shortly.",
  timeout: "The AI provider did not answer in time.",
  network_error: "The AI provider could not be reached.",
  provider_error: "The AI provider reported an internal error.",
  invalid_provider_response: "The AI provider returned a response this gateway could not process.",
  content_filtered: "The request was blocked by the provider's safety filter.",
  aborted: "The AI request was cancelled.",
};

/** Parse `Retry-After` (seconds or HTTP date) into milliseconds. */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, Math.min(date - nowMs, 60_000));
  return null;
}

/** Extract a short, sanitized human hint from a provider error body. */
export function extractProviderDetail(status: number, bodyText: string): string | null {
  if (!bodyText) return null;
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    // FastAPI style: {"detail": "..."} or {"detail":[{msg,...}]}
    const detail = parsed.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as Record<string, unknown>;
      if (typeof first?.msg === "string") return first.msg;
    }
    // Error schema: {"error": {"code": "...", "message": "..."}} or {"error": "..."}
    const error = parsed.error as Record<string, unknown> | string | undefined;
    if (typeof error === "string") return error;
    if (error && typeof error === "object" && typeof error.message === "string") return error.message;
    if (typeof parsed.message === "string") return parsed.message;
  } catch {
    // Non-JSON body — fall through to the trimmed raw text.
  }
  const trimmed = bodyText.replace(/\s+/g, " ").trim();
  return trimmed.length > 0 ? trimmed.slice(0, 200) : null;
}

/**
 * Classify a non-2xx provider response.
 * 422 bodies that say "not authorized" are classified as model_not_authorized —
 * Fanar's chat endpoint answers 422 (not 403) for models the account can't use.
 */
export function classifyHttpError(
  status: number,
  bodyText: string,
  retryAfterHeader: string | null,
  nowMs: number,
): FanarProviderError {
  const detail = extractProviderDetail(status, bodyText);
  const detailLower = (detail ?? "").toLowerCase();
  const retryAfterMs = parseRetryAfter(retryAfterHeader, nowMs);

  if (status === 401) {
    return new FanarProviderError({ code: "auth_failed", message: SAFE_MESSAGES.auth_failed, status, providerDetail: detail });
  }
  if (status === 403) {
    const code: FanarErrorCode = detailLower.includes("authorization") || detailLower.includes("not authorized")
      ? "model_not_authorized"
      : "forbidden";
    return new FanarProviderError({ code, message: SAFE_MESSAGES[code], status, providerDetail: detail });
  }
  if (status === 404) {
    return new FanarProviderError({ code: "not_found", message: SAFE_MESSAGES.not_found, status, providerDetail: detail });
  }
  if (status === 422) {
    const code: FanarErrorCode = detailLower.includes("not authorized")
      ? "model_not_authorized"
      : "invalid_request";
    return new FanarProviderError({ code, message: SAFE_MESSAGES[code], status, providerDetail: detail });
  }
  if (status === 400) {
    return new FanarProviderError({ code: "invalid_request", message: SAFE_MESSAGES.invalid_request, status, providerDetail: detail });
  }
  if (status === 429) {
    return new FanarProviderError({
      code: "rate_limited",
      message: SAFE_MESSAGES.rate_limited,
      status,
      retryable: true,
      retryAfterMs,
      providerDetail: detail,
    });
  }
  if (status >= 500) {
    return new FanarProviderError({
      code: "provider_error",
      message: SAFE_MESSAGES.provider_error,
      status,
      retryable: true,
      retryAfterMs,
      providerDetail: detail,
    });
  }
  return new FanarProviderError({ code: "invalid_request", message: SAFE_MESSAGES.invalid_request, status, providerDetail: detail });
}

/** Classify a thrown fetch/abort error. */
export function classifyThrownError(error: unknown): FanarProviderError {
  if (error instanceof FanarProviderError) return error;
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error);
  if (name === "AbortError" || name === "TimeoutError") {
    return new FanarProviderError({ code: "timeout", message: SAFE_MESSAGES.timeout, retryable: true });
  }
  if (/abort/i.test(message)) {
    return new FanarProviderError({ code: "aborted", message: SAFE_MESSAGES.aborted, retryable: false });
  }
  return new FanarProviderError({ code: "network_error", message: SAFE_MESSAGES.network_error, retryable: true, providerDetail: message.slice(0, 200) });
}

/** Map a provider error to the public, safe API error object. */
export function toPublicError(error: FanarProviderError): AiPublicError {
  return {
    code: error.code,
    message: error.message,
    retryable: error.retryable,
    ...(error.retryAfterMs !== null ? { retryAfterMs: error.retryAfterMs } : {}),
  };
}

/** HTTP status the gateway should answer with for a provider outcome. */
export function httpStatusForError(error: FanarProviderError): number {
  switch (error.code) {
    case "not_configured": return 503;
    case "auth_failed": return 502;
    case "forbidden":
    case "model_not_authorized": return 502;
    case "invalid_request": return 400;
    case "not_found": return 404;
    case "rate_limited": return 429;
    case "timeout": return 504;
    case "network_error":
    case "provider_error": return 502;
    case "invalid_provider_response": return 502;
    case "content_filtered": return 422;
    case "aborted": return 499;
    default: return 500;
  }
}

export function safeMessageFor(code: FanarErrorCode): string {
  return SAFE_MESSAGES[code];
}
