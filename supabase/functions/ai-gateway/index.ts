/**
 * ai-gateway — Supabase Edge Function (self-hosted edge-runtime compatible).
 *
 * The single authenticated entry point for ALL AI traffic from the website,
 * the Expo application and the admin panel. Clients never call Fanar directly
 * and never see the provider key.
 *
 * Actions (POST JSON, { "action": ... }):
 *   chat     — assistant pipeline: validate → rate limit → deterministic
 *              retrieval (authorized tools) → grounding → Auto-routed model
 *              call (bounded fallback) → normalized reply (JSON or SSE stream)
 *   models   — registry view: every Fanar model with capabilities, limits and
 *              evidence-based availability (Auto mode — no user model picking)
 *   health   — provider configuration/availability status (no secrets)
 *   usage    — staff-only in-memory usage counters and routing stats
 *   tool     — explicit tool execution for confirmation flows
 *   media    — specialist capabilities (translate, moderate, image, poem,
 *              tokens, tts, stt, sadiq validate) — staff-only in this release
 *
 * Design rules honored here (see docs/AI_SECURITY_AND_PRIVACY.md):
 *   • FANAR_API_KEY is read once from server env and never leaves the module.
 *   • Every data tool executes server-side with the caller-scoped client
 *     (RLS enforced) or an explicitly authorized service client.
 *   • Unknown/unauthorized tools are rejected; native model tool calls are
 *     validated against the registry allowlist before execution.
 *   • Logs carry counts, ids and timings — never message content or secrets.
 *
 * Deploy (self-hosted): copy into supabase/functions/ai-gateway and set the
 * FANAR_API_KEY environment variable on the functions service.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { loadGatewayConfig, providerConfigured, type GatewayConfig } from "./config.ts";
import { createRegistryState, refreshAvailability, registryView } from "./registry.ts";
import { routeTask } from "./router.ts";
import { planRetrieval } from "./intent.ts";
import { buildGroundingBlock, buildSystemPrompt, trimHistory } from "./prompts.ts";
import { createRateLimiter, ruleForCaller } from "./ratelimit.ts";
import { buildEvent, hashIdentity, newCorrelationId } from "./redact.ts";
import { executeTool, type SupabaseLike, type ToolResult } from "./tools-handlers.ts";
import { canCallTool, findTool, toolIsAudited, toolSchemaForModel, toolScope, toolTimeoutMs, toolsForCaller, validateToolArgs } from "./tools.ts";
import * as fanar from "./fanar.ts";
import { FanarProviderError, httpStatusForError, toPublicError } from "./errors.ts";
import type { CallerContext, CallerRole, Locale, NormalizedChatResponse } from "./types.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-ai-surface",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Expose-Headers": "x-ai-correlation-id, x-ai-model",
};

const MAX_BODY_CHARS = 64 * 1024;
const REGISTRY_TTL_MS = 5 * 60_000;
const TOOL_ROUNDS_MAX = 2;
const NATIVE_TOOL_CALLS_MAX = 3;

function jsonResponse(cid: string, body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "x-ai-correlation-id": cid, ...extraHeaders },
  });
}

function errorResponse(cid: string, status: number, code: string, message: string, extra?: Record<string, unknown>): Response {
  return jsonResponse(cid, { error: { code, message, ...(extra ?? {}) }, correlationId: cid }, status);
}

function logEvent(event: ReturnType<typeof buildEvent>): void {
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(event));
}

// ─── Module state (per container instance) ───────────────────────────────────

const envReader = (key: string) => Deno.env.get(key);
const config: GatewayConfig = loadGatewayConfig(envReader);
const limiter = createRateLimiter();
let registry = createRegistryState(config.routing.disabledModels, config.routing.forceEnableModels);
let lastProbe: { at: number; ok: boolean; modelCount: number } | null = null;
let refreshing: Promise<void> | null = null;

interface UsageCounters {
  chat: { requests: number; ok: number; errors: number; fallbackUsed: number; tokensIn: number; tokensOut: number };
  byModel: Record<string, number>;
  byTask: Record<string, number>;
  toolCalls: Record<string, number>;
  startedAt: number;
}

const usage: UsageCounters = {
  chat: { requests: 0, ok: 0, errors: 0, fallbackUsed: 0, tokensIn: 0, tokensOut: 0 },
  byModel: {},
  byTask: {},
  toolCalls: {},
  startedAt: Date.now(),
};

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

function fanarConfig(cfg: GatewayConfig): fanar.FanarConfig {
  return {
    apiKey: cfg.provider.apiKey,
    baseUrl: cfg.provider.baseUrl,
    requestTimeoutMs: cfg.provider.requestTimeoutMs,
    streamTimeoutMs: cfg.provider.streamTimeoutMs,
    maxRetries: cfg.provider.maxRetries,
    retryBaseDelayMs: cfg.provider.retryBaseDelayMs,
    maxRetryDelayMs: cfg.provider.maxRetryDelayMs,
  };
}

async function ensureRegistryFresh(cfg: GatewayConfig): Promise<void> {
  const stale = registry.refreshedAt === null || Date.now() - (registry.refreshedAt ?? 0) > REGISTRY_TTL_MS;
  if (!stale) return;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const result = await fanar.listModels(fanarConfig(cfg));
    if (result.ok) {
      registry = refreshAvailability(registry, {
        providerModelIds: result.value.ids,
        forceEnable: cfg.routing.forceEnableModels,
        disable: cfg.routing.disabledModels,
        now: Date.now(),
      });
      lastProbe = { at: Date.now(), ok: true, modelCount: result.value.ids.length };
    } else {
      lastProbe = { at: Date.now(), ok: false, modelCount: 0 };
      // Keep the seeded, evidence-based availability — a failed discovery
      // call must not take the whole assistant down.
    }
  })().finally(() => {
    refreshing = null;
  });
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 5000));
  await Promise.race([refreshing, timeout]);
}

/**
 * Best-effort registry refresh used by ADI (admin) surfaces; on the shopper
 * hot path ensureRegistryFresh() races a 5 s timeout so discovery latency
 * never blocks a chat reply by more than that.
 */

