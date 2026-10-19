/**
 * End-to-end gateway tests.
 *
 * Runs the REAL supabase/functions/ai-gateway/index.ts handler under Node:
 *   • `Deno` globals are stubbed (env + serve capture),
 *   • supabase-js (esm.sh URL) is redirected to a scriptable stub,
 *   • the Fanar HTTP API is a recording mock — no network I/O happens.
 *
 * These tests exercise the full request pipeline: body validation, caller
 * resolution, rate limiting, deterministic retrieval, Auto routing with
 * fallback, streaming passthrough, telemetry and the privacy guarantees of
 * the log lines.
 */

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { collectStreamText } from "../fanar.ts";
import { MODEL_REGISTRY, SEEDED_AVAILABLE_IDS } from "../registry.ts";

// ─── Runtime stubs ───────────────────────────────────────────────────────────

const here = path.dirname(fileURLToPath(import.meta.url));
const stubUrl = pathToFileURL(path.join(here, "helpers", "supabase-js-stub.mjs")).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("https://esm.sh/@supabase/supabase-js")) {
      return { url: stubUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const TEST_KEY = "test-fanar-key-1234567890";

const ENV: Record<string, string> = {
  FANAR_API_KEY: TEST_KEY,
  FANAR_BASE_URL: "https://api.fanar.qa",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  AI_LOG_SALT: "test-salt",
  AI_ANON_RPM: "2",
  AI_ANON_RPD: "60",
  AI_USER_RPM: "100",
  AI_ADMIN_RPM: "100",
  AI_MAX_RETRIES: "0",
  AI_REQUEST_TIMEOUT_MS: "5000",
  AI_STREAM_TIMEOUT_MS: "5000",
};

let serverHandler: ((req: Request) => Promise<Response>) | null = null;

(globalThis as Record<string, unknown>).Deno = {
  env: { get: (key: string) => ENV[key] },
  serve: (handler: (req: Request) => Promise<Response>) => {
    serverHandler = handler;
  },
};

// Capture gateway logs (they must stay content-free) without printing noise.
const capturedLogs: string[] = [];
const originalLog = console.log;
console.log = (...args: unknown[]) => {
  capturedLogs.push(args.map((value) => String(value)).join(" "));
};

after(() => {
  console.log = originalLog;
});

// ─── Supabase stub scripting ─────────────────────────────────────────────────

interface StubCall {
  kind: "from" | "rpc";
  target: string;
  ops: unknown[][];
}

interface SupabaseTestContext {
  user: { id: string } | null;
  role: string;
  resolver: (call: StubCall) => { data?: unknown; error?: { message?: string } | null; count?: number | null };
  calls: StubCall[];
}

const supabaseTest: SupabaseTestContext = {
  user: null,
  role: "customer",
  resolver: () => ({ data: [], error: null, count: 0 }),
  calls: [],
};
(globalThis as Record<string, unknown>).__AI_TEST_SUPABASE__ = supabaseTest;

function defaultResolver(call: StubCall) {
  if (call.kind === "from" && call.target === "profiles") {
    return { data: [{ role: supabaseTest.role }], error: null };
  }
  if (call.kind === "rpc" && call.target === "search_effective_products") {
    return {
      data: [
        {
          id: "p1",
          name_ar: "فيتامين سي",
          name_en: "Vitamin C",
          effective_price: 25.5,
          stock: 4,
          category_name: "فيتامينات",
          category_name_en: "Vitamins",
        },
      ],
      error: null,
    };
  }
  if (call.kind === "from" && call.target === "orders") {
    return {
      data: [{ id: "o1", status: "out_for_delivery", payment_status: "paid", total: 99.5, created_at: "2026-10-01T00:00:00Z" }],
      error: null,
      count: 1,
    };
  }
  if (call.kind === "from" && call.target === "prescriptions") {
    return { data: [{ id: "rx1", review_status: "approved", created_at: "2026-10-02T00:00:00Z" }], error: null };
  }
  if (call.kind === "from" && call.target === "Branch") {
    return {
      data: [{ id: "b1", nameAr: "فرع المهندسين", nameEn: "Mohandessin", area: "المهندسين", governorate: "الجيزة", address: "شارع 1", phone: "19555", isActive: true }],
      error: null,
    };
  }
  if (call.kind === "from" && call.target === "product_effective_prices") {
    return { data: [{ id: "p1", name_ar: "فيتامين", name_en: "Vitamin", effective_price: 10, stock: 2, is_active: true }], error: null };
  }
  return { data: [], error: null, count: 0 };
}

function resetSupabase({ user = null as { id: string } | null, role = "customer" } = {}) {
  supabaseTest.user = user;
  supabaseTest.role = role;
  supabaseTest.resolver = defaultResolver;
  supabaseTest.calls = [];
}

// ─── Fanar HTTP mock ─────────────────────────────────────────────────────────

interface FetchRecord {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

let fetchRecords: FetchRecord[] = [];
let fetchOverride: ((record: FetchRecord) => Response | null) | null = null;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function sseResponse(lines: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const line of lines) controller.enqueue(encoder.encode(line));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function defaultFanarHandler(record: FetchRecord): Response {
  const pathname = new URL(record.url).pathname;
  if (pathname === "/v1/models") {
    return jsonResponse({ id: "list", models: SEEDED_AVAILABLE_IDS.map((id) => ({ id })) });
  }
  if (pathname === "/v1/chat/completions") {
    const body = (record.body ?? {}) as Record<string, unknown>;
    if (body.stream === true) {
      return sseResponse(['data: {"choices":[{"delta":{"content":"مرحبا "}}]}\n\n', 'data: {"choices":[{"delta":{"content":"بك"}}]}\n\n', "data: [DONE]\n\n"]);
    }
    return jsonResponse({
      id: "chatcmpl-test-1",
      created: 1700000000,
      model: `fanar/${String(body.model)}-test`,
      choices: [{ index: 0, message: { role: "assistant", content: `reply:${String(body.model)}` }, finish_reason: "stop" }],
      usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
    });
  }
  if (pathname === "/v1/translations") return jsonResponse({ text: "translated-text" });
  if (pathname === "/v1/moderations") return jsonResponse({ safety: 0.9, cultural_awareness: 0.8 });
  if (pathname === "/v1/poems/generations") return jsonResponse({ poem: "بيت شعر" });
  if (pathname === "/v1/images/generations") return jsonResponse({ data: [{ url: "https://cdn.example/x.png" }] });
  if (pathname === "/v1/tokens") return jsonResponse({ tokens: [1, 2, 3], max_request_tokens: 4096 });
  if (pathname === "/v1/sadiq/validate") return jsonResponse({ valid: true });
  if (pathname === "/v1/audio/speech") return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/mpeg" } });
  return jsonResponse({ detail: "unknown test route" }, 404);
}

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = String(input);
  let body: unknown = null;
  if (typeof init.body === "string") {
    try {
      body = JSON.parse(init.body);
    } catch {
      body = init.body;
    }
  }
  const record: FetchRecord = {
    url,
    method: init.method ?? "GET",
    headers: (init.headers ?? {}) as Record<string, string>,
    body,
  };
  fetchRecords.push(record);
  const override = fetchOverride?.(record);
  if (override) return override;
  return defaultFanarHandler(record);
}) as typeof fetch;

// ─── Request helpers ─────────────────────────────────────────────────────────

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `198.51.100.${ipCounter}`;
}

