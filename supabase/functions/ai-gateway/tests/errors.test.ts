import test from "node:test";
import assert from "node:assert/strict";
import {
  FanarProviderError,
  classifyHttpError,
  classifyThrownError,
  extractProviderDetail,
  httpStatusForError,
  parseRetryAfter,
  safeMessageFor,
  toPublicError,
} from "../errors.ts";

const NOW = Date.parse("2026-10-18T12:00:00Z");

test("extractProviderDetail understands every observed provider error shape", () => {
  assert.equal(extractProviderDetail(422, JSON.stringify({ detail: "plain detail" })), "plain detail");
  assert.equal(
    extractProviderDetail(422, JSON.stringify({ detail: [{ loc: ["body", "model"], msg: "Model not authorized", type: "value_error" }] })),
    "Model not authorized",
  );
  assert.equal(extractProviderDetail(403, JSON.stringify({ error: { code: "x", message: "invalid_authorization" } })), "invalid_authorization");
  assert.equal(extractProviderDetail(500, JSON.stringify({ error: "boom" })), "boom");
  assert.equal(extractProviderDetail(500, JSON.stringify({ message: "whoops" })), "whoops");
  assert.equal(extractProviderDetail(502, "  upstream   exploded  "), "upstream exploded");
  assert.equal(extractProviderDetail(500, ""), null);
  assert.equal(extractProviderDetail(500, "   "), null);
  // Valid JSON without a recognizable detail falls back to the raw text snippet.
  assert.equal(extractProviderDetail(500, "[]"), "[]");
});

test("422 'Model not authorized' classifies as model_not_authorized", () => {
  const error = classifyHttpError(422, JSON.stringify({ detail: [{ msg: "Model not authorized for this account" }] }), null, NOW);
  assert.equal(error.code, "model_not_authorized");
  assert.equal(error.retryable, false);
  assert.equal(error.status, 422);
  assert.equal(error.providerDetail, "Model not authorized for this account");
});

test("422 for anything else classifies as invalid_request", () => {
  const error = classifyHttpError(422, JSON.stringify({ detail: [{ msg: "messages must not be empty" }] }), null, NOW);
  assert.equal(error.code, "invalid_request");
  assert.equal(error.retryable, false);
});

test("403 invalid_authorization classifies as model_not_authorized, other 403 as forbidden", () => {
  assert.equal(classifyHttpError(403, JSON.stringify({ error: "invalid_authorization" }), null, NOW).code, "model_not_authorized");
  assert.equal(classifyHttpError(403, JSON.stringify({ error: "not authorized for endpoint" }), null, NOW).code, "model_not_authorized");
  assert.equal(classifyHttpError(403, JSON.stringify({ error: "forbidden region" }), null, NOW).code, "forbidden");
});

test("401/404/400 map to their stable codes", () => {
  assert.equal(classifyHttpError(401, "{}", null, NOW).code, "auth_failed");
  assert.equal(classifyHttpError(404, "{}", null, NOW).code, "not_found");
  assert.equal(classifyHttpError(400, "{}", null, NOW).code, "invalid_request");
});

test("429 is retryable and honors Retry-After seconds", () => {
  const error = classifyHttpError(429, "{}", "5", NOW);
  assert.equal(error.code, "rate_limited");
  assert.equal(error.retryable, true);
  assert.equal(error.retryAfterMs, 5000);
});

test("5xx is retryable", () => {
  const error = classifyHttpError(503, "{}", null, NOW);
  assert.equal(error.code, "provider_error");
  assert.equal(error.retryable, true);
});

test("parseRetryAfter supports seconds, HTTP dates, caps and junk", () => {
  assert.equal(parseRetryAfter("10", NOW), 10_000);
  assert.equal(parseRetryAfter("0", NOW), 0);
  assert.equal(parseRetryAfter(new Date(NOW + 3000).toUTCString(), NOW), 3000);
  assert.equal(parseRetryAfter("99999", NOW), 60_000); // capped
  assert.equal(parseRetryAfter("not-a-date", NOW), null);
  assert.equal(parseRetryAfter(null, NOW), null);
});

test("classifyThrownError distinguishes timeout, abort and network failures", () => {
  const timeout = new Error("The operation timed out");
  timeout.name = "TimeoutError";
  assert.equal(classifyThrownError(timeout).code, "timeout");
  assert.equal(classifyThrownError(timeout).retryable, true);

  // An AbortError name hits the timeout branch first (see errors.ts) …
  const abortNamed = new Error("stop");
  abortNamed.name = "AbortError";
  assert.equal(classifyThrownError(abortNamed).code, "timeout");

  // … while a plain thrown error that merely mentions abort is classified as aborted.
  const abortMessage = classifyThrownError(new Error("The fetch was aborted"));
  assert.equal(abortMessage.code, "aborted");
  assert.equal(abortMessage.retryable, false);

  const network = classifyThrownError(new TypeError("fetch failed"));
  assert.equal(network.code, "network_error");
  assert.equal(network.retryable, true);

  const passthrough = new FanarProviderError({ code: "rate_limited", message: "x" });
  assert.equal(classifyThrownError(passthrough), passthrough);
});

test("the public error never carries provider text or the key", () => {
  const error = new FanarProviderError({
    code: "model_not_authorized",
    message: safeMessageFor("model_not_authorized"),
    status: 422,
    providerDetail: "internal-token-abc123 leaked detail",
  });
  const pub = toPublicError(error);
  assert.deepEqual(Object.keys(pub).sort(), ["code", "message", "retryable"]);
  assert.ok(!JSON.stringify(pub).includes("internal-token-abc123"));
});

test("httpStatusForError maps provider outcomes to gateway statuses", () => {
  const cases: [Parameters<typeof httpStatusForError>[0]["code"], number][] = [
    ["not_configured", 503],
    ["auth_failed", 502],
    ["model_not_authorized", 502],
    ["forbidden", 502],
    ["invalid_request", 400],
    ["not_found", 404],
    ["rate_limited", 429],
    ["timeout", 504],
    ["network_error", 502],
    ["provider_error", 502],
    ["invalid_provider_response", 502],
    ["content_filtered", 422],
    ["aborted", 499],
  ];
  for (const [code, status] of cases) {
    assert.equal(httpStatusForError(new FanarProviderError({ code, message: "m" })), status, code);
  }
});

test("providerDetail is length-capped at construction", () => {
  const error = new FanarProviderError({ code: "provider_error", message: "m", providerDetail: "x".repeat(1000) });
  assert.equal(error.providerDetail!.length, 300);
});
