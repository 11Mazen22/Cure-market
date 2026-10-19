/**
 * features/assistant/api.ts
 *
 * Native client for the `ai-gateway` Edge Function — the single entry point
 * for ALL AI traffic. The app NEVER talks to the AI provider directly and
 * never sees the provider key: it only calls the gateway, which owns the key,
 * retrieves authorized store data server-side and Auto-routes to the best
 * available model. There is deliberately no model picker in any surface —
 * model choice is a server concern (see docs/AI_ROUTING_ARCHITECTURE.md).
 *
 * Mirrors apps/shopper-web/src/services/aiAssistantApi.ts with two native
 * differences: the shared `@/lib/supabase` client is used directly, and
 * abort errors are detected by `name` instead of `DOMException` (Hermes has
 * no DOMException global).
 */

import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { getMerchantConfig } from "@/config/merchantConfig";

const EDGE_FUNCTION_NAME = "ai-gateway";
const CHAT_TIMEOUT_MS = 45_000;
/** Older turns beyond this window are dropped before sending — keeps the
 *  payload bounded and matches the gateway's own history validation. */
const MAX_HISTORY_MESSAGES = 12;

// ─── Public types ─────────────────────────────────────────────────────────────

export type AssistantLocale = "ar" | "en";
export type AssistantSurface = "storefront" | "native" | "admin";

export interface AssistantChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AssistantRouteInfo {
  task: string;
  model: string;
  providerModel: string;
  auto: boolean;
  fallbackUsed: boolean;
}

export interface AssistantReply {
  reply: string;
  route: AssistantRouteInfo;
  tools: { tool: string; ok: boolean; ms: number }[];
  correlationId: string;
}

export type AssistantErrorCode =
  | "not_configured"
  | "rate_limited"
  | "no_eligible_model"
  | "timeout"
  | "network"
  | "http"
  | "bad_response";

export class AssistantError extends Error {
  readonly code: AssistantErrorCode;
  readonly retryAfterMs: number | null;

