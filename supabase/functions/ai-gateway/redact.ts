/**
 * ai-gateway — privacy-safe logging, redaction and identity hashing.
 *
 * Every operational event emitted by the gateway goes through this module:
 *
 *   • No prompt / completion content, no personal data, no API keys.
 *   • Identities (user ids, IPs) are reduced to a short salted hash before
 *     they leave the process (rate-limit keys, correlation, log lines).
 *   • Free text is length-capped and whitespace-collapsed before logging.
 *
 * Hashing uses WebCrypto (available in the Edge Runtime and Node) and an
 * injectable salt. The salt comes from server-side env; when absent a fixed
 * literal is used so hashes remain stable per deployment but are still not
 * reversible lookups of the raw value.
 */

export interface LoggedEvent {
  event: string;
  correlationId: string;
  ts: string;
  [key: string]: string | number | boolean | null | undefined;
}

export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Cap + collapse a free-text value for logs. Never call with secrets. */
export function redactText(value: string, maxLength = 160): string {
  const collapsed = collapseWhitespace(value);
  return collapsed.length > maxLength ? `${collapsed.slice(0, maxLength)}…` : collapsed;
}

/** Short non-reversible fingerprint (16 hex chars) of an identity value. */
export async function hashIdentity(value: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${value}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let out = "";
  for (let i = 0; i < 8; i += 1) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

export function newCorrelationId(): string {
  // Prefer UUIDv4 when the runtime provides it; fall back to random hex.
  const maybeUuid = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID;
  if (typeof maybeUuid === "function") return maybeUuid.call(globalThis.crypto);
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Build the canonical log line shape. The caller supplies the sink; this
 * module does not import a logger so it stays runtime-agnostic.
 */
export function buildEvent(
  event: string,
  correlationId: string,
  fields: Record<string, string | number | boolean | null | undefined>,
  now: () => Date = () => new Date(),
): LoggedEvent {
  const clean: LoggedEvent = { event, correlationId, ts: now().toISOString() };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    clean[key] = typeof value === "string" ? redactText(value) : value;
  }
  return clean;
}