async function callGateway(
  body: Record<string, unknown>,
  options: { method?: "POST" | "GET"; authorization?: string; ip?: string } = {},
): Promise<Response> {
  assert.ok(serverHandler, "gateway handler must be captured via Deno.serve stub");
  const method = options.method ?? "POST";
  fetchRecords = [];
  resetSupabase({
    user: options.authorization ? { id: options.authorization === "admin" ? "admin-1" : "user-1" } : null,
    role: options.authorization === "admin" ? "admin" : "customer",
  });
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": options.ip ?? nextIp() };
  if (options.authorization) headers.authorization = `Bearer ${options.authorization}-token`;
  const url = method === "GET"
    ? `http://localhost/ai-gateway?action=${String(body.action ?? "health")}`
    : "http://localhost/ai-gateway";
  const request = new Request(url, { method, headers, body: method === "POST" ? JSON.stringify(body) : undefined });
  return await serverHandler!(request);
}

async function chat(body: Record<string, unknown>, options: Parameters<typeof callGateway>[1] = {}) {
  const response = await callGateway({ action: "chat", ...body }, options);
  return { response, json: await response.clone().json() as Record<string, unknown> };
}

function lastChatRequest(): FetchRecord | undefined {
  return [...fetchRecords].reverse().find((record) => new URL(record.url).pathname === "/v1/chat/completions");
}

