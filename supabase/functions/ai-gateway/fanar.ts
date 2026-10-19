/**
 * ai-gateway — Fanar provider adapter.
 *
 * Typed, transport-only module. It knows the verified Fanar API contract
 * (base https://api.fanar.qa, Bearer auth, OpenAI-style chat payloads with
 * FastAPI-style error bodies) and nothing about the pharmacy domain.
 *
 * Guarantees:
 *   • No environment access here — config is injected, so this module runs
 *     unchanged in the Edge Runtime and under `node --test`.
 *   • fetch / sleep / clock are injectable for deterministic tests.
 *   • Bounded retries only for retryable classes (429 / 5xx / network /
 *     timeout), honoring Retry-After, capped by maxRetries.
 *   • Streaming responses are returned as raw Response objects after the
 *     status gate; mid-stream failures surface as stream termination, never
 *     as fabricated content.
 *   • The API key is only ever placed into the Authorization header — it is
 *     never logged, echoed, or embedded in errors.
 */

import {
  classifyHttpError,
  classifyThrownError,
  FanarProviderError,
} from "./errors.ts";
import type {
  NormalizedChatResponse,
  NormalizedToolCall,
  NormalizedUsage,
} from "./types.ts";

export interface FanarConfig {
  apiKey: string;
  baseUrl: string;
  requestTimeoutMs: number;
  streamTimeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  maxRetryDelayMs: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  nowImpl?: () => number;
}

export interface FanarOk<T> {
  ok: true;
  value: T;
  status: number;
  ms: number;
}
export interface FanarErr {
  ok: false;
  error: FanarProviderError;
  status: number | null;
  ms: number;
}
export type FanarResult<T> = FanarOk<T> | FanarErr;

export interface ChatCompletionRequest {
  model: string;
  messages: { role: string; content: string }[];
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  stream?: boolean;
  stop?: string[];
  tools?: { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }[];
}

