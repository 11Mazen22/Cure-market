/**
 * Structured, production-safe, PII/secret-redacting logger for apps/shopper-web.
 *
 * - Redacts sensitive keys (tokens, passwords, secrets, phone, email, prescriptions, payment proofs).
 * - Suppresses debug/info noise in production builds while preserving structured warn/error diagnostics.
 * - Avoids direct raw console.* calls across feature modules.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const SENSITIVE_KEY_PATTERN =
  /password|passcode|secret|token|authorization|apikey|api_key|jwt|cookie|session|phone|email|prescription|rx_number|transfer_number|payment_proof/i;

const JWT_LIKE_PATTERN = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

export function redactLogValue(value: unknown, depth = 0): unknown {
  if (depth > 4) {
    return "[MaxDepth]";
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return value.replace(JWT_LIKE_PATTERN, "[REDACTED_JWT]");
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message.replace(JWT_LIKE_PATTERN, "[REDACTED_JWT]"),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactLogValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactLogValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function isDevEnvironment(): boolean {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    if (env && typeof env.DEV === "boolean") {
      return env.DEV;
    }
  } catch {
    // Ignore environment access issues in non-Vite test runners
  }
  return false;
}

function emit(level: LogLevel, message: string, ...meta: unknown[]): void {
  const isDev = isDevEnvironment();
  if (!isDev && (level === "debug" || level === "info")) {
    return;
  }

  const sink = globalThis["console"] as unknown as Record<string, (...args: unknown[]) => void> | undefined;
  const fn = sink?.[level === "debug" ? "log" : level];
  if (typeof fn !== "function") {
    return;
  }

  const safeMessage = redactLogValue(message);
  const safeMeta = meta.map((item) => redactLogValue(item));
  if (safeMeta.length > 0) {
    fn(`[shopper-web:${level}]`, safeMessage, ...safeMeta);
  } else {
    fn(`[shopper-web:${level}]`, safeMessage);
  }
}

export const logger = {
  debug(message: string, ...meta: unknown[]): void {
    emit("debug", message, ...meta);
  },
  info(message: string, ...meta: unknown[]): void {
    emit("info", message, ...meta);
  },
  warn(message: string, ...meta: unknown[]): void {
    emit("warn", message, ...meta);
  },
  error(message: string, ...meta: unknown[]): void {
    emit("error", message, ...meta);
  },
};
