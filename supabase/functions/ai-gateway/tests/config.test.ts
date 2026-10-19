import test from "node:test";
import assert from "node:assert/strict";
import { loadGatewayConfig, providerConfigured, readCsv } from "../config.ts";

const env = (map: Record<string, string> = {}) => (key: string) => map[key];

test("defaults are safe and complete when the environment is empty", () => {
  const cfg = loadGatewayConfig(env());
  assert.equal(cfg.provider.apiKey, "");
  assert.equal(cfg.provider.baseUrl, "https://api.fanar.qa");
  assert.equal(cfg.provider.requestTimeoutMs, 45_000);
  assert.equal(cfg.provider.streamTimeoutMs, 120_000);
  assert.equal(cfg.provider.maxRetries, 1);
  assert.equal(cfg.chat.maxTokens, 1024);
  assert.equal(cfg.chat.maxMessages, 16);
  assert.equal(cfg.rateLimits.anonRpm, 6);
  assert.equal(cfg.rateLimits.userRpm, 12);
  assert.equal(cfg.rateLimits.adminRpm, 30);
  assert.equal(cfg.routing.enableNativeTools, false);
  assert.deepEqual(cfg.routing.disabledModels, []);
  assert.deepEqual(cfg.routing.forceEnableModels, []);
  assert.ok(cfg.logSalt.length > 0);
  assert.equal(providerConfigured(cfg), false);
});

test("base URL strips trailing slashes", () => {
  const cfg = loadGatewayConfig(env({ FANAR_BASE_URL: "https://api.fanar.qa///" }));
  assert.equal(cfg.provider.baseUrl, "https://api.fanar.qa");
});

test("numeric values clamp to their documented bounds", () => {
  const high = loadGatewayConfig(env({ AI_CHAT_MAX_TOKENS: "999999", AI_MAX_RETRIES: "99", AI_ANON_RPM: "5000" }));
  assert.equal(high.chat.maxTokens, 4096);
  assert.equal(high.provider.maxRetries, 3);
  assert.equal(high.rateLimits.anonRpm, 60);

  const low = loadGatewayConfig(env({ AI_CHAT_MAX_TOKENS: "1", AI_MAX_RETRIES: "-5", AI_ANON_RPM: "0" }));
  assert.equal(low.chat.maxTokens, 64);
  assert.equal(low.provider.maxRetries, 0);
  assert.equal(low.rateLimits.anonRpm, 1);

  const broken = loadGatewayConfig(env({ AI_CHAT_MAX_TOKENS: "many" }));
  assert.equal(broken.chat.maxTokens, 1024);
});

test("booleans accept only documented literals", () => {
  assert.equal(loadGatewayConfig(env({ AI_ENABLE_NATIVE_TOOLS: "true" })).routing.enableNativeTools, true);
  assert.equal(loadGatewayConfig(env({ AI_ENABLE_NATIVE_TOOLS: "1" })).routing.enableNativeTools, true);
  assert.equal(loadGatewayConfig(env({ AI_ENABLE_NATIVE_TOOLS: "false" })).routing.enableNativeTools, false);
  assert.equal(loadGatewayConfig(env({ AI_ENABLE_NATIVE_TOOLS: "0" })).routing.enableNativeTools, false);
  // Unknown value falls back to the safe default (off) instead of guessing.
  assert.equal(loadGatewayConfig(env({ AI_ENABLE_NATIVE_TOOLS: "yes" })).routing.enableNativeTools, false);
});

test("readCsv trims, drops blanks and handles absence", () => {
  assert.deepEqual(readCsv(env(), "AI_DISABLED_MODELS"), []);
  assert.deepEqual(readCsv(env({ AI_DISABLED_MODELS: " a, b ,,c " }), "AI_DISABLED_MODELS"), ["a", "b", "c"]);
  assert.deepEqual(readCsv(env({ AI_DISABLED_MODELS: "   " }), "AI_DISABLED_MODELS"), []);
});

test("providerConfigured requires a plausible key and never exposes it", () => {
  const short = loadGatewayConfig(env({ FANAR_API_KEY: "short" }));
  assert.equal(providerConfigured(short), false);
  const long = loadGatewayConfig(env({ FANAR_API_KEY: "0123456789abcdef" }));
  assert.equal(providerConfigured(long), true);
  // The public status is a boolean; the config object itself is server-side only.
  assert.equal(typeof providerConfigured(long), "boolean");
});
