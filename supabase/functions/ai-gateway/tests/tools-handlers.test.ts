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

test("admin metrics aggregate counts and flag an incomplete revenue figure at the row cap", async () => {
  const statusCounts: Record<string, number> = {
    pending: 1,
    pending_payment: 2,
    payment_pending: 3,
    verification: 4,
    payment_approved: 5,
    confirmed: 6,
    delivered: 7,
    cancelled: 8,
  };
  const admin = makeStubClient(({ ops }) => {
    const select = ops.find((op) => op[0] === "select");
    const status = (ops.find((op) => op[0] === "eq" && op[1] === "status") ?? [])[2] as string | undefined;
    const head = (select?.[2] as { head?: boolean } | undefined)?.head === true;
    if (head) return { data: null, count: statusCounts[status ?? ""] ?? 0, error: null };
    return { data: Array.from({ length: 500 }, () => ({ total: 10 })), error: null };
  });
  const result = await handleAdminMetricsSummary({ periodDays: 7 }, { client: admin, admin, caller: manager });
  assert.equal(result.ok, true);
  const data = result.data as Record<string, unknown>;
  assert.equal(data.openOrders, 1 + 2 + 3 + 4 + 5);
  assert.equal(data.inProgress, 6);
  assert.equal(data.delivered, 7);
  assert.equal(data.cancelled, 8);
  assert.equal(data.revenueDelivered, 5000);
  assert.equal(data.revenueComplete, false);
  assert.ok(String((data.definitions as Record<string, unknown>).revenueDelivered).includes("floor"));
});

test("admin metrics report an exact revenue figure below the cap", async () => {
  const admin = makeStubClient(({ ops }) => {
    const select = ops.find((op) => op[0] === "select");
    const head = (select?.[2] as { head?: boolean } | undefined)?.head === true;
    if (head) return { data: null, count: 2, error: null };
    return { data: [{ total: "10.25" }, { total: 15.5 }], error: null };
  });
  const result = await handleAdminMetricsSummary({ periodDays: 1 }, { client: admin, admin, caller: manager });
  const data = result.data as Record<string, unknown>;
  assert.equal(data.revenueDelivered, 25.75);
  assert.equal(data.revenueComplete, true);
});

test("admin metrics require the service client and survive revenue errors", async () => {
  const missing = await handleAdminMetricsSummary({}, { client: makeStubClient(() => ({ data: [] })), admin: null, caller: manager });
  assert.equal(missing.ok, false);

  const admin = makeStubClient(({ ops }) => {
    const select = ops.find((op) => op[0] === "select");
    const head = (select?.[2] as { head?: boolean } | undefined)?.head === true;
    if (head) return { data: null, count: 0, error: null };
    return { data: null, error: { message: "boom" } };
  });
  const result = await handleAdminMetricsSummary({ periodDays: 999 }, { client: admin, admin, caller: manager });
  assert.equal(result.ok, true);
  const data = result.data as Record<string, unknown>;
  assert.equal(data.periodDays, 90); // clamped
  assert.equal(data.revenueComplete, false);
  assert.equal(data.revenueDelivered, 0);
});
