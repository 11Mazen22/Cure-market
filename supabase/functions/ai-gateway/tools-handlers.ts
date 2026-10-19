/**
 * ai-gateway — tool handlers.
 *
 * Executes the fixed tool registry against Supabase using the CALLER-scoped
 * client wherever the data is caller-owned (orders, prescriptions — RLS does
 * the real enforcement; the explicit user_id filter is defence in depth), and
 * the service client only for reads that are public by design (branch listing)
 * or staff-gated (aggregated metrics — authorization is re-checked in
 * tools.ts / index.ts before this module is reached).
 *
 * Payload shaping is deliberately narrow: the model gets the few fields a
 * customer-support answer needs, never addresses, phone numbers, file URLs or
 * clinical content.
 *
 * The Supabase client is structurally typed (Builder) so this module has no
 * runtime imports and stays unit-testable with a mock client.
 */

import type { CallerContext } from "./types.ts";
import { findTool, validateToolArgs, canCallTool, type ToolDefinition } from "./tools.ts";

/* Structural shape of the supabase-js query builder subset this module uses. */
type QueryResult = {
  data?: unknown;
  error?: { message?: string; code?: string } | null;
  count?: number | null;
};
type Builder = PromiseLike<QueryResult> & {
  [method: string]: (...args: unknown[]) => Builder;
};
export interface SupabaseLike {
  rpc: (fn: string, args?: Record<string, unknown>) => Builder;
  from: (table: string) => Builder;
}

export interface ToolHandlerContext {
  client: SupabaseLike;
  admin: SupabaseLike | null;
  caller: CallerContext;
  now?: () => number;
}

export interface ToolResult {
  tool: string;
  ok: boolean;
  data?: unknown;
  error?: string;
  ms: number;
}

const DEFAULT_LIMIT = 5;
const MAX_ROWS = 8;

function ok(tool: string, data: unknown, ms: number): ToolResult {
  return { tool, ok: true, data, ms };
}
function fail(tool: string, error: string, ms: number): ToolResult {
  return { tool, ok: false, error, ms };
}

function num(value: unknown): number | null {
  // null / undefined / "" mean "no value" — Number() would coerce them to 0
  // and make a priceless row look free.
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function awaitResult(builder: Builder): Promise<QueryResult> {
  return await builder;
}

// ─── Handlers ────────────────────────────────────────────────────────────────

export async function handleSearchCatalog(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  const query = str(args.query).trim();
  if (query.length < 2) return fail("search_catalog", "query too short", 0);
  const limit = Math.min(MAX_ROWS, Math.max(1, num(args.limit) ?? DEFAULT_LIMIT));
  const res = await awaitResult(
    ctx.client.rpc("search_effective_products", {
      p_query: query,
      p_category: null,
      p_in_stock: false,
      p_min_price: null,
      p_max_price: null,
      p_is_sale: false,
      p_sort: "newest",
      p_limit: limit,
      p_offset: 0,
    }),
  );
  if (res.error) return fail("search_catalog", res.error.message ?? "search failed", 0);
  const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
  return ok(
    "search_catalog",
    rows.slice(0, MAX_ROWS).map((row) => ({
      id: str(row.id),
      nameAr: str(row.name_ar),
      nameEn: str(row.name_en),
      price: num(row.effective_price),
      inStock: (num(row.stock) ?? 0) > 0,
      categoryAr: str(row.category_name),
      categoryEn: str(row.category_name_en),
    })),
    0,
  );
}

export async function handleGetProduct(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  const productId = str(args.productId).trim();
  if (!productId) return fail("get_product", "productId required", 0);
  const wide = "id,name_ar,name_en,effective_price,stock,is_active,image_url";
  let res = await awaitResult(ctx.client.from("product_effective_prices").select(wide).eq("id", productId).limit(1));
  if (res.error) {
    // Defensive fallback: the view may not expose every column in all deployments.
    res = await awaitResult(ctx.client.from("product_effective_prices").select("id,effective_price,stock,is_active,name_ar").eq("id", productId).limit(1));
  }
  if (res.error) return fail("get_product", res.error.message ?? "lookup failed", 0);
  const row = Array.isArray(res.data) ? (res.data as Record<string, unknown>[])[0] : undefined;
  if (!row) return ok("get_product", null, 0);
  return ok(
    "get_product",
    {
      id: str(row.id),
      nameAr: str(row.name_ar),
      nameEn: str(row.name_en),
      price: num(row.effective_price),
      inStock: (num(row.stock) ?? 0) > 0,
      isActive: row.is_active === true,
    },
    0,
  );
}

export async function handleListBranches(ctx: ToolHandlerContext): Promise<ToolResult> {
  const client = ctx.admin ?? ctx.client;
  const res = await awaitResult(
    client.from("Branch").select("id,nameAr,nameEn,governorate,area,address,phone,isActive").eq("isActive", true).limit(20),
  );
  if (res.error) return fail("list_branches", res.error.message ?? "branch lookup failed", 0);
  const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
  return ok(
    "list_branches",
    rows.slice(0, 20).map((row) => ({
      id: str(row.id),
      nameAr: str(row.nameAr),
      nameEn: str(row.nameEn),
      area: str(row.area),
      governorate: str(row.governorate),
      address: str(row.address),
      phone: str(row.phone),
    })),
    0,
  );
}

export async function handleGetOrderStatus(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.kind !== "user" || !ctx.caller.userId) {
    return fail("get_order_status", "authentication required", 0);
  }
  let builder = ctx.client
    .from("orders")
    .select("id,status,payment_status,total,created_at")
    .eq("user_id", ctx.caller.userId);
  const orderId = str(args.orderId).trim();
  if (orderId) builder = builder.eq("id", orderId);
  const res = await awaitResult(builder.order("created_at", { ascending: false }).limit(3));
  if (res.error) return fail("get_order_status", res.error.message ?? "order lookup failed", 0);
  const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
  return ok(
    "get_order_status",
    rows.map((row) => ({
      id: str(row.id),
      status: str(row.status),
      paymentStatus: str(row.payment_status),
      total: num(row.total),
      createdAt: str(row.created_at),
    })),
    0,
  );
}

