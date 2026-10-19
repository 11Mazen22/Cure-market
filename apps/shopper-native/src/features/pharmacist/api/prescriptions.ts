/**
 * Pharmacist Prescriptions API — staff review of pending prescriptions.
 *
 * RLS grants:
 *   "prescriptions: staff select all"  — pharmacist/admin/manager SELECT
 *   "prescriptions: staff update review" — pharmacist/admin/manager UPDATE
 *   (see supabase/migrations/20260705120000_prescriptions_admin_review.sql)
 *
 * The customer-facing prescriptions feature (features/prescriptions/api.ts)
 * only handles the customer's own rows. This module is the staff-side mirror:
 *   - listPendingPrescriptions()   — review queue
 *   - getPrescription()            — single detail
 *   - reviewPrescription()         — approve / reject
 */

import { normalizePrescriptionStoragePath, PRESCRIPTION_IMAGE_BUCKET } from "@pharmacy/domain-prescriptions";
import { supabase } from "@/lib/supabase";
import { readLocalFileAsArrayBuffer } from "@/lib/readLocalFileAsBlob";
import type {
  PharmacistPrescription,
  PrescriptionReviewStatus,
  ReviewPrescriptionInput,
  SubmissionSource,
} from "./types";

// ─── Raw row ───────────────────────────────────────────────────────────────────

interface RawPrescriptionRow {
  id:                string;
  user_id:           string;
  name:              string;
  dose:              string | null;
  doctor:            string | null;
  rx_number:         string | null;
  refills:           number | null;
  review_status:     string;
  submission_source: string;
  admin_notes:       string | null;
  rejection_reason:  string | null;
  reviewed_by:       string | null;
  reviewed_at:       string | null;
  added_at:          string;
  updated_at:        string | null;
  // joined from profiles
  profiles: {
    full_name: string;
    phone:     string | null;
  } | null;
  image_path:        string | null;
  image_integrity_status: PharmacistPrescription["imageIntegrityStatus"];
  image_integrity_checked_at: string | null;
  image_integrity_error: string | null;
  order_prescriptions: Array<{ order_id: string }> | null;
}

function mapRow(row: RawPrescriptionRow): PharmacistPrescription {
  return {
    id:               row.id,
    userId:           row.user_id,
    name:             row.name,
    dose:             row.dose ?? "",
    doctor:           row.doctor ?? "",
    rxNumber:         row.rx_number ?? null,
    refills:          row.refills ?? 0,
    reviewStatus:     row.review_status as PrescriptionReviewStatus,
    submissionSource: row.submission_source as SubmissionSource,
    adminNotes:       row.admin_notes ?? null,
    rejectionReason:  row.rejection_reason ?? null,
    reviewedBy:       row.reviewed_by ?? null,
    reviewedAt:       row.reviewed_at ?? null,
    createdAt:        row.added_at,
    addedAt:          row.added_at,
    updatedAt:        row.updated_at ?? row.added_at,
    customerName:     row.profiles?.full_name ?? "—",
    customerPhone:    row.profiles?.phone ?? null,
    imagePath:        row.image_path ?? null,
    imageIntegrityStatus: row.image_integrity_status,
    imageIntegrityCheckedAt: row.image_integrity_checked_at,
    imageIntegrityError: row.image_integrity_error,
    orderIds:         (row.order_prescriptions ?? []).map((link) => link.order_id),
  };
}

const RX_SELECT =
  "id, user_id, name, dose, doctor, rx_number, refills, review_status, " +
  "submission_source, admin_notes, rejection_reason, reviewed_by, reviewed_at, " +
  "added_at, updated_at, image_path, image_integrity_status, image_integrity_checked_at, image_integrity_error, profiles(full_name, phone), " +
  "order_prescriptions(order_id)";

// ─── Public API ────────────────────────────────────────────────────────────────

/**
 * Prescription review queue — pending_review only, oldest first.
 */
export async function listPendingPrescriptions(): Promise<PharmacistPrescription[]> {
  const { data, error } = await supabase
    .from("prescriptions")
    .select(RX_SELECT)
    .eq("review_status", "pending_review")
    .order("added_at", { ascending: true });

  if (error) throw error;
  return ((data ?? []) as unknown as RawPrescriptionRow[]).map(mapRow);
}

/**
 * All prescriptions (for the full list view with filter chips).
 */
export async function listAllPrescriptions(
  reviewStatus?: PrescriptionReviewStatus,
  limit = 50,
  offset = 0,
): Promise<PharmacistPrescription[]> {
  let query = supabase
    .from("prescriptions")
    .select(RX_SELECT)
    .order("added_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (reviewStatus) {
    query = query.eq("review_status", reviewStatus);
  }

  const { data, error } = await query;
  if (error) throw error;
  return ((data ?? []) as unknown as RawPrescriptionRow[]).map(mapRow);
}

/**
 * Single prescription detail — used by the review screen.
 */
