import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter, ruleForCaller, type RateLimitConfig } from "../ratelimit.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

test("rpm window blocks after the configured allowance and recovers next minute", () => {
  const limiter = createRateLimiter();
  const now = 1_000_000_020_000; // minute-aligned fixed epoch
  const rule = { rpm: 2 };
  assert.equal(limiter.check("k", rule, now).allowed, true);
  assert.equal(limiter.check("k", rule, now + 1000).allowed, true);
  const denied = limiter.check("k", rule, now + 2000);
  assert.equal(denied.allowed, false);
  assert.equal(denied.deniedBy, "rpm");
  assert.equal(denied.retryAfterMs, MINUTE - 2000);
  // Next minute resets.
  assert.equal(limiter.check("k", rule, now + MINUTE).allowed, true);
});

test("rpd window blocks after the daily allowance and recovers next day", () => {
  const limiter = createRateLimiter();
  const now = 1_000_000_000_000;
  const rule = { rpd: 2 };
  assert.equal(limiter.check("k", rule, now).allowed, true);
  assert.equal(limiter.check("k", rule, now + 1).allowed, true);
  const denied = limiter.check("k", rule, now + 2);
  assert.equal(denied.allowed, false);
  assert.equal(denied.deniedBy, "rpd");
  assert.ok(denied.retryAfterMs > 0 && denied.retryAfterMs <= DAY);
  assert.equal(limiter.check("k", rule, now + DAY).allowed, true);
});

test("rpm takes precedence over rpd and keys are isolated", () => {
  const limiter = createRateLimiter();
  const now = 1_000_000_000_000;
  const rule = { rpm: 1, rpd: 100 };
  assert.equal(limiter.check("a", rule, now).allowed, true);
  assert.equal(limiter.check("a", rule, now).deniedBy, "rpm");
  assert.equal(limiter.check("b", rule, now).allowed, true);
});

test("size and reset manage bucket lifecycle", () => {
  const limiter = createRateLimiter();
  assert.equal(limiter.size(), 0);
  limiter.check("a", { rpm: 5 }, 0);
  limiter.check("b", { rpm: 5 }, 0);
  assert.equal(limiter.size(), 2);
  limiter.reset();
  assert.equal(limiter.size(), 0);
});

test("ruleForCaller maps caller classes to their configured allowances", () => {
  const config: RateLimitConfig = { userRpm: 12, userRpd: 150, anonRpm: 6, anonRpd: 60, adminRpm: 30, adminRpd: 400 };
  assert.deepEqual(ruleForCaller({ kind: "anonymous", role: "anonymous" }, config), { rpm: 6, rpd: 60 });
  assert.deepEqual(ruleForCaller({ kind: "user", role: "customer" }, config), { rpm: 12, rpd: 150 });
  assert.deepEqual(ruleForCaller({ kind: "user", role: "driver" }, config), { rpm: 12, rpd: 150 });
  assert.deepEqual(ruleForCaller({ kind: "user", role: "admin" }, config), { rpm: 30, rpd: 400 });
  assert.deepEqual(ruleForCaller({ kind: "user", role: "manager" }, config), { rpm: 30, rpd: 400 });
});
