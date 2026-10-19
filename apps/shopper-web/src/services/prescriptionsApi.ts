/**
 * Customer-facing prescriptions API for the shopper website.
 *
 * Mirrors the native implementation (`apps/shopper-native/src/features/prescriptions/api.ts`):
 * RLS on `public.prescriptions` scopes every row to `user_id = auth.uid()`,
 * and every call here also filters by userId explicitly so a bad id can
 * never touch another user's row even if RLS were misconfigured.
 *
 * Uploads go to the private `prescriptions` bucket at
 * `{userId}/{prescriptionId}/image.{ext}` — the same path convention the
 * bucket policies and the admin review dialog expect.
 */

import {
  PRESCRIPTION_IMAGE_BUCKET,
  extensionForPrescriptionMime,
  normalizePrescriptionStoragePath,
  validatePrescriptionUpload,
} from "@pharmacy/domain-prescriptions";
import { getSupabaseClient } from "../lib/supabaseClient";

export type PrescriptionReviewStatus = "pending_review" | "approved" | "rejected";
export type PrescriptionSubmissionSource = "manual" | "scan" | "whatsapp";

export interface CustomerPrescription {
  id: string;
  name: string;
  dose: string;
  doctor: string;
  rxNumber: string | null;
  refills: number;
  status: string;
  reviewStatus: PrescriptionReviewStatus;
  submissionSource: PrescriptionSubmissionSource;
  rejectionReason: string | null;
  addedAt: string;
  imagePath: string | null;
}

export type PrescriptionUploadErrorCode =
  | "not_signed_in"
  | "consent_required"
  | "empty"
  | "unsupported_type"
  | "too_large"
  | "upload_failed";

export class PrescriptionUploadError extends Error {
  readonly code: PrescriptionUploadErrorCode;

  constructor(code: PrescriptionUploadErrorCode, message: string) {
    super(message);
    this.name = "PrescriptionUploadError";
    this.code = code;
  }
}

export interface SubmitPrescriptionInput {
  userId: string;
  /** The customer's explicit consent is required before anything is uploaded. */
  consent: boolean;
  file: File;
  name: string;
  dose?: string;
  doctor?: string;
  rxNumber?: string;
  source?: PrescriptionSubmissionSource;
}

type PrescriptionRow = {
  id: string;
  name: string;
  dose: string | null;
  doctor: string | null;
  rx_number: string | null;
  refills: number | null;
  status: string;
  review_status: PrescriptionReviewStatus;
  submission_source: PrescriptionSubmissionSource;
  rejection_reason: string | null;
  added_at: string;
  image_path: string | null;
};

/**
 * Explicit column list: `admin_notes` is deliberately NOT selected — that
 * column carries internal pharmacist notes and is not part of the customer
 * view, even though a self-row SELECT could technically read it.
 */
const CUSTOMER_COLUMNS =
  "id,name,dose,doctor,rx_number,refills,status,review_status,submission_source,rejection_reason,added_at,image_path";

function rowToPrescription(row: PrescriptionRow): CustomerPrescription {
  return {
    id: row.id,
    name: row.name,
    dose: row.dose ?? "",
    doctor: row.doctor ?? "",
    rxNumber: row.rx_number,
    refills: Number(row.refills ?? 0),
    status: row.status,
    reviewStatus: row.review_status,
    submissionSource: row.submission_source,
    rejectionReason: row.rejection_reason,
    addedAt: row.added_at,
    imagePath: row.image_path,
  };
}

