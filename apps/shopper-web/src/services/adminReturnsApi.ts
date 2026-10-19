/**
 * Staff-facing returns & refunds API for the admin console.
 *
 * Reads rely on the staff RLS policies on `return_requests`, `return_items`,
 * `return_timeline` and `refunds` (role IN admin/pharmacist/manager).
 * State transitions invoke the `process-return` Edge Function — the same
 * engine the native pharmacist and driver flows use — which re-checks the
 * caller's role server-side before touching anything.
 */

import { getSupabaseClient } from "../lib/supabaseClient";
import { logAdminAction } from "./adminUsersApi";
import {
  RETURN_BUCKET_STATUSES,
  type ReturnBucket,
  type ReturnStaffAction,
} from "./returnsWorkflow";

export interface AdminReturnRequest {
  id: string;
  orderId: string;
  userId: string | null;
  status: string;
  resolutionType: string;
  reason: string;
  customerNotes: string | null;
  pharmacistNotes: string | null;
  createdAt: string;
  updatedAt: string;
  orderTotal: number;
  orderStatus: string;
  customerName: string | null;
}

export interface AdminReturnItem {
  id: string;
  orderItemId: number;
  productName: string;
  requestedQuantity: number;
  approvedQuantity: number;
  receivedQuantity: number;
  rejectedQuantity: number;
  disposition: string;
  refundAmount: number;
}

export interface ReturnTimelineEntry {
  id: string;
  actorType: string;
  actorId: string | null;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  reason: string | null;
  createdAt: string;
}

export interface ReturnRefundRow {
  id: string;
  amount: number;
  status: string;
  reason: string | null;
  idempotencyKey: string;
  createdAt: string;
}

export interface ReturnDetail {
  request: AdminReturnRequest;
  items: AdminReturnItem[];
  timeline: ReturnTimelineEntry[];
  refunds: ReturnRefundRow[];
}

export interface ReturnListPage {
  items: AdminReturnRequest[];
  total: number;
  page: number;
  totalPages: number;
}

export interface AssignableDriver {
  id: string;
  name: string;
}

export interface FetchReturnRequestsOptions {
  page?: number;
  perPage?: number;
  bucket?: ReturnBucket | "all";
  search?: string;
  signal?: AbortSignal;
}

const REQUEST_COLUMNS =
  "id,order_id,user_id,status,resolution_type,reason,customer_notes,pharmacist_notes,created_at,updated_at," +
  "orders(id,total,status,customer_name,created_at)";

type OrderEmbed = {
  id: string;
  total: number | string | null;
  status: string;
  customer_name: string | null;
  created_at: string;
} | null;

type ReturnRequestRow = {
  id: string;
  order_id: string;
  user_id: string | null;
  status: string;
  resolution_type: string;
  reason: string;
  customer_notes: string | null;
  pharmacist_notes: string | null;
  created_at: string;
  updated_at: string;
  orders: OrderEmbed;
};

function rowToReturnRequest(row: ReturnRequestRow): AdminReturnRequest {
  return {
    id: row.id,
    orderId: row.order_id,
    userId: row.user_id,
    status: row.status,
    resolutionType: row.resolution_type,
    reason: row.reason,
    customerNotes: row.customer_notes,
    pharmacistNotes: row.pharmacist_notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    orderTotal: Number(row.orders?.total ?? 0),
    orderStatus: row.orders?.status ?? "",
    customerName: row.orders?.customer_name ?? null,
  };
}

/** PostgREST `or=` filters break on these characters — collapse them. */
function sanitizeSearchTerm(term: string): string {
  return term.replace(/[%_,()]/g, " ").trim();
}

export async function fetchReturnRequests(options: FetchReturnRequestsOptions = {}): Promise<ReturnListPage> {
  const client = getSupabaseClient();
  const page = options.page ?? 1;
  const perPage = options.perPage ?? 20;
  const offset = (page - 1) * perPage;

  let query = client
    .from("return_requests")
    .select(REQUEST_COLUMNS, { count: "exact" });

  const statuses = RETURN_BUCKET_STATUSES[options.bucket ?? "all"];
  if (statuses) query = query.in("status", statuses);

  const search = sanitizeSearchTerm(options.search ?? "");
  if (search) {
    const pattern = `%${search}%`;
    query = query.or(`reason.ilike.${pattern},customer_notes.ilike.${pattern}`);
  }

  if (options.signal) query = query.abortSignal(options.signal);

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + perPage - 1);

  if (error) throw new Error(`[adminReturnsApi.fetchReturnRequests] ${error.message}`);

  const total = count ?? 0;
  return {
    items: ((data ?? []) as unknown as ReturnRequestRow[]).map(rowToReturnRequest),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / perPage)),
  };
}

export async function fetchReturnCounts(): Promise<Record<ReturnBucket | "all", number>> {
  const client = getSupabaseClient();
  const buckets: Array<ReturnBucket | "all"> = ["active", "inspection", "refund", "all"];

  const results = await Promise.all(buckets.map(async (bucket) => {
    let query = client.from("return_requests").select("id", { count: "exact", head: true });
    const statuses = RETURN_BUCKET_STATUSES[bucket];
    if (statuses) query = query.in("status", statuses);
    const { count, error } = await query;
    if (error) throw new Error(`[adminReturnsApi.fetchReturnCounts] ${error.message}`);
    return [bucket, count ?? 0] as const;
  }));

  return Object.fromEntries(results) as Record<ReturnBucket | "all", number>;
}

