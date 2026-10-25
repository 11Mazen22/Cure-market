/**
 * financialApi.ts — client for the authoritative financial engine.
 *
 * Every figure the admin UI shows about money comes from the database
 * functions in the `financial_engine_*` migrations. The browser never
 * re-derives revenue, profit or cost — it only renders what the engine
 * returns, together with the engine's own `definitions` block and its
 * `data_gaps` list, so an operator can always see where a number came from
 * and what is still missing.
 */

import { getSupabaseClient } from "../lib/supabaseClient";
import { toNumber, type FinancialDataGap, type FinancialSummary } from "./financialEngineMapping";

// ─── Shapes (mirroring the engine's jsonb contract) ──────────────────────────

export type {
  DataGapSeverity,
  FinancialBalanceBlock,
  FinancialDataGap,
  FinancialOrderBlock,
  FinancialProfitBlock,
  FinancialRevenueBlock,
  FinancialSeriesPoint,
  FinancialStatusRow,
  FinancialSummary,
  SalesMixProduct,
  SalesMixReport,
} from "./financialEngineMapping";
import {
  buildFinancialReportCsv,
  mapFinancialSummary,
  mapSalesMix,
  type SalesMixReport,
} from "./financialEngineMapping";
export { buildFinancialReportCsv };

export interface CashShiftEntry {
  id: string;
  kind: string;
  amount: number;
  method: string;
  order_id: string | null;
  reference: string | null;
  note: string | null;
  created_at: string;
}

export interface CashShiftReport {
  shift: {
    id: string;
    branch_id: string | null;
    opened_by: string | null;
    closed_by: string | null;
    opened_at: string;
    closed_at: string | null;
    opening_cash: number;
    counted_cash: number | null;
    expected_cash: number | null;
    variance: number | null;
    status: string;
    note: string | null;
  } | null;
  entries: CashShiftEntry[];
}

export interface CashShiftReconciliation {
  shift_id: string;
  status: string;
  opening_cash: number;
  cash_sales: number;
  cash_refunds: number;
  cash_in: number;
  cash_out: number;
  cash_payouts: number;
  expected_cash: number;
  counted_cash: number;
  variance: number;
  system_cod_total_in_window: number;
  reconciled: boolean;
  definitions: Record<string, string>;
}

export interface CostRecord {
  id: string;
  product_id: string;
  unit_cost: number;
  effective_from: string;
  effective_to: string | null;
  source: string;
  created_at: string;
}

export interface ExpenseRecord {
  id: string;
  category: string;
  amount: number;
  incurred_on: string;
  branch_id: string | null;
  vendor: string | null;
  reference: string | null;
  note: string | null;
  created_at: string;
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function getFinancialSummary(params?: {
  from?: string;
  to?: string;
  branch?: string | null;
}): Promise<FinancialSummary> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_financial_summary", {
    p_from: params?.from ?? null,
    p_to: params?.to ?? null,
    p_branch: params?.branch ?? null,
  });
  if (error) throw new Error(error.message);
  return mapFinancialSummary(data);
}

export async function getSalesMix(params?: {
  from?: string;
  to?: string;
  branch?: string | null;
  limit?: number;
}): Promise<SalesMixReport> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_sales_mix", {
    p_from: params?.from ?? null,
    p_to: params?.to ?? null,
    p_branch: params?.branch ?? null,
    p_limit: params?.limit ?? 15,
  });
  if (error) throw new Error(error.message);
  return mapSalesMix(data);
}

export async function getFinancialDataGaps(params?: {
  from?: string;
  to?: string;
  branch?: string | null;
}): Promise<FinancialDataGap[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_financial_data_gaps", {
    p_from: params?.from ?? null,
    p_to: params?.to ?? null,
    p_branch: params?.branch ?? null,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as FinancialDataGap[];
}