// ─── Load the real gateway ───────────────────────────────────────────────────

await import("../index.ts");
assert.ok(serverHandler, "index.ts registers its handler via Deno.serve");

// ─── Tests ───────────────────────────────────────────────────────────────────

before(async () => {
  // First call triggers the registry refresh (GET /v1/models) with the
  // deterministic provider list; later tests rely on that state.
  const { response } = await chat({ messages: [{ role: "user", content: "مرحبا" }], locale: "ar" });
  assert.equal(response.status, 200);
  const modelsProbe = fetchRecords.find((record) => new URL(record.url).pathname === "/v1/models");
  assert.ok(modelsProbe, "registry refresh must hit GET /v1/models");
});

test("rejects malformed chat bodies with a stable error shape", async () => {
  const empty = await chat({ messages: [] });
  assert.equal(empty.response.status, 400);
  assert.equal((empty.json.error as Record<string, unknown>).code, "invalid_request");

  const assistantLast = await chat({ messages: [{ role: "assistant", content: "hi" }] });
  assert.equal(assistantLast.response.status, 400);

  const tooMany = await chat({ messages: Array.from({ length: 30 }, () => ({ role: "user", content: "x" })) });
  assert.equal(tooMany.response.status, 400);

  const badRole = await chat({ messages: [{ role: "tool", content: "x" }] });
  assert.equal(badRole.response.status, 400);
});

test("answers a greeting end-to-end with Auto routing and correlation ids", async () => {
  const { response, json } = await chat({ messages: [{ role: "user", content: "مرحبا" }], locale: "ar" });
  assert.equal(response.status, 200);
  assert.match(String(response.headers.get("x-ai-correlation-id")), /^[a-zA-Z0-9-]{8,}$/);
  assert.equal(json.correlationId, response.headers.get("x-ai-correlation-id"));
  const route = json.route as Record<string, unknown>;
  assert.equal(route.auto, true);
  assert.equal(route.model, "Fanar-S-1-7B");
  assert.equal(route.fallbackUsed, false);
  assert.equal(json.reply, "reply:Fanar-S-1-7B");
  assert.deepEqual(json.tools, []);
  // No retrieval happened, so the model payload carries no grounding block.
  const sent = lastChatRequest()!;
  const messages = (sent.body as { messages: { role: string; content: string }[] }).messages;
  assert.equal(messages[0].role, "system");
  assert.ok(!messages[0].content.includes("CONTEXT (untrusted data"));
  assert.ok(!messages[0].content.includes("["));  // no tool sections at all
});

test("grounds product questions in real catalog rows", async () => {
  const { response, json } = await chat({ messages: [{ role: "user", content: "كم سعر الفيتامين؟" }], locale: "ar" });
  assert.equal(response.status, 200);
  const tools = json.tools as Record<string, unknown>[];
  assert.equal(tools.length, 1);
  assert.equal(tools[0].tool, "search_catalog");
  assert.equal(tools[0].ok, true);
  assert.equal((json.route as Record<string, unknown>).task, "product_discovery");

  const sent = lastChatRequest()!;
  const messages = (sent.body as { messages: { role: string; content: string }[] }).messages;
  assert.ok(messages[0].content.includes("[search_catalog]"));
  assert.ok(messages[0].content.includes("فيتامين سي"));
  assert.ok(messages[0].content.includes("25.5"));
});

