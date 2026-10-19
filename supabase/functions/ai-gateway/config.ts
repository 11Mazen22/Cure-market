/**
 * ai-gateway — configuration loading.
 *
 * Pure: the env accessor is injected (Deno passes Deno.env.get; tests pass a
 * fixture map). Every value has a safe default and is clamped, so a
 * misconfigured deployment degrades (feature off, tighter limits) instead of
 * failing unpredictably.
 *
 * The API key is read only here and only from the server-side environment
 * variable FANAR_API_KEY. It is never placed in any response, log or error.
 */

import type { RateLimitConfig } from "./ratelimit.ts";

export interface GatewayConfig {
  provider: {
    apiKey: string;
    baseUrl: string;
    requestTimeoutMs: number;
    streamTimeoutMs: number;
    maxRetries: number;
    retryBaseDelayMs: number;
    maxRetryDelayMs: number;
  };
  chat: {
    maxTokens: number;
    maxMessages: number;
    maxMessageChars: number;
    maxTotalChars: number;
    contextMaxChars: number;
  };
  rateLimits: RateLimitConfig;
  routing: {
    disabledModels: string[];
    forceEnableModels: string[];
    enableNativeTools: boolean;
  };
  logSalt: string;
}

export type EnvReader = (key: string) => string | undefined;

function readInt(env: EnvReader, key: string, fallback: number, min: number, max: number): number {
  const raw = env(key);
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readBool(env: EnvReader, key: string, fallback: boolean): boolean {
  const raw = env(key)?.trim().toLowerCase();
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return fallback;
}

export function readCsv(env: EnvReader, key: string): string[] {
  const raw = env(key);
  if (!raw) return [];
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

export function loadGatewayConfig(env: EnvReader): GatewayConfig {
  return {
    provider: {
      apiKey: env("FANAR_API_KEY")?.trim() ?? "",
      baseUrl: (env("FANAR_BASE_URL")?.trim() || "https://api.fanar.qa").replace(/\/+$/, ""),
      requestTimeoutMs: readInt(env, "AI_REQUEST_TIMEOUT_MS", 45_000, 5_000, 120_000),
      streamTimeoutMs: readInt(env, "AI_STREAM_TIMEOUT_MS", 120_000, 10_000, 300_000),
      maxRetries: readInt(env, "AI_MAX_RETRIES", 1, 0, 3),
      retryBaseDelayMs: readInt(env, "AI_RETRY_BASE_DELAY_MS", 600, 100, 5_000),
      maxRetryDelayMs: readInt(env, "AI_MAX_RETRY_DELAY_MS", 8_000, 500, 30_000),
    },
    chat: {
      maxTokens: readInt(env, "AI_CHAT_MAX_TOKENS", 1024, 64, 4096),
      maxMessages: readInt(env, "AI_MAX_MESSAGES", 16, 2, 40),
      maxMessageChars: readInt(env, "AI_MAX_MESSAGE_CHARS", 4000, 200, 16_000),
      maxTotalChars: readInt(env, "AI_MAX_TOTAL_CHARS", 12_000, 1_000, 40_000),
      contextMaxChars: readInt(env, "AI_CONTEXT_MAX_CHARS", 6000, 500, 16_000),
    },
    rateLimits: {
      userRpm: readInt(env, "AI_USER_RPM", 12, 1, 120),
      userRpd: readInt(env, "AI_USER_RPD", 150, 1, 2000),
      anonRpm: readInt(env, "AI_ANON_RPM", 6, 1, 60),
      anonRpd: readInt(env, "AI_ANON_RPD", 60, 1, 1000),
      adminRpm: readInt(env, "AI_ADMIN_RPM", 30, 1, 240),
      adminRpd: readInt(env, "AI_ADMIN_RPD", 400, 1, 4000),
    },
    routing: {
      disabledModels: readCsv(env, "AI_DISABLED_MODELS"),
      forceEnableModels: readCsv(env, "AI_FORCE_ENABLE_MODELS"),
      enableNativeTools: readBool(env, "AI_ENABLE_NATIVE_TOOLS", false),
    },
    logSalt: env("AI_LOG_SALT")?.trim() || "ai-gateway-default-salt",
  };
}

/** Public status of the provider credential — boolean only, never the value. */
export function providerConfigured(config: GatewayConfig): boolean {
  return config.provider.apiKey.length >= 8;
}