// ─── Caller resolution ───────────────────────────────────────────────────────

const VALID_ROLES: readonly CallerRole[] = ["customer", "driver", "pharmacist", "manager", "admin"];

function normalizeRole(raw: unknown): CallerRole {
  if (typeof raw === "string" && (VALID_ROLES as readonly string[]).includes(raw)) {
    return raw as CallerRole;
  }
  return "customer";
}

interface ResolvedCaller {
  caller: CallerContext;
  client: SupabaseLike;
}

async function resolveCaller(req: Request, surface: CallerContext["surface"]): Promise<ResolvedCaller> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const authHeader = req.headers.get("Authorization");
  const client = createClient(supabaseUrl, anonKey, {
    global: authHeader ? { headers: { Authorization: authHeader } } : {},
  }) as unknown as SupabaseLike;

  let userId: string | undefined;
  try {
    const { data } = await (client as unknown as {
      auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
    }).auth.getUser();
    userId = data.user?.id;
  } catch {
    userId = undefined;
  }

  let role: CallerRole = "customer";
  if (userId) {
    try {
      const result = await (client.from("profiles").select("role").eq("id", userId).limit(1) as unknown as Promise<{ data?: unknown }>);
      const rows = Array.isArray(result.data) ? (result.data as Record<string, unknown>[]) : [];
      role = normalizeRole(rows[0]?.role);
    } catch {
      role = "customer";
    }
  }

  const forwarded = req.headers.get("x-forwarded-for") ?? "";
  const ip = (req.headers.get("cf-connecting-ip") ?? forwarded.split(",")[0] ?? "unknown").trim() || "unknown";
  const identityKey = await hashIdentity(userId ?? `ip:${ip}`, config.logSalt);

  return {
    caller: {
      kind: userId ? "user" : "anonymous",
      userId,
      role: userId ? role : "anonymous",
      surface,
      identityKey,
    },
    client,
  };
}

function serviceClient(): SupabaseLike | null {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey) as unknown as SupabaseLike;
}

// ─── Request body validation ─────────────────────────────────────────────────

const VALID_SURFACES = new Set(["storefront", "native", "admin", "system"]);

interface ChatRequestBody {
  messages: { role: string; content: string }[];
  locale: Locale;
  surface: CallerContext["surface"];
  stream: boolean;
  merchant: {
    nameAr?: string;
    nameEn?: string;
    currencySymbolAr?: string;
    currencySymbolEn?: string;
    supportPhone?: string;
    whatsappPhone?: string;
    websiteUrl?: string;
  };
}

