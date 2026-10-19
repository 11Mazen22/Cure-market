/**
 * Upload validation + submission-reference helpers shared by the shopper web,
 * native app, and admin surfaces.
 *
 * The server is the source of truth: the private `prescriptions` storage
 * bucket enforces its own MIME list and size limit. These helpers exist so a
 * customer gets an immediate, localized, actionable message instead of a
 * failed upload round-trip — and so web and native enforce the same rules.
 */

/** Matches the `prescriptions` bucket limit (10 MiB) enforced server-side. */
export const PRESCRIPTION_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** MIME types the `prescriptions` bucket accepts (bucket-level allowlist). */
export const PRESCRIPTION_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

export type PrescriptionUploadMime = (typeof PRESCRIPTION_ALLOWED_MIME_TYPES)[number];

const EXTENSION_BY_MIME: Record<PrescriptionUploadMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

export type PrescriptionUploadRejectionCode = "empty" | "unsupported_type" | "too_large";

export type PrescriptionUploadValidation =
  | { ok: true; mime: PrescriptionUploadMime; extension: string }
  | { ok: false; code: PrescriptionUploadRejectionCode };

function normalizeMime(mime: string | null | undefined): string {
  return (mime ?? "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

export function isAllowedPrescriptionMime(mime: string | null | undefined): mime is PrescriptionUploadMime {
  return (PRESCRIPTION_ALLOWED_MIME_TYPES as readonly string[]).includes(normalizeMime(mime));
}

export function extensionForPrescriptionMime(mime: string): string {
  const normalized = normalizeMime(mime) as PrescriptionUploadMime;
  return EXTENSION_BY_MIME[normalized] ?? "jpg";
}

export function validatePrescriptionUpload(file: {
  mime?: string | null;
  sizeBytes?: number | null;
}): PrescriptionUploadValidation {
  const size = typeof file.sizeBytes === "number" ? file.sizeBytes : null;
  if (size !== null && size <= 0) return { ok: false, code: "empty" };

  const normalized = normalizeMime(file.mime);
  if (!isAllowedPrescriptionMime(normalized)) return { ok: false, code: "unsupported_type" };
  if (size !== null && size > PRESCRIPTION_MAX_UPLOAD_BYTES) return { ok: false, code: "too_large" };

  const mime = normalized as PrescriptionUploadMime;
  return { ok: true, mime, extension: EXTENSION_BY_MIME[mime] };
}

/**
 * Human-facing submission reference derived from the prescription record id
 * (first 8 alphanumeric characters). Deterministic, contains no personal
 * data, and identical across web/native/admin. This is NOT the
 * pharmacist-entered `rx_number` — that field remains a separate,
 * authoritative value that only a pharmacist or the customer supplies.
 */
export function formatPrescriptionReference(id: string): string {
  const compact = id.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (!compact) return "RX-UNKNOWN";
  return `RX-${compact.slice(0, 8)}`;
}