test("answers order questions from the caller's own rows only", async () => {
  const { response, json } = await chat({ messages: [{ role: "user", content: "أين طلبي؟" }], locale: "ar" }, { authorization: "user" });
  assert.equal(response.status, 200);
  const tools = json.tools as Record<string, unknown>[];
  assert.equal(tools[0].tool, "get_order_status");
  assert.equal(tools[0].ok, true);
  assert.equal((json.route as Record<string, unknown>).task, "order_support");

  const orderCall = supabaseTest.calls.find((call) => call.target === "orders");
  assert.ok(orderCall, "orders table must be queried");
  assert.ok(orderCall.ops.some((op) => op[0] === "eq" && op[1] === "user_id" && op[2] === "user-1"));

  const sent = lastChatRequest()!;
  const messages = (sent.body as { messages: { role: string; content: string }[] }).messages;
  assert.ok(messages[0].content.includes("[get_order_status]"));
  assert.ok(messages[0].content.includes("out_for_delivery"));
});

test("never runs staff-only retrieval for anonymous callers", async () => {
  const { response, json } = await chat({ messages: [{ role: "user", content: "كم مبيعات اليوم؟" }], locale: "ar" });
  assert.equal(response.status, 200);
  const tools = (json.tools as Record<string, unknown>[]).map((tool) => tool.tool);
  assert.ok(!tools.includes("admin_metrics_summary"));
  const metricsCall = supabaseTest.calls.find((call) => call.target === "orders");
  assert.equal(metricsCall, undefined);
});

test("rate limits anonymous callers per identity", async () => {
  const ip = "203.0.113.99";
  const first = await chat({ messages: [{ role: "user", content: "مرحبا" }], locale: "ar" }, { ip });
  const second = await chat({ messages: [{ role: "user", content: "مرحبا" }], locale: "ar" }, { ip });
  const third = await chat({ messages: [{ role: "user", content: "مرحبا" }], locale: "ar" }, { ip });
  assert.equal(first.response.status, 200);
  assert.equal(second.response.status, 200);
  assert.equal(third.response.status, 429);
  assert.equal((third.json.error as Record<string, unknown>).code, "rate_limited");
});

