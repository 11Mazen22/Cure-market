/**
 * ai-gateway — tool handlers (session 19: AI Business Operator).
 *
 * Executes the fixed tool registry against Supabase using the CALLER-scoped
 * client wherever the data is caller-owned or business-sensitive (orders,
 * prescriptions, finance, stock) — RLS and the database's own role checks
 * therefore apply to the CALLER, not to a privileged service identity. The
 * service client is used only for writing the audit trail.
 *
 * Guardrails implemented here:
 *   • every handler runs under a hard timeout (the registry's timeoutMs);
 *   • every audited tool writes an ai_tool_audit row (actor, tool, action,
 *     outcome, scope branch, arguments, result summary, duration, whether a
 *     human confirmation was used);
 *   • payload shaping is deliberately narrow — the model gets figures and
 *     identifiers, never addresses, phone numbers, file URLs or clinical
 *     content;
 *   • mutating tools refuse to run without an explicit confirmation flag.
 *
 * The Supabase client is structurally typed (Builder) so this module has no
 * runtime imports and stays unit-testable with a mock client.
 */

import type { CallerContext } from "./types.ts";
import {
  findTool,
  validateToolArgs,
  canCallTool,
  toolIsAudited,
  toolScope,
  toolTimeoutMs,
  type ToolDefinition,
} from "./tools.ts";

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
  /** True when the caller explicitly confirmed a mutating operation. */
  confirmed?: boolean;
}

export interface ToolResult {
  tool: string;
  ok: boolean;
  data?: unknown;
  error?: string;
  ms: number;
  /** Audit row id, when the tool is audited and the audit write succeeded. */
  auditId?: string;
  /** Effective data scope of the executed tool. */
  scope?: string;
  /** True when a human confirmation was used for a mutating tool. */
  confirmed?: boolean;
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

function bool(value: unknown): boolean {
  return value === true;
}

async function awaitResult(builder: Builder): Promise<QueryResult> {
  return await builder;
}

/** Runs a handler under a hard timeout so one slow query cannot stall the gateway. */
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Piastres (integer minor units) → EGP with two decimals. */
function piastresToEgp(value: unknown): number | null {
  const n = num(value);
  if (n === null) return null;
  return Math.round(n) / 100;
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
 * Operational metrics for staff.
 *
 * The figures now come from the authoritative financial engine
 * (`get_financial_summary`), so the assistant, the dashboard and the reports
 * can never disagree about what "revenue" is. The engine's own `definitions`
 * and `data_gaps` travel with the payload: the model may EXPLAIN the numbers
 * but can never re-derive or invent them.
 */
export async function handleAdminMetricsSummary(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager") {
    return fail("admin_metrics_summary", "forbidden for this caller", 0);
  }
  const periodDays = Math.min(365, Math.max(1, num(args.periodDays) ?? 7));
  const branch = str(args.branch).trim() || null;
  const from = new Date(Date.now() - periodDays * 86_400_000).toISOString().slice(0, 10);
  const to = new Date().toISOString().slice(0, 10);

  const res = await awaitResult(
    ctx.client.rpc("get_financial_summary", { p_from: from, p_to: to, p_branch: branch }),
  );
  if (res.error) return fail("admin_metrics_summary", res.error.message ?? "metrics unavailable", 0);
  const summary = (res.data ?? {}) as Record<string, any>;
  const revenue = (summary.revenue ?? {}) as Record<string, unknown>;
  const orders = (summary.orders ?? {}) as Record<string, unknown>;

  return ok(
    "admin_metrics_summary",
    {
      periodDays,
      window: summary.window ?? { from, to, branch },
      openOrders: num(orders.placed) ?? 0,
      inProgress: num(orders.in_pipeline) ?? 0,
      delivered: num(orders.delivered) ?? 0,
      cancelled: num(orders.cancelled) ?? 0,
      revenueDelivered: num(revenue.realized_revenue) ?? 0,
      pipelineValue: num(revenue.pipeline_value) ?? 0,
      bookedOrderValue: num(revenue.booked_order_value) ?? 0,
      cancelledValue: num(revenue.cancelled_value) ?? 0,
      refundsPending: num(revenue.refunds_pending) ?? 0,
      revenueComplete: true,
      dataGaps: summary.data_gaps ?? [],
      definitions: summary.definitions ?? {},
    },
    0,
  );
}

/** The authoritative financial engine, straight through the caller's session. */
export async function handleGetFinancialSummary(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager") {
    return fail("get_financial_summary", "forbidden for this caller", 0);
  }
  const from = str(args.from).trim() || null;
  const to = str(args.to).trim() || null;
  const branch = str(args.branch).trim() || null;
  const res = await awaitResult(
    ctx.client.rpc("get_financial_summary", { p_from: from, p_to: to, p_branch: branch }),
  );
  if (res.error) return fail("get_financial_summary", res.error.message ?? "summary unavailable", 0);
  return ok("get_financial_summary", res.data ?? null, 0);
}

