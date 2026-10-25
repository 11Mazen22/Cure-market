import { supabase } from "@/lib/supabase";
import {
  validateSpecialOrderInput,
  type SpecialOrderRequestInput,
} from "./validation";

export { validateSpecialOrderInput, type SpecialOrderRequestInput };

export interface SpecialOrderRequestRecord {
  id: string;
  user_id: string | null;
  requester_name: string | null;
  requester_phone: string | null;
  product_name: string;
  quantity: number | null;
  notes: string | null;
  status: "submitted" | "reviewing" | "fulfilled" | "cancelled";
  created_at: string;
}

export async function submitSpecialOrderRequest(
  userId: string | null,
  input: SpecialOrderRequestInput,
): Promise<SpecialOrderRequestRecord> {
  const validation = validateSpecialOrderInput(input);
  if (!validation.valid) {
    throw new Error(validation.errorEn ?? "Invalid special order request");
  }

  const combinedProduct = input.strength?.trim()
    ? `${input.medicationName.trim()} (${input.strength.trim()})`
    : input.medicationName.trim();

  const payload = {
    user_id: userId,
    requester_name: input.customerName.trim(),
    requester_phone: input.customerPhone.trim(),
    product_name: combinedProduct,
    quantity: input.quantity ?? 1,
    notes: input.notes?.trim() || null,
    status: "submitted" as const,
  };

  const { data, error } = await supabase
    .from("special_order_requests")
    .insert(payload)
    .select("id, user_id, requester_name, requester_phone, product_name, quantity, notes, status, created_at")
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return data as SpecialOrderRequestRecord;
}

export async function listMySpecialOrderRequests(
  userId: string,
): Promise<SpecialOrderRequestRecord[]> {
  if (!userId) return [];
  const { data, error } = await supabase
    .from("special_order_requests")
    .select("id, user_id, requester_name, requester_phone, product_name, quantity, notes, status, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as SpecialOrderRequestRecord[];
}