export async function listCostRecords(): Promise<CostRecord[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("product_costs")
    .select("id, product_id, unit_cost, effective_from, effective_to, source, created_at")
    .order("effective_from", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    product_id: row.product_id,
    unit_cost: toNumber(row.unit_cost),
    effective_from: row.effective_from,
    effective_to: row.effective_to ?? null,
    source: row.source,
    created_at: row.created_at,
  }));
}

export async function listExpenses(limit = 100): Promise<ExpenseRecord[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("expenses")
    .select("id, category, amount, incurred_on, branch_id, vendor, reference, note, created_at")
    .order("incurred_on", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    category: row.category,
    amount: toNumber(row.amount),
    incurred_on: row.incurred_on,
    branch_id: row.branch_id ?? null,
    vendor: row.vendor ?? null,
    reference: row.reference ?? null,
    note: row.note ?? null,
    created_at: row.created_at,
  }));
}

// ─── Writes (all audited server-side) ────────────────────────────────────────

export async function setProductCost(input: {
  productId: string;
  unitCost: number;
  effectiveFrom?: string;
  note?: string;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("set_product_cost", {
    p_product_id: input.productId,
    p_unit_cost: input.unitCost,
    p_effective_from: input.effectiveFrom ?? isoDay(new Date()),
    p_source: "admin",
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function recordExpense(input: {
  category: string;
  amount: number;
  incurredOn?: string;
  branchId?: string | null;
  vendor?: string | null;
  reference?: string | null;
  note?: string | null;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("record_expense", {
    p_category: input.category,
    p_amount: input.amount,
    p_incurred_on: input.incurredOn ?? isoDay(new Date()),
    p_branch_id: input.branchId ?? null,
    p_vendor: input.vendor ?? null,
    p_reference: input.reference ?? null,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function openCashShift(input: {
  branchId?: string | null;
  openingCash?: number;
  note?: string | null;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("open_cash_shift", {
    p_branch_id: input.branchId ?? null,
    p_opening_cash: input.openingCash ?? 0,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function postCashEntry(input: {
  shiftId: string;
  kind: "sale" | "refund" | "payout" | "in" | "out" | "adjustment";
  amount: number;
  method?: string;
  orderId?: string | null;
  reference?: string | null;
  note?: string | null;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("post_cash_entry", {
    p_shift_id: input.shiftId,
    p_kind: input.kind,
    p_amount: input.amount,
    p_method: input.method ?? "cash",
    p_order_id: input.orderId ?? null,
    p_reference: input.reference ?? null,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function closeCashShift(input: {
  shiftId: string;
  countedCash: number;
  note?: string | null;
}): Promise<CashShiftReconciliation> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("close_cash_shift", {
    p_shift_id: input.shiftId,
    p_counted_cash: input.countedCash,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return data as CashShiftReconciliation;
}

export async function getCashShiftReport(shiftId: string): Promise<CashShiftReport> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_cash_shift_report", {
    p_shift_id: shiftId,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, any>;
  return {
    shift: raw.shift ?? null,
    entries: (raw.entries ?? []).map((e: any) => ({
      id: e.id,
      kind: e.kind,
      amount: toNumber(e.amount),
      method: e.method,
      order_id: e.order_id ?? null,
      reference: e.reference ?? null,
      note: e.note ?? null,
      created_at: e.created_at,
    })),
  };
}

/** Open shifts for a branch (staff-wide; the DB policy scopes it). */
export async function listOpenCashShifts(branchId?: string | null): Promise<
  Array<{ id: string; branch_id: string | null; opened_at: string; opening_cash: number; status: string }>
> {
  const supabase = getSupabaseClient();
  let query = supabase
    .from("cash_shifts")
    .select("id, branch_id, opened_at, opening_cash, status")
    .eq("status", "open")
    .order("opened_at", { ascending: false })
    .limit(20);
  if (branchId) query = query.eq("branch_id", branchId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: any) => ({
    id: row.id,
    branch_id: row.branch_id ?? null,
    opened_at: row.opened_at,
    opening_cash: toNumber(row.opening_cash),
    status: row.status,
  }));
}
