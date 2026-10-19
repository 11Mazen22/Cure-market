import { logger } from "../lib/logger";
import { normalizePrescriptionStoragePath, PRESCRIPTION_IMAGE_BUCKET } from "@pharmacy/domain-prescriptions";
import { getSupabaseClient } from "../lib/supabaseClient";
import { logAdminAction } from "./adminUsersApi";

// ─── Types ────────────────────────────────────────────────────────────────────

export type PrescriptionReviewStatus = "pending_review" | "approved" | "rejected";
export type SubmissionSource = "manual" | "scan" | "whatsapp";
export type RefillStatus = "pending" | "preparing" | "ready" | "on_the_way" | "delivered" | "cancelled";
export type ReviewDecision = "approved" | "rejected";
export type PrescriptionImageIntegrityStatus = "not_applicable" | "pending" | "available" | "missing" | "invalid_path";

export interface AdminPrescription {
  id: string;
  userId: string;
  customerName: string;
  customerPhone: string;
  name: string;
  dose: string;
  doctor: string;
  rxNumber: string | null;
  isControlled: boolean;
  deaSchedule: number | null;
  reviewStatus: PrescriptionReviewStatus;
  submissionSource: SubmissionSource;
  adminNotes: string | null;
  rejectionReason: string | null;
  addedAt: string;
  imagePath: string | null;
  imageIntegrityStatus: PrescriptionImageIntegrityStatus;
  imageIntegrityCheckedAt: string | null;
  imageIntegrityError: string | null;
}

export interface AdminRefillRequest {
  id: string;
  userId: string;
  customerName: string;
  customerPhone: string;
  prescriptionId: string;
  prescriptionName: string;
  delivery: string;
  status: RefillStatus;
  adminNotes: string | null;
  rejectionReason: string | null;
  placedAt: string;
}

export interface FetchPrescriptionsOptions {
  page?: number;
  perPage?: number;
  search?: string;
  statusFilter?: "all" | PrescriptionReviewStatus;
  signal?: AbortSignal;
}

export interface FetchRefillRequestsOptions {
  page?: number;
  perPage?: number;
  search?: string;
  statusFilter?: "all" | RefillStatus;
  signal?: AbortSignal;
}

export interface FetchResult<T> {
  items: T[];
  total: number;
  page: number;
  totalPages: number;
}

export interface PrescriptionCounts {
  pendingPrescriptions: number;
  pendingRefills: number;
  approvedToday: number;
  rejectedToday: number;
}

export interface ReviewPayload {
  decision: ReviewDecision;
  adminId: string;
  adminEmail?: string;
  adminNotes?: string;
  rejectionReason?: string;
  /** Corrections recorded during review — scanned prescriptions have no
   *  OCR, these fields start empty/placeholder until a human fills them
   *  in here. Only meaningful for reviewPrescription(); ignored by
   *  reviewRefillRequest(). */
  name?: string;
  dose?: string;
  doctor?: string;
  rxNumber?: string;
}

// ─── Row shapes ───────────────────────────────────────────────────────────────

type PrescriptionRow = {
  id: string;
  user_id: string;
  name: string;
  dose: string | null;
  doctor: string | null;
  rx_number: string | null;
  is_controlled: boolean;
  dea_schedule: number | null;
  review_status: PrescriptionReviewStatus;
  submission_source: SubmissionSource;
  admin_notes: string | null;
  rejection_reason: string | null;
  added_at: string;
  image_path: string | null;
  image_integrity_status: PrescriptionImageIntegrityStatus;
  image_integrity_checked_at: string | null;
  image_integrity_error: string | null;
};

type RefillRequestRow = {
  id: string;
  user_id: string;
  prescription_id: string;
  delivery: string;
  status: RefillStatus;
  admin_notes: string | null;
  rejection_reason: string | null;
  placed_at: string;
};

type ProfileLite = { id: string; full_name: string | null; phone: string | null };

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function fetchProfilesById(userIds: string[]): Promise<Map<string, ProfileLite>> {
  const map = new Map<string, ProfileLite>();
  if (userIds.length === 0) return map;
  const supabase = getSupabaseClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, phone")
    .in("id", Array.from(new Set(userIds)));
  for (const row of (data ?? []) as ProfileLite[]) {
    map.set(row.id, row);
  }
  return map;
}