export async function listMyPrescriptions(): Promise<CustomerPrescription[]> {
  const client = getSupabaseClient();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in to view your prescriptions.");

  const { data, error } = await client
    .from("prescriptions")
    .select(CUSTOMER_COLUMNS)
    .eq("user_id", auth.user.id)
    .order("added_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map((row) => rowToPrescription(row as unknown as PrescriptionRow));
}

/** Short-lived signed URL for the uploaded image (5 minutes, same as admin). */
export async function getPrescriptionImageSignedUrl(imagePath: string, expiresIn = 300): Promise<string | null> {
  const path = normalizePrescriptionStoragePath(imagePath);
  if (!path) return null;
  const { data, error } = await getSupabaseClient().storage
    .from(PRESCRIPTION_IMAGE_BUCKET)
    .createSignedUrl(path, expiresIn);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/**
 * Safe multi-step submission, identical to the native flow:
 *  1. Validate consent + file locally (clear, immediate errors).
 *  2. Insert the `pending_review` record to obtain an id.
 *  3. Upload the image to `{userId}/{id}/image.{ext}` (one retry).
 *  4. Persist `image_path` and enqueue the staff notification.
 *
 * If the upload fails, the just-created record and any uploaded object are
 * cleaned up so a retry produces one clean record instead of accumulating
 * image-less ghosts in the pharmacist queue.
 */
export async function submitPrescriptionWithImage(
  input: SubmitPrescriptionInput,
): Promise<CustomerPrescription> {
  const client = getSupabaseClient();

  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user || auth.user.id !== input.userId) {
    throw new PrescriptionUploadError("not_signed_in", "Sign in to submit a prescription.");
  }
  if (!input.consent) {
    throw new PrescriptionUploadError(
      "consent_required",
      "Consent is required before a prescription can be uploaded.",
    );
  }

  const name = input.name.trim();
  if (!name) throw new Error("Enter the medicine or prescription name.");

  const validation = validatePrescriptionUpload({ mime: input.file.type, sizeBytes: input.file.size });
  if (!validation.ok) {
    throw new PrescriptionUploadError(validation.code, `Upload rejected: ${validation.code}`);
  }

  const { data, error: insertError } = await client
    .from("prescriptions")
    .insert({
      user_id: input.userId,
      name,
      dose: input.dose?.trim() ?? "",
      doctor: input.doctor?.trim() ?? "",
      refills: 0,
      next_refill: null,
      status: "active",
      is_controlled: false,
      rx_number: input.rxNumber?.trim() || null,
      review_status: "pending_review",
      submission_source: input.source ?? "manual",
      image_path: null,
    })
    .select(CUSTOMER_COLUMNS)
    .single();

  if (insertError) throw insertError;
  const prescription = rowToPrescription(data as unknown as PrescriptionRow);

  const extension = extensionForPrescriptionMime(validation.mime);
  const path = `${input.userId}/${prescription.id}/image.${extension}`;
  let uploaded = false;

  try {
    const attempt = () =>
      client.storage
        .from(PRESCRIPTION_IMAGE_BUCKET)
        .upload(path, input.file, { contentType: validation.mime, cacheControl: "3600", upsert: true });

    let { error: uploadError } = await attempt();
    if (uploadError) {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      ({ error: uploadError } = await attempt());
    }
    if (uploadError) throw uploadError;
    uploaded = true;

    const { data: updated, error: updateError } = await client
      .from("prescriptions")
      .update({ image_path: path })
      .eq("id", prescription.id)
      .eq("user_id", input.userId)
      .select(CUSTOMER_COLUMNS)
      .single();
    if (updateError) throw updateError;

    await notifyStaffPrescriptionSubmitted(prescription.id);
    return rowToPrescription(updated as unknown as PrescriptionRow);
  } catch (cause) {
    if (uploaded) {
      await client.storage.from(PRESCRIPTION_IMAGE_BUCKET).remove([path]).catch(() => undefined);
    }
    await client.from("prescriptions").delete().eq("id", prescription.id).eq("user_id", input.userId);
    throw new PrescriptionUploadError(
      "upload_failed",
      cause instanceof Error ? cause.message : "The prescription image could not be uploaded.",
    );
  }
}

/** Deleting a record also removes its private storage object (own-path policy). */
export async function deletePrescription(id: string, userId: string): Promise<void> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("prescriptions")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("image_path")
    .maybeSingle();

  if (error) throw error;

  const imagePath = normalizePrescriptionStoragePath((data as { image_path?: string | null } | null)?.image_path ?? "");
  if (imagePath) {
    await client.storage.from(PRESCRIPTION_IMAGE_BUCKET).remove([imagePath]);
  }
}

/**
 * Staff-queue notification. A failure here must not fail the submission —
 * the pharmacist queue is also refreshed by realtime — so the error is
 * intentionally swallowed (the record itself is the source of truth).
 */
async function notifyStaffPrescriptionSubmitted(prescriptionId: string): Promise<void> {
  try {
    await getSupabaseClient().rpc("notify_staff_prescription_submitted", {
      p_prescription_id: prescriptionId,
    });
  } catch {
    // Intentionally ignored: the submission itself already succeeded.
  }
}