export interface RawChatCompletion {
  id?: string;
  choices?: {
    index?: number;
    finish_reason?: string | null;
    message?: {
      role?: string;
      content?: unknown;
      tool_calls?: unknown;
      references?: unknown;
    };
  }[];
  created?: number;
  model?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function buildHeaders(cfg: FanarConfig): HeadersInit {
  return {
    Authorization: `Bearer ${cfg.apiKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

/**
 * Core JSON request with bounded retries. `parse` converts a 2xx body; thrown
 * parse errors classify as invalid_provider_response (no retry — a broken
 * body will not heal by repeating).
 */
async function requestJson<T>(
  cfg: FanarConfig,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown; timeoutMs?: number },
  parse: (raw: unknown) => T,
): Promise<FanarResult<T>> {
  const fetchImpl = cfg.fetchImpl ?? fetch;
  const sleep = cfg.sleepImpl ?? defaultSleep;
  const now = cfg.nowImpl ?? (() => Date.now());
  const timeoutMs = init.timeoutMs ?? cfg.requestTimeoutMs;

  let attempt = 0;
  let lastError: FanarProviderError | null = null;

  while (attempt <= cfg.maxRetries) {
    const startedAt = now();
    attempt += 1;
    try {
      const response = await fetchImpl(`${cfg.baseUrl}${path}`, {
        method: init.method,
        headers: buildHeaders(cfg),
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        const error = classifyHttpError(response.status, bodyText, response.headers.get("retry-after"), now());
        lastError = error;
        if (!error.retryable || attempt > cfg.maxRetries) {
          return { ok: false, error, status: response.status, ms: now() - startedAt };
        }
        const delay = Math.min(error.retryAfterMs ?? cfg.retryBaseDelayMs * attempt, cfg.maxRetryDelayMs);
        await sleep(delay);
        continue;
      }

      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        return {
          ok: false,
          error: new FanarProviderError({
            code: "invalid_provider_response",
            message: "The AI provider returned a response this gateway could not process.",
            status: response.status,
          }),
          status: response.status,
          ms: now() - startedAt,
        };
      }
      try {
        return { ok: true, value: parse(raw), status: response.status, ms: now() - startedAt };
      } catch (parseError) {
        return {
          ok: false,
          error: new FanarProviderError({
            code: "invalid_provider_response",
            message: "The AI provider returned a response this gateway could not process.",
            status: response.status,
            providerDetail: parseError instanceof Error ? parseError.message : String(parseError),
          }),
          status: response.status,
          ms: now() - startedAt,
        };
      }
    } catch (thrown) {
      const error = classifyThrownError(thrown);
      lastError = error;
      if (!error.retryable || attempt > cfg.maxRetries) {
        return { ok: false, error, status: null, ms: now() - startedAt };
      }
      await sleep(Math.min(cfg.retryBaseDelayMs * attempt, cfg.maxRetryDelayMs));
    }
  }

  return {
    ok: false,
    error: lastError ?? new FanarProviderError({ code: "provider_error", message: "The AI provider reported an internal error." }),
    status: null,
    ms: 0,
  };
}

// ─── Normalization ───────────────────────────────────────────────────────────

export function normalizeUsage(raw: RawChatCompletion["usage"]): NormalizedUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const prompt = Number(raw.prompt_tokens ?? 0) || 0;
  const completion = Number(raw.completion_tokens ?? 0) || 0;
  const total = Number(raw.total_tokens ?? prompt + completion) || prompt + completion;
  return { promptTokens: prompt, completionTokens: completion, totalTokens: total };
}

export function normalizeContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const record = part as Record<string, unknown>;
          if (typeof record.text === "string") return record.text;
        }
        return "";
      })
      .join("")
      .trim();
  }
  return "";
}

export function normalizeToolCalls(raw: unknown): NormalizedToolCall[] {
  if (!Array.isArray(raw)) return [];
  const calls: NormalizedToolCall[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const fn = (record.function ?? {}) as Record<string, unknown>;
    const name = typeof fn.name === "string" ? fn.name : null;
    if (!name) continue;
    const args = typeof fn.arguments === "string"
      ? fn.arguments
      : fn.arguments === undefined
        ? "{}"
        : JSON.stringify(fn.arguments);
    calls.push({
      id: typeof record.id === "string" && record.id.length > 0 ? record.id : `call_${index}`,
      name,
      arguments: args,
    });
  }
  return calls;
}

export function normalizeReferences(raw: unknown): NormalizedChatResponse["references"] {
  if (!Array.isArray(raw)) return [];
  const refs: NormalizedChatResponse["references"] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    refs.push({
      number: Number(record.number ?? 0) || 0,
      source: typeof record.source === "string" ? record.source : "",
      content: typeof record.content === "string" ? record.content.slice(0, 500) : "",
    });
  }
  return refs;
}

export function normalizeChatResponse(requestedModel: string, raw: unknown): NormalizedChatResponse {
  const data = (raw ?? {}) as RawChatCompletion;
  const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
  if (!choice || typeof choice !== "object") {
    throw new Error("chat response has no choices");
  }
  const message = choice.message ?? {};
  return {
    requestedModel,
    providerModel: typeof data.model === "string" ? data.model : requestedModel,
    content: normalizeContent(message.content),
    finishReason: typeof choice.finish_reason === "string" ? choice.finish_reason : null,
    toolCalls: normalizeToolCalls(message.tool_calls),
    references: normalizeReferences(message.references),
    usage: normalizeUsage(data.usage ?? null),
    created: typeof data.created === "number" ? data.created : null,
    providerRequestId: typeof data.id === "string" ? data.id : null,
  };
}

// ─── Endpoints ───────────────────────────────────────────────────────────────

export function listModels(cfg: FanarConfig): Promise<FanarResult<{ id: string; ids: string[] }>> {
  return requestJson(cfg, "/v1/models", { method: "GET" }, (raw) => {
    const data = raw as { id?: string; models?: { id?: unknown }[] };
    const ids = Array.isArray(data.models)
      ? data.models.map((m) => (typeof m?.id === "string" ? m.id : "")).filter((v): v is string => v.length > 0)
      : [];
    return { id: typeof data.id === "string" ? data.id : "", ids };
  });
}

export function chatCompletion(cfg: FanarConfig, req: ChatCompletionRequest): Promise<FanarResult<NormalizedChatResponse>> {
  const body = {
    model: req.model,
    messages: req.messages,
    ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.topP !== undefined ? { top_p: req.topP } : {}),
    ...(req.stop !== undefined ? { stop: req.stop } : {}),
    ...(req.tools !== undefined ? { tools: req.tools } : {}),
    stream: false,
  };
  return requestJson(cfg, "/v1/chat/completions", { method: "POST", body }, (raw) => normalizeChatResponse(req.model, raw));
}

/**
 * Open a streaming chat completion. The status gate happens here (including
 * bounded retries for pre-stream failures); once bytes flow, the caller pipes
 * them — no retry can occur after partial output by construction.
 */
export async function streamChatCompletion(
  cfg: FanarConfig,
  req: ChatCompletionRequest,
): Promise<FanarResult<Response>> {
  const fetchImpl = cfg.fetchImpl ?? fetch;
  const sleep = cfg.sleepImpl ?? defaultSleep;
  const now = cfg.nowImpl ?? (() => Date.now());

  const body = {
    model: req.model,
    messages: req.messages,
    ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    stream: true,
  };

  let attempt = 0;
  let lastError: FanarProviderError | null = null;
  while (attempt <= cfg.maxRetries) {
    const startedAt = now();
    attempt += 1;
    try {
      const response = await fetchImpl(`${cfg.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { ...buildHeaders(cfg), Accept: "text/event-stream" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(cfg.streamTimeoutMs),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        const error = classifyHttpError(response.status, text, response.headers.get("retry-after"), now());
        lastError = error;
        if (!error.retryable || attempt > cfg.maxRetries) {
          return { ok: false, error, status: response.status, ms: now() - startedAt };
        }
        await sleep(Math.min(error.retryAfterMs ?? cfg.retryBaseDelayMs * attempt, cfg.maxRetryDelayMs));
        continue;
      }
      if (!response.body) {
        return {
          ok: false,
          error: new FanarProviderError({
            code: "invalid_provider_response",
            message: "The AI provider returned an empty stream.",
          }),
          status: response.status,
          ms: now() - startedAt,
        };
      }
      return { ok: true, value: response, status: response.status, ms: now() - startedAt };
    } catch (thrown) {
      const error = classifyThrownError(thrown);
      lastError = error;
      if (!error.retryable || attempt > cfg.maxRetries) {
        return { ok: false, error, status: null, ms: now() - startedAt };
      }
      await sleep(Math.min(cfg.retryBaseDelayMs * attempt, cfg.maxRetryDelayMs));
    }
  }
  return {
    ok: false,
    error: lastError ?? new FanarProviderError({ code: "provider_error", message: "The AI provider reported an internal error." }),
    status: null,
    ms: 0,
  };
}

/** Parse one SSE line group into a data payload string ("" for non-data lines). */
export function parseSseDataLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return "";
  return trimmed.slice("data:".length).trim();
}