  constructor(code: AssistantErrorCode, message: string, retryAfterMs: number | null = null) {
    super(message);
    this.name = "AssistantError";
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

// ─── Merchant context (display facts only — never secrets) ────────────────────

function buildMerchantContext() {
  const cfg = getMerchantConfig();
  return {
    nameAr: cfg.nameAr,
    nameEn: cfg.nameEn,
    currencySymbolAr: cfg.currency.symbolAr,
    currencySymbolEn: cfg.currency.symbolEn,
    supportPhone: cfg.contact.supportPhone,
    whatsappPhone: cfg.contact.whatsappPhone,
    websiteUrl: cfg.contact.websiteUrl,
  };
}

// ─── Gateway plumbing ─────────────────────────────────────────────────────────

interface GatewayErrorBody {
  error?: { code?: string; message?: string; retryAfterMs?: number };
}

function mapGatewayErrorCode(code: string | undefined, retryAfterMs: number | null): AssistantError {
  switch (code) {
    case "not_configured":
      return new AssistantError("not_configured", "The AI assistant is not configured on this deployment yet.");
    case "rate_limited":
      return new AssistantError("rate_limited", "Too many requests right now. Please wait a moment.", retryAfterMs);
    case "no_eligible_model":
      return new AssistantError("no_eligible_model", "No AI model is currently available for this request.");
    case "timeout":
      return new AssistantError("timeout", "The assistant took too long to answer.");
    default:
      return new AssistantError("http", "The assistant could not complete this request.");
  }
}

function isAbortError(thrown: unknown): boolean {
  return (
    typeof thrown === "object" &&
    thrown !== null &&
    (thrown as { name?: string }).name === "AbortError"
  );
}

/**
 * Single call helper: POST { action, ...body } to the gateway for the signed-in
 * (or anonymous) caller and unwrap either the JSON payload or a typed error.
 */
async function invokeGateway<T>(
  body: Record<string, unknown>,
  timeoutMs = CHAT_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const { data, error } = await supabase.functions.invoke(EDGE_FUNCTION_NAME, {
      body,
      signal: controller.signal,
    });

    if (error) {
      if (error instanceof FunctionsHttpError) {
        let gatewayCode: string | undefined;
        let gatewayMessage: string | undefined;
        let retryAfterMs: number | null = null;
        try {
          const payload = (await error.context?.json?.()) as GatewayErrorBody | null;
          gatewayCode = payload?.error?.code;
          gatewayMessage = payload?.error?.message;
          if (typeof payload?.error?.retryAfterMs === "number") retryAfterMs = payload.error.retryAfterMs;
        } catch {
          // Non-JSON error body — fall back to the generic mapping below.
        }
        const mapped = mapGatewayErrorCode(gatewayCode, retryAfterMs);
        if (gatewayMessage && (mapped.code === "http" || mapped.code === "bad_response")) {
          mapped.message = gatewayMessage;
        }
        throw mapped;
      }
      if (error instanceof FunctionsRelayError || error instanceof FunctionsFetchError) {
        throw new AssistantError("network", "The assistant service is unreachable right now.");
      }
      throw new AssistantError("network", (error as { message?: string }).message ?? "The assistant service failed.");
    }

    if (data === null || data === undefined) {
      throw new AssistantError("bad_response", "The assistant returned an empty response.");
    }
    return data as T;
  } catch (thrown) {
    if (thrown instanceof AssistantError) throw thrown;
    if (isAbortError(thrown)) {
      throw new AssistantError("timeout", "The assistant took too long to answer.");
    }
    if (thrown instanceof TypeError) {
      throw new AssistantError("network", "A network error prevented reaching the assistant.");
    }
    throw new AssistantError(
      "http",
      thrown instanceof Error ? thrown.message : "The assistant could not complete this request.",
    );
  } finally {
    clearTimeout(timer);
  }
}

// ─── Chat ─────────────────────────────────────────────────────────────────────

interface RawChatResponse {
  reply?: string;
  route?: Partial<AssistantRouteInfo>;
  tools?: { tool: string; ok: boolean; ms: number }[];
  correlationId?: string;
}

export async function sendAssistantMessage(options: {
  messages: AssistantChatMessage[];
  locale: AssistantLocale;
  surface?: AssistantSurface;
}): Promise<AssistantReply> {
  const { messages, locale, surface = "native" } = options;
  if (messages.length === 0) {
    throw new AssistantError("bad_response", "A message is required.");
  }

  const history = messages
    .filter((message) => message.content.trim().length > 0)
    .slice(-MAX_HISTORY_MESSAGES);

  if (history.length === 0) {
    throw new AssistantError("bad_response", "A message is required.");
  }

  const data = await invokeGateway<RawChatResponse>({
    action: "chat",
    messages: history,
    locale,
    surface,
    stream: false,
    merchant: buildMerchantContext(),
  });

  if (typeof data.reply !== "string" || data.reply.trim().length === 0) {
    throw new AssistantError("bad_response", "The assistant returned an unusable answer.");
  }

  return {
    reply: data.reply,
    route: {
      task: data.route?.task ?? "assistant_chat",
      model: data.route?.model ?? "unknown",
      providerModel: data.route?.providerModel ?? "",
      auto: data.route?.auto ?? true,
      fallbackUsed: data.route?.fallbackUsed ?? false,
    },
    tools: Array.isArray(data.tools) ? data.tools : [],
    correlationId: data.correlationId ?? "",
  };
}

// ─── Localized error copy for UI surfaces ─────────────────────────────────────

export function describeAssistantError(error: unknown, locale: AssistantLocale): string {
  const isArabic = locale === "ar";
  const code = error instanceof AssistantError ? error.code : "network";
  switch (code) {
    case "not_configured":
      return isArabic
        ? "المساعد الذكي غير مُفعّل على هذه النسخة بعد."
        : "The AI assistant is not enabled on this deployment yet.";
    case "rate_limited":
      return isArabic
        ? "عدد الطلبات كبير حاليًا — حاول مرة أخرى بعد قليل."
        : "Too many requests right now — please try again shortly.";
    case "no_eligible_model":
      return isArabic
        ? "لا يوجد نموذج متاح لهذا الطلب حاليًا. جرّب صياغة أخرى."
        : "No model is currently available for this request. Try rephrasing.";
    case "timeout":
      return isArabic
        ? "استغرق الرد وقتًا طويلًا. حاول مرة أخرى."
        : "The answer took too long. Please try again.";
    case "bad_response":
      return isArabic
        ? "تعذّر فهم رد المساعد. حاول مرة أخرى."
        : "The assistant's answer could not be read. Please try again.";
    case "http":
      return isArabic
        ? "تعذّر إكمال الطلب الآن. حاول مرة أخرى."
        : "The request could not be completed right now. Please try again.";
    default:
      return isArabic
        ? "تعذّر الوصول إلى المساعد. تحقق من اتصالك وحاول مرة أخرى."
        : "Could not reach the assistant. Check your connection and try again.";
  }
}
