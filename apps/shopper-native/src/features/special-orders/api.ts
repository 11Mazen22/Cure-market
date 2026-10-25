import { supabase } from "@/lib/supabase";
import {
  validateSpecialOrderInput,
  type SpecialOrderRequestInput,
} from "./validation";

export { validateSpecialOrderInput, type SpecialOrderRequestInput };

export interface SpecialOrderRequestRecord {
  id: string;
  user_id: string | null;
  customer_name: string;
  customer_phone: string;
  medication_name: string;
  strength: string | null;
  quantity: number;
  notes: string | null;
  prescription_ref: string | null;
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

  const payload = {
    user_id: userId,
    customer_name: input.customerName.trim(),
    customer_phone: input.customerPhone.trim(),
    medication_name: input.medicationName.trim(),
    strength: input.strength?.trim() || null,
    quantity: input.quantity ?? 1,
    notes: input.notes?.trim() || null,
    prescription_ref: input.prescriptionRef?.trim() || null,
    status: "submitted" as const,
  };

  const { data, error } = await supabase
    .from("special_order_requests")
    .insert(payload)
    .select("*")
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
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as SpecialOrderRequestRecord[];
}