/** Aggregate a streamed Response into final text (used by tests and server-side callers). */
export async function collectStreamText(response: Response, maxChunks = 500): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let chunks = 0;
  while (chunks < maxChunks) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks += 1;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const payload = parseSseDataLine(line);
      if (!payload || payload === "[DONE]") continue;
      try {
        const chunk = JSON.parse(payload) as { choices?: { delta?: { content?: unknown } }[] };
        const delta = chunk.choices?.[0]?.delta?.content;
        if (typeof delta === "string") text += delta;
      } catch {
        // ignore unparseable keep-alive fragments
      }
    }
  }
  return text;
}

export function translate(
  cfg: FanarConfig,
  req: { model: string; text: string; langpair: "en-ar" | "ar-en" },
): Promise<FanarResult<{ text: string }>> {
  return requestJson(cfg, "/v1/translations", { method: "POST", body: req }, (raw) => {
    const data = raw as Record<string, unknown>;
    const text = typeof data.text === "string" ? data.text
      : typeof data.translation === "string" ? data.translation
      : typeof data.output === "string" ? data.output
      : "";
    return { text };
  });
}

export interface ModerationScores {
  safety: number | null;
  culturalAwareness: number | null;
  extra: Record<string, number>;
}

export function moderate(
  cfg: FanarConfig,
  req: { model: string; prompt: string; response: string },
): Promise<FanarResult<ModerationScores>> {
  return requestJson(cfg, "/v1/moderations", { method: "POST", body: req }, (raw) => {
    const data = (raw ?? {}) as Record<string, unknown>;
    const extra: Record<string, number> = {};
    let safety: number | null = null;
    let culturalAwareness: number | null = null;
    for (const [key, value] of Object.entries(data)) {
      if (typeof value !== "number") continue;
      if (key === "safety") safety = value;
      else if (key === "cultural_awareness") culturalAwareness = value;
      else extra[key] = value;
    }
    return { safety, culturalAwareness, extra };
  });
}