function parseChatBody(body: Record<string, unknown>, cfg: GatewayConfig): { ok: true; value: ChatRequestBody } | { ok: false; message: string } {
  const messagesRaw = body.messages;
  if (!Array.isArray(messagesRaw) || messagesRaw.length === 0) return { ok: false, message: "messages must be a non-empty array" };
  if (messagesRaw.length > cfg.chat.maxMessages) return { ok: false, message: `at most ${cfg.chat.maxMessages} messages are allowed` };

  const messages: { role: string; content: string }[] = [];
  let totalChars = 0;
  for (const entry of messagesRaw) {
    const record = (entry ?? {}) as Record<string, unknown>;
    const role = typeof record.role === "string" ? record.role : "";
    const content = typeof record.content === "string" ? record.content : "";
    if (role !== "user" && role !== "assistant" && role !== "system") return { ok: false, message: "invalid message role" };
    if (content.length === 0) return { ok: false, message: "message content must not be empty" };
    if (content.length > cfg.chat.maxMessageChars) return { ok: false, message: `message content exceeds ${cfg.chat.maxMessageChars} characters` };
    totalChars += content.length;
    messages.push({ role, content });
  }
  if (totalChars > cfg.chat.maxTotalChars) return { ok: false, message: `conversation exceeds ${cfg.chat.maxTotalChars} characters` };
  const last = messages[messages.length - 1];
  if (last.role !== "user") return { ok: false, message: "the last message must be from the user" };

  const locale: Locale = body.locale === "en" ? "en" : "ar";
  const surfaceRaw = typeof body.surface === "string" ? body.surface : "storefront";
  const surface = (VALID_SURFACES.has(surfaceRaw) ? surfaceRaw : "storefront") as CallerContext["surface"];
  const merchantRaw = (body.merchant ?? {}) as Record<string, unknown>;
  const pick = (key: string): string | undefined => (typeof merchantRaw[key] === "string" ? (merchantRaw[key] as string).slice(0, 120) : undefined);

  return {
    ok: true,
    value: {
      messages,
      locale,
      surface,
      stream: body.stream === true,
      merchant: {
        nameAr: pick("nameAr"),
        nameEn: pick("nameEn"),
        currencySymbolAr: pick("currencySymbolAr"),
        currencySymbolEn: pick("currencySymbolEn"),
        supportPhone: pick("supportPhone"),
        whatsappPhone: pick("whatsappPhone"),
        websiteUrl: pick("websiteUrl"),
      },
    },
  };
}

// ─── Chat pipeline ───────────────────────────────────────────────────────────

interface ChatOutcome {
  response: NormalizedChatResponse;
  modelId: string;
  fallbackUsed: boolean;
  toolResults: ToolResult[];
  latencyMs: number;
}

async function runPlannedTools(
  plan: ReturnType<typeof planRetrieval>,
  callCtx: { client: SupabaseLike; admin: SupabaseLike | null; caller: CallerContext },
): Promise<ToolResult[]> {
  if (plan.tools.length === 0) return [];
  const settled = await Promise.allSettled(
    plan.tools.slice(0, 3).map((planned) => executeTool(planned.tool, planned.args, callCtx)),
  );
  const results: ToolResult[] = [];
  for (const entry of settled) {
    if (entry.status === "fulfilled") results.push(entry.value);
  }
  return results;
}

async function callChatWithFallback(
  cfg: GatewayConfig,
  taskRequest: Parameters<typeof routeTask>[0],
  messages: { role: string; content: string }[],
): Promise<{ ok: true; outcome: ChatOutcome } | { ok: false; decision: ReturnType<typeof routeTask> }> {
  const decision = routeTask(taskRequest, registry);
  if (!decision.primary) return { ok: false, decision };
  const candidates = [decision.primary, ...decision.fallbacks];
  let lastError: FanarProviderError | null = null;
  const startedAt = Date.now();

  for (const [index, model] of candidates.entries()) {
    const result = await fanar.chatCompletion(fanarConfig(cfg), {
      model: model.apiModel,
      messages,
      maxTokens: cfg.chat.maxTokens,
      temperature: 0.2,
    });
    if (result.ok) {
      return {
        ok: true,
        outcome: {
          response: result.value,
          modelId: model.id,
          fallbackUsed: index > 0,
          toolResults: [],
          latencyMs: Date.now() - startedAt,
        },
      };
    }
    lastError = result.error;
    // model_not_authorized / auth_failed: try the next candidate; the loop is
    // bounded by the candidate list, so this can never be an infinite retry.
  }
  if (lastError) throw lastError;
  return { ok: false, decision };
}

