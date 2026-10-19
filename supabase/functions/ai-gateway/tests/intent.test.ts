import test from "node:test";
import assert from "node:assert/strict";
import { extractSearchTerms, isGreetingOnly, planRetrieval } from "../intent.ts";
import type { CallerContext } from "../types.ts";

const anon: CallerContext = { kind: "anonymous", role: "anonymous", surface: "storefront", identityKey: "h1" };
const customer: CallerContext = { kind: "user", userId: "u1", role: "customer", surface: "storefront", identityKey: "h2" };
const admin: CallerContext = { kind: "user", userId: "u9", role: "admin", surface: "admin", identityKey: "h3" };

test("greeting detection is tolerant but bounded", () => {
  assert.equal(isGreetingOnly("   "), true);
  assert.equal(isGreetingOnly("مرحبا"), true);
  assert.equal(isGreetingOnly("مرحبا!"), true);
  assert.equal(isGreetingOnly("السلام عليكم"), true);
  assert.equal(isGreetingOnly("hello"), true);
  assert.equal(isGreetingOnly("thank you!"), true);
  assert.equal(isGreetingOnly("مرحبا كيف حالك اليوم"), false);
  assert.equal(isGreetingOnly("x".repeat(60)), false);
});

test("greetings trigger no retrieval at all", () => {
  const plan = planRetrieval("مرحبا", anon);
  assert.equal(plan.task, "assistant_chat");
  assert.deepEqual(plan.tools, []);
});

test("signed-in order question plans the caller-scoped order tool", () => {
  const plan = planRetrieval("أين طلبي؟", customer);
  assert.equal(plan.task, "order_support");
  assert.deepEqual(plan.tools.map((t) => t.tool), ["get_order_status"]);
});

test("anonymous order question never plans an order lookup", () => {
  const plan = planRetrieval("أين طلبي؟", anon);
  assert.ok(!plan.tools.some((t) => t.tool === "get_order_status"));
});

test("product questions plan a catalog search with cleaned terms", () => {
  const plan = planRetrieval("بكم بانادول 500mg؟", customer);
  assert.equal(plan.task, "product_discovery");
  const search = plan.tools.find((t) => t.tool === "search_catalog");
  assert.ok(search);
  assert.ok(String(search!.args.query).includes("بانادول"));
  assert.equal(search!.args.limit, 5);
});

test("branch questions plan the branch listing", () => {
  const plan = planRetrieval("ما عنوان الفرع؟", anon);
  assert.deepEqual(plan.tools.map((t) => t.tool), ["list_branches"]);
});

test("prescription questions from customers plan the prescription tool", () => {
  const plan = planRetrieval("ما حالة الروشتة الخاصة بي؟", customer);
  assert.equal(plan.task, "prescription_support");
  assert.deepEqual(plan.tools.map((t) => t.tool), ["get_prescription_status"]);
});

test("business metrics are only retrieved for staff callers", () => {
  const staffPlan = planRetrieval("كم مبيعات الأسبوع؟", admin);
  assert.equal(staffPlan.task, "admin_summary");
  assert.deepEqual(staffPlan.tools.map((t) => t.tool), ["admin_metrics_summary"]);
  assert.equal(staffPlan.tools[0].args.periodDays, 7);

  const customerPlan = planRetrieval("كم مبيعات الأسبوع؟", customer);
  assert.ok(!customerPlan.tools.some((t) => t.tool === "admin_metrics_summary"));
});

test("fan-out is capped by maxTools", () => {
  const plan = planRetrieval("حالة طلبي وروشتي معاً", customer, { maxTools: 1 });
  assert.equal(plan.tools.length, 1);
  assert.equal(plan.tools[0].tool, "get_order_status");
});

test("extractSearchTerms strips stopwords, punctuation and the Arabic definite article", () => {
  assert.equal(extractSearchTerms("ما هو سعر الفيتامين سي؟"), "سعر فيتامين");
  const latin = extractSearchTerms("panadol 500mg price in cairo");
  assert.ok(latin.includes("panadol"));
  assert.ok(latin.includes("500mg"));
  assert.ok(!latin.split(" ").includes("in"));
  assert.equal(extractSearchTerms("؟؟؟"), "");
  assert.equal(extractSearchTerms("a b c"), "b c"); // single-letter words are not useful search terms
});

test("every planned tool carries a human-readable reason", () => {
  const plan = planRetrieval("أين طلبي ومتى يوصل؟", customer);
  assert.ok(plan.tools.length > 0);
  for (const tool of plan.tools) assert.ok(tool.reason.length > 0);
});
