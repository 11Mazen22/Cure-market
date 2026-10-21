import test from "node:test";
import assert from "node:assert/strict";
import {
  executeTool,
  handleAdminMetricsSummary,
  handleGetOrderStatus,
  handleGetPrescriptionStatus,
  handleGetProduct,
  handleListBranches,
  handleSearchCatalog,
  type SupabaseLike,
  type ToolHandlerContext,
} from "../tools-handlers.ts";
import type { CallerContext } from "../types.ts";

const anon: CallerContext = { kind: "anonymous", role: "anonymous", surface: "storefront", identityKey: "h" };
const customer: CallerContext = { kind: "user", userId: "user-1", role: "customer", surface: "storefront", identityKey: "h" };
const manager: CallerContext = { kind: "user", userId: "user-9", role: "manager", surface: "admin", identityKey: "h" };

interface RecordedCall {
  kind: "from" | "rpc";
  target: string;
  ops: unknown[][];
}
interface StubResult {
  data?: unknown;
  error?: { message?: string } | null;
  count?: number | null;
}

function makeStubClient(
  resolver: (call: RecordedCall) => StubResult,
  calls: RecordedCall[] = [],
): SupabaseLike {
  const builder = (kind: "from" | "rpc", target: string, seedOps: unknown[][] = []) => {
    const ops: unknown[][] = [...seedOps];
    const api: Record<string, unknown> = {};
    for (const method of ["select", "insert", "update", "delete", "eq", "gte", "lte", "order", "limit", "range", "in", "is", "single", "maybeSingle"]) {
      api[method] = (...args: unknown[]) => {
        ops.push([method, ...args]);
        return api;
      };
    }
    api.then = (onFulfilled: (value: StubResult) => unknown, onRejected?: (reason: unknown) => unknown) => {
      const call: RecordedCall = { kind, target, ops };
      calls.push(call);
      return Promise.resolve(resolver(call)).then(onFulfilled, onRejected);
    };
    return api;
  };
  return {
    rpc: (fn: string, args?: Record<string, unknown>) => builder("rpc", fn, [["args", args ?? {}]]),
    from: (table: string) => builder("from", table),
  } as unknown as SupabaseLike;
}

function ctxWith(resolver: (call: RecordedCall) => StubResult, caller: CallerContext = customer, admin: SupabaseLike | null = null) {
  const calls: RecordedCall[] = [];
  return { ctx: { client: makeStubClient(resolver, calls), admin, caller } as ToolHandlerContext, calls };
}

test("executeTool refuses unknown tools and forbidden callers", async () => {
  const unknown = await executeTool("not_a_tool", {}, { client: makeStubClient(() => ({ data: [] })), admin: null, caller: customer });
  assert.equal(unknown.ok, false);
  assert.match(unknown.error ?? "", /unknown tool/);

  const forbidden = await executeTool(
    "admin_metrics_summary",
    { periodDays: 7 },
    { client: makeStubClient(() => ({ data: [] })), admin: makeStubClient(() => ({ data: [] })), caller: customer },
  );
  assert.equal(forbidden.ok, false);
  assert.match(forbidden.error ?? "", /forbidden/);
});

test("executeTool validates arguments before dispatch", async () => {
  const result = await executeTool("search_catalog", { query: "x" }, { client: makeStubClient(() => ({ data: [] })), admin: null, caller: anon });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /too short/);
});

test("search_catalog maps the effective-products RPC into a narrow payload", async () => {
  const { ctx, calls } = ctxWith(({ kind, target }) => {
    assert.equal(kind, "rpc");
    assert.equal(target, "search_effective_products");
    return {
      data: [
        { id: "p1", name_ar: "فيتامين سي", name_en: "Vitamin C", effective_price: "25.50", stock: 4, category_name: "فيتامينات", category_name_en: "Vitamins" },
        { id: "p2", name_ar: "باراسيتامول", name_en: "Paracetamol", effective_price: null, stock: 0, category_name: null, category_name_en: null },
      ],
      error: null,
    };
  });
  const result = await executeTool("search_catalog", { query: "فيتامين", limit: 5 }, ctx);
  assert.equal(result.ok, true);
  const rows = result.data as Record<string, unknown>[];
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { id: "p1", nameAr: "فيتامين سي", nameEn: "Vitamin C", price: 25.5, inStock: true, categoryAr: "فيتامينات", categoryEn: "Vitamins" });
  assert.equal(rows[1].price, null);
  assert.equal(rows[1].inStock, false);
  assert.deepEqual(calls[0].ops.find((op) => op[0] === "args")?.[1], {
    p_query: "فيتامين",
    p_category: null,
    p_in_stock: false,
    p_min_price: null,
    p_max_price: null,
    p_is_sale: false,
    p_sort: "newest",
    p_limit: 5,
    p_offset: 0,
  });
});