export function generatePoem(
  cfg: FanarConfig,
  req: { model: string; prompt: string },
): Promise<FanarResult<{ poem: string }>> {
  return requestJson(cfg, "/v1/poems/generations", { method: "POST", body: req }, (raw) => {
    const data = (raw ?? {}) as Record<string, unknown>;
    const poem = typeof data.poem === "string" ? data.poem
      : typeof data.text === "string" ? data.text
      : typeof data.content === "string" ? data.content
      : "";
    return { poem };
  });
}

export function generateImage(
  cfg: FanarConfig,
  req: { model: string; prompt: string; revise?: boolean },
): Promise<FanarResult<{ images: { url: string | null; b64: string | null }[]; revisedPrompt?: string | null }>> {
  return requestJson(cfg, "/v1/images/generations", { method: "POST", body: req }, (raw) => {
    const data = (raw ?? {}) as { data?: Record<string, unknown>[] };
    const images = Array.isArray(data.data)
      ? data.data.map((item) => ({
          url: typeof item.url === "string" ? item.url : null,
          b64: typeof item.b64_json === "string" ? item.b64_json : null,
        }))
      : [];
    return { images, revisedPrompt: null };
  });
}

export function validateSadiqText(
  cfg: FanarConfig,
  req: { model: string; text: string },
): Promise<FanarResult<Record<string, unknown>>> {
  return requestJson(cfg, "/v1/sadiq/validate", { method: "POST", body: req }, (raw) => (raw ?? {}) as Record<string, unknown>);
}

export function getTokens(
  cfg: FanarConfig,
  req: { model: string; content: string },
): Promise<FanarResult<{ tokens: number[]; maxRequestTokens: number | null }>> {
  return requestJson(cfg, "/v1/tokens", { method: "POST", body: req }, (raw) => {
    const data = (raw ?? {}) as { tokens?: unknown; max_request_tokens?: unknown };
    return {
      tokens: Array.isArray(data.tokens) ? data.tokens.filter((t): t is number => typeof t === "number") : [],
      maxRequestTokens: typeof data.max_request_tokens === "number" ? data.max_request_tokens : null,
    };
  });
}

export function listVoices(cfg: FanarConfig): Promise<FanarResult<{ voices: unknown[] }>> {
  return requestJson(cfg, "/v1/audio/voices", { method: "GET" }, (raw) => {
    const data = (raw ?? {}) as { voices?: unknown[] };
    return { voices: Array.isArray(data.voices) ? data.voices : [] };
  });
}

