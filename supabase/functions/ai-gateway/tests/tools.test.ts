import test from "node:test";
import assert from "node:assert/strict";
import {
  TOOL_REGISTRY,
  canCallTool,
  findTool,
  toolIsAudited,
  toolSchemaForModel,
  toolScope,
  toolTimeoutMs,
  toolsForCaller,
  validateToolArgs,
} from "../tools.ts";
import type { CallerContext } from "../types.ts";

const anon: CallerContext = { kind: "anonymous", role: "anonymous", surface: "storefront", identityKey: "h" };
const customer: CallerContext = { kind: "user", userId: "u1", role: "customer", surface: "storefront", identityKey: "h" };
const pharmacist: CallerContext = { kind: "user", userId: "u2", role: "pharmacist", surface: "admin", identityKey: "h" };
const manager: CallerContext = { kind: "user", userId: "u3", role: "manager", surface: "admin", identityKey: "h" };

test("the registry declares scope, timeout and audit policy for every tool", () => {
  assert.ok(TOOL_REGISTRY.length >= 6);
  for (const tool of TOOL_REGISTRY) {
    assert.ok(["public", "authenticated", "staff"].includes(tool.access), tool.id);
    assert.ok(["public", "caller", "branch", "global"].includes(toolScope(tool)), tool.id);
    assert.ok(toolTimeoutMs(tool) >= 1000, tool.id);
    assert.equal(typeof toolIsAudited(tool), "boolean", tool.id);
  }
  assert.equal(findTool("nope"), undefined);
});

test("mutating tools exist but are gated: they need confirmation and are never offered to the model", () => {
  const mutating = TOOL_REGISTRY.filter((t) => t.consequential);
  assert.ok(mutating.length >= 2, "expected at least two confirmation-gated write tools");
  for (const tool of mutating) {
    assert.equal(tool.access, "staff", tool.id);
    assert.equal(toolIsAudited(tool), true, tool.id);
    assert.ok(!toolsForCaller(manager).some((t) => t.id === tool.id), tool.id);
    assert.ok(toolsForCaller(manager, { allowMutating: true }).some((t) => t.id === tool.id), tool.id);
  }
});

test("read-only tools never claim to be mutating", () => {
  for (const tool of TOOL_REGISTRY.filter((t) => !t.consequential)) {
    assert.ok(["public", "authenticated", "staff"].includes(tool.access), tool.id);
  }
});

test("access classes gate tools per caller", () => {
  const search = findTool("search_catalog")!;
  const orders = findTool("get_order_status")!;
  const metrics = findTool("admin_metrics_summary")!;

  assert.equal(canCallTool(search, anon), true);
  assert.equal(canCallTool(orders, anon), false);
  assert.equal(canCallTool(orders, customer), true);
  assert.equal(canCallTool(metrics, customer), false);
  assert.equal(canCallTool(metrics, pharmacist), false);
  assert.equal(canCallTool(metrics, manager), true);
});

test("toolsForCaller mirrors the access matrix", () => {
  const anonIds = toolsForCaller(anon).map((t) => t.id);
  assert.deepEqual(anonIds.sort(), ["get_product", "list_branches", "search_catalog"]);
  const staffIds = toolsForCaller(manager).map((t) => t.id);
  assert.ok(staffIds.includes("admin_metrics_summary"));
  assert.ok(staffIds.includes("get_order_status"));
});

test("argument validation enforces the strict schema", () => {
  const search = findTool("search_catalog")!;
  assert.equal(validateToolArgs(search, { query: "بانادول" }).ok, true);
  assert.equal(validateToolArgs(search, { query: "بانادول", limit: 3 }).ok, true);

  const missing = validateToolArgs(search, {});
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.includes("missing required argument: query")));

  const short = validateToolArgs(search, { query: "x" });
  assert.equal(short.ok, false);

  const tooLong = validateToolArgs(search, { query: "x".repeat(200) });
  assert.equal(tooLong.ok, false);

  const unknownKey = validateToolArgs(search, { query: "بانادول", admin: true });
  assert.equal(unknownKey.ok, false);
  assert.ok(unknownKey.errors.some((e) => e.includes("unexpected argument")));

  const badLimit = validateToolArgs(search, { query: "بانادول", limit: 2.5 });
  assert.equal(badLimit.ok, false);
  const overLimit = validateToolArgs(search, { query: "بانادول", limit: 9 });
  assert.equal(overLimit.ok, false);
  const underLimit = validateToolArgs(search, { query: "بانادول", limit: 0 });
  assert.equal(underLimit.ok, false);
});

test("integer and boolean schemas reject wrong types", () => {
  const metrics = findTool("admin_metrics_summary")!;
  assert.equal(validateToolArgs(metrics, { periodDays: 7 }).ok, true);
  assert.equal(validateToolArgs(metrics, { periodDays: "7" }).ok, false);
  assert.equal(validateToolArgs(metrics, { periodDays: 0 }).ok, false);
  assert.equal(validateToolArgs(metrics, { periodDays: 366 }).ok, false);
});

test("non-object arguments are rejected outright", () => {
  const search = findTool("search_catalog")!;
  assert.equal(validateToolArgs(search, "query=panic").ok, false);
  assert.equal(validateToolArgs(search, ["x"]).ok, false);
});

test("model-facing schema is a valid OpenAI function definition", () => {
  const schema = toolSchemaForModel(findTool("search_catalog")!);
  assert.equal(schema.type, "function");
  assert.equal(schema.function.name, "search_catalog");
  const params = schema.function.parameters as { type: string; properties: Record<string, unknown>; required: string[] };
  assert.equal(params.type, "object");
  assert.ok("query" in params.properties);
  assert.deepEqual(params.required, ["query"]);
});
