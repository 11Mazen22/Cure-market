/**
 * ai-gateway — per-identity rate limiting (in-process fixed windows).
 *
 * Honest scope note: Edge Function containers are ephemeral and may scale to
 * more than one instance, so this limiter bounds the common abuse cases
 * (a single client hammering one instance) but is NOT a global quota system.
 * The provider's own per-model rate limits remain the hard ceiling; a durable
 * quota ledger is prepared as an (unapplied) migration for the day AI
 * conversation persistence is authorized. See docs/AI_USAGE_AND_COST_CONTROLS.md.
 *
 * The clock is injectable; all state is plain data so behaviour is unit-tested
 * deterministically.
 */

export interface RateLimitRule {
  /** Max requests per rolling minute. */
  rpm?: number;
  /** Max requests per rolling day. */
  rpd?: number;
}

export interface RateCheck {
  allowed: boolean;
  retryAfterMs: number;
  /** Which rule denied the request ("rpm" | "rpd" | null). */
  deniedBy: "rpm" | "rpd" | null;
}

interface Bucket {
  minuteStart: number;
  minuteCount: number;
  dayStart: number;
  dayCount: number;
}

export interface RateLimiter {
  check(key: string, rule: RateLimitRule, now?: number): RateCheck;
  /** Number of live buckets (for tests / health diagnostics). */
  size(): number;
  reset(): void;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;

export function createRateLimiter(): RateLimiter {
  const buckets = new Map<string, Bucket>();

  function bucketFor(key: string, now: number): Bucket {
    const existing = buckets.get(key);
    const minuteStart = Math.floor(now / MINUTE_MS) * MINUTE_MS;
    const dayStart = Math.floor(now / DAY_MS) * DAY_MS;
    if (!existing) {
      const fresh: Bucket = { minuteStart, minuteCount: 0, dayStart, dayCount: 0 };
      buckets.set(key, fresh);
      return fresh;
    }
    if (existing.minuteStart !== minuteStart) {
      existing.minuteStart = minuteStart;
      existing.minuteCount = 0;
    }
    if (existing.dayStart !== dayStart) {
      existing.dayStart = dayStart;
      existing.dayCount = 0;
    }
    return existing;
  }

  return {
    check(key, rule, now = Date.now()): RateCheck {
      const bucket = bucketFor(key, now);
      if (rule.rpm !== undefined && bucket.minuteCount >= rule.rpm) {
        return { allowed: false, retryAfterMs: bucket.minuteStart + MINUTE_MS - now, deniedBy: "rpm" };
      }
      if (rule.rpd !== undefined && bucket.dayCount >= rule.rpd) {
        return { allowed: false, retryAfterMs: bucket.dayStart + DAY_MS - now, deniedBy: "rpd" };
      }
      bucket.minuteCount += 1;
      bucket.dayCount += 1;
      return { allowed: true, retryAfterMs: 0, deniedBy: null };
    },
    size() {
      return buckets.size;
    },
    reset() {
      buckets.clear();
    },
  };
}

/** Default per-identity rules by caller class (all overridable via env config). */
export interface RateLimitConfig {
  userRpm: number;
  userRpd: number;
  anonRpm: number;
  anonRpd: number;
  adminRpm: number;
  adminRpd: number;
}

export function ruleForCaller(
  caller: { kind: "anonymous" | "user"; role: string },
  config: RateLimitConfig,
): RateLimitRule {
  if (caller.kind === "anonymous") return { rpm: config.anonRpm, rpd: config.anonRpd };
  if (caller.role === "admin" || caller.role === "manager") return { rpm: config.adminRpm, rpd: config.adminRpd };
  return { rpm: config.userRpm, rpd: config.userRpd };
}