function notifyCustomer(params: {
  prescriptionId: string;
  userId: string;
  type: "prescription" | "refill";
  decision: ReviewDecision;
  rejectionReason?: string;
  actionUrl: string;
}): void {
  const supabase = getSupabaseClient();
  const isPrescription = params.type === "prescription";
  const titleAr = params.decision === "approved"
    ? (isPrescription ? "تم تأكيد وصفتك الطبية" : "تمت الموافقة على طلب إعادة الصرف")
    : (isPrescription ? "تحتاج وصفتك الطبية إلى انتباه" : "تعذّرت الموافقة على طلب إعادة الصرف");
  const bodyAr = params.decision === "approved"
    ? "يمكنك الآن متابعة تفاصيلها من التطبيق."
    : (params.rejectionReason ?? "يرجى التواصل مع الصيدلية لمزيد من التفاصيل.");

  // Best-effort — review remains authoritative; enqueue_notification provides
  // the durable outbox row and deduplicates against native pharmacist review.
  void supabase.rpc("enqueue_notification", {
    p_recipient_id: params.userId,
    p_event_type: "health",
    p_category: "health_reminders",
    p_title: titleAr,
    p_body: bodyAr,
    p_data: { kind: params.type, decision: params.decision, prescriptionId: params.prescriptionId },
    p_action_url: params.actionUrl,
    p_idempotency_key: `prescription:${params.prescriptionId}:review:${params.decision}`,
  }).then(({ error }) => {
    if (error) logger.error("[adminPrescriptionsApi] notification enqueue failed:", error.message);
  });
}

/** Short-lived signed URL for a private prescription image. */
export async function getPrescriptionImageSignedUrl(imagePath: string): Promise<string> {
  const path = normalizePrescriptionStoragePath(imagePath);
  if (!path) throw new Error("Invalid prescription image path");

  const supabase = getSupabaseClient();
  const segments = path.split("/");
  const fileName = segments.pop();
  const directory = segments.join("/");
  if (!fileName || !directory) throw new Error("Invalid prescription image path");

  const { data: objects, error: listError } = await supabase.storage
    .from(PRESCRIPTION_IMAGE_BUCKET)
    .list(directory, { limit: 10, search: fileName });
  if (listError) throw new Error(`[adminPrescriptionsApi.getPrescriptionImageSignedUrl] ${listError.message}`);
  if (!objects?.some((object) => object.name === fileName)) {
    throw new Error("Prescription image unavailable — the storage object is missing.");
  }

  const attempt = () => supabase.storage
    .from(PRESCRIPTION_IMAGE_BUCKET)
    .createSignedUrl(path, 300);

  let { data, error } = await attempt();
  if (error) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    ({ data, error } = await attempt());
  }

  if (error) throw new Error(`[adminPrescriptionsApi.getPrescriptionImageSignedUrl] ${error.message}`);
  if (!data?.signedUrl) throw new Error("[adminPrescriptionsApi.getPrescriptionImageSignedUrl] Missing signed URL");

  return data.signedUrl;
}

export async function auditPrescriptionStorageIntegrity(): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("audit_prescription_storage_integrity");
  if (error) throw new Error(`[adminPrescriptionsApi.auditPrescriptionStorageIntegrity] ${error.message}`);
}

function prescriptionImageExtension(file: File): string {
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  if (file.type === "image/heic") return "heic";
  if (file.type === "image/heif") return "heif";
  return "jpg";
}