export async function fetchReturnDetail(requestId: string): Promise<ReturnDetail | null> {
  const client = getSupabaseClient();

  const { data: requestRow, error: requestError } = await client
    .from("return_requests")
    .select(REQUEST_COLUMNS)
    .eq("id", requestId)
    .maybeSingle();
  if (requestError) throw new Error(`[adminReturnsApi.fetchReturnDetail] ${requestError.message}`);
  if (!requestRow) return null;

  const request = rowToReturnRequest(requestRow as unknown as ReturnRequestRow);

  const [itemsResult, timelineResult, refundsResult] = await Promise.all([
    client
      .from("return_items")
      .select(
        "id,order_item_id,requested_quantity,approved_quantity,received_quantity,rejected_quantity,reason_code,disposition,refund_amount," +
        "order_items(id,quantity,unit_price,product_snapshot)",
      )
      .eq("request_id", requestId),
    client
      .from("return_timeline")
      .select("id,actor_type,actor_id,action,previous_status,new_status,reason,created_at")
      .eq("return_id", requestId)
      .order("created_at", { ascending: true }),
    client
      .from("refunds")
      .select("id,amount,status,reason,idempotency_key,created_at")
      .eq("order_id", request.orderId)
      .order("created_at", { ascending: false }),
  ]);

  if (itemsResult.error) throw new Error(`[adminReturnsApi.fetchReturnDetail.items] ${itemsResult.error.message}`);
  if (timelineResult.error) throw new Error(`[adminReturnsApi.fetchReturnDetail.timeline] ${timelineResult.error.message}`);
  if (refundsResult.error) throw new Error(`[adminReturnsApi.fetchReturnDetail.refunds] ${refundsResult.error.message}`);

  const items = ((itemsResult.data ?? []) as unknown as Array<{
    id: string;
    order_item_id: number;
    requested_quantity: number | string;
    approved_quantity: number | string | null;
    received_quantity: number | string | null;
    rejected_quantity: number | string | null;
    disposition: string;
    refund_amount: number | string | null;
    order_items: { id: number; product_snapshot: Record<string, unknown> | null } | null;
  }>).map((row) => {
    const snapshot = row.order_items?.product_snapshot ?? null;
    const name = snapshot
      ? String(snapshot.name_ar ?? snapshot.name ?? snapshot.name_en ?? "")
      : "";
    return {
      id: row.id,
      orderItemId: row.order_item_id,
      productName: name || row.id.slice(0, 8),
      requestedQuantity: Number(row.requested_quantity ?? 0),
      approvedQuantity: Number(row.approved_quantity ?? 0),
      receivedQuantity: Number(row.received_quantity ?? 0),
      rejectedQuantity: Number(row.rejected_quantity ?? 0),
      disposition: row.disposition,
      refundAmount: Number(row.refund_amount ?? 0),
    };
  });

  const timeline = ((timelineResult.data ?? []) as unknown as Array<{
    id: string;
    actor_type: string;
    actor_id: string | null;
    action: string;
    previous_status: string | null;
    new_status: string | null;
    reason: string | null;
    created_at: string;
  }>).map((row) => ({
    id: row.id,
    actorType: row.actor_type,
    actorId: row.actor_id,
    action: row.action,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    reason: row.reason,
    createdAt: row.created_at,
  }));

  const refunds = ((refundsResult.data ?? []) as unknown as Array<{
    id: string;
    amount: number | string;
    status: string;
    reason: string | null;
    idempotency_key: string;
    created_at: string;
  }>).map((row) => ({
    id: row.id,
    amount: Number(row.amount ?? 0),
    status: row.status,
    reason: row.reason,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
  }));

  return { request, items, timeline, refunds };
}

export interface TransitionReturnInput {
  requestId: string;
  action: ReturnStaffAction;
  payload?: Record<string, unknown>;
  adminId: string;
}

/**
 * Invokes the returns engine and records the outcome in the admin audit log.
 * Throws with the server's message when the transition is rejected.
 */
export async function transitionReturn(input: TransitionReturnInput): Promise<{ status: string }> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke("process-return", {
    body: { requestId: input.requestId, action: input.action, payload: input.payload ?? {} },
  });

  if (error) throw new Error(error.message || "The returns engine could not be reached.");
  if (data?.error) throw new Error(String(data.error));
  if (!data?.success) throw new Error("The transition was not confirmed by the returns engine.");

  const status = String(data.status ?? "");
  await logAdminAction(input.adminId, `return_${input.action}`, undefined, {
    return_request_id: input.requestId,
    next_status: status,
  });

  return { status };
}

export async function fetchAssignableDrivers(): Promise<AssignableDriver[]> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("profiles")
    .select("id,full_name")
    .eq("role", "driver")
    .limit(100);

  if (error) throw new Error(`[adminReturnsApi.fetchAssignableDrivers] ${error.message}`);

  return ((data ?? []) as Array<{ id: string; full_name: string | null }>).map((row) => ({
    id: row.id,
    name: row.full_name?.trim() || row.id.slice(0, 8),
  }));
}