/** Native model-issued tool calling (off by default; requires a tools-capable granted model). */
async function callChatWithNativeTools(
  cfg: GatewayConfig,
  taskRequest: Parameters<typeof routeTask>[0],
  messages: { role: string; content: string }[],
  callCtx: { client: SupabaseLike; admin: SupabaseLike | null; caller: CallerContext },
  decision: ReturnType<typeof routeTask>,
): Promise<{ outcome: ChatOutcome; executionLog: ToolResult[] }> {
  const model = decision.primary!;
  const toolDefs = toolsForCaller(callCtx.caller).filter((t) => !t.consequential).map(toolSchemaForModel);
  const convo = [...messages];
  const executionLog: ToolResult[] = [];
  const startedAt = Date.now();
  let callsMade = 0;

  for (let round = 0; round < TOOL_ROUNDS_MAX; round += 1) {
    const result = await fanar.chatCompletion(fanarConfig(cfg), {
      model: model.apiModel,
      messages: convo,
      maxTokens: cfg.chat.maxTokens,
      temperature: 0.2,
      tools: toolDefs.length > 0 ? toolDefs : undefined,
    });
    if (!result.ok) throw result.error;
    const response = result.value;
    if (response.toolCalls.length === 0 || callsMade >= NATIVE_TOOL_CALLS_MAX) {
      return {
        outcome: { response, modelId: model.id, fallbackUsed: false, toolResults: executionLog, latencyMs: Date.now() - startedAt },
        executionLog,
      };
    }
    convo.push({ role: "assistant", content: response.content });
    for (const call of response.toolCalls) {
      if (callsMade >= NATIVE_TOOL_CALLS_MAX) break;
      callsMade += 1;
      const tool = findTool(call.name);
      let resultPayload: ToolResult;
      if (!tool || !canCallTool(tool, callCtx.caller)) {
        resultPayload = { tool: call.name, ok: false, error: "tool not allowed", ms: 0 };
      } else {
        let args: unknown = {};
        try {
          args = call.arguments ? JSON.parse(call.arguments) : {};
        } catch {
          resultPayload = { tool: call.name, ok: false, error: "invalid tool arguments", ms: 0 };
          executionLog.push(resultPayload);
          continue;
        }
        const validation = validateToolArgs(tool, args);
        resultPayload = validation.ok
          ? await executeTool(call.name, args, callCtx)
          : { tool: call.name, ok: false, error: validation.errors.join("; "), ms: 0 };
      }
      executionLog.push(resultPayload);
      convo.push({
        role: "tool",
        content: JSON.stringify(resultPayload.ok ? resultPayload.data : { unavailable: resultPayload.error }),
      });
    }
  }
  return {
    outcome: {
      response: {
        requestedModel: model.apiModel,
        providerModel: model.apiModel,
        content: "",
        finishReason: "tool_calls",
        toolCalls: [],
        references: [],
        usage: null,
        created: null,
        providerRequestId: null,
      },
      modelId: model.id,
      fallbackUsed: false,
      toolResults: executionLog,
      latencyMs: Date.now() - startedAt,
    },
    executionLog,
  };
}

// ─── Actions ─────────────────────────────────────────────────────────────────