test("search_catalog surfaces RPC errors without throwing", async () => {
  const { ctx } = ctxWith(() => ({ data: null, error: { message: "permission denied" } }));
  const result = await handleSearchCatalog({ query: "فيتامين" }, ctx);
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /permission denied/);
});

test("handleSearchCatalog rejects a too-short query before touching the database", async () => {
  const { ctx } = ctxWith(() => {
    throw new Error("must not be called");
  });
  const result = await handleSearchCatalog({ query: "a" }, ctx);
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /too short/);
});

test("get_product falls back to the narrow column set when the view lacks columns", async () => {
  const { ctx, calls } = ctxWith(({ ops }) => {
    const select = ops.find((op) => op[0] === "select");
    const columns = typeof select?.[1] === "string" ? (select[1] as string) : "";
    if (columns.includes("name_en")) return { data: null, error: { message: "column product_effective_prices.name_en does not exist" } };
    return { data: [{ id: "p1", name_ar: "فيتامين", effective_price: 12, stock: 1, is_active: true }], error: null };
  });
  const result = await handleGetProduct({ productId: "p1" }, ctx);
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, { id: "p1", nameAr: "فيتامين", nameEn: "", price: 12, inStock: true, isActive: true });
  assert.equal(calls.length, 2);
});

test("get_product returns null for unknown ids", async () => {
  const { ctx } = ctxWith(() => ({ data: [], error: null }));
  const result = await handleGetProduct({ productId: "missing-id" }, ctx);
  assert.equal(result.ok, true);
  assert.equal(result.data, null);
});

test("list_branches prefers the service client and maps camelCase columns", async () => {
  const clientCalls: RecordedCall[] = [];
  const adminCalls: RecordedCall[] = [];
  const client = makeStubClient(() => {
    throw new Error("caller client must not be used when an admin client exists");
  }, clientCalls);
  const admin = makeStubClient(() => ({
    data: [{ id: "b1", nameAr: "فرع المهندسين", nameEn: "Mohandessin", governorate: "الجيزة", area: "المهندسين", address: "شارع 1", phone: "19555", isActive: true }],
    error: null,
  }), adminCalls);
  const result = await handleListBranches({ client, admin, caller: anon });
  assert.equal(result.ok, true);
  const rows = result.data as Record<string, unknown>[];
  assert.equal(rows[0].nameAr, "فرع المهندسين");
  assert.equal(adminCalls.length, 1);
  assert.equal(clientCalls.length, 0);
});

test("order lookups refuse anonymous callers and scope queries to the caller", async () => {
  const anonResult = await handleGetOrderStatus({}, { client: makeStubClient(() => ({ data: [] })), admin: null, caller: anon });
  assert.equal(anonResult.ok, false);
  assert.match(anonResult.error ?? "", /authentication required/);

  const { ctx, calls } = ctxWith(() => ({
    data: [{ id: "o1", status: "out_for_delivery", payment_status: "paid", total: "99.50", created_at: "2026-10-01T00:00:00Z" }],
    error: null,
  }));
  const result = await handleGetOrderStatus({}, ctx);
  assert.equal(result.ok, true);
  const rows = result.data as Record<string, unknown>[];
  assert.equal(rows[0].status, "out_for_delivery");
  assert.equal(rows[0].total, 99.5);
  const ops = calls[0].ops;
  assert.ok(ops.some((op) => op[0] === "eq" && op[1] === "user_id" && op[2] === "user-1"));
  assert.ok(ops.some((op) => op[0] === "order" && op[1] === "created_at"));
  assert.ok(ops.some((op) => op[0] === "limit" && op[1] === 3));
});

