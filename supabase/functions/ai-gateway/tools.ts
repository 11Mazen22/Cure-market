/**
 * ai-gateway — tool registry.
 *
 * Every tool is a fixed, server-side handler with a strict input schema and an
 * explicit access class. The language model never touches the database, never
 * sees SQL, and never invents a tool: the gateway validates arguments here,
 * re-checks authorization here, and executes handlers with the caller-scoped
 * Supabase client (row-level security applies as the caller) or the service
 * client only where the tool is explicitly designed for public, non-sensitive
 * reads.
 *
 * Access classes:
 *   public        — same data the storefront shows signed-out visitors
 *   authenticated — caller-scoped rows only (own orders / own prescriptions)
 *   staff         — admin/manager (aggregated business metrics)
 *
 * Every handler is read-only in this release; `consequential: true` exists in
 * the schema for the moment a confirmation-gated write tool is added — none is
 * registered yet, and the gateway refuses to execute consequential tools
 * without an explicit confirmation token.
 */

import type { CallerContext } from "./types.ts";

export type ToolAccess = "public" | "authenticated" | "staff";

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
  consequential: boolean;
  parameters: Record<string, ToolParameterSchema>;
}

export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    id: "search_catalog",
    description:
      "Search the store product catalog by free text (Arabic or English). Returns a short list of matching products with price and stock availability.",
    access: "public",
    wrench: false,
    consequential: false,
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
    parameters: {},
  },
  {
    id: "get_order_status",
    description:
      "Look up the CALLER's own recent orders (status, totals, dates) or one specific order by id. Never returns other customers' orders.",
    access: "authenticated",
    wrench: false,
    consequential: false,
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
    parameters: {},
  },
  {
    id: "admin_metrics_summary",
    description:
      "Aggregated business metrics for staff: order counts by state and delivered revenue for a period. Read-only; figures are exact where marked complete.",
    access: "staff",
    wrench: false,
    consequential: false,
    parameters: {
      periodDays: { type: "integer", description: "Lookback window in days (1-90).", minimum: 1, maximum: 90 },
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

/** Tools offered to a given caller (used for both native tools and orchestration). */
export function toolsForCaller(caller: CallerContext, options?: { allowNativeTools?: boolean }): ToolDefinition[] {
  return TOOL_REGISTRY.filter((tool) => {
    if (!canCallTool(tool, caller)) return false;
    if (options?.allowNativeTools === false && tool.consequential) return false;
    return true;
  });
}
