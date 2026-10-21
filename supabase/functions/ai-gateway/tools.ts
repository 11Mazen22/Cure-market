/**
 * ai-gateway — tool registry (session 19: AI Business Operator).
 *
 * Every tool is a fixed, server-side handler with a strict input schema and an
 * explicit access class. The language model never touches the database, never
 * sees SQL, and never invents a tool: the gateway validates arguments here,
 * re-checks authorization here, and executes handlers with the CALLER-scoped
 * Supabase client so row-level security and the database's own role checks
 * apply to the caller, not to a privileged service identity.
 *
 * Access classes:
 *   public        — same data the storefront shows signed-out visitors
 *   authenticated — caller-scoped rows only (own orders / own prescriptions)
 *   staff         — admin/manager (business metrics, finance, stock analysis)
 *
 * Scope (added session 19):
 *   public   — no tenant/branch narrowing needed
 *   caller   — the caller's own rows (the DB enforces the ownership filter)
 *   branch   — branch-scoped: the tool forwards a branch filter that the
 *              database functions re-validate against the caller's role
 *   global   — cross-branch aggregate, manager/admin only
 *
 * Every tool declares a timeout and whether it is audited. Mutating tools
 * (`consequential: true`) are NEVER offered to the model for native execution
 * and are refused by the tool endpoint unless the caller sends an explicit
 * confirmation; every execution of an audited tool is written to
 * public.ai_tool_audit with the actor, the arguments, the outcome and the
 * affected-record summary.
 */

import type { CallerContext } from "./types.ts";

export type ToolAccess = "public" | "authenticated" | "staff";

export type ToolScope = "public" | "caller" | "branch" | "global";

export interface ToolParameterSchema {
  type: "string" | "integer" | "boolean" | "object";
  description: string;
  required?: boolean;
  maxLength?: number;
  minLength?: number;
  minimum?: number;
  maximum?: number;
  enum?: string[];
  pattern?: RegExp;
}

export interface ToolDefinition {
  id: string;
  /** Description handed to tool-capable models. */
  description: string;
  access: ToolAccess;
  wrench: boolean;
  /** Mutating tools require an explicit confirmation token from the caller. */
  consequential: boolean;
  parameters: Record<string, ToolParameterSchema>;
  /** Data scope the handler must enforce (default: "public"). */
  scope?: ToolScope;
  /** Hard timeout for the handler in milliseconds (default 8000). */
  timeoutMs?: number;
  /** Write an audit row for every execution (default: true for staff tools). */
  audit?: boolean;
  /** Human description of the payload — shown to operators before a run. */
  returns?: string;
}