export async function getPrescription(id: string): Promise<PharmacistPrescription | null> {
  const { data, error } = await supabase
    .from("prescriptions")
    .select(RX_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  return data ? mapRow(data as unknown as RawPrescriptionRow) : null;
}

/**
 * Approve or reject a prescription. Sets review_status, admin_notes,
 * rejection_reason, reviewed_by (auth.uid()), and reviewed_at.
 */
export async function reviewPrescription(
  id:    string,
  input: ReviewPrescriptionInput,
): Promise<PharmacistPrescription> {
  const { data, error } = await supabase.rpc("review_prescription", {
    p_prescription_id: id,
    p_decision: input.reviewStatus,
    p_admin_notes: input.adminNotes ?? null,
    p_rejection_reason: input.rejectionReason ?? null,
  });

  if (error) throw error;
  return mapRow(data as unknown as RawPrescriptionRow);
}

/** Count of prescriptions awaiting review — used in dashboard stats. */
export async function countPendingPrescriptions(): Promise<number> {
  const { count, error } = await supabase
    .from("prescriptions")
    .select("id", { count: "exact", head: true })
    .eq("review_status", "pending_review");

  if (error) throw error;
  return count ?? 0;
}

/**
 * True per-status counts across ALL prescriptions, not just the newest 50.
 * listAllPrescriptions() is paginated for the queue UI (limit=50 by default),
 * which made the analytics dashboard's pending/approved/rejected totals
 * silently drop older rows once volume passed 50 — three cheap HEAD count
 * queries instead of transferring rows just to .length them.
 */
export async function getPrescriptionStatusCounts(): Promise<{
  pending: number;
  approved: number;
  rejected: number;
}> {
  const [pending, approved, rejected] = await Promise.all([
    supabase.from("prescriptions").select("id", { count: "exact", head: true }).eq("review_status", "pending_review"),
    supabase.from("prescriptions").select("id", { count: "exact", head: true }).eq("review_status", "approved"),
    supabase.from("prescriptions").select("id", { count: "exact", head: true }).eq("review_status", "rejected"),
  ]);

  if (pending.error) throw pending.error;
  if (approved.error) throw approved.error;
  if (rejected.error) throw rejected.error;

  return {
    pending: pending.count ?? 0,
    approved: approved.count ?? 0,
    rejected: rejected.count ?? 0,
  };
}

/**
 * Creates a short-lived signed URL for a pharmacist to securely view
 * a prescription image. (Expires in 60 seconds).
 */
export async function getPrescriptionImageSignedUrl(imagePath: string): Promise<string> {
  const path = normalizePrescriptionStoragePath(imagePath);
  if (!path) throw new Error("Invalid prescription image path");

  const segments = path.split("/");
  const fileName = segments.pop();
  const directory = segments.join("/");
  if (!fileName || !directory) throw new Error("Invalid prescription image path");

  const { data: objects, error: listError } = await supabase.storage
    .from(PRESCRIPTION_IMAGE_BUCKET)
    .list(directory, { limit: 10, search: fileName });
  if (listError) throw listError;
  if (!objects?.some((object) => object.name === fileName)) {
    await supabase.rpc("audit_prescription_storage_integrity");
    throw new Error("prescription_image_object_missing");
  }

  const attempt = () => supabase.storage
    .from(PRESCRIPTION_IMAGE_BUCKET)
    .createSignedUrl(path, 300);

  let { data, error } = await attempt();
  if (error) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    ({ data, error } = await attempt());
  }

  if (error) throw error;
  if (!data?.signedUrl) throw new Error("Could not generate signed URL");

  return data.signedUrl;
}

export async function auditPrescriptionStorageIntegrity(): Promise<void> {
  const { error } = await supabase.rpc("audit_prescription_storage_integrity");
  if (error) throw error;
}

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/heic") return "heic";
  if (mime === "image/heif") return "heif";
  return "jpg";
}

/** Upload an authorized replacement first, then atomically switch the guarded DB reference. */
export async function replacePrescriptionImage(
  prescription: Pick<PharmacistPrescription, "id" | "userId" | "imagePath">,
  localUri: string,
  mime = "image/jpeg",
): Promise<string> {
  if (!mime.startsWith("image/")) throw new Error("invalid_prescription_image_type");
  const bytes = await readLocalFileAsArrayBuffer(localUri);
  if (bytes.byteLength === 0 || bytes.byteLength > 10 * 1024 * 1024) {
    throw new Error("invalid_prescription_image_size");
  }

  const nextPath = `${prescription.userId}/${prescription.id}/image-${Date.now()}.${extensionForMime(mime)}`;
  const { error: uploadError } = await supabase.storage
    .from(PRESCRIPTION_IMAGE_BUCKET)
    .upload(nextPath, bytes, { contentType: mime, cacheControl: "3600", upsert: false });
  if (uploadError) throw uploadError;

  const { error: referenceError } = await supabase.rpc("replace_prescription_image_reference", {
    p_prescription_id: prescription.id,
    p_image_path: nextPath,
  });
  if (referenceError) {
    await supabase.storage.from(PRESCRIPTION_IMAGE_BUCKET).remove([nextPath]);
    throw referenceError;
  }

  const previousPath = normalizePrescriptionStoragePath(prescription.imagePath ?? "");
  if (previousPath && previousPath !== nextPath) {
    await supabase.storage.from(PRESCRIPTION_IMAGE_BUCKET).remove([previousPath]);
  }
  return nextPath;
}
