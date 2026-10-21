/**
 * erpApi.ts — client for the purchasing / receiving / insurance operations.
 *
 * Every write goes through an audited database function; the browser never
 * writes these tables directly. Amounts are sent in the smallest currency
 * unit (piastres) so no float ever touches a money value.
 */

import { getSupabaseClient } from "../lib/supabaseClient";

export interface Supplier {
  id: string;
  code: string | null;
  name_ar: string;
  name_en: string | null;
  phone: string | null;
  email: string | null;
  category: string | null;
  lead_time_days: number | null;
  is_active: boolean;
  notes: string | null;
  created_at: string;
}

export interface SupplierInvoice {
  id: string;
  supplier_id: string;
  invoice_ref: string | null;
  issued_on: string;
  due_on: string | null;
  total: number;
  paid: number;
  status: "open" | "partial" | "paid" | "void";
  branch_id: string | null;
  note: string | null;
  created_at: string;
}

export interface InsuranceClaim {
  id: string;
  order_id: string | null;
  patient_user_id: string | null;
  carrier: string;
  claim_ref: string | null;
  claimed_amount: number;
  approved_amount: number | null;
  paid_amount: number;
  status: "draft" | "submitted" | "approved" | "partially_paid" | "paid" | "rejected" | "void";
  submitted_on: string | null;
  settled_on: string | null;
  rejection_reason: string | null;
  branch_id: string | null;
  note: string | null;
  created_at: string;
}

export interface PayInvoiceResult {
  invoice_id: string;
  total: number;
  paid: number;
  outstanding: number;
  status: string;
  due_on: string | null;
  overdue: boolean;
}

export interface UpdateClaimResult {
  claim_id: string;
  status: string;
  claimed: number;
  approved: number | null;
  paid: number;
  outstanding: number;
  settled_on: string | null;
}

export interface ReceiveStockResult {
  product_id: string;
  delta: number;
  total: number;
  reserved: number;
  committed: number;
  available: number;
  replay: boolean;
  cost_id: string | null;
  cost_error: string | null;
  received: number;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Piastres → EGP (two decimals), used to render the integers the RPCs take. */
export function egpToPiastres(egp: number): number {
  return Math.round(egp * 100);
}

// ─── Reads ───────────────────────────────────────────────────────────────────

export async function listSuppliers(): Promise<Supplier[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("suppliers")
    .select("id,code,name_ar,name_en,phone,email,category,lead_time_days,is_active,notes,created_at")
    .order("name_ar", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as Supplier[];
}

export async function listSupplierInvoices(): Promise<SupplierInvoice[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("supplier_invoices")
    .select("id,supplier_id,invoice_ref,issued_on,due_on,total,paid,status,branch_id,note,created_at")
    .order("issued_on", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: any) => ({ ...row, total: num(row.total), paid: num(row.paid) }));
}

export async function listInsuranceClaims(): Promise<InsuranceClaim[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("insurance_claims")
    .select("id,order_id,patient_user_id,carrier,claim_ref,claimed_amount,approved_amount,paid_amount,status,submitted_on,settled_on,rejection_reason,branch_id,note,created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: any) => ({
    ...row,
    claimed_amount: num(row.claimed_amount),
    approved_amount: row.approved_amount === null ? null : num(row.approved_amount),
    paid_amount: num(row.paid_amount),
  }));
}

// ─── Writes (audited server-side) ───────────────────────────────────────────

export async function upsertSupplier(input: {
  id?: string | null;
  code?: string | null;
  nameAr?: string | null;
  nameEn?: string | null;
  phone?: string | null;
  email?: string | null;
  category?: string | null;
  leadTimeDays?: number | null;
  notes?: string | null;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("upsert_supplier", {
    p_id: input.id ?? null,
    p_code: input.code ?? null,
    p_name_ar: input.nameAr ?? null,
    p_name_en: input.nameEn ?? null,
    p_phone: input.phone ?? null,
    p_email: input.email ?? null,
    p_category: input.category ?? null,
    p_lead_time_days: input.leadTimeDays ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function recordSupplierInvoice(input: {
  supplierId: string;
  total: number;
  issuedOn?: string;
  dueOn?: string | null;
  invoiceRef?: string | null;
  branchId?: string | null;
  note?: string | null;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("record_supplier_invoice", {
    p_supplier_id: input.supplierId,
    p_total: input.total,
    p_issued_on: input.issuedOn ?? null,
    p_due_on: input.dueOn ?? null,
    p_invoice_ref: input.invoiceRef ?? null,
    p_branch_id: input.branchId ?? null,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function paySupplierInvoice(input: {
  invoiceId: string;
  amount: number;
  paidOn?: string;
  reference?: string | null;
}): Promise<PayInvoiceResult> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("pay_supplier_invoice", {
    p_invoice_id: input.invoiceId,
    p_amount: input.amount,
    p_paid_on: input.paidOn ?? null,
    p_reference: input.reference ?? null,
  });
  if (error) throw new Error(error.message);
  return data as PayInvoiceResult;
}

export async function receiveStock(input: {
  productId: string;
  quantity: number;
  reason?: string | null;
  idempotencyKey: string;
  unitCost?: number | null;
}): Promise<ReceiveStockResult> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("receive_stock", {
    p_product_id: input.productId,
    p_quantity: input.quantity,
    p_reason: input.reason ?? null,
    p_idempotency_key: input.idempotencyKey,
    p_unit_cost: input.unitCost ?? null,
  });
  if (error) throw new Error(error.message);
  return data as ReceiveStockResult;
}

export async function recordInsuranceClaim(input: {
  carrier: string;
  claimedAmount: number;
  orderId?: string | null;
  patientUserId?: string | null;
  claimRef?: string | null;
  branchId?: string | null;
  note?: string | null;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("record_insurance_claim", {
    p_order_id: input.orderId ?? null,
    p_carrier: input.carrier,
    p_claimed_amount: input.claimedAmount,
    p_patient_user_id: input.patientUserId ?? null,
    p_claim_ref: input.claimRef ?? null,
    p_branch_id: input.branchId ?? null,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function updateInsuranceClaim(input: {
  claimId: string;
  status: InsuranceClaim["status"];
  approvedAmount?: number | null;
  paidAmount?: number | null;
  rejectionReason?: string | null;
  settledOn?: string | null;
}): Promise<UpdateClaimResult> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("update_insurance_claim", {
    p_claim_id: input.claimId,
    p_status: input.status,
    p_approved_amount: input.approvedAmount ?? null,
    p_paid_amount: input.paidAmount ?? null,
    p_rejection_reason: input.rejectionReason ?? null,
    p_settled_on: input.settledOn ?? null,
  });
  if (error) throw new Error(error.message);
  return data as UpdateClaimResult;
}