async function handleChat(
  cid: string,
  body: Record<string, unknown>,
  req: Request,
  cfg: GatewayConfig,
): Promise<Response> {
  const parsed = parseChatBody(body, cfg);
  if (!parsed.ok) return errorResponse(cid, 400, "invalid_request", parsed.message);
  const chat = parsed.value;

  usage.chat.requests += 1;
  const { caller, client } = await resolveCaller(req, chat.surface);
  const rule = ruleForCaller(caller, cfg.rateLimits);
  const rate = limiter.check(`${caller.identityKey}:chat`, rule);
  if (!rate.allowed) {
    return errorResponse(cid, 429, "rate_limited", "Too many AI requests. Try again shortly.", {
      retryAfterMs: Math.max(0, rate.retryAfterMs),
    });
  }

  if (!providerConfigured(cfg)) {
    usage.chat.errors += 1;
    return errorResponse(cid, 503, "not_configured", "The AI provider is not configured on this deployment.");
  }

  await ensureRegistryFresh(cfg);

  const lastUserMessage = chat.messages[chat.messages.length - 1].content;
  const plan = planRetrieval(lastUserMessage, caller);
  const admin = serviceClient();
  const callCtx = { client, admin, caller };
  const toolResults = await runPlannedTools(plan, callCtx);
  for (const result of toolResults) bump(usage.toolCalls, result.tool);

  const sources = toolResults.map((result) => ({
    source: result.tool,
    data: result.ok ? result.data : undefined,
    unavailable: result.ok ? undefined : result.error ?? "tool failed",
  }));
  const systemPrompt = buildSystemPrompt({
    locale: chat.locale,
    surface: chat.surface,
    callerRole: caller.role,
    merchant: chat.merchant,
  });
  const grounding = buildGroundingBlock(sources, cfg.chat.contextMaxChars);
  const history = trimHistory(chat.messages);
  const modelMessages = [
    { role: "system", content: grounding ? `${systemPrompt}\n\n${grounding}` : systemPrompt },
    ...history,
  ];

  const taskRequest = {
    task: plan.task,
    locale: chat.locale,
    stream: chat.stream,
    preferLowLatency: true,
  };

  try {
    // Streaming path — status-gated with pre-stream fallback; bytes are never
    // patched after they start flowing.
    if (chat.stream) {
      const decision = routeTask(taskRequest, registry);
      if (!decision.primary) {
        usage.chat.errors += 1;
        return errorResponse(cid, 503, "no_eligible_model", decision.reason);
      }
      const candidates = [decision.primary, ...decision.fallbacks];
      let lastError: FanarProviderError | null = null;
      for (const model of candidates) {
        const result = await fanar.streamChatCompletion(fanarConfig(cfg), {
          model: model.apiModel,
          messages: modelMessages,
          maxTokens: cfg.chat.maxTokens,
          temperature: 0.2,
        });
        if (result.ok) {
          usage.chat.ok += 1;
          bump(usage.byModel, model.id);
          bump(usage.byTask, plan.task);
          logEvent(buildEvent("ai_chat", cid, {
            outcome: "ok", stream: true, task: plan.task, model: model.id,
            tools: toolResults.length, toolsOk: toolResults.filter((t) => t.ok).length,
            callerRole: caller.role, surface: chat.surface, latencyMs: result.ms,
          }));
          return new Response(result.value.body, {
            status: 200,
            headers: {
              ...CORS_HEADERS,
              "Content-Type": "text/event-stream",
              "Cache-Control": "no-cache",
              "x-ai-correlation-id": cid,
              "x-ai-model": model.id,
            },
          });
        }
        lastError = result.error;
      }
      usage.chat.errors += 1;
      const error = lastError ?? new FanarProviderError({ code: "provider_error", message: "The AI provider reported an internal error." });
      logEvent(buildEvent("ai_chat", cid, { outcome: "error", stream: true, code: error.code, callerRole: caller.role }));
      const pub = toPublicError(error);
      return errorResponse(cid, httpStatusForError(error), pub.code, pub.message, pub.retryAfterMs ? { retryAfterMs: pub.retryAfterMs } : undefined);
    }

    // Non-streaming path — native tool loop allowed only when configured AND
    // the routed model actually supports tool calling.
    const decision = routeTask(taskRequest, registry);
    if (!decision.primary) {
      usage.chat.errors += 1;
      return errorResponse(cid, 503, "no_eligible_model", decision.reason);
    }

    const useNativeTools = cfg.routing.enableNativeTools && decision.primary.capabilities.includes("tools") && !caller.role.includes("anonymous");
    let outcome: ChatOutcome;
    if (useNativeTools) {
      const result = await callChatWithNativeTools(cfg, taskRequest, modelMessages, callCtx, decision);
      outcome = result.outcome;
    } else {
      const result = await callChatWithFallback(cfg, taskRequest, modelMessages);
      if (!result.ok) {
        usage.chat.errors += 1;
        const error = new FanarProviderError({ code: "no_eligible_model", message: result.decision.reason });
        return errorResponse(cid, 503, "no_eligible_model", error.message);
      }
      outcome = result.outcome;
    }

    const response = outcome.response;
    const reply = response.content.trim().length > 0
      ? response.content
      : "I could not produce an answer for that request. Please try rephrasing it or contact support.";

    usage.chat.ok += 1;
    if (outcome.fallbackUsed) usage.chat.fallbackUsed += 1;
    if (response.usage) {
      usage.chat.tokensIn += response.usage.promptTokens;
      usage.chat.tokensOut += response.usage.completionTokens;
    }
    bump(usage.byModel, outcome.modelId);
    bump(usage.byTask, plan.task);

    logEvent(buildEvent("ai_chat", cid, {
      outcome: "ok", stream: false, task: plan.task, model: outcome.modelId,
      providerModel: response.providerModel, fallbackUsed: outcome.fallbackUsed,
      tokensIn: response.usage?.promptTokens ?? null, tokensOut: response.usage?.completionTokens ?? null,
      tools: toolResults.length, toolsOk: toolResults.filter((t) => t.ok).length,
      callerRole: caller.role, surface: chat.surface, latencyMs: outcome.latencyMs,
    }));

    return jsonResponse(cid, {
      reply,
      route: {
        task: plan.task,
        model: outcome.modelId,
        providerModel: response.providerModel,
        auto: true,
        fallbackUsed: outcome.fallbackUsed,
      },
      usage: response.usage,
      tools: toolResults.map((result) => ({ tool: result.tool, ok: result.ok, ms: result.ms })),
      correlationId: cid,
    });
  } catch (thrown) {
    usage.chat.errors += 1;
    const error = thrown instanceof FanarProviderError
      ? thrown
      : new FanarProviderError({ code: "provider_error", message: "The AI provider reported an internal error." });
    logEvent(buildEvent("ai_chat", cid, { outcome: "error", code: error.code, callerRole: caller.role, surface: chat.surface }));
    const pub = toPublicError(error);
    return errorResponse(cid, httpStatusForError(error), pub.code, pub.message, pub.retryAfterMs ? { retryAfterMs: pub.retryAfterMs } : undefined);
  }
}

