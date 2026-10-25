/**
 * Tests for the financial engine client mapping.
 *
 *   npm run test:shopper-web
 *
 * The engine's contract is the important part: a figure the database could
 * NOT compute must arrive as `null` (rendered as "not available"), never as a
 * misleading 0. These tests pin that behaviour.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildFinancialReportCsv,
  mapFinancialSummary,
  mapSalesMix,
} from "../src/services/financialEngineMapping.ts";

const enginePayload = {
  window: { from: "2026-01-01", to: "2026-12-31", branch: null },
  generated_at: "2026-10-21T10:00:00Z",
  orders: {
    placed: 22,
    delivered: 4,
    cancelled: 8,
    in_pipeline: 18,
    without_branch: 2,
    average_order_value: 116.5,
  },
  revenue: {
    realized_revenue: "466.00",
    net_revenue: "466.00",
    product_revenue: "391.00",
    shipping_collected: "75.00",
    tax_collected: "0.00",
    discounts_granted: "0.00",
    refunds_settled: "0.00",
    refunds_pending: "293.00",
    booked_order_value: "2918.91",
    pipeline_value: "2452.91",
    cancelled_value: "1366.50",
  },
  profit: {
    cogs: null,
    cogs_available: false,
    cogs_lines_costed: 0,
    cogs_lines_uncosted: 4,
    gross_profit: null,
    gross_margin_pct: null,
    operating_expenses: null,
    expenses_recorded: false,
    contribution_after_expenses: null,
  },
  balance_sheet: {
    inventory_valuation: null,
    supplier_payables_outstanding: "0.00",
    insurance_receivables_outstanding: "0.00",
    cash_net: null,
  },
  orders_by_status: [{ status: "delivered", orders: 4, value: "466.00" }],
  series: [
    {
      day: "2026-10-01",
      orders: 3,
      delivered_orders: 1,
      cancelled_orders: 0,
      realized_revenue: "140.00",
      booked_value: "626.00",
      pipeline_value: "486.00",
    },
  ],
  data_gaps: [
    {
      code: "no_product_costs",
      severity: "high",
      message: "No unit cost has ever been recorded.",
      affected_records: 0,
      remedy: "Record cost prices for the sold products.",
    },
  ],
  definitions: { realized_revenue: "SUM(orders.total) for delivered orders" },
};

test("engine strings map to numbers", () => {
  const s = mapFinancialSummary(enginePayload);
  assert.equal(s.revenue.realized_revenue, 466);
  assert.equal(s.revenue.booked_order_value, 2918.91);
  assert.equal(s.revenue.cancelled_value, 1366.5);
  assert.equal(s.orders.delivered, 4);
  assert.equal(s.orders.average_order_value, 116.5);
  assert.equal(s.series[0].realized_revenue, 140);
  assert.equal(s.orders_by_status[0].value, 466);
});

test("figures the engine could not compute stay null — never 0", () => {
  const s = mapFinancialSummary(enginePayload);
  assert.equal(s.profit.cogs, null);
  assert.equal(s.profit.gross_profit, null);
  assert.equal(s.profit.gross_margin_pct, null);
  assert.equal(s.profit.operating_expenses, null);
  assert.equal(s.profit.contribution_after_expenses, null);
  assert.equal(s.balance_sheet.inventory_valuation, null);
  assert.equal(s.balance_sheet.cash_net, null);
  assert.equal(s.profit.cogs_available, false);
  assert.equal(s.profit.expenses_recorded, false);
});

test("the engine's own data gaps travel with the payload", () => {
  const s = mapFinancialSummary(enginePayload);
  assert.equal(s.data_gaps.length, 1);
  assert.equal(s.data_gaps[0].code, "no_product_costs");
  assert.equal(s.data_gaps[0].severity, "high");
  assert.equal(s.data_gaps[0].affected_records, 0);
  assert.ok(s.definitions.realized_revenue.includes("delivered"));
});

test("a zero the engine really produced is preserved as 0", () => {
  const payload = {
    ...enginePayload,
    profit: {
      ...enginePayload.profit,
      cogs: 0,
      cogs_available: true,
      gross_profit: 0,
      operating_expenses: 0,
      expenses_recorded: true,
    },
  };
  const s = mapFinancialSummary(payload);
  assert.equal(s.profit.cogs, 0);
  assert.equal(s.profit.gross_profit, 0);
  assert.equal(s.profit.operating_expenses, 0);
  assert.equal(s.profit.cogs_available, true);
  assert.equal(s.profit.expenses_recorded, true);
});

test("an empty or malformed payload degrades safely", () => {
  const s = mapFinancialSummary({});
  assert.equal(s.revenue.realized_revenue, 0);
  assert.equal(s.profit.cogs, null);
  assert.deepEqual(s.data_gaps, []);
  assert.deepEqual(s.series, []);
  assert.deepEqual(s.orders_by_status, []);
});

test("mapSalesMix preserves null unitCost and grossProfit when uncosted, and buildFinancialReportCsv exports NOT_AVAILABLE", () => {
  const mix = mapSalesMix({
    window: { from: "2026-10-01", to: "2026-10-25", branch: null },
    products: [
      {
        productId: "prod-1",
        name: "Panadol Extra",
        nameAr: "بنادول إكسترا",
        quantity: 3,
        billedRevenue: 180,
        listPrice: 60,
        unitCost: null,
        grossProfit: null,
      },
      {
        productId: "prod-2",
        name: "Cataflam 50mg",
        nameAr: "كتافلام 50 مجم",
        quantity: 2,
        billedRevenue: 100,
        listPrice: 50,
        unitCost: 35,
        grossProfit: 30,
      },
    ],
    definitions: { grossProfit: "billedRevenue - quantity * unit_cost" },
  });

  assert.equal(mix.products.length, 2);
  assert.equal(mix.products[0].unitCost, null);
  assert.equal(mix.products[0].grossProfit, null);
  assert.equal(mix.products[1].unitCost, 35);
  assert.equal(mix.products[1].grossProfit, 30);

  const summary = mapFinancialSummary(enginePayload);
  const csv = buildFinancialReportCsv(summary, mix);
  assert.ok(csv.includes("profit,cogs,NOT_AVAILABLE"));
  assert.ok(csv.includes("data_gap,no_product_costs,high"));
  assert.ok(csv.includes("prod-1,بنادول إكسترا,3,180,NOT_AVAILABLE,NOT_AVAILABLE"));
  assert.ok(csv.includes("prod-2,كتافلام 50 مجم,2,100,35,30"));
});