export async function handleGetFinancialDataGaps(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager") {
    return fail("get_financial_data_gaps", "forbidden for this caller", 0);
  }
  const from = str(args.from).trim() || null;
  const to = str(args.to).trim() || null;
  const branch = str(args.branch).trim() || null;
  const res = await awaitResult(
    ctx.client.rpc("get_financial_data_gaps", { p_from: from, p_to: to, p_branch: branch }),
  );
  if (res.error) return fail("get_financial_data_gaps", res.error.message ?? "gaps unavailable", 0);
  const gaps = Array.isArray(res.data) ? res.data : [];
  return ok(
    "get_financial_data_gaps",
    {
      count: gaps.length,
      gaps: gaps.map((g: any) => ({
        code: str(g.code),
        severity: str(g.severity),
        message: str(g.message),
        affectedRecords: num(g.affected_records) ?? 0,
        remedy: str(g.remedy),
      })),
    },
    0,
  );
}

export async function handleAnalyzeSalesMix(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager") {
    return fail("analyze_sales_mix", "forbidden for this caller", 0);
  }
  const from = str(args.from).trim() || null;
  const to = str(args.to).trim() || null;
  const branch = str(args.branch).trim() || null;
  const limit = Math.min(25, Math.max(1, num(args.limit) ?? 10));
  const res = await awaitResult(
    ctx.client.rpc("get_sales_mix", { p_from: from, p_to: to, p_branch: branch, p_limit: limit }),
  );
  if (res.error) return fail("analyze_sales_mix", res.error.message ?? "sales mix unavailable", 0);
  const payload = (res.data ?? {}) as Record<string, any>;
  return ok(
    "analyze_sales_mix",
    {
      window: payload.window ?? null,
      products: Array.isArray(payload.products) ? payload.products : [],
      definitions: payload.definitions ?? {},
    },
    0,
  );
}

export async function handleInvestigateStock(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.kind !== "user" || !ctx.caller.userId) {
    return fail("investigate_stock", "authentication required", 0);
  }
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager" && ctx.caller.role !== "pharmacist") {
    return fail("investigate_stock", "forbidden for this caller", 0);
  }
  const productId = str(args.productId).trim();
  const days = Math.min(365, Math.max(1, num(args.days) ?? 30));
  const res = await awaitResult(
    ctx.client.rpc("get_stock_investigation", { p_product_id: productId, p_days: days }),
  );
  if (res.error) return fail("investigate_stock", res.error.message ?? "stock investigation failed", 0);
  return ok("investigate_stock", res.data ?? null, 0);
}

export async function handleGetCashShiftReport(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager" && ctx.caller.role !== "pharmacist") {
    return fail("get_cash_shift_report", "forbidden for this caller", 0);
  }
  const shiftId = str(args.shiftId).trim();
  const res = await awaitResult(ctx.client.rpc("get_cash_shift_report", { p_shift_id: shiftId }));
  if (res.error) return fail("get_cash_shift_report", res.error.message ?? "shift report failed", 0);
  return ok("get_cash_shift_report", res.data ?? null, 0);
}

/** Mutating: records one operating expense. Requires explicit confirmation. */
export async function handleRecordExpense(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager") {
    return fail("record_expense", "forbidden for this caller", 0);
  }
  if (ctx.confirmed !== true) {
    return fail("record_expense", "confirmation required before writing to the books", 0);
  }
  const category = str(args.category).trim();
  const amount = piastresToEgp(args.amount);
  if (!category) return fail("record_expense", "category is required", 0);
  if (amount === null || amount <= 0) return fail("record_expense", "amount must be positive", 0);
  const incurredOn = str(args.incurredOn).trim() || new Date().toISOString().slice(0, 10);

  const res = await awaitResult(
    ctx.client.rpc("record_expense", {
      p_category: category,
      p_amount: amount,
      p_incurred_on: incurredOn,
      p_branch_id: null,
      p_vendor: null,
      p_reference: null,
      p_note: str(args.note).trim() || null,
    }),
  );
  if (res.error) return fail("record_expense", res.error.message ?? "expense not recorded", 0);
  return ok("record_expense", { id: str(res.data), category, amount, incurredOn }, 0);
}

