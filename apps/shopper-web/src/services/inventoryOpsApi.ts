/**
 * inventoryOpsApi.ts — client for stock adjustments and the FEFO pick surfaces.
 *
 * Every write goes through an audited database function (adjust_inventory);
 * the browser never writes stock tables directly. Reads use the audited
 * staff RPCs / RLS-guarded tables added in migration 20261023120000:
 *
 *   adjust_inventory(text,integer,text,text)   → audited delta write
 *   get_stock_movement_feed(text,integer)      → staff-only movement ledger
 *   get_order_pick_list(uuid)                  → staff-only order pick list
 *   order_batch_allocations (staff read RLS)   → recent FEFO claims
 *
 * Pure mappers are exported separately so the calling contract is testable
 * without a Supabase connection.
 */

import { getSupabaseClient } from "../lib/supabaseClient";
import {
  buildStocktakeAdjustments,
  buildStocktakeCsv,
  computeStocktakeVariance,
  mapMovementFeed,
  mapPickList,
  mapRecentClaims,
  optionalNum,
  type AdjustStockResult,
  type MovementFeed,
  type PickList,
  type RecentBatchClaim,
} from "./inventoryOpsMapping";

export {
  buildStocktakeAdjustments,
  buildStocktakeCsv,
  computeStocktakeVariance,
};

export type {
  StockMovement,
  MovementFeed,
  RecentBatchClaim,
  PickClaim,
  PickList,
  AdjustStockResult,
  StocktakeWorksheetRow,
  StocktakeVarianceSummary,
  StocktakeAdjustmentPlanItem,
} from "./inventoryOpsMapping";

// ─── Reads ────────────────────────────────────────────────────────────────

export async function getStockMovementFeed(input: {
  productId?: string | null;
  limit?: number;
}): Promise<MovementFeed> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_stock_movement_feed", {
    p_product_id: input.productId ?? null,
    p_limit: input.limit ?? 50,
  });
  if (error) throw new Error(error.message);
  return mapMovementFeed(data);
}

export async function getOrderPickList(orderId: string): Promise<PickList> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_order_pick_list", { p_order_id: orderId });
  if (error) throw new Error(error.message);
  return mapPickList(data);
}

/** Recent FEFO claims (staff RLS read). Product names are joined client-side
 *  because order_batch_allocations.product_id is a plain text column. */
export async function listRecentBatchClaims(limit = 12): Promise<RecentBatchClaim[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("order_batch_allocations")
    .select("id,order_id,product_id,quantity,state,created_at,batch:inventory_batches(lot_code,expiry_date,quantity)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  const productIds = [...new Set((data ?? []).map((row: any) => String(row.product_id)).filter(Boolean))];
  const names: Record<string, { name_ar: string | null; name_en: string | null }> = {};
  if (productIds.length > 0) {
    // products stores names in quoted camelCase columns (Name_Ar / Name_En).
    const { data: products, error: productsError } = await supabase
      .from("products")
      .select("id,Name_Ar,Name_En")
      .in("id", productIds);
    if (productsError) throw new Error(productsError.message);
    for (const p of products ?? []) {
      names[String((p as any).id)] = { name_ar: (p as any).Name_Ar ?? null, name_en: (p as any).Name_En ?? null };
    }
  }
  return mapRecentClaims(
    (data ?? []).map((row: any) => ({
      id: row.id,
      order_id: row.order_id,
      product_id: row.product_id,
      quantity: row.quantity,
      state: row.state,
      claimed_at: row.created_at,
      lot_code: row.batch?.lot_code ?? null,
      expiry_date: row.batch?.expiry_date ?? null,
      lot_quantity: row.batch?.quantity ?? null,
    })),
    names,
  );
}

// ─── Writes (audited server-side) ─────────────────────────────────────────

export async function adjustStock(input: {
  productId: string;
  /** Signed delta: negative for physical write-offs, positive for corrections. */
  delta: number;
  reason: string;
  idempotencyKey: string;
}): Promise<AdjustStockResult> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("adjust_inventory", {
    p_product_id: input.productId,
    p_delta: Math.trunc(input.delta),
    p_reason: input.reason,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, unknown>;
  return {
    product_id: raw.product_id === null || raw.product_id === undefined ? null : String(raw.product_id),
    delta: optionalNum(raw.delta ?? raw.delta_total),
    total: optionalNum(raw.total),
    reserved: optionalNum(raw.reserved),
    committed: optionalNum(raw.committed),
    available: optionalNum(raw.available),
    replay: Boolean(raw.replay),
  };
}