test("order lookup by explicit id adds the id filter", async () => {
  const { ctx, calls } = ctxWith(() => ({ data: [], error: null }));
  await handleGetOrderStatus({ orderId: "order-12345678" }, ctx);
  assert.ok(calls[0].ops.some((op) => op[0] === "eq" && op[1] === "id" && op[2] === "order-12345678"));
});

test("prescription status is caller-scoped and clinical-content free", async () => {
  const { ctx, calls } = ctxWith(() => ({
    data: [{ id: "rx1", review_status: "approved", created_at: "2026-10-02T00:00:00Z" }],
    error: null,
  }));
  const result = await handleGetPrescriptionStatus(ctx);
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, [{ id: "rx1", reviewStatus: "approved", createdAt: "2026-10-02T00:00:00Z" }]);
  const ops = calls[0].ops;
  assert.ok(ops.some((op) => op[0] === "eq" && op[1] === "user_id" && op[2] === "user-1"));
  const select = ops.find((op) => op[0] === "select");
  assert.equal(select?.[1], "id,review_status,created_at");
});

test("admin metrics are engine-backed: cancelled orders never count as revenue", async () => {
  const engineSummary = {
    window: { from: "2026-10-01", to: "2026-10-21", branch: null },
    orders: { placed: 22, delivered: 4, cancelled: 8, in_pipeline: 18, without_branch: 2, average_order_value: 116.5 },
    revenue: {
      realized_revenue: 466, net_revenue: 466, product_revenue: 391, shipping_collected: 75,
      tax_collected: 0, discounts_granted: 0, refunds_settled: 0, refunds_pending: 293,
      booked_order_value: 2918.91, pipeline_value: 2452.91, cancelled_value: 1366.5,
    },
    profit: { cogs: null, cogs_available: false, gross_profit: null, operating_expenses: null, expenses_recorded: false },
    data_gaps: [{ code: "no_product_costs", severity: "high", message: "no costs", affected_records: 0, remedy: "record costs" }],
    definitions: { realized_revenue: "SUM(orders.total) for delivered orders" },
  };
  const calls: RecordedCall[] = [];
  const client = makeStubClient(() => ({ data: engineSummary, error: null }), calls);
  const result = await handleAdminMetricsSummary({ periodDays: 30 }, { client, admin: null, caller: manager });
  assert.equal(result.ok, true);
  const data = result.data as Record<string, unknown>;
  assert.equal(data.revenueDelivered, 466);
  assert.equal(data.cancelledValue, 1366.5);
  assert.equal(data.pipelineValue, 2452.91);
  assert.equal(data.bookedOrderValue, 2918.91);
  assert.equal(data.refundsPending, 293);
  assert.equal(data.delivered, 4);
  assert.equal(data.cancelled, 8);
  assert.equal(data.revenueComplete, true);
  assert.ok(Array.isArray(data.dataGaps));
  // The engine RPC is called through the CALLER's client, never a service one.
  assert.equal(calls[0].target, "get_financial_summary");
  assert.equal(calls[0].ops[0][0], "args");
});

test("admin metrics surface the engine's data gaps instead of hiding them", async () => {
  const client = makeStubClient(() => ({
    data: {
      orders: { placed: 1, delivered: 0, cancelled: 0, in_pipeline: 1 },
      revenue: { realized_revenue: 0, pipeline_value: 10, booked_order_value: 10, cancelled_value: 0, refunds_pending: 0 },
      data_gaps: [{ code: "no_expense_records", severity: "medium", message: "m", affected_records: 0, remedy: "r" }],
      definitions: {},
    },
    error: null,
  }));
  const result = await handleAdminMetricsSummary({ periodDays: 7 }, { client, admin: null, caller: manager });
  const data = result.data as Record<string, unknown>;
  assert.equal((data.dataGaps as unknown[]).length, 1);
});

