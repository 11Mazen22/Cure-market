/**
 * inventoryOpsMapping.ts — pure mappers for the stock-operations client
 * (inventoryOpsApi.ts). Kept free of any Supabase import so the calling
 * contract is testable without a connection and without side effects.
 */

export interface StockMovement {
  id: string;
  product_id: string;
  name_ar: string | null;
  name_en: string | null;
  kind: string;
  delta_total: number | null;
  delta_reserved: number | null;
  delta_committed: number | null;
  total_after: number | null;
  reserved_after: number | null;
  committed_after: number | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  actor_name: string | null;
}

export interface MovementFeed {
  movements: StockMovement[];
  definitions: Record<string, string>;
}

export interface RecentBatchClaim {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string | null;
  lot_code: string | null;
  expiry_date: string | null;
  lot_quantity: number | null;
  quantity: number;
  state: "active" | "released" | string;
  claimed_at: string;
}

export interface PickClaim {
  id: string;
  product_id: string;
  quantity: number;
  state: string;
  claimed_at: string;
  lot_code: string | null;
  expiry_date: string | null;
  unit_cost: number | null;
  received_on: string | null;
  name_ar: string | null;
  name_en: string | null;
  remainder_after_pick: number;
}

export interface PickList {
  order_id: string;
  claims: PickClaim[];
  definitions: Record<string, string>;
}

export interface AdjustStockResult {
  product_id: string | null;
  delta: number | null;
  total: number | null;
  reserved: number | null;
  committed: number | null;
  available: number | null;
  replay: boolean;
}