export interface TtsResult {
  audio: Uint8Array;
  contentType: string;
}

export async function synthesizeSpeech(
  cfg: FanarConfig,
  req: { model: string; input: string; voice: string; responseFormat?: "mp3" | "wav" },
): Promise<FanarResult<TtsResult>> {
  const fetchImpl = cfg.fetchImpl ?? fetch;
  const now = cfg.nowImpl ?? (() => Date.now());
  const startedAt = now();
  try {
    const response = await fetchImpl(`${cfg.baseUrl}/v1/audio/speech`, {
      method: "POST",
      headers: buildHeaders(cfg),
      body: JSON.stringify({
        model: req.model,
        input: req.input,
        voice: req.voice,
        ...(req.responseFormat ? { response_format: req.responseFormat } : {}),
      }),
      signal: AbortSignal.timeout(cfg.requestTimeoutMs),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return { ok: false, error: classifyHttpError(response.status, text, response.headers.get("retry-after"), now()), status: response.status, ms: now() - startedAt };
    }
    const buffer = await response.arrayBuffer();
    return {
      ok: true,
      value: { audio: new Uint8Array(buffer), contentType: response.headers.get("content-type") ?? "audio/mpeg" },
      status: response.status,
      ms: now() - startedAt,
    };
  } catch (thrown) {
    return { ok: false, error: classifyThrownError(thrown), status: null, ms: now() - startedAt };
  }
}

export async function transcribeAudio(
  cfg: FanarConfig,
  req: { model: string; audio: Uint8Array; filename: string; mimeType: string; format?: "text" | "srt" | "json" },
): Promise<FanarResult<{ text: string }>> {
  const fetchImpl = cfg.fetchImpl ?? fetch;
  const now = cfg.nowImpl ?? (() => Date.now());
  const startedAt = now();
  try {
    const form = new FormData();
    form.append("file", new Blob([req.audio as BlobPart], { type: req.mimeType }), req.filename);
    form.append("model", req.model);
    form.append("format", req.format ?? "text");
    const response = await fetchImpl(`${cfg.baseUrl}/v1/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(cfg.requestTimeoutMs),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return { ok: false, error: classifyHttpError(response.status, text, response.headers.get("retry-after"), now()), status: response.status, ms: now() - startedAt };
    }
    const text = await response.text();
    let normalized = text.trim();
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (typeof parsed.text === "string") normalized = parsed.text;
    } catch {
      // plain-text format
    }
    return { ok: true, value: { text: normalized }, status: response.status, ms: now() - startedAt };
  } catch (thrown) {
    return { ok: false, error: classifyThrownError(thrown), status: null, ms: now() - startedAt };
  }
}

export function createDeepResearchJob(
  cfg: FanarConfig,
  req: Record<string, unknown>,
): Promise<FanarResult<{ jobId: string; raw: Record<string, unknown> }>> {
  return requestJson(cfg, "/v1/sadiq/deep-research", { method: "POST", body: req }, (raw) => {
    const data = (raw ?? {}) as Record<string, unknown>;
    const jobId = typeof data.id === "string" ? data.id : typeof data.job_id === "string" ? data.job_id : "";
    return { jobId, raw: data };
  });
}

export function getDeepResearchJob(cfg: FanarConfig, jobId: string): Promise<FanarResult<Record<string, unknown>>> {
  return requestJson(cfg, `/v1/sadiq/deep-research/${encodeURIComponent(jobId)}`, { method: "GET" }, (raw) => (raw ?? {}) as Record<string, unknown>);
}

export function cancelDeepResearchJob(cfg: FanarConfig, jobId: string): Promise<FanarResult<Record<string, unknown>>> {
  return requestJson(cfg, `/v1/sadiq/deep-research/${encodeURIComponent(jobId)}/cancel`, { method: "POST" }, (raw) => (raw ?? {}) as Record<string, unknown>);
}