async function handleTool(
  cid: string,
  body: Record<string, unknown>,
  req: Request,
  cfg: GatewayConfig,
): Promise<Response> {
  const toolId = typeof body.tool === "string" ? body.tool : "";
  const tool = findTool(toolId);
  if (!tool) return errorResponse(cid, 404, "not_found", "Unknown tool.");

  const { caller, client } = await resolveCaller(req, "system");
  const rule = ruleForCaller(caller, cfg.rateLimits);
  const rate = limiter.check(`${caller.identityKey}:tool`, rule);
  if (!rate.allowed) return errorResponse(cid, 429, "rate_limited", "Too many AI requests. Try again shortly.");

  if (!canCallTool(tool, caller)) return errorResponse(cid, 403, "forbidden", "This tool is not available for your account.");
  if (tool.consequential && body.confirm !== true) {
    return errorResponse(cid, 409, "confirmation_required", "This operation requires explicit confirmation.");
  }
  const validation = validateToolArgs(tool, body.args ?? {});
  if (!validation.ok) return errorResponse(cid, 400, "invalid_request", validation.errors.join("; "));

  const result = await executeTool(tool.id, body.args ?? {}, {
    client,
    admin: serviceClient(),
    caller,
    confirmed: body.confirm === true,
  });
  bump(usage.toolCalls, tool.id);
  return jsonResponse(cid, {
    tool: tool.id,
    ok: result.ok,
    data: result.data ?? null,
    error: result.error ?? null,
    ms: result.ms,
    scope: result.scope ?? null,
    confirmed: result.confirmed === true,
    auditId: result.auditId ?? null,
    correlationId: cid,
  });
}

/**
 * The tool catalogue for the operator surface: every tool this caller may
 * run, with its schema, data scope, timeout, audit flag and whether it needs
 * an explicit human confirmation. The admin app renders this list so an
 * operator can see — before running anything — exactly what the AI may do.
 */
async function handleToolCatalogue(
  cid: string,
  req: Request,
): Promise<Response> {
  const { caller } = await resolveCaller(req, "admin");
  if (caller.role !== "admin" && caller.role !== "manager") {
    return errorResponse(cid, 403, "forbidden", "Staff access required.");
  }
  const tools = toolsForCaller(caller, { allowMutating: true }).map((tool) => ({
    id: tool.id,
    description: tool.description,
    access: tool.access,
    scope: toolScope(tool),
    consequential: tool.consequential,
    requiresConfirmation: tool.consequential,
    audited: toolIsAudited(tool),
    timeoutMs: toolTimeoutMs(tool),
    returns: tool.returns ?? null,
    parameters: Object.entries(tool.parameters).map(([name, schema]) => ({
      name,
      type: schema.type,
      required: schema.required === true,
      description: schema.description,
    })),
  }));
  return jsonResponse(cid, { tools, correlationId: cid });
}

