import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatEgp,
  formatNumberBidi,
  formatPercentBidi,
  isSyntheticQaOrder,
  localizeAiCapabilityMeta,
  localizeFinancialDataGap,
  normalizeUserErrorMessage,
} from "../src/lib/adminFormatting.ts";

describe("adminFormatting — EGP, bidi numbers, error normalization, data gaps & QA segregation", () => {
  it("formatEgp preserves null as unavailable label and never fabricates zero (§2.1, §2.3)", () => {
    assert.equal(formatEgp(null, "ar"), "غير متاح");
    assert.equal(formatEgp(undefined, "en"), "Not available");
    assert.equal(formatEgp(0, "ar"), "0.00 ج.م");
    assert.equal(formatEgp(0, "en"), "EGP 0.00");
    assert.equal(formatEgp(1250.5, "ar"), "1,250.50 ج.م");
    assert.equal(formatEgp(1250.5, "en"), "EGP 1,250.50");
    assert.equal(formatEgp(-340.25, "ar"), "-340.25 ج.م");
    assert.equal(formatEgp(-340.25, "en"), "-EGP 340.25");
  });

  it("formatNumberBidi and formatPercentBidi format numbers and percentages cleanly", () => {
    assert.equal(formatNumberBidi(24711, "ar"), "24,711");
    assert.equal(formatPercentBidi(14.28, "ar", { signed: true }), "+14.3%");
    assert.equal(formatPercentBidi(-5.1, "en", { signed: true }), "-5.1%");
    assert.equal(formatPercentBidi(null, "ar"), "غير متاح");
  });

  it("normalizeUserErrorMessage never produces [object Object] for PostgREST plain error objects (§2.7)", () => {
    const postgrestObj = {
      code: "42703",
      message: "column special_order_requests.updated_at does not exist",
      details: null,
      hint: null,
    };
    const resAr = normalizeUserErrorMessage(postgrestObj, "ar");
    assert.ok(!resAr.message.includes("[object Object]"));
    assert.equal(resAr.isSchemaError, true);
    assert.equal(resAr.code, "42703");

    const emptyPlainObj = { foo: "bar" };
    const resEmpty = normalizeUserErrorMessage(emptyPlainObj, "ar");
    assert.ok(!resEmpty.message.includes("[object Object]"));

    const rlsError = { code: "42501", message: "new row violates row-level security policy" };
    const resRls = normalizeUserErrorMessage(rlsError, "ar");
    assert.equal(resRls.isPermissionDenied, true);
    assert.ok(resRls.message.includes("الصلاحية"));
  });

  it("localizeFinancialDataGap converts internal codes into human-readable Arabic & English (§2.1)", () => {
    const gapAr = localizeFinancialDataGap(
      { code: "no_product_costs", severity: "high", message: "No product costs recorded" },
      "ar",
    );
    assert.ok(!gapAr.title.includes("no_product_costs"));
    assert.equal(gapAr.diagnosticCode, "no_product_costs");
    assert.equal(gapAr.actionPath, "/admin/finance?tab=costs");

    const gapEn = localizeFinancialDataGap(
      { code: "pending_refunds_not_settled", severity: "medium" },
      "en",
    );
    assert.ok(gapEn.title.includes("Pending customer refunds"));
    assert.equal(gapEn.actionPath, "/admin/returns");
  });

  it("localizeAiCapabilityMeta hides raw RPC/tool names and provides task-oriented labels (§2.6, §4A)", () => {
    const metaAr = localizeAiCapabilityMeta("record_expense", "ar");
    assert.ok(!metaAr.title.includes("record_expense"));
    assert.equal(metaAr.requiresApproval, true);

    const metaRead = localizeAiCapabilityMeta("get_expiry_report", "en");
    assert.ok(!metaRead.title.includes("get_expiry_report"));
    assert.equal(metaRead.requiresApproval, false);
  });

  it("isSyntheticQaOrder detects QA / Workflow Test / Release Gate fixtures (§2.10)", () => {
    assert.equal(isSyntheticQaOrder({ customerName: "QA Workflow Test User" }), true);
    assert.equal(isSyntheticQaOrder({ note: "Release Gate verification order" }), true);
    assert.equal(isSyntheticQaOrder({ customerName: "أحمد محمد علي", note: "الاتصال قبل الوصول" }), false);
  });
});