export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    id: "search_catalog",
    description:
      "Search the store product catalog by free text (Arabic or English). Returns a short list of matching products with price and stock availability.",
    access: "public",
    wrench: false,
    consequential: false,
    scope: "public",
    timeoutMs: 8000,
    audit: false,
    parameters: {
      query: { type: "string", description: "Search text, e.g. product name or need.", required: true, minLength: 2, maxLength: 160 },
      limit: { type: "integer", description: "Max products to return (1-8).", minimum: 1, maximum: 8 },
    },
  },
  {
    id: "get_product",
    description: "Fetch one product's public details (name, price, availability, image) by its id.",
    access: "public",
    wrench: false,
    consequential: false,
    scope: "public",
    timeoutMs: 8000,
    audit: false,
    parameters: {
      productId: { type: "string", description: "Product UUID.", required: true, minLength: 8, maxLength: 64 },
    },
  },
  {
    id: "list_branches",
    description: "List active pharmacy branches with address, area and phone.",
    access: "public",
    wrench: false,
    consequential: false,
    scope: "global",
    timeoutMs: 8000,
    audit: false,
    parameters: {},
  },
  {
    id: "get_order_status",
    description:
      "Look up the CALLER's own recent orders (status, totals, dates) or one specific order by id. Never returns other customers' orders.",
    access: "authenticated",
    wrench: false,
    consequential: false,
    scope: "caller",
    timeoutMs: 8000,
    audit: false,
    parameters: {
      orderId: { type: "string", description: "Optional specific order id.", minLength: 8, maxLength: 64 },
    },
  },
  {
    id: "get_prescription_status",
    description:
      "Return review status of the CALLER's own recent prescription submissions (no file contents, no clinical details).",
    access: "authenticated",
    wrench: false,
    consequential: false,
    scope: "caller",
    timeoutMs: 8000,
    audit: false,
    parameters: {},
  },
  {
    id: "admin_metrics_summary",
    description:
      "Operational order metrics for staff: counts by state, in-flight pipeline and delivered revenue for a period. Figures come from the authoritative financial engine; the tool returns the engine's own definitions so the model can only explain the numbers, never re-derive them.",
    access: "staff",
    wrench: false,
    consequential: false,
    scope: "global",
    timeoutMs: 12000,
    audit: true,
    returns: "engine summary: order counts, realized revenue, pipeline value, data gaps and the engine's definitions",
    parameters: {
      periodDays: { type: "integer", description: "Lookback window in days (1-365).", minimum: 1, maximum: 365 },
      branch: { type: "string", description: "Optional branch id to scope the figures to.", maxLength: 64 },
    },
  },
  {
    id: "get_financial_summary",
    description:
      "Authoritative financial figures for a period: realized revenue, net revenue, pipeline value, COGS, gross profit, operating expenses, payables, receivables — plus the engine's data-gap list. Use this instead of estimating money.",
    access: "staff",
    wrench: false,
    consequential: false,
    scope: "branch",
    timeoutMs: 15000,
    audit: true,
    returns: "the financial engine summary (revenue, profit, balance sheet, data gaps, definitions)",
    parameters: {
      from: { type: "string", description: "Window start (YYYY-MM-DD). Defaults to 30 days ago.", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      to: { type: "string", description: "Window end (YYYY-MM-DD). Defaults to today.", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      branch: { type: "string", description: "Optional branch id to scope the figures to.", maxLength: 64 },
    },
  },
  {
    id: "get_financial_data_gaps",
    description:
      "List what the books are still missing for a period (no cost master, no expense records, unsettled refunds, orders without a branch, item rows that do not reconcile). Returns the gap codes, severity, affected record counts and the remedy.",
    access: "staff",
    wrench: false,
    consequential: false,
    scope: "branch",
    timeoutMs: 12000,
    audit: true,
    returns: "the engine's data-gap list",
    parameters: {
      from: { type: "string", description: "Window start (YYYY-MM-DD).", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      to: { type: "string", description: "Window end (YYYY-MM-DD).", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      branch: { type: "string", description: "Optional branch id to scope the gaps to.", maxLength: 64 },
    },
  },
  {
    id: "analyze_sales_mix",
    description:
      "What is actually selling: the top products by delivered revenue in a period, with units, billed revenue, list price and gross profit where a cost record exists. Built from reconstructed order lines, so duplicated item rows are not double counted.",
    access: "staff",
    wrench: false,
    consequential: false,
    scope: "branch",
    timeoutMs: 15000,
    audit: true,
    returns: "the product sales mix with per-product revenue, units and (when known) gross profit",
    parameters: {
      from: { type: "string", description: "Window start (YYYY-MM-DD).", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      to: { type: "string", description: "Window end (YYYY-MM-DD).", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      branch: { type: "string", description: "Optional branch id to scope the mix to.", maxLength: 64 },
      limit: { type: "integer", description: "How many products to return (1-25).", minimum: 1, maximum: 25 },
    },
  },
  {
    id: "investigate_stock",
    description:
      "Investigate one product: authoritative stock (total/reserved/committed), the effective unit cost and inventory value, units sold and revenue in a window, and the recent stock movements with their branch.",
    access: "staff",
    wrench: false,
    consequential: false,
    scope: "branch",
    timeoutMs: 15000,
    audit: true,
    returns: "the stock investigation for one product (stock, cost, valuation, sales, movements)",
    parameters: {
      productId: { type: "string", description: "Product UUID.", required: true, minLength: 8, maxLength: 64 },
      days: { type: "integer", description: "Lookback window in days (1-365).", minimum: 1, maximum: 365 },
    },
  },
  {
    id: "get_cash_shift_report",
    description:
      "Read a cashier shift: opening cash, the recorded entries, expected cash, counted cash and the reconciliation variance. Read-only — closing a shift is not available here.",
    access: "staff",
    wrench: false,
    consequential: false,
    scope: "branch",
    timeoutMs: 12000,
    audit: true,
    returns: "the shift, its entries and the reconciliation figures",
    parameters: {
      shiftId: { type: "string", description: "Cash shift id (UUID).", required: true, minLength: 8, maxLength: 64 },
    },
  },
  {
    id: "record_expense",
    description:
      "Record one operating expense (rent, salaries, utilities, logistics). This CHANGES the books, so it needs explicit confirmation and is written to the audit log.",
    access: "staff",
    wrench: false,
    consequential: true,
    scope: "branch",
    timeoutMs: 15000,
    audit: true,
    returns: "the created expense id",
    parameters: {
      category: { type: "string", description: "Expense category, e.g. 'rent' or 'utilities'.", required: true, minLength: 2, maxLength: 80 },
      amount: { type: "integer", description: "Amount in the smallest currency unit (piastres). Must be positive.", required: true, minimum: 1, maximum: 100000000000 },
      incurredOn: { type: "string", description: "Date the expense was incurred (YYYY-MM-DD).", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      note: { type: "string", description: "Free-text note for the audit trail.", maxLength: 400 },
    },
  },
  {
    id: "set_product_cost",
    description:
      "Set the unit cost of a product, effective from a date. This CHANGES the cost master and therefore every COGS and profit figure, so it needs explicit confirmation and is written to the audit log.",
    access: "staff",
    wrench: false,
    consequential: true,
    scope: "branch",
    timeoutMs: 15000,
    audit: true,
    returns: "the created cost record id",
    parameters: {
      productId: { type: "string", description: "Product UUID.", required: true, minLength: 8, maxLength: 64 },
      amount: { type: "integer", description: "Unit cost in the smallest currency unit (piastres). Must not be negative.", required: true, minimum: 0, maximum: 100000000000 },
      effectiveFrom: { type: "string", description: "Date the cost becomes effective (YYYY-MM-DD).", pattern: /^\d{4}-\d{2}-\d{2}$/ },
      note: { type: "string", description: "Free-text note for the audit trail.", maxLength: 400 },
    },
  },
];

export function findTool(id: string): ToolDefinition | undefined {
  return TOOL_REGISTRY.find((t) => t.id === id);
}

export function canCallTool(tool: ToolDefinition, caller: CallerContext): boolean {
  switch (tool.access) {
    case "public":
      return true;
    case "authenticated":
      return caller.kind === "user";
    case "staff":
      return caller.role === "admin" || caller.role === "manager";
    default:
      return false;
  }
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

/** Strict, dependency-free argument validation for tool calls. */
export function validateToolArgs(tool: ToolDefinition, args: unknown): ValidationResult {
  const errors: string[] = [];
  const input = (args ?? {}) as Record<string, unknown>;
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["arguments must be a JSON object"] };
  }
  // Unknown keys are rejected (strict allowlist).
  for (const key of Object.keys(input)) {
    if (!(key in tool.parameters)) errors.push(`unexpected argument: ${key}`);
  }
  for (const [name, schema] of Object.entries(tool.parameters)) {
    const value = input[name];
    if (value === undefined || value === null) {
      if (schema.required) errors.push(`missing required argument: ${name}`);
      continue;
    }
    if (schema.type === "string") {
      if (typeof value !== "string") { errors.push(`${name} must be a string`); continue; }
      if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${name} is too short`);
      if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${name} is too long`);
      if (schema.enum && !schema.enum.includes(value)) errors.push(`${name} has an unsupported value`);
      if (schema.pattern && !schema.pattern.test(value)) errors.push(`${name} has an invalid format`);
    } else if (schema.type === "integer") {
      if (typeof value !== "number" || !Number.isInteger(value)) { errors.push(`${name} must be an integer`); continue; }
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${name} is below the minimum`);
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${name} is above the maximum`);
    } else if (schema.type === "boolean") {
      if (typeof value !== "boolean") errors.push(`${name} must be a boolean`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** JSON-schema view for tool-capable models (OpenAI function format). */
export function toolSchemaForModel(tool: ToolDefinition): {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
} {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [name, schema] of Object.entries(tool.parameters)) {
    properties[name] = {
      type: schema.type,
      description: schema.description,
      ...(schema.enum ? { enum: schema.enum } : {}),
      ...(schema.minimum !== undefined ? { minimum: schema.minimum } : {}),
      ...(schema.maximum !== undefined ? { maximum: schema.maximum } : {}),
    };
    if (schema.required) required.push(name);
  }
  return {
    type: "function",
    function: {
      name: tool.id,
      description: tool.description,
      parameters: { type: "object", properties, required },
    },
  };
}

/**
 * Tools offered to a given caller.
 *
 * Mutating tools are never included unless the caller explicitly asks for
 * them (`allowMutating`) — the model must not be able to pick a write tool
 * on its own. A write only happens when a human confirms it through the
 * explicit tool endpoint.
 */
export function toolsForCaller(
  caller: CallerContext,
  options?: { allowNativeTools?: boolean; allowMutating?: boolean },
): ToolDefinition[] {
  return TOOL_REGISTRY.filter((tool) => {
    if (!canCallTool(tool, caller)) return false;
    if (tool.consequential && options?.allowMutating !== true) return false;
    if (options?.allowNativeTools === false && tool.consequential) return false;
    return true;
  });
}

/** Effective timeout for a tool (registry value or the default). */
export function toolTimeoutMs(tool: ToolDefinition): number {
  return tool.timeoutMs ?? 8000;
}

/** Effective data scope for a tool (registry value or the default). */
export function toolScope(tool: ToolDefinition): ToolScope {
  return tool.scope ?? "public";
}

/** Whether an execution of this tool must be written to the audit trail. */
export function toolIsAudited(tool: ToolDefinition): boolean {
  return tool.audit ?? (tool.access === "staff" || tool.consequential);
}