export async function handleGetPrescriptionStatus(ctx: ToolHandlerContext): Promise<ToolResult> {
  if (ctx.caller.kind !== "user" || !ctx.caller.userId) {
    return fail("get_prescription_status", "authentication required", 0);
  }
  const res = await awaitResult(
    ctx.client
      .from("prescriptions")
      .select("id,review_status,created_at")
      .eq("user_id", ctx.caller.userId)
      .order("created_at", { ascending: false })
      .limit(3),
  );
  if (res.error) return fail("get_prescription_status", res.error.message ?? "prescription lookup failed", 0);
  const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
  return ok(
    "get_prescription_status",
    rows.map((row) => ({
      id: str(row.id),
      reviewStatus: str(row.review_status),
      createdAt: str(row.created_at),
    })),
    0,
  );
}

const OPEN_STATUSES = ["pending", "pending_payment", "payment_pending", "verification", "payment_approved"] as const;
const ACTIVE_STATUSES = ["confirmed", "preparing", "ready", "picked_up", "driver_assigned", "driver_accepted", "out_for_delivery", "processing", "shipped"] as const;

/**
 * Staff metrics. Definitions are explicit and returned to the caller so the
 * model can only *explain* the numbers, never re-derive them:
 *   • openOrders: awaiting confirmation/payment
 *   • inProgress: confirmed → out for delivery
 *   • delivered / cancelled (period-scoped)
 *   • revenueDelivered: SUM(total) over delivered orders in the period —
 *     `complete: false` means the row cap (500) was hit and the figure is a
 *     floor, not the exact total.
 */
export async function handleAdminMetricsSummary(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (!ctx.admin) return fail("admin_metrics_summary", "service client unavailable", 0);
  const periodDays = Math.min(90, Math.max(1, num(args.periodDays) ?? 7));
  const since = new Date((ctx.now ?? Date.now)() - periodDays * 86_400_000).toISOString();
  const admin = ctx.admin;

  async function countFor(statuses: readonly string[]): Promise<number> {
    let total = 0;
    for (const status of statuses) {
      const res = await awaitResult(
        admin.from("orders").select("id", { count: "exact", head: true }).eq("status", status).gte("created_at", since),
      );
      if (!res.error && typeof res.count === "number") total += res.count;
    }
    return total;
  }

  const [openOrders, inProgress, delivered, cancelled] = await Promise.all([
    countFor(OPEN_STATUSES),
    countFor(ACTIVE_STATUSES),
    countFor(["delivered"]),
    countFor(["cancelled"]),
  ]);

  const revenueRes = await awaitResult(
    admin.from("orders").select("total").eq("status", "delivered").gte("created_at", since).limit(500),
  );
  let revenueSum = 0;
  let revenueComplete = true;
  if (revenueRes.error) {
    revenueComplete = false;
  } else {
    const rows = Array.isArray(revenueRes.data) ? (revenueRes.data as Record<string, unknown>[]) : [];
    for (const row of rows) revenueSum += num(row.total) ?? 0;
    if (rows.length >= 500) revenueComplete = false;
  }

  return ok(
    "admin_metrics_summary",
    {
      periodDays,
      since,
      openOrders,
      inProgress,
      delivered,
      cancelled,
      revenueDelivered: Math.round(revenueSum * 100) / 100,
      revenueComplete,
      definitions: {
        openOrders: "pending, pending_payment, payment_pending, verification, payment_approved",
        inProgress: "confirmed, preparing, ready, picked_up, driver_assigned, driver_accepted, out_for_delivery, processing, shipped",
        revenueDelivered: "SUM(total) of orders with status=delivered in the period; complete=false means a 500-row cap was reached (figure is a floor)",
      },
    },
    0,
  );
}

// ─── Dispatch ────────────────────────────────────────────────────────────────

export async function executeTool(
  id: string,
  rawArgs: unknown,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  const startedAt = (ctx.now ?? Date.now)();
  const tool: ToolDefinition | undefined = findTool(id);
  const elapsed = () => (ctx.now ?? Date.now)() - startedAt;

  if (!tool) return fail(id, "unknown tool", 0);
  if (!canCallTool(tool, ctx.caller)) return fail(id, "forbidden for this caller", elapsed());

  const validation = validateToolArgs(tool, rawArgs ?? {});
  if (!validation.ok) return fail(id, validation.errors.join("; "), elapsed());

  const args = (rawArgs ?? {}) as Record<string, unknown>;
  try {
    let result: ToolResult;
    switch (tool.id) {
      case "search_catalog": result = await handleSearchCatalog(args, ctx); break;
      case "get_product": result = await handleGetProduct(args, ctx); break;
      case "list_branches": result = await handleListBranches(ctx); break;
      case "get_order_status": result = await handleGetOrderStatus(args, ctx); break;
      case "get_prescription_status": result = await handleGetPrescriptionStatus(ctx); break;
      case "admin_metrics_summary": result = await handleAdminMetricsSummary(args, ctx); break;
      default: return fail(id, "tool not implemented", elapsed());
    }
    return { ...result, ms: elapsed() };
  } catch (error) {
    return fail(id, error instanceof Error ? error.message : "tool execution failed", elapsed());
  }
}
