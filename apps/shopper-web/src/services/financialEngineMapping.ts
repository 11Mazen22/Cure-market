/**
 * financialEngineMapping.ts — the PURE mapping between the database
 * financial engine and the admin UI.
 *
 * Kept free of runtime imports on purpose: the mapping is the contract that
 * decides whether an operator sees "466 EGP realized" or a misleading zero,
 * so it is unit-tested directly (apps/shopper-web/tests/financialApi.test.ts).
 *
 * The rule this module enforces: a figure the engine could not compute
 * arrives as `null` and stays `null`. "Not recorded" and "zero" are different
 * facts and must never be collapsed into one.
 */

export type DataGapSeverity = "high" | "medium" | "low" | "info";

export interface FinancialDataGap {
  code: string;
  severity: DataGapSeverity;
  message: string;
  affected_records: number;
  remedy: string;
}

export interface FinancialOrderBlock {
  placed: number;
  delivered: number;
  cancelled: number;
  in_pipeline: number;
  without_branch: number;
  average_order_value: number | null;
}

export interface FinancialRevenueBlock {
  realized_revenue: number;
  net_revenue: number;
  product_revenue: number;
  shipping_collected: number;
  tax_collected: number;
  discounts_granted: number;
  refunds_settled: number;
  refunds_pending: number;
  booked_order_value: number;
  pipeline_value: number;
  cancelled_value: number;
}

export interface FinancialProfitBlock {
  cogs: number | null;
  cogs_available: boolean;
  cogs_lines_costed: number;
  cogs_lines_uncosted: number;
  gross_profit: number | null;
  gross_margin_pct: number | null;
  operating_expenses: number | null;
  expenses_recorded: boolean;
  contribution_after_expenses: number | null;
}

export interface FinancialBalanceBlock {
  inventory_valuation: number | null;
  supplier_payables_outstanding: number;
  insurance_receivables_outstanding: number;
  cash_net: number | null;
}

export interface FinancialSeriesPoint {
  day: string;
  orders: number;
  delivered_orders: number;
  cancelled_orders: number;
  realized_revenue: number;
  booked_value: number;
  pipeline_value: number;
}

export interface FinancialStatusRow {
  status: string;
  orders: number;
  value: number;
}

export interface FinancialSummary {
  window: { from: string; to: string; branch: string | null };
  generated_at: string;
  orders: FinancialOrderBlock;
  revenue: FinancialRevenueBlock;
  profit: FinancialProfitBlock;
  balance_sheet: FinancialBalanceBlock;
  orders_by_status: FinancialStatusRow[];
  series: FinancialSeriesPoint[];
  data_gaps: FinancialDataGap[];
  definitions: Record<string, string>;
}

export function toNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Maps the engine's jsonb payload onto the typed client shape. */
export function mapFinancialSummary(raw: unknown): FinancialSummary {
  const source = (raw ?? {}) as Record<string, any>;
  const revenue = (source.revenue ?? {}) as Record<string, unknown>;
  const profit = (source.profit ?? {}) as Record<string, unknown>;
  const orders = (source.orders ?? {}) as Record<string, unknown>;
  const balance = (source.balance_sheet ?? {}) as Record<string, unknown>;

  return {
    window: {
      from: source.window?.from ?? "",
      to: source.window?.to ?? "",
      branch: source.window?.branch ?? null,
    },
    generated_at: source.generated_at ?? new Date().toISOString(),
    orders: {
      placed: toNumber(orders.placed),
      delivered: toNumber(orders.delivered),
      cancelled: toNumber(orders.cancelled),
      in_pipeline: toNumber(orders.in_pipeline),
      without_branch: toNumber(orders.without_branch),
      average_order_value: toNullableNumber(orders.average_order_value),
    },
    revenue: {
      realized_revenue: toNumber(revenue.realized_revenue),
      net_revenue: toNumber(revenue.net_revenue),
      product_revenue: toNumber(revenue.product_revenue),
      shipping_collected: toNumber(revenue.shipping_collected),
      tax_collected: toNumber(revenue.tax_collected),
      discounts_granted: toNumber(revenue.discounts_granted),
      refunds_settled: toNumber(revenue.refunds_settled),
      refunds_pending: toNumber(revenue.refunds_pending),
      booked_order_value: toNumber(revenue.booked_order_value),
      pipeline_value: toNumber(revenue.pipeline_value),
      cancelled_value: toNumber(revenue.cancelled_value),
    },
    profit: {
      cogs: toNullableNumber(profit.cogs),
      cogs_available: profit.cogs_available === true,
      cogs_lines_costed: toNumber(profit.cogs_lines_costed),
      cogs_lines_uncosted: toNumber(profit.cogs_lines_uncosted),
      gross_profit: toNullableNumber(profit.gross_profit),
      gross_margin_pct: toNullableNumber(profit.gross_margin_pct),
      operating_expenses: toNullableNumber(profit.operating_expenses),
      expenses_recorded: profit.expenses_recorded === true,
      contribution_after_expenses: toNullableNumber(profit.contribution_after_expenses),
    },
    balance_sheet: {
      inventory_valuation: toNullableNumber(balance.inventory_valuation),
      supplier_payables_outstanding: toNumber(balance.supplier_payables_outstanding),
      insurance_receivables_outstanding: toNumber(balance.insurance_receivables_outstanding),
      cash_net: toNullableNumber(balance.cash_net),
    },
    orders_by_status: (source.orders_by_status ?? []).map((row: any) => ({
      status: String(row.status ?? ""),
      orders: toNumber(row.orders),
      value: toNumber(row.value),
    })),
    series: (source.series ?? []).map((p: any) => ({
      day: String(p.day ?? ""),
      orders: toNumber(p.orders),
      delivered_orders: toNumber(p.delivered_orders),
      cancelled_orders: toNumber(p.cancelled_orders),
      realized_revenue: toNumber(p.realized_revenue),
      booked_value: toNumber(p.booked_value),
      pipeline_value: toNumber(p.pipeline_value),
    })),
    data_gaps: (source.data_gaps ?? []) as FinancialDataGap[],
    definitions: (source.definitions ?? {}) as Record<string, string>,
  };
}
