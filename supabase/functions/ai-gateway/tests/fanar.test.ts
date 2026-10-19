import test from "node:test";
import assert from "node:assert/strict";
import {
  chatCompletion,
  collectStreamText,
  createDeepResearchJob,
  cancelDeepResearchJob,
  generateImage,
  generatePoem,
  getDeepResearchJob,
  getTokens,
  listModels,
  listVoices,
  moderate,
  normalizeChatResponse,
  normalizeContent,
  normalizeReferences,
  normalizeToolCalls,
  normalizeUsage,
  parseSseDataLine,
  streamChatCompletion,
  synthesizeSpeech,
  transcribeAudio,
  translate,
  type FanarConfig,
} from "../fanar.ts";

const KEY = "test-key-abcdef";

interface Recorded {
  url: string;
  init: RequestInit;
}

function cfg(fetchImpl: typeof fetch, overrides: Partial<FanarConfig> = {}): FanarConfig {
  return {
    apiKey: KEY,
    baseUrl: "https://api.fanar.qa",
    requestTimeoutMs: 5000,
    streamTimeoutMs: 5000,
    maxRetries: 0,
    retryBaseDelayMs: 10,
    maxRetryDelayMs: 50,
    fetchImpl,
    sleepImpl: async () => {},
    nowImpl: () => 1000,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function sseResponse(chunks: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

test("chatCompletion sends the documented payload and normalizes the answer", async () => {
  const calls: Recorded[] = [];
  const cfgFanar = cfg(async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return jsonResponse({
      id: "req-1",
      created: 1700000000,
      model: "fanar/Fanar-S-1-7B-20241231",
      choices: [{ index: 0, message: { role: "assistant", content: "مرحبا بك" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
  });
  const result = await chatCompletion(cfgFanar, { model: "Fanar-S-1-7B", messages: [{ role: "user", content: "مرحبا" }], maxTokens: 256, temperature: 0.2 });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.requestedModel, "Fanar-S-1-7B");
  assert.equal(result.value.providerModel, "fanar/Fanar-S-1-7B-20241231");
  assert.equal(result.value.content, "مرحبا بك");
  assert.equal(result.value.finishReason, "stop");
  assert.equal(result.value.usage?.totalTokens, 15);
  assert.equal(result.value.providerRequestId, "req-1");

  const sent = calls[0];
  assert.equal(sent.url, "https://api.fanar.qa/v1/chat/completions");
  const headers = sent.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Bearer ${KEY}`);
  const body = JSON.parse(String(sent.init.body)) as Record<string, unknown>;
  assert.equal(body.model, "Fanar-S-1-7B");
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 256);
});

test("retryable 5xx responses are retried up to maxRetries, then succeed", async () => {
  let attempts = 0;
  const delays: number[] = [];
  const cfgFanar = cfg(
    async () => {
      attempts += 1;
      if (attempts === 1) return jsonResponse({ error: "boom" }, 503);
      return jsonResponse({ choices: [{ message: { content: "ok" } }] });
    },
    { maxRetries: 1, sleepImpl: async (ms) => { delays.push(ms); } },
  );
  const result = await chatCompletion(cfgFanar, { model: "m", messages: [{ role: "user", content: "x" }] });
  assert.equal(result.ok, true);
  assert.equal(attempts, 2);
  assert.equal(delays.length, 1);
});

test("429 honors Retry-After seconds and is retried", async () => {
  let attempts = 0;
  const delays: number[] = [];
  const cfgFanar = cfg(
    async () => {
      attempts += 1;
      if (attempts === 1) return jsonResponse({}, 429, { "retry-after": "2" });
      return jsonResponse({ choices: [{ message: { content: "ok" } }] });
    },
    { maxRetries: 1, maxRetryDelayMs: 30_000, sleepImpl: async (ms) => { delays.push(ms); } },
  );
  const result = await chatCompletion(cfgFanar, { model: "m", messages: [{ role: "user", content: "x" }] });
  assert.equal(result.ok, true);
  assert.deepEqual(delays, [2000]);
});

test("model-not-authorized responses are never retried", async () => {
  let attempts = 0;
  const cfgFanar = cfg(
    async () => {
      attempts += 1;
      return jsonResponse({ detail: [{ msg: "Model not authorized" }] }, 422);
    },
    { maxRetries: 2 },
  );
  const result = await chatCompletion(cfgFanar, { model: "Fanar-2.0-Tools", messages: [{ role: "user", content: "x" }] });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.error.code, "model_not_authorized");
  assert.equal(attempts, 1);
  assert.ok(!JSON.stringify(result).includes(KEY));
});

test("network failures classify as network_error and are retried", async () => {
  let attempts = 0;
  const cfgFanar = cfg(
    async () => {
      attempts += 1;
      throw new TypeError("fetch failed");
    },
    { maxRetries: 1 },
  );
  const result = await chatCompletion(cfgFanar, { model: "m", messages: [{ role: "user", content: "x" }] });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.error.code, "network_error");
  assert.equal(attempts, 2);
});

test("broken provider bodies never crash the gateway", async () => {
  const notJson = cfg(async () => new Response("<html>oops</html>", { status: 200 }));
  const result = await chatCompletion(notJson, { model: "m", messages: [{ role: "user", content: "x" }] });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "invalid_provider_response");

  const noChoices = cfg(async () => jsonResponse({ model: "m" }));
  const result2 = await chatCompletion(noChoices, { model: "m", messages: [{ role: "user", content: "x" }] });
  assert.equal(result2.ok, false);
  if (!result2.ok) assert.equal(result2.error.code, "invalid_provider_response");
});

test("normalizers handle every observed provider shape", () => {
  assert.equal(normalizeContent("plain"), "plain");
  assert.equal(normalizeContent([{ type: "text", text: "a" }, { text: "b" }, "c"]), "abc");
  assert.equal(normalizeContent(null), "");

  assert.deepEqual(normalizeUsage({ prompt_tokens: 1, completion_tokens: 2 }), { promptTokens: 1, completionTokens: 2, totalTokens: 3 });
  assert.equal(normalizeUsage(null), null);

  const calls = normalizeToolCalls([{ id: "call_1", function: { name: "search_catalog", arguments: '{"query":"x"}' } }, { function: { name: "get_product" } }, { function: {} }]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].id, "call_1");
  assert.equal(calls[1].arguments, "{}");

  const refs = normalizeReferences([{ number: 1, source: "quran", content: "x".repeat(900) }]);
  assert.equal(refs[0].number, 1);
  assert.equal(refs[0].source, "quran");
  assert.equal(refs[0].content.length, 500);
});

test("normalizeChatResponse keeps provider model distinct from requested model", () => {
  const normalized = normalizeChatResponse("Fanar", {
    model: "fanar/Fanar-C-2-20241231",
    choices: [{ message: { content: "hi" }, finish_reason: "stop" }],
  });
  assert.equal(normalized.requestedModel, "Fanar");
  assert.equal(normalized.providerModel, "fanar/Fanar-C-2-20241231");
});

test("streaming chat returns a raw SSE response and aggregates correctly", async () => {
  const calls: Recorded[] = [];
  const cfgFanar = cfg(async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"مرح"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"با"}}]}\n\n',
      "data: [DONE]\n\n",
    ]);
  });
  const result = await streamChatCompletion(cfgFanar, { model: "Fanar-S-1-7B", messages: [{ role: "user", content: "x" }] });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.headers.get("content-type"), "text/event-stream");
  assert.equal(await collectStreamText(result.value), "مرحبا");
  const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
  assert.equal(body.stream, true);
  assert.equal((calls[0].init.headers as Record<string, string>).Accept, "text/event-stream");
});

test("streaming failures surface before any bytes flow", async () => {
  const unauthorized = cfg(async () => jsonResponse({ detail: "Invalid API key" }, 401));
  const result = await streamChatCompletion(unauthorized, { model: "m", messages: [{ role: "user", content: "x" }] });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "auth_failed");

  const empty = cfg(async () => new Response(null, { status: 200 }));
  const result2 = await streamChatCompletion(empty, { model: "m", messages: [{ role: "user", content: "x" }] });
  assert.equal(result2.ok, false);
  if (!result2.ok) assert.equal(result2.error.code, "invalid_provider_response");
});

test("parseSseDataLine extracts payloads and ignores other lines", () => {
  assert.equal(parseSseDataLine("data: {\"a\":1}"), '{"a":1}');
  assert.equal(parseSseDataLine("data:[DONE]"), "[DONE]");
  assert.equal(parseSseDataLine("event: ping"), "");
  assert.equal(parseSseDataLine(""), "");
});

test("listModels returns provider-sanctioned ids only", async () => {
  const cfgFanar = cfg(async () => jsonResponse({ id: "list-1", object: "list", models: [{ id: "Fanar-S-1-7B" }, { id: 42 }, { id: "Fanar-C-1-8.7B" }] }));
  const result = await listModels(cfgFanar);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.ids, ["Fanar-S-1-7B", "Fanar-C-1-8.7B"]);
});

test("translation posts the documented body and tolerates response variants", async () => {
  const calls: Recorded[] = [];
  const cfgFanar = cfg(async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return jsonResponse({ translation: "Good morning" });
  });
  const result = await translate(cfgFanar, { model: "Fanar-3.0-Shaheen-Translate", text: "صباح الخير", langpair: "ar-en" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.text, "Good morning");
  assert.equal(calls[0].url, "https://api.fanar.qa/v1/translations");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { model: "Fanar-3.0-Shaheen-Translate", text: "صباح الخير", langpair: "ar-en" });
});

test("moderation, poem, image, tokens and voices parse into narrow shapes", async () => {
  const moderation = await moderate(cfg(async () => jsonResponse({ safety: 0.9, cultural_awareness: 0.8, toxicity: 0.1 })), { model: "Fanar-Guard-2", prompt: "p", response: "r" });
  assert.equal(moderation.ok, true);
  if (moderation.ok) {
    assert.equal(moderation.value.safety, 0.9);
    assert.equal(moderation.value.culturalAwareness, 0.8);
    assert.equal(moderation.value.extra.toxicity, 0.1);
  }

  const poem = await generatePoem(cfg(async () => jsonResponse({ text: "بيت شعر" })), { model: "Fanar-Diwan", prompt: "الوطن" });
  assert.equal(poem.ok, true);
  if (poem.ok) assert.equal(poem.value.poem, "بيت شعر");

  const image = await generateImage(cfg(async () => jsonResponse({ data: [{ url: "https://cdn.example/img.png" }, { b64_json: "AAAA" }] })), { model: "Fanar-Oryx-IG-2", prompt: "برتقال" });
  assert.equal(image.ok, true);
  if (image.ok) {
    assert.equal(image.value.images.length, 2);
    assert.equal(image.value.images[0].url, "https://cdn.example/img.png");
    assert.equal(image.value.images[1].b64, "AAAA");
  }

  const tokens = await getTokens(cfg(async () => jsonResponse({ tokens: [1, 2, "x", 3], max_request_tokens: 8192 })), { model: "Fanar-S-1-7B", content: "نص" });
  assert.equal(tokens.ok, true);
  if (tokens.ok) {
    assert.deepEqual(tokens.value.tokens, [1, 2, 3]);
    assert.equal(tokens.value.maxRequestTokens, 8192);
  }

  const voices = await listVoices(cfg(async () => jsonResponse({ voices: [{ id: "Noor" }] })));
  assert.equal(voices.ok, true);
  if (voices.ok) assert.equal(voices.value.voices.length, 1);
});

test("TTS returns binary audio with its content type", async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const cfgFanar = cfg(async () => new Response(bytes, { status: 200, headers: { "content-type": "audio/mpeg" } }));
  const result = await synthesizeSpeech(cfgFanar, { model: "Fanar-Aura-TTS-2", input: "مرحبا", voice: "Noor", responseFormat: "mp3" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual([...result.value.audio], [1, 2, 3, 4]);
  assert.equal(result.value.contentType, "audio/mpeg");

  const denied = await synthesizeSpeech(cfg(async () => jsonResponse({ detail: "invalid_authorization" }, 403)), { model: "Fanar-Aura-TTS-2", input: "x", voice: "Noor" });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error.code, "model_not_authorized");
});

test("STT posts multipart audio and unwraps JSON or plain-text transcripts", async () => {
  let sawForm = false;
  const cfgFanar = cfg(async (_url, init) => {
    sawForm = init?.body instanceof FormData;
    return jsonResponse({ text: "نص عربي" });
  });
  const result = await transcribeAudio(cfgFanar, { model: "Fanar-Aura-STT-1", audio: new Uint8Array([9, 9]), filename: "clip.mp3", mimeType: "audio/mpeg", format: "json" });
  assert.equal(result.ok, true);
  assert.equal(sawForm, true);
  if (result.ok) assert.equal(result.value.text, "نص عربي");

  const plain = await transcribeAudio(cfg(async () => new Response("plain transcript")), { model: "Fanar-Aura-STT-1", audio: new Uint8Array([1]), filename: "a.mp3", mimeType: "audio/mpeg" });
  assert.equal(plain.ok, true);
  if (plain.ok) assert.equal(plain.value.text, "plain transcript");
});

test("deep research jobs use the documented job endpoints", async () => {
  const urls: string[] = [];
  const cfgFanar = cfg(async (url) => {
    urls.push(String(url));
    return jsonResponse({ id: "job-1", status: "queued" });
  });
  const created = await createDeepResearchJob(cfgFanar, { query: "x" });
  assert.equal(created.ok, true);
  if (created.ok) assert.equal(created.value.jobId, "job-1");
  await getDeepResearchJob(cfgFanar, "job-1");
  await cancelDeepResearchJob(cfgFanar, "job-1");
  assert.deepEqual(urls, [
    "https://api.fanar.qa/v1/sadiq/deep-research",
    "https://api.fanar.qa/v1/sadiq/deep-research/job-1",
    "https://api.fanar.qa/v1/sadiq/deep-research/job-1/cancel",
  ]);
});
