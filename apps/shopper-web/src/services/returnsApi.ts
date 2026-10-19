import { getSupabaseClient } from "../lib/supabaseClient";

export interface ReturnableOrder {
  id: string;
  createdAt: string;
  total: number;
  status: string;
  items: Array<{ id: number; name: string; quantity: number }>;
}

export interface ReturnEligibleItem {
  order_item_id: number;
  product_id: string;
  available_quantity: number;
  eligible: boolean;
  reason: string | null;
}

export interface ReturnEligibility {
  eligible: boolean;
  reason: string | null;
  items: ReturnEligibleItem[];
}

export interface ReturnRecord {
  id: string;
  order_id: string;
  status: string;
  reason: string;
  created_at: string;
  updated_at: string;
}

function productName(snapshot: unknown): string {
  if (!snapshot || typeof snapshot !== "object") return "";
  const data = snapshot as Record<string, unknown>;
  return String(data.name_ar ?? data.name ?? data.name_en ?? "");
}

export async function listReturnableOrders(): Promise<ReturnableOrder[]> {
  const client = getSupabaseClient();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in to review your orders.");
  const { data, error } = await client.from("orders")
    .select("id,created_at,total,status,order_items(id,quantity,product_snapshot)")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((order) => ({
    id: order.id,
    createdAt: order.created_at,
    total: Number(order.total ?? 0),
    status: order.status,
    items: (order.order_items ?? []).map((item: { id: number; quantity: number; product_snapshot: unknown }) => ({
      id: item.id, name: productName(item.product_snapshot), quantity: Number(item.quantity),
    })),
  }));
}

export async function getReturnEligibility(orderId: string): Promise<ReturnEligibility> {
  const { data, error } = await getSupabaseClient().rpc("get_return_eligibility", { p_order_id: orderId });
  if (error) throw error;
  return data as ReturnEligibility;
}

export async function listMyReturns(): Promise<ReturnRecord[]> {
  const client = getSupabaseClient();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in to review returns.");
  const { data, error } = await client.from("return_requests")
    .select("id,order_id,status,reason,created_at,updated_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ReturnRecord[];
}

export async function submitReturnRequest(args: {
  orderId: string;
  reason: string;
  items: Array<{ order_item_id: number; quantity: number }>;
  idempotencyKey: string;
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("request_return", {
    p_order_id: args.orderId,
    p_reason: args.reason.trim(),
    p_resolution_type: "PHYSICAL_RETURN",
    p_idempotency_key: args.idempotencyKey,
    p_items: args.items,
  });
  if (error) throw error;
  if (!data?.success || !data.request_id) throw new Error("The return request was not confirmed. Please retry.");
  return String(data.request_id);
}
