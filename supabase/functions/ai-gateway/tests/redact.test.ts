import test from "node:test";
import assert from "node:assert/strict";
import { buildEvent, collapseWhitespace, hashIdentity, newCorrelationId, redactText } from "../redact.ts";

test("hashIdentity is deterministic, salted, short and not reversible to the input", async () => {
  const a = await hashIdentity("user-123", "salt-A");
  const b = await hashIdentity("user-123", "salt-A");
  const c = await hashIdentity("user-123", "salt-B");
  const d = await hashIdentity("user-124", "salt-A");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.ok(!a.includes("user"));
});

test("redactText collapses whitespace and caps length", () => {
  assert.equal(collapseWhitespace("  a \n b\t c  "), "a b c");
  assert.equal(redactText("  hello   world  "), "hello world");
  const long = redactText("x".repeat(500), 100);
  assert.equal(long.length, 101); // 100 chars + ellipsis
  assert.ok(long.endsWith("…"));
});

test("newCorrelationId yields distinct, URL-safe identifiers", () => {
  const ids = new Set(Array.from({ length: 50 }, () => newCorrelationId()));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, /^[a-zA-Z0-9-]{8,}$/);
});

test("buildEvent shapes privacy-safe log lines", () => {
  const event = buildEvent(
    "ai_chat",
    "corr-1",
    {
      outcome: "ok",
      tokens: 12,
      flag: true,
      missing: undefined,
      longText: "y".repeat(400),
    },
    () => new Date("2026-10-18T12:00:00Z"),
  );
  assert.equal(event.event, "ai_chat");
  assert.equal(event.correlationId, "corr-1");
  assert.equal(event.ts, "2026-10-18T12:00:00.000Z");
  assert.equal(event.outcome, "ok");
  assert.equal(event.tokens, 12);
  assert.equal(event.flag, true);
  assert.ok(!("missing" in event));
  assert.equal((event.longText as string).length, 161);
});
