/**
 * Node tests for `@pharmacy/domain-prescriptions` (run with Node's own type
 * stripping, same pattern as the ai-gateway suite):
 *
 *   npm run test:domain-prescriptions
 *
 * These cover the shared upload-validation + reference helpers used by the
 * web shopper page, the native app, and the admin review dialog.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  PRESCRIPTION_ALLOWED_MIME_TYPES,
  PRESCRIPTION_MAX_UPLOAD_BYTES,
  formatPrescriptionReference,
  validatePrescriptionUpload,
} from "../src/upload.ts";
import { workflowStepFor } from "../src/workflow.ts";
import { extensionForPrescriptionMime, isAllowedPrescriptionMime } from "../src/upload.ts";
import { normalizePrescriptionStoragePath, PRESCRIPTION_IMAGE_BUCKET } from "../src/storagePath.ts";

// ─── Allowed MIME list ──────────────────────────────────────────────────────

test("allowed MIME list matches the storage-bucket policy set", () => {
  assert.deepEqual([...PRESCRIPTION_ALLOWED_MIME_TYPES].sort(), [
    "image/heic",
    "image/heif",
    "image/jpeg",
    "image/png",
    "image/webp",
  ]);
});

test("10 MiB limit constant is exact", () => {
  assert.equal(PRESCRIPTION_MAX_UPLOAD_BYTES, 10 * 1024 * 1024);
});

test("isAllowedPrescriptionMime normalizes parameters and casing", () => {
  assert.equal(isAllowedPrescriptionMime("image/JPEG"), true);
  assert.equal(isAllowedPrescriptionMime("image/png; charset=binary"), true);
  assert.equal(isAllowedPrescriptionMime("application/pdf"), false);
  assert.equal(isAllowedPrescriptionMime(""), false);
  assert.equal(isAllowedPrescriptionMime(null), false);
  assert.equal(isAllowedPrescriptionMime(undefined), false);
});

test("extensionForPrescriptionMime maps every allowed type", () => {
  assert.equal(extensionForPrescriptionMime("image/jpeg"), "jpg");
  assert.equal(extensionForPrescriptionMime("image/png"), "png");
  assert.equal(extensionForPrescriptionMime("image/webp"), "webp");
  assert.equal(extensionForPrescriptionMime("image/heic"), "heic");
  assert.equal(extensionForPrescriptionMime("image/heif"), "heif");
  // Unknown types fall back to jpg rather than producing an empty extension.
  assert.equal(extensionForPrescriptionMime("application/pdf"), "jpg");
});

// ─── validatePrescriptionUpload ─────────────────────────────────────────────

test("validatePrescriptionUpload accepts a normal JPEG under the limit", () => {
  const result = validatePrescriptionUpload({ mime: "image/jpeg", sizeBytes: 512 * 1024 });
  assert.deepEqual(result, { ok: true, mime: "image/jpeg", extension: "jpg" });
});

test("validatePrescriptionUpload rejects an empty file", () => {
  const result = validatePrescriptionUpload({ mime: "image/jpeg", sizeBytes: 0 });
  assert.deepEqual(result, { ok: false, code: "empty" });
});

test("validatePrescriptionUpload rejects unsupported types", () => {
  assert.deepEqual(
    validatePrescriptionUpload({ mime: "application/pdf", sizeBytes: 1024 }),
    { ok: false, code: "unsupported_type" },
  );
  assert.deepEqual(
    validatePrescriptionUpload({ mime: null, sizeBytes: 1024 }),
    { ok: false, code: "unsupported_type" },
  );
});

test("validatePrescriptionUpload rejects oversized files at the exact boundary", () => {
  const atLimit = validatePrescriptionUpload({ mime: "image/png", sizeBytes: PRESCRIPTION_MAX_UPLOAD_BYTES });
  assert.equal(atLimit.ok, true, "exactly 10 MiB must pass (bucket limit is inclusive)");

  const overLimit = validatePrescriptionUpload({
    mime: "image/png",
    sizeBytes: PRESCRIPTION_MAX_UPLOAD_BYTES + 1,
  });
  assert.deepEqual(overLimit, { ok: false, code: "too_large" });
});

test("validatePrescriptionUpload tolerates an unknown size (web/native differences)", () => {
  const result = validatePrescriptionUpload({ mime: "image/heic", sizeBytes: null });
  assert.deepEqual(result, { ok: true, mime: "image/heic", extension: "heic" });
});

// ─── formatPrescriptionReference ────────────────────────────────────────────

test("formatPrescriptionReference derives a stable RX- reference from a uuid", () => {
  const id = "3f1c2a4b-9d8e-4f7a-8b6c-1d2e3f4a5b6c";
  assert.equal(formatPrescriptionReference(id), "RX-3F1C2A4B");
  assert.equal(formatPrescriptionReference(id), formatPrescriptionReference(id));
});

test("formatPrescriptionReference strips punctuation and never leaks raw input", () => {
  assert.equal(formatPrescriptionReference("ab.cd-ef_gh"), "RX-ABCDEFGH");
  assert.equal(formatPrescriptionReference(""), "RX-UNKNOWN");
  assert.equal(formatPrescriptionReference("---"), "RX-UNKNOWN");
});

test("formatPrescriptionReference pads nothing and stays 8 chars for short ids", () => {
  assert.equal(formatPrescriptionReference("abc123"), "RX-ABC123");
});

// ─── workflowStepFor ────────────────────────────────────────────────────────

test("workflowStepFor maps stored review statuses safely", () => {
  assert.equal(workflowStepFor("approved"), "approved");
  assert.equal(workflowStepFor("rejected"), "rejected");
  assert.equal(workflowStepFor("pending_review"), "under_review");
  assert.equal(workflowStepFor(null), "under_review");
  assert.equal(workflowStepFor(undefined), "under_review");
  assert.equal(workflowStepFor("something_else"), "under_review");
});

// ─── normalizePrescriptionStoragePath (regression re-check) ─────────────────

test("storage path normalization strips bucket prefixes and signed URLs", () => {
  assert.equal(PRESCRIPTION_IMAGE_BUCKET, "prescriptions");
  assert.equal(
    normalizePrescriptionStoragePath("prescriptions/user-1/rx-1/image.jpg"),
    "user-1/rx-1/image.jpg",
  );
  assert.equal(
    normalizePrescriptionStoragePath(
      "https://example.supabase.co/storage/v1/object/sign/prescriptions/user-1/rx-1/image.jpg?token=abc",
    ),
    "user-1/rx-1/image.jpg",
  );
});

test("storage path normalization rejects traversal and empty segments", () => {
  assert.equal(normalizePrescriptionStoragePath("user-1/../user-2/image.jpg"), "");
  assert.equal(normalizePrescriptionStoragePath("user-1//image.jpg"), "");
  assert.equal(normalizePrescriptionStoragePath(""), "");
});
