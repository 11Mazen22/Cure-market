/**
 * services/aiAssistantApi.ts
 *
 * Client for the `ai-gateway` Edge Function — the single entry point for ALL
 * AI traffic. The browser NEVER talks to the AI provider directly and never
 * sees the provider key: it only calls the gateway, which owns the key,
 * retrieves authorized store data server-side and Auto-routes to the best
 * available model. There is deliberately no model picker in any surface —
 * model choice is a server concern (see docs/AI_ROUTING_ARCHITECTURE.md).
 *
 * Included surfaces:
 *   • sendAiAssistantMessage  — shopper / native / admin chat turns
 *   • fetchAiRegistry         — model registry with evidence-based availability
 *   • fetchAiHealth           — provider configuration + registry status
 *   • fetchAiUsage            — in-memory usage counters (staff only)
 */

import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from "@supabase/supabase-js";
import { getSupabaseClient } from "../lib/supabaseClient";
import { getMerchantConfig } from "../config/merchantConfig";

const EDGE_FUNCTION_NAME = "ai-gateway";
const CHAT_TIMEOUT_MS = 45_000;
const ADMIN_TIMEOUT_MS = 15_000;

// ─── Public types ─────────────────────────────────────────────────────────────

export type AiLocale = "ar" | "en";
export type AiSurface = "storefront" | "native" | "admin";

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiAssistantRouteInfo {
  task: string;
  model: string;
  providerModel: string;
  auto: boolean;
  fallbackUsed: boolean;
}

export interface AiAssistantReply {
  reply: string;
  route: AiAssistantRouteInfo;
  tools: { tool: string; ok: boolean; ms: number }[];
  correlationId: string;
}

export type AiAssistantErrorCode =
  | "not_configured"
  | "rate_limited"
  | "no_eligible_model"
  | "timeout"
  | "network"
  | "http"
  | "bad_response";

export class AiAssistantError extends Error {
  readonly code: AiAssistantErrorCode;
  readonly retryAfterMs: number | null;

  constructor(code: AiAssistantErrorCode, message: string, retryAfterMs: number | null = null) {
    super(message);
    this.name = "AiAssistantError";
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

function mapGatewayErrorCode(code: string | undefined, retryAfterMs: number | null): AiAssistantError {
  switch (code) {
    case "not_configured":
      return new AiAssistantError("not_configured", "The AI assistant is not configured on this deployment yet.");
    case "rate_limited":
      return new AiAssistantError("rate_limited", "Too many requests right now. Please wait a moment.", retryAfterMs);
    case "no_eligible_model":
      return new AiAssistantError("no_eligible_model", "No AI model is currently available for this request.");
    case "timeout":
      return new AiAssistantError("timeout", "The assistant took too long to answer.");
    default:
      return new AiAssistantError("http", "The assistant could not complete this request.");
  }
}

/**
 * Single call helper: POST { action, ...body } to the gateway for the signed-in
 * (or anonymous) caller and unwrap either the JSON payload or a typed error.
 */
async function invokeGateway<T>(
  body: Record<string, unknown>,
  timeoutMs = ADMIN_TIMEOUT_MS,
): Promise<T> {
  const supabase = getSupabaseClient();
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
        throw new AiAssistantError("network", "The assistant service is unreachable right now.");
      }
      throw new AiAssistantError("network", (error as { message?: string }).message ?? "The assistant service failed.");
    }

    if (data === null || data === undefined) {
      throw new AiAssistantError("bad_response", "The assistant returned an empty response.");
    }
    return data as T;
  } catch (thrown) {
    if (thrown instanceof AiAssistantError) throw thrown;
    if (thrown instanceof DOMException && thrown.name === "AbortError") {
      throw new AiAssistantError("timeout", "The assistant took too long to answer.");
    }
    if (thrown instanceof TypeError) {
      throw new AiAssistantError("network", "A network error prevented reaching the assistant.");
    }
    throw new AiAssistantError("http", thrown instanceof Error ? thrown.message : "The assistant could not complete this request.");
  } finally {
    clearTimeout(timer);
  }
}

// ─── Chat ─────────────────────────────────────────────────────────────────────

interface RawChatResponse {
  reply?: string;
  route?: Partial<AiAssistantRouteInfo>;
  tools?: { tool: string; ok: boolean; ms: number }[];
  correlationId?: string;
}