const MEDIA_STAFF_ONLY = true;

async function handleMedia(
  cid: string,
  body: Record<string, unknown>,
  req: Request,
  cfg: GatewayConfig,
): Promise<Response> {
  const { caller } = await resolveCaller(req, "admin");
  const isStaff = caller.role === "admin" || caller.role === "manager";
  if (MEDIA_STAFF_ONLY && !isStaff) {
    return errorResponse(cid, 403, "forbidden", "Specialist AI capabilities are restricted to staff in this release.");
  }
  if (!providerConfigured(cfg)) return errorResponse(cid, 503, "not_configured", "The AI provider is not configured on this deployment.");

  const op = typeof body.op === "string" ? body.op : "";
  const fcfg = fanarConfig(cfg);
  const result = await (async (): Promise<fanar.FanarResult<unknown>> => {
    switch (op) {
      case "translate": {
        const text = typeof body.text === "string" ? body.text : "";
        const langpair = body.langpair === "ar-en" ? "ar-en" : "en-ar";
        if (!text.trim()) throw new FanarProviderError({ code: "invalid_request", message: "text is required" });
        const model = registry.available.has("Fanar-3.0-Shaheen-Translate") ? "Fanar-3.0-Shaheen-Translate" : "Fanar-Shaheen-MT-1";
        return fanar.translate(fcfg, { model, text: text.slice(0, 4000), langpair });
      }
      case "moderate": {
        const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 2000) : "";
        const response = typeof body.response === "string" ? body.response.slice(0, 4000) : "";
        return fanar.moderate(fcfg, { model: "Fanar-Guard-2", prompt, response });
      }
      case "image": {
        const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 1000) : "";
        if (!prompt.trim()) throw new FanarProviderError({ code: "invalid_request", message: "prompt is required" });
        return fanar.generateImage(fcfg, { model: "Fanar-Oryx-IG-2", prompt, revise: body.revise === true });
      }
      case "poem": {
        const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 1000) : "";
        return fanar.generatePoem(fcfg, { model: "Fanar-Diwan", prompt });
      }
      case "tokens": {
        const content = typeof body.content === "string" ? body.content.slice(0, 2000) : "";
        const model = typeof body.model === "string" ? body.model : "Fanar-S-1-7B";
        return fanar.getTokens(fcfg, { model, content });
      }
      case "validate": {
        const text = typeof body.text === "string" ? body.text.slice(0, 4000) : "";
        return fanar.validateSadiqText(fcfg, { model: "Fanar-Sadiq-2", text });
      }
      case "tts": {
        const input = typeof body.input === "string" ? body.input.slice(0, 2000) : "";
        const voice = typeof body.voice === "string" ? body.voice : "Noor";
        const responseFormat = body.responseFormat === "wav" ? "wav" : "mp3";
        if (!input.trim()) throw new FanarProviderError({ code: "invalid_request", message: "input is required" });
        return fanar.synthesizeSpeech(fcfg, { model: "Fanar-Aura-TTS-2", input, voice, responseFormat });
      }
      case "stt": {
        const base64 = typeof body.audioBase64 === "string" ? body.audioBase64 : "";
        if (!base64) throw new FanarProviderError({ code: "invalid_request", message: "audioBase64 is required" });
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        if (bytes.length > 4 * 1024 * 1024) throw new FanarProviderError({ code: "invalid_request", message: "audio exceeds 4 MB" });
        return fanar.transcribeAudio(fcfg, {
          model: typeof body.model === "string" ? body.model : "Fanar-Aura-STT-1",
          audio: bytes,
          filename: typeof body.filename === "string" ? body.filename : "audio.mp3",
          mimeType: typeof body.mimeType === "string" ? body.mimeType : "audio/mpeg",
          format: body.format === "json" ? "json" : body.format === "srt" ? "srt" : "text",
        });
      }
      default:
        return { ok: false, error: new FanarProviderError({ code: "not_found", message: `Unknown media op.` }), status: 404, ms: 0 };
    }
  })().catch((error: unknown) => ({
    ok: false as const,
    error: error instanceof FanarProviderError
      ? error
      : new FanarProviderError({ code: "invalid_request", message: error instanceof Error ? error.message : "invalid request" }),
    status: null,
    ms: 0,
  }));

  if (!result.ok) {
    const pub = toPublicError(result.error);
    logEvent(buildEvent("ai_media", cid, { outcome: "error", op, code: pub.code, callerRole: caller.role }));
    return errorResponse(cid, httpStatusForError(result.error), pub.code, pub.message);
  }

  // TTS returns binary audio; everything else is JSON.
  if (op === "tts") {
    const value = result.value as fanar.TtsResult;
    logEvent(buildEvent("ai_media", cid, { outcome: "ok", op, callerRole: caller.role, bytes: value.audio.byteLength }));
    return new Response(value.audio, {
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": value.contentType, "x-ai-correlation-id": cid },
    });
  }

  logEvent(buildEvent("ai_media", cid, { outcome: "ok", op, callerRole: caller.role }));
  return jsonResponse(cid, { op, data: result.value, correlationId: cid });
}