export function num(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Numeric field may be missing entirely from a raw row — null means the DB
 *  did not provide the figure and the UI must render "—", never a 0 guessing. */
export function optionalNum(value: unknown): number | null {
  return value === null || value === undefined ? null : num(value);
}

export function mapStockMovement(raw: any): StockMovement {
  return {
    id: String(raw?.id ?? ""),
    product_id: String(raw?.product_id ?? ""),
    name_ar: raw?.name_ar ?? null,
    name_en: raw?.name_en ?? null,
    kind: String(raw?.kind ?? ""),
    delta_total: optionalNum(raw?.delta_total),
    delta_reserved: optionalNum(raw?.delta_reserved),
    delta_committed: optionalNum(raw?.delta_committed),
    total_after: optionalNum(raw?.total_after),
    reserved_after: optionalNum(raw?.reserved_after),
    committed_after: optionalNum(raw?.committed_after),
    metadata: raw?.metadata ?? null,
    created_at: String(raw?.created_at ?? ""),
    actor_name: raw?.actor_name ?? null,
  };
}

export function mapMovementFeed(raw: any): MovementFeed {
  return {
    // Rows that are not objects (bad batches, partial drops) are skipped —
    // never rendered as empty/id-shaped rows.
    movements: Array.isArray(raw?.movements)
      ? raw.movements.filter((m: unknown) => m !== null && typeof m === "object").map(mapStockMovement)
      : [],
    definitions: raw?.definitions && typeof raw.definitions === "object" ? raw.definitions : {},
  };
}

export function mapPickList(raw: any): PickList {
  const claims = Array.isArray(raw?.claims) ? raw.claims : [];
  return {
    order_id: String(raw?.order_id ?? ""),
    claims: claims.map((c: any) => ({
      id: String(c?.id ?? ""),
      product_id: String(c?.product_id ?? ""),
      quantity: num(c?.quantity) ?? 0,
      state: String(c?.state ?? ""),
      claimed_at: String(c?.claimed_at ?? ""),
      lot_code: c?.lot_code ?? null,
      expiry_date: c?.expiry_date ?? null,
      unit_cost: c?.unit_cost === null || c?.unit_cost === undefined ? null : num(c?.unit_cost),
      received_on: c?.received_on ?? null,
      name_ar: c?.name_ar ?? null,
      name_en: c?.name_en ?? null,
      // `take` semantics: a fully written-off lot leaves 0 to pick; the DB
      // already clamps at 0 — keep unknown as null so the UI shows "—".
      remainder_after_pick: optionalNum(c?.remainder_after_pick) ?? 0,
    })),
    definitions: raw?.definitions && typeof raw.definitions === "object" ? raw.definitions : {},
  };
}

export function mapRecentClaims(
  rows: any[],
  productNames: Record<string, { name_ar: string | null; name_en: string | null }>,
): RecentBatchClaim[] {
  return (rows ?? []).map((row) => {
    const names = productNames[String(row?.product_id)] ?? { name_ar: null, name_en: null };
    return {
      id: String(row?.id ?? ""),
      order_id: String(row?.order_id ?? ""),
      product_id: String(row?.product_id ?? ""),
      product_name: names.name_ar ?? names.name_en,
      lot_code: row?.lot_code ?? null,
      expiry_date: row?.expiry_date ?? null,
      lot_quantity: optionalNum(row?.lot_quantity),
      quantity: num(row?.quantity) ?? 0,
      state: String(row?.state ?? ""),
      claimed_at: String(row?.claimed_at ?? ""),
    };
  });
}

// ─── Stocktake Worksheet (الجرد المخزني الفعلي) ───────────────────────────

export interface StocktakeWorksheetRow {
  productId: string;
  nameAr: string;
  nameEn: string | null;
  barcode: string | null;
  systemStock: number;
  physicalCount: number | null;
  unitPrice: number;
}

export interface StocktakeVarianceSummary {
  delta: number | null;
  status: "uncounted" | "matched" | "surplus" | "shortage";
  valueImpactEgp: number | null;
}

export function computeStocktakeVariance(
  systemStock: number,
  physicalCount: number | null,
  unitPrice = 0,
): StocktakeVarianceSummary {
  const sys = Number.isFinite(systemStock) ? Math.max(0, Math.trunc(systemStock)) : 0;
  if (physicalCount === null || physicalCount === undefined || !Number.isFinite(physicalCount) || physicalCount < 0) {
    return { delta: null, status: "uncounted", valueImpactEgp: null };
  }
  const counted = Math.trunc(physicalCount);
  const delta = counted - sys;
  const price = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  const valueImpactEgp = Math.round(delta * price * 100) / 100;
  if (delta === 0) {
    return { delta: 0, status: "matched", valueImpactEgp: 0 };
  }
  return {
    delta,
    status: delta > 0 ? "surplus" : "shortage",
    valueImpactEgp,
  };
}

export interface StocktakeAdjustmentPlanItem {
  productId: string;
  nameAr: string;
  delta: number;
  reason: string;
  idempotencyKey: string;
}

export function buildStocktakeAdjustments(
  sessionId: string,
  rows: StocktakeWorksheetRow[],
): StocktakeAdjustmentPlanItem[] {
  const cleanSession = sessionId.trim() || "stocktake";
  const out: StocktakeAdjustmentPlanItem[] = [];
  for (const row of rows) {
    const v = computeStocktakeVariance(row.systemStock, row.physicalCount, row.unitPrice);
    if (v.delta !== null && v.delta !== 0) {
      out.push({
        productId: row.productId,
        nameAr: row.nameAr,
        delta: v.delta,
        reason: "cycle_count_correction",
        idempotencyKey: `stocktake-${cleanSession}-${row.productId}`,
      });
    }
  }
  return out;
}

export function buildStocktakeCsv(rows: StocktakeWorksheetRow[]): string {
  const escapeCsv = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return "";
    const s = String(val);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    ["product_id", "barcode", "name_ar", "name_en", "system_stock", "physical_count", "variance_delta", "status", "retail_value_impact_egp"].join(","),
  ];
  for (const r of rows) {
    const v = computeStocktakeVariance(r.systemStock, r.physicalCount, r.unitPrice);
    lines.push(
      [
        escapeCsv(r.productId),
        escapeCsv(r.barcode ?? ""),
        escapeCsv(r.nameAr),
        escapeCsv(r.nameEn ?? ""),
        escapeCsv(r.systemStock),
        escapeCsv(r.physicalCount === null ? "NOT_COUNTED" : Math.trunc(r.physicalCount)),
        escapeCsv(v.delta === null ? "NOT_COUNTED" : v.delta),
        escapeCsv(v.status),
        escapeCsv(v.valueImpactEgp === null ? "NOT_COUNTED" : v.valueImpactEgp.toFixed(2)),
      ].join(","),
    );
  }
  return lines.join("\n");
}