export async function sendAiAssistantMessage(options: {
  messages: AiChatMessage[];
  locale: AiLocale;
  surface?: AiSurface;
}): Promise<AiAssistantReply> {
  const { messages, locale, surface = "storefront" } = options;
  if (messages.length === 0) {
    throw new AiAssistantError("bad_response", "A message is required.");
  }

  const data = await invokeGateway<RawChatResponse>(
    {
      action: "chat",
      messages,
      locale,
      surface,
      stream: false,
      merchant: buildMerchantContext(),
    },
    CHAT_TIMEOUT_MS,
  );

  if (typeof data.reply !== "string" || data.reply.trim().length === 0) {
    throw new AiAssistantError("bad_response", "The assistant returned an unusable answer.");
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

// ─── Admin / operations surfaces ──────────────────────────────────────────────

export interface AiRegistryModelView {
  id: string;
  label: string;
  kind: string;
  capabilities: string[];
  rateLimit: { rpm?: number; rpd?: number };
  endpoint: string;
  availability: "available" | "not_authorized" | "not_probed" | "disabled";
  routable: boolean;
  availabilityDetail?: string;
  notes?: string;
  priority?: number;
}

export interface AiRegistryResponse {
  auto: boolean;
  models: AiRegistryModelView[];
  routableCount: number;
}

export interface AiHealthResponse {
  ok: boolean;
  configured: boolean;
  routableModels: number;
  registryRefreshedAt: number | null;
  lastProbe: { at: number; ok: boolean; modelCount: number } | null;
  usage?: AiUsageResponse;
}

export interface AiUsageResponse {
  startedAt: number;
  chat: {
    requests: number;
    ok: number;
    errors: number;
    fallbackUsed: number;
    tokensIn: number;
    tokensOut: number;
  };
  byModel: Record<string, number>;
  byTask: Record<string, number>;
  toolCalls: Record<string, number>;
  rateLimitBuckets: number;
  registryRefreshedAt: number | null;
  lastProbe: { at: number; ok: boolean; modelCount: number } | null;
}

export function fetchAiRegistry(): Promise<AiRegistryResponse> {
  return invokeGateway<AiRegistryResponse>({ action: "models" });
}

export function fetchAiHealth(): Promise<AiHealthResponse> {
  return invokeGateway<AiHealthResponse>({ action: "health" });
}

export function fetchAiUsage(): Promise<AiUsageResponse> {
  return invokeGateway<AiUsageResponse>({ action: "usage" });
}

// ─── AI Business Operator (session 19) ────────────────────────────────────────
// The operator may inspect the tool catalogue, run a read tool directly, and
// — only after an explicit confirmation — run a mutating tool. The gateway
// re-checks every rule server-side; the UI only mirrors what the gateway
// reports (scope, audit id, duration, affected records).

export interface AiToolParameter {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

export interface AiToolDescriptor {
  id: string;
  description: string;
  access: "public" | "authenticated" | "staff";
  scope: "public" | "caller" | "branch" | "global";
  consequential: boolean;
  requiresConfirmation: boolean;
  audited: boolean;
  timeoutMs: number;
  returns: string | null;
  parameters: AiToolParameter[];
}

export interface AiToolCatalogueResponse {
  tools: AiToolDescriptor[];
  correlationId?: string;
}

export interface AiToolRunResponse {
  tool: string;
  ok: boolean;
  data: unknown;
  error: string | null;
  ms: number;
  scope: string | null;
  confirmed: boolean;
  auditId: string | null;
  correlationId?: string;
}

/** The catalogue of tools this staff account may run, with their guardrails. */
export function fetchAiToolCatalogue(): Promise<AiToolCatalogueResponse> {
  return invokeGateway<AiToolCatalogueResponse>({ action: "tools" });
}

/**
 * Run one tool. `confirm` must be true for mutating tools — the gateway
 * refuses the call with `confirmation_required` otherwise, and writes an
 * audit row for every execution.
 */
export function runAiTool(
  tool: string,
  args: Record<string, unknown>,
  options?: { confirm?: boolean },
): Promise<AiToolRunResponse> {
  return invokeGateway<AiToolRunResponse>(
    { action: "tool", tool, args, confirm: options?.confirm === true },
    30_000,
  );
}

// ─── Localized error copy for UI surfaces ─────────────────────────────────────

export function describeAiError(error: unknown, locale: AiLocale): string {
  const isArabic = locale === "ar";
  const code = error instanceof AiAssistantError ? error.code : "network";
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