/** Safely restore/replace a prescription image without leaving a DB reference to a failed upload. */
export async function replacePrescriptionImage(
  prescription: Pick<AdminPrescription, "id" | "userId" | "imagePath">,
  file: File,
): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a valid image file.");
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) throw new Error("Prescription images must be between 1 byte and 10 MB.");

  const supabase = getSupabaseClient();
  const ext = prescriptionImageExtension(file);
  const nextPath = `${prescription.userId}/${prescription.id}/image-${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from(PRESCRIPTION_IMAGE_BUCKET)
    .upload(nextPath, await file.arrayBuffer(), {
      contentType: file.type || "image/jpeg",
      cacheControl: "3600",
      upsert: false,
    });
  if (uploadError) throw new Error(`Image upload failed: ${uploadError.message}`);

  const { error: referenceError } = await supabase.rpc("replace_prescription_image_reference", {
    p_prescription_id: prescription.id,
    p_image_path: nextPath,
  });
  if (referenceError) {
    await supabase.storage.from(PRESCRIPTION_IMAGE_BUCKET).remove([nextPath]);
    throw new Error(`Image replacement failed: ${referenceError.message}`);
  }

  const previousPath = normalizePrescriptionStoragePath(prescription.imagePath ?? "");
  if (previousPath && previousPath !== nextPath) {
    await supabase.storage.from(PRESCRIPTION_IMAGE_BUCKET).remove([previousPath]);
  }
  return nextPath;
}

// ─── Prescriptions ────────────────────────────────────────────────────────────

export async function fetchPrescriptions(
  options: FetchPrescriptionsOptions = {},
): Promise<FetchResult<AdminPrescription>> {
  const supabase = getSupabaseClient();
  const page = options.page ?? 1;
  const perPage = options.perPage ?? 20;
  const offset = (page - 1) * perPage;

  let query = supabase
    .from("prescriptions")
    .select(
      "id, user_id, name, dose, doctor, rx_number, is_controlled, dea_schedule, review_status, submission_source, admin_notes, rejection_reason, added_at, image_path, image_integrity_status, image_integrity_checked_at, image_integrity_error",
      { count: "exact" },
    );

  if (options.statusFilter && options.statusFilter !== "all") {
    query = query.eq("review_status", options.statusFilter);
  }
  if (options.search && options.search.trim() !== "") {
    const term = `%${options.search.trim()}%`;
    query = query.or(`name.ilike.${term},rx_number.ilike.${term}`);
  }
  if (options.signal) {
    query = query.abortSignal(options.signal) as typeof query;
  }

  const { data, count, error } = await query
    .order("added_at", { ascending: false })
    .range(offset, offset + perPage - 1);

  if (error) throw new Error(`[adminPrescriptionsApi.fetchPrescriptions] ${error.message}`);

  const rows = (data ?? []) as PrescriptionRow[];
  const profiles = await fetchProfilesById(rows.map((r) => r.user_id));

  const items: AdminPrescription[] = rows.map((row) => {
    const profile = profiles.get(row.user_id);
    return {
      id: row.id,
      userId: row.user_id,
      customerName: profile?.full_name ?? "—",
      customerPhone: profile?.phone ?? "—",
      name: row.name,
      dose: row.dose ?? "",
      doctor: row.doctor ?? "",
      rxNumber: row.rx_number,
      isControlled: row.is_controlled,
      deaSchedule: row.dea_schedule,
      reviewStatus: row.review_status,
      submissionSource: row.submission_source,
      adminNotes: row.admin_notes,
      rejectionReason: row.rejection_reason,
      addedAt: row.added_at,
      imagePath: row.image_path,
      imageIntegrityStatus: row.image_integrity_status,
      imageIntegrityCheckedAt: row.image_integrity_checked_at,
      imageIntegrityError: row.image_integrity_error,
    };
  });

  const total = count ?? 0;
  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / perPage)) };
}

export async function reviewPrescription(id: string, userId: string, payload: ReviewPayload): Promise<void> {
  const supabase = getSupabaseClient();

  const { error } = await supabase.rpc("review_prescription", {
    p_prescription_id: id,
    p_decision: payload.decision,
    p_admin_notes: payload.adminNotes ?? null,
    p_rejection_reason: payload.rejectionReason ?? null,
    p_name: payload.name ?? null,
    p_dose: payload.dose ?? null,
    p_doctor: payload.doctor ?? null,
    p_rx_number: payload.rxNumber ?? null,
  });

  if (error) throw new Error(`[adminPrescriptionsApi.reviewPrescription] ${error.message}`);

  notifyCustomer({
    prescriptionId: id,
    userId,
    type: "prescription",
    decision: payload.decision,
    rejectionReason: payload.rejectionReason,
    actionUrl: `/prescriptions/${id}`,
  });

  await logAdminAction(payload.adminId, "prescription_reviewed", userId, {
    prescriptionId: id,
    decision: payload.decision,
    adminNotes: payload.adminNotes,
    rejectionReason: payload.rejectionReason,
    adminEmail: payload.adminEmail,
  });
}

// ─── Refill requests ──────────────────────────────────────────────────────────

export async function fetchRefillRequests(
  options: FetchRefillRequestsOptions = {},
): Promise<FetchResult<AdminRefillRequest>> {
  const supabase = getSupabaseClient();
  const page = options.page ?? 1;
  const perPage = options.perPage ?? 20;
  const offset = (page - 1) * perPage;

  let query = supabase
    .from("refill_requests")
    .select(
      "id, user_id, prescription_id, delivery, status, admin_notes, rejection_reason, placed_at",
      { count: "exact" },
    );

  if (options.statusFilter && options.statusFilter !== "all") {
    query = query.eq("status", options.statusFilter);
  }
  if (options.signal) {
    query = query.abortSignal(options.signal) as typeof query;
  }

  const { data, count, error } = await query
    .order("placed_at", { ascending: false })
    .range(offset, offset + perPage - 1);

  if (error) throw new Error(`[adminPrescriptionsApi.fetchRefillRequests] ${error.message}`);

  const rows = (data ?? []) as RefillRequestRow[];
  const [profiles, prescriptionNames] = await Promise.all([
    fetchProfilesById(rows.map((r) => r.user_id)),
    fetchPrescriptionNamesById(rows.map((r) => r.prescription_id)),
  ]);

  let items: AdminRefillRequest[] = rows.map((row) => {
    const profile = profiles.get(row.user_id);
    return {
      id: row.id,
      userId: row.user_id,
      customerName: profile?.full_name ?? "—",
      customerPhone: profile?.phone ?? "—",
      prescriptionId: row.prescription_id,
      prescriptionName: prescriptionNames.get(row.prescription_id) ?? "—",
      delivery: row.delivery,
      status: row.status,
      adminNotes: row.admin_notes,
      rejectionReason: row.rejection_reason,
      placedAt: row.placed_at,
    };
  });

  // Search filters on joined customer/medication name — applied client-side
  // post-join since it spans two tables the DB query above can't `.or()` across.
  if (options.search && options.search.trim() !== "") {
    const term = options.search.trim().toLowerCase();
    items = items.filter(
      (r) => r.customerName.toLowerCase().includes(term) || r.prescriptionName.toLowerCase().includes(term),
    );
  }

  const total = count ?? 0;
  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / perPage)) };
}

async function fetchPrescriptionNamesById(ids: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (ids.length === 0) return map;
  const supabase = getSupabaseClient();
  const { data } = await supabase
    .from("prescriptions")
    .select("id, name")
    .in("id", Array.from(new Set(ids)));
  for (const row of (data ?? []) as { id: string; name: string }[]) {
    map.set(row.id, row.name);
  }
  return map;
}

export async function reviewRefillRequest(id: string, userId: string, payload: ReviewPayload): Promise<void> {
  const supabase = getSupabaseClient();

  // Was a raw client .update() with no server-side validation at all — any
  // staff session could set any status/columns on any refill_requests row
  // with nothing checking the decision was even 'approved'/'rejected' or
  // that a rejection carried a reason. review_refill_request() (2026-08-27)
  // is the same SECURITY DEFINER RPC the native app's Refills workflow uses
  // — role-gated, requires a non-empty reason on reject, and refuses to
  // re-review a request that isn't still 'pending'. This was the one
  // remaining raw-update mutation path on this page; reviewPrescription()
  // above already went through review_prescription() the same way.
  const { error } = await supabase.rpc("review_refill_request", {
    p_refill_id: id,
    p_decision: payload.decision,
    p_admin_notes: payload.adminNotes ?? null,
    p_rejection_reason: payload.rejectionReason ?? null,
  });

  if (error) throw new Error(`[adminPrescriptionsApi.reviewRefillRequest] ${error.message}`);

  notifyCustomer({
    prescriptionId: id,
    userId,
    type: "refill",
    decision: payload.decision,
    rejectionReason: payload.rejectionReason,
    actionUrl: `/prescriptions/${id}`,
  });

  await logAdminAction(payload.adminId, "refill_reviewed", userId, {
    refillRequestId: id,
    decision: payload.decision,
    adminNotes: payload.adminNotes,
    rejectionReason: payload.rejectionReason,
    adminEmail: payload.adminEmail,
  });
}

// ─── Metrics ──────────────────────────────────────────────────────────────────

export async function fetchPrescriptionCounts(): Promise<PrescriptionCounts> {
  const supabase = getSupabaseClient();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [pendingRx, pendingRefills, approvedToday, rejectedToday] = await Promise.all([
    supabase.from("prescriptions").select("id", { count: "exact", head: true }).eq("review_status", "pending_review"),
    supabase.from("refill_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("prescriptions").select("id", { count: "exact", head: true }).eq("review_status", "approved").gte("reviewed_at", todayIso),
    supabase.from("prescriptions").select("id", { count: "exact", head: true }).eq("review_status", "rejected").gte("reviewed_at", todayIso),
  ]);

  return {
    pendingPrescriptions: pendingRx.count ?? 0,
    pendingRefills: pendingRefills.count ?? 0,
    approvedToday: approvedToday.count ?? 0,
    rejectedToday: rejectedToday.count ?? 0,
  };
}
