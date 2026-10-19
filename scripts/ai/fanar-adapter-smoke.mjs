/**
 * Live adapter smoke test for the ai-gateway Fanar adapter.
 *
 * Runs the REAL supabase/functions/ai-gateway/fanar.ts module against the live
 * Fanar API using the server-side key from supabase/functions/.env.local.
 * Proves the adapter's request/response handling works against production
 * (normalization, streaming passthrough, error classification) — not just
 * against mocked fetch.
 *
 * Usage:
 *   node scripts/ai/fanar-adapter-smoke.mjs
 *
 * Output:
 *   docs/evidence/ai/fanar-adapter-smoke-<yyyy-mm-dd>.json  (verdicts only —
 *   never prompt or completion text, never the key)
 *
 * Quota note: uses the cheapest live-verified model (Fanar-S-1-7B, 50 rpm)
 * for one non-streaming and one streaming call, plus one expected-unauthorized
 * call (Fanar-2.0-Tools) and one expected-auth-failure call (bad key), and one
 * GET /v1/models. No daily-quota models are touched.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const envPath = path.join(root, "supabase", "functions", ".env.local");

function loadEnvValue(filePath, key) {
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq).trim() !== key) continue;
    return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  }
  return null;
}

const apiKey = loadEnvValue(envPath, "FANAR_API_KEY");
if (!apiKey) {
  console.error(`FANAR_API_KEY not found in ${path.relative(root, envPath)} — smoke test NOT RUN.`);
  process.exit(2);
}

const fanar = await import(pathToFileURL(path.join(root, "supabase", "functions", "ai-gateway", "fanar.ts")).href);

const baseConfig = {
  apiKey,
  baseUrl: "https://api.fanar.qa",
  requestTimeoutMs: 45_000,
  streamTimeoutMs: 120_000,
  maxRetries: 0,
  retryBaseDelayMs: 600,
  maxRetryDelayMs: 8_000,
};

const checks = [];

function record(name, verdict, details) {
  checks.push({ name, verdict, ...details, at: new Date().toISOString() });
  const icon = verdict === "PASS" ? "PASS" : verdict === "FAIL" ? "FAIL" : verdict;
  console.log(`${icon}  ${name}${details.ms !== undefined ? ` (${details.ms} ms)` : ""}`);
}

let failures = 0;
function fail(name, details) {
  failures += 1;
  record(name, "FAIL", details);
}

// 1) GET /v1/models
{
  const started = Date.now();
  const result = await fanar.listModels(baseConfig);
  if (result.ok) {
    record("listModels", "PASS", { ms: Date.now() - started, status: result.status, modelCount: result.value.ids.length });
  } else {
    fail("listModels", { ms: Date.now() - started, errorCode: result.error.code });
  }
}

// 2) Non-streaming chat on the fast default model
{
  const started = Date.now();
  const result = await fanar.chatCompletion(baseConfig, {
    model: "Fanar-S-1-7B",
    messages: [{ role: "user", content: "قل كلمة واحدة: مرحبا" }],
    maxTokens: 32,
    temperature: 0.2,
  });
  if (result.ok) {
    record("chatCompletion", "PASS", {
      ms: Date.now() - started,
      status: result.status,
      // Verdicts and shape only — no provider text in the evidence file.
      providerModel: result.value.providerModel,
      hasContent: result.value.content.trim().length > 0,
      contentLength: result.value.content.length,
      finishReason: result.value.finishReason,
      usage: result.value.usage,
    });
  } else {
    fail("chatCompletion", { ms: Date.now() - started, errorCode: result.error.code, status: result.error.status });
  }
}

// 3) Streaming chat — SSE status gate + aggregation
{
  const started = Date.now();
  const result = await fanar.streamChatCompletion(baseConfig, {
    model: "Fanar-S-1-7B",
    messages: [{ role: "user", content: "اكتب: أهلاً" }],
    maxTokens: 32,
    temperature: 0.2,
  });
  if (result.ok) {
    const text = await fanar.collectStreamText(result.value);
    record("streamChatCompletion", "PASS", {
      ms: Date.now() - started,
      status: result.status,
      contentType: result.value.headers.get("content-type"),
      aggregatedChars: text.length,
    });
  } else {
    fail("streamChatCompletion", { ms: Date.now() - started, errorCode: result.error.code, status: result.error.status });
  }
}

// 4) Expected model_not_authorized classification (no retry)
{
  const started = Date.now();
  const result = await fanar.chatCompletion(baseConfig, {
    model: "Fanar-2.0-Tools",
    messages: [{ role: "user", content: "ping" }],
    maxTokens: 8,
  });
  if (!result.ok && result.error.code === "model_not_authorized") {
    record("unauthorized-model-classification", "PASS", { ms: Date.now() - started, status: result.error.status });
  } else {
    fail("unauthorized-model-classification", {
      ms: Date.now() - started,
      errorCode: result.ok ? "unexpected-success" : result.error.code,
      status: result.ok ? result.status : result.error.status,
    });
  }
}

// 5) Expected auth_failed classification with a wrong key
{
  const started = Date.now();
  const result = await fanar.chatCompletion({ ...baseConfig, apiKey: "invalid-key-for-smoke-test" }, {
    model: "Fanar-S-1-7B",
    messages: [{ role: "user", content: "ping" }],
    maxTokens: 8,
  });
  if (!result.ok && result.error.code === "auth_failed") {
    record("auth-failure-classification", "PASS", { ms: Date.now() - started, status: result.error.status });
  } else {
    fail("auth-failure-classification", {
      ms: Date.now() - started,
      errorCode: result.ok ? "unexpected-success" : result.error.code,
      status: result.ok ? result.status : result.error.status,
    });
  }
}

// 6) The key must never leak into serialized results.
{
  const serialized = JSON.stringify(checks);
  if (serialized.includes(apiKey)) {
    fail("key-never-in-results", { leaked: true });
  } else {
    record("key-never-in-results", "PASS", {});
  }
}

const date = new Date().toISOString().slice(0, 10);
const evidenceDir = path.join(root, "docs", "evidence", "ai");
mkdirSync(evidenceDir, { recursive: true });
const evidencePath = path.join(evidenceDir, `fanar-adapter-smoke-${date}.json`);
writeFileSync(
  evidencePath,
  `${JSON.stringify(
    {
      kind: "fanar-adapter-live-smoke",
      generatedAt: new Date().toISOString(),
      baseUrl: baseConfig.baseUrl,
      note: "Verdicts and shapes only; prompts/completions and the API key are never recorded. Executed with maxRetries=0.",
      checks,
      summary: {
        pass: checks.filter((c) => c.verdict === "PASS").length,
        fail: checks.filter((c) => c.verdict === "FAIL").length,
      },
    },
    null,
    2,
  )}\n`,
);

console.log(`\nEvidence written to ${path.relative(root, evidencePath)}`);
if (failures > 0) {
  console.error(`\n${failures} live check(s) FAILED.`);
  process.exit(1);
}
console.log("All live adapter checks PASS.");