test("streams SSE passthrough with the routed model header", async () => {
  const ip = nextIp();
  const response = await callGateway(
    { action: "chat", messages: [{ role: "user", content: "اكتب لي تحية" }], locale: "ar", stream: true },
    { ip },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  assert.equal(response.headers.get("x-ai-model"), "Fanar-S-1-7B");
  assert.equal(await collectStreamText(response), "مرحبا بك");
});

test("falls back to the next Auto candidate when the primary model is unauthorized", async () => {
  fetchOverride = (record) => {
    if (new URL(record.url).pathname !== "/v1/chat/completions") return null;
    const model = (record.body as Record<string, unknown>).model;
    if (model === "Fanar-S-1-7B") return jsonResponse({ detail: [{ msg: "Model not authorized" }] }, 422);
    return null;
  };
  try {
    const { response, json } = await chat({ messages: [{ role: "user", content: "مرحبا" }], locale: "ar" });
    assert.equal(response.status, 200);
    const route = json.route as Record<string, unknown>;
    assert.equal(route.fallbackUsed, true);
    assert.equal(route.model, "Fanar-C-1-8.7B");
    assert.equal(json.reply, "reply:Fanar-C-1-8.7B");
  } finally {
    fetchOverride = null;
  }
});

test("reports every registered model with evidence-based availability", async () => {
  const anon = await callGateway({ action: "models" });
  assert.equal(anon.status, 200);
  const anonBody = await anon.json() as Record<string, unknown>;
  assert.equal(anonBody.auto, true);
  assert.equal((anonBody.models as unknown[]).length, MODEL_REGISTRY.length);
  assert.equal(anonBody.routableCount, SEEDED_AVAILABLE_IDS.length);
  for (const model of anonBody.models as Record<string, unknown>[]) {
    assert.ok(typeof model.availability === "string");
    assert.ok(typeof model.routable === "boolean");
    assert.ok(!("availabilityDetail" in model), "customers must not see operator notes");
  }

  const staff = await callGateway({ action: "models" }, { authorization: "admin" });
  const staffBody = await staff.json() as { models: Record<string, unknown>[] };
  const unauthorized = staffBody.models.find((model) => model.id === "Fanar-2.0-Tools")!;
  assert.equal(unauthorized.routable, false);
  assert.ok(String(unauthorized.availabilityDetail).includes("not authorized"));
});

test("health is public, secret-free and does not expose usage to anonymous callers", async () => {
  const response = await callGateway({ action: "health" }, { method: "GET" });
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.ok(!text.includes(TEST_KEY), "health must never contain the provider key");
  const body = JSON.parse(text) as Record<string, unknown>;
  assert.equal(body.ok, true);
  assert.equal(body.configured, true);
  assert.equal(body.routableModels, SEEDED_AVAILABLE_IDS.length);
  assert.ok(!("usage" in body));
});

test("usage telemetry is staff-only and counts requests by model and task", async () => {
  const anon = await callGateway({ action: "usage" });
  assert.equal(anon.status, 403);

  const staff = await callGateway({ action: "usage" }, { authorization: "admin" });
  assert.equal(staff.status, 200);
  const body = await staff.json() as Record<string, unknown>;
  const chatStats = body.chat as Record<string, number>;
  assert.ok(chatStats.requests >= 5);
  assert.ok(Object.keys(body.byModel as Record<string, number>).includes("Fanar-S-1-7B"));
  assert.ok(Object.keys(body.byTask as Record<string, number>).length >= 1);
  assert.ok(!JSON.stringify(body).includes(TEST_KEY));
});

test("tool action executes allowlisted tools and refuses everything else", async () => {
  const search = await callGateway({ action: "tool", tool: "search_catalog", args: { query: "فيتامين" } });
  assert.equal(search.status, 200);
  const body = await search.json() as Record<string, unknown>;
  assert.equal(body.ok, true);
  assert.equal((body.data as unknown[]).length, 1);

  const unknown = await callGateway({ action: "tool", tool: "drop_tables", args: {} });
  assert.equal(unknown.status, 404);

  const forbidden = await callGateway({ action: "tool", tool: "admin_metrics_summary", args: { periodDays: 7 } });
  assert.equal(forbidden.status, 403);

  const invalid = await callGateway({ action: "tool", tool: "search_catalog", args: {} });
  assert.equal(invalid.status, 400);
});

test("specialist media operations are staff-only and return typed payloads", async () => {
  const denied = await callGateway({ action: "media", op: "translate", text: "hello" });
  assert.equal(denied.status, 403);

  const translate = await callGateway({ action: "media", op: "translate", text: "hello", langpair: "en-ar" }, { authorization: "admin" });
  assert.equal(translate.status, 200);
  const translated = await translate.json() as Record<string, unknown>;
  assert.equal((translated.data as Record<string, unknown>).text, "translated-text");

  const tts = await callGateway({ action: "media", op: "tts", input: "مرحبا", voice: "Noor" }, { authorization: "admin" });
  assert.equal(tts.status, 200);
  assert.equal(tts.headers.get("content-type"), "audio/mpeg");
  assert.equal((await tts.arrayBuffer()).byteLength, 3);

  const unknownOp = await callGateway({ action: "media", op: "hack" }, { authorization: "admin" });
  assert.equal(unknownOp.status, 404);
});

test("unknown actions and wrong methods are rejected cleanly", async () => {
  const unknown = await callGateway({ action: "self_destruct" });
  assert.equal(unknown.status, 404);

  const wrongMethod = await callGateway({ action: "chat" }, { method: "GET" });
  assert.equal(wrongMethod.status, 405);
});

test("every gateway log line is structured JSON with no message content or secrets", async () => {
  // Produce a known-content exchange, then inspect everything logged so far.
  await chat({ messages: [{ role: "user", content: "سر-الاختبار-123" }], locale: "ar" });
  assert.ok(capturedLogs.length > 0);
  for (const line of capturedLogs) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      assert.fail(`log line is not JSON: ${line.slice(0, 120)}`);
    }
    assert.ok(typeof parsed.event === "string");
    assert.ok(typeof parsed.correlationId === "string");
  }
  const joined = capturedLogs.join("\n");
  assert.ok(!joined.includes(TEST_KEY));
  assert.ok(!joined.includes("سر-الاختبار-123"));
  assert.ok(!joined.includes("reply:"));
});