// ─── Entry point ─────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });

  const cid = newCorrelationId();

  try {
    const url = new URL(req.url);
    const actionFromQuery = url.searchParams.get("action");
    if (req.method === "GET") {
      if (actionFromQuery === "health") {
        return jsonResponse(cid, {
          ok: providerConfigured(config),
          configured: providerConfigured(config),
          routableModels: [...registry.available].length,
          registryRefreshedAt: registry.refreshedAt,
          lastProbe,
          version: "2026-10-18",
        });
      }
      return errorResponse(cid, 405, "invalid_request", "Use POST for this action.");
    }
    if (req.method !== "POST") return errorResponse(cid, 405, "invalid_request", "Method not allowed.");

    const rawBody = await req.text();
    if (rawBody.length > MAX_BODY_CHARS) return errorResponse(cid, 413, "invalid_request", "Request body is too large.");
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return errorResponse(cid, 400, "invalid_request", "Invalid JSON body.");
    }

    const action = typeof body.action === "string" ? body.action : "chat";
    switch (action) {
      case "chat":
        return await handleChat(cid, body, req, config);
      case "models": {
        const { caller } = await resolveCaller(req, "system");
        const isStaff = caller.role === "admin" || caller.role === "manager" || caller.role === "pharmacist";
        const view = registryView(registry).map((model) => ({
          id: model.id,
          label: model.label,
          kind: model.kind,
          capabilities: model.capabilities,
          rateLimit: model.rateLimit,
          endpoint: model.endpoint,
          availability: model.availability,
          routable: model.routable,
          ...(isStaff ? { availabilityDetail: model.availabilityDetail, notes: model.notes, priority: model.priority } : {}),
        }));
        return jsonResponse(cid, {
          auto: true,
          models: view,
          routableCount: view.filter((m) => m.routable).length,
          correlationId: cid,
        });
      }
      case "health": {
        const { caller } = await resolveCaller(req, "system");
        const isStaff = caller.role === "admin" || caller.role === "manager";
        return jsonResponse(cid, {
          ok: providerConfigured(config),
          configured: providerConfigured(config),
          routableModels: [...registry.available].length,
          registryRefreshedAt: registry.refreshedAt,
          lastProbe,
          correlationId: cid,
          ...(isStaff ? {
            usage: {
              startedAt: usage.startedAt,
              chat: usage.chat,
              byModel: usage.byModel,
              byTask: usage.byTask,
              toolCalls: usage.toolCalls,
              rateLimitBuckets: limiter.size(),
            },
          } : {}),
        });
      }
      case "usage": {
        const { caller } = await resolveCaller(req, "admin");
        if (caller.role !== "admin" && caller.role !== "manager") {
          return errorResponse(cid, 403, "forbidden", "Staff access required.");
        }
        return jsonResponse(cid, {
          startedAt: usage.startedAt,
          chat: usage.chat,
          byModel: usage.byModel,
          byTask: usage.byTask,
          toolCalls: usage.toolCalls,
          rateLimitBuckets: limiter.size(),
          registryRefreshedAt: registry.refreshedAt,
          lastProbe,
          correlationId: cid,
        });
      }
      case "tool":
        return await handleTool(cid, body, req, config);
      case "tools":
        return await handleToolCatalogue(cid, req);
      case "media":
        return await handleMedia(cid, body, req, config);
      default:
        return errorResponse(cid, 404, "not_found", `Unknown action.`);
    }
  } catch (thrown) {
    logEvent(buildEvent("ai_gateway", cid, {
      outcome: "error",
      code: thrown instanceof FanarProviderError ? thrown.code : "internal",
    }));
    return errorResponse(cid, 500, "internal", "Unexpected gateway error.");
  }
});