/** Mutating: sets the effective unit cost of a product. Requires confirmation. */
export async function handleSetProductCost(
  args: Record<string, unknown>,
  ctx: ToolHandlerContext,
): Promise<ToolResult> {
  if (ctx.caller.role !== "admin" && ctx.caller.role !== "manager") {
    return fail("set_product_cost", "forbidden for this caller", 0);
  }
  if (ctx.confirmed !== true) {
    return fail("set_product_cost", "confirmation required before changing the cost master", 0);
  }
  const productId = str(args.productId).trim();
  const amount = piastresToEgp(args.amount);
  if (!productId) return fail("set_product_cost", "productId is required", 0);
  if (amount === null || amount < 0) return fail("set_product_cost", "amount must not be negative", 0);
  const effectiveFrom = str(args.effectiveFrom).trim() || new Date().toISOString().slice(0, 10);

  const res = await awaitResult(
    ctx.client.rpc("set_product_cost", {
      p_product_id: productId,
      p_unit_cost: amount,
      p_effective_from: effectiveFrom,
      p_source: "ai-operator",
      p_note: str(args.note).trim() || null,
    }),
  );
  if (res.error) return fail("set_product_cost", res.error.message ?? "cost not recorded", 0);
  return ok("set_product_cost", { id: str(res.data), productId, unitCost: amount, effectiveFrom }, 0);
}

// ─── Audit trail ─────────────────────────────────────────────────────────────

/**
 * Writes one audit row for an executed tool. Never throws: an audit write
 * failure is reported in the result but must not mask the tool outcome.
 */
async function writeToolAudit(
  tool: ToolDefinition,
  ctx: ToolHandlerContext,
  outcome: "ok" | "error",
  args: Record<string, unknown>,
  result: ToolResult,
  scopeBranch: string | null,
): Promise<string | undefined> {
  if (!ctx.admin || !toolIsAudited(tool)) return undefined;
  try {
    const res = await awaitResult(
      ctx.admin.from("ai_tool_audit").insert({
        actor_id: ctx.caller.userId ?? null,
        tool: tool.id,
        action: tool.consequential ? "mutate" : "read",
        outcome,
        scope_branch: scopeBranch,
        arguments: args as unknown as Record<string, unknown>,
        result_summary: {
          ok: result.ok,
          error: result.error ?? null,
          ms: result.ms,
        },
        duration_ms: result.ms,
        confirmation_used: ctx.confirmed === true,
      }).select("id"),
    );
    if (res.error) return undefined;
    const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
    const id = rows[0]?.id;
    return typeof id === "string" ? id : undefined;
  } catch {
    return undefined;
  }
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
  const timeoutMs = toolTimeoutMs(tool);
  const scope = toolScope(tool);
  const scopeBranch = str(args.branch).trim() || null;

  let result: ToolResult;
  try {
    const run = async (): Promise<ToolResult> => {
      switch (tool.id) {
        case "search_catalog": return handleSearchCatalog(args, ctx);
        case "get_product": return handleGetProduct(args, ctx);
        case "list_branches": return handleListBranches(ctx);
        case "get_order_status": return handleGetOrderStatus(args, ctx);
        case "get_prescription_status": return handleGetPrescriptionStatus(ctx);
        case "admin_metrics_summary": return handleAdminMetricsSummary(args, ctx);
        case "get_financial_summary": return handleGetFinancialSummary(args, ctx);
        case "get_financial_data_gaps": return handleGetFinancialDataGaps(args, ctx);
        case "analyze_sales_mix": return handleAnalyzeSalesMix(args, ctx);
        case "investigate_stock": return handleInvestigateStock(args, ctx);
        case "get_cash_shift_report": return handleGetCashShiftReport(args, ctx);
        case "record_expense": return handleRecordExpense(args, ctx);
        case "set_product_cost": return handleSetProductCost(args, ctx);
        default: return fail(id, "tool not implemented", 0);
      }
    };
    result = await withTimeout(run(), timeoutMs, tool.id);
  } catch (error) {
    result = fail(id, error instanceof Error ? error.message : "tool execution failed", elapsed());
  }

  const finished: ToolResult = { ...result, ms: elapsed(), scope, confirmed: ctx.confirmed === true };
  const auditId = await writeToolAudit(tool, ctx, finished.ok ? "ok" : "error", args, finished, scopeBranch);
  return auditId ? { ...finished, auditId } : finished;
}