test("admin metrics report the engine error instead of guessing", async () => {
  const client = makeStubClient(() => ({ data: null, error: { message: "insufficient_privilege" } }));
  const result = await handleAdminMetricsSummary({ periodDays: 7 }, { client, admin: null, caller: manager });
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /insufficient_privilege/);
});

test("financial tools are refused for non-managers and for customers", async () => {
  const customerResult = await executeTool(
    "get_financial_summary",
    {},
    { client: makeStubClient(() => ({ data: [] })), admin: null, caller: customer },
  );
  assert.equal(customerResult.ok, false);
  assert.match(customerResult.error ?? "", /forbidden/);
});

test("record_expense refuses to write without an explicit confirmation", async () => {
  const calls: RecordedCall[] = [];
  const client = makeStubClient(() => ({ data: "exp-1", error: null }), calls);
  const unconfirmed = await executeTool(
    "record_expense",
    { category: "rent", amount: 50000 },
    { client, admin: null, caller: manager },
  );
  assert.equal(unconfirmed.ok, false);
  assert.match(unconfirmed.error ?? "", /confirmation required/);
  assert.equal(calls.length, 0, "no write may reach the database without confirmation");

  const confirmed = await executeTool(
    "record_expense",
    { category: "rent", amount: 50000 },
    { client, admin: null, caller: manager, confirmed: true },
  );
  assert.equal(confirmed.ok, true);
  assert.equal(calls.length, 1);
  const args = calls[0].ops.find((op) => op[0] === "args")?.[1] as Record<string, unknown>;
  assert.equal(args.p_amount, 500, "piastres are converted to EGP");
  assert.equal(args.p_category, "rent");
});

test("set_product_cost requires confirmation and forwards the effective date", async () => {
  const calls: RecordedCall[] = [];
  const client = makeStubClient(() => ({ data: "cost-1", error: null }), calls);
  const unconfirmed = await executeTool(
    "set_product_cost",
    { productId: "11111111-2222-3333-4444-555555555555", amount: 12345 },
    { client, admin: null, caller: manager },
  );
  assert.equal(unconfirmed.ok, false);
  assert.match(unconfirmed.error ?? "", /confirmation required/);

  const confirmed = await executeTool(
    "set_product_cost",
    { productId: "11111111-2222-3333-4444-555555555555", amount: 12345, effectiveFrom: "2026-01-01" },
    { client, admin: null, caller: manager, confirmed: true },
  );
  assert.equal(confirmed.ok, true);
  const args = calls[0].ops.find((op) => op[0] === "args")?.[1] as Record<string, unknown>;
  assert.equal(args.p_unit_cost, 123.45);
  assert.equal(args.p_effective_from, "2026-01-01");
  assert.equal(args.p_source, "ai-operator");
});

test("an audited staff tool writes an audit row describing the execution", async () => {
  const clientCalls: RecordedCall[] = [];
  const adminCalls: RecordedCall[] = [];
  const client = makeStubClient(() => ({
    data: {
      orders: { placed: 1, delivered: 1, cancelled: 0, in_pipeline: 0 },
      revenue: { realized_revenue: 10, pipeline_value: 0, booked_order_value: 10, cancelled_value: 0, refunds_pending: 0 },
      data_gaps: [],
      definitions: {},
    },
    error: null,
  }), clientCalls);
  const admin = makeStubClient(() => ({ data: [{ id: "audit-1" }], error: null }), adminCalls);

  const result = await executeTool(
    "get_financial_summary",
    { from: "2026-10-01" },
    { client, admin, caller: manager },
  );
  assert.equal(result.ok, true);
  assert.equal(result.auditId, "audit-1");
  assert.equal(result.scope, "branch");
  const insert = adminCalls.find((c) => c.kind === "from" && c.target === "ai_tool_audit");
  assert.ok(insert, "an audit row must be written");
  const payload = insert.ops.find((op) => op[0] === "insert")?.[1] as Record<string, unknown>;
  assert.equal(payload.tool, "get_financial_summary");
  assert.equal(payload.action, "read");
  assert.equal(payload.outcome, "ok");
  assert.equal(payload.actor_id, "user-9");
});
