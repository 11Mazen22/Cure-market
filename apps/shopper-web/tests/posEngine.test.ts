/**
 * Tests for the Pharmacy POS & Cashier Counter domain engine (`posEngine.ts`).
 *
 *   npm run test:shopper-web
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildPosMovementReason,
  buildPosStockIdempotencyKey,
  computeLineSubtotal,
  computeLineUnitPrice,
  computePackDeductionQuantity,
  computePosTotals,
  validatePosCheckout,
  validatePosDiscount,
  type PosBasketLine,
} from "../src/services/posEngine.ts";

const sampleLine: PosBasketLine = {
  productId: "prod-panadol-1",
  code: "1001",
  barcode: "6223001001",
  nameAr: "بنادول إكسترا",
  nameEn: "Panadol Extra",
  packPrice: 60,
  availableStock: 10,
  unit: "pack",
  stripsPerPack: 2,
  quantity: 2,
  requiresPrescription: false,
};

test("POS-GUARD-01: applying a discount to an empty basket is rejected", () => {
  const pctAttempt = validatePosDiscount([], { percent: 10, fixedAmount: 0 });
  assert.equal(pctAttempt.ok, false);
  assert.equal(pctAttempt.code, "empty_basket");

  const fixedAttempt = validatePosDiscount([], { percent: 0, fixedAmount: 15 });
  assert.equal(fixedAttempt.ok, false);
  assert.equal(fixedAttempt.code, "empty_basket");

  const zeroDiscountOnEmpty = validatePosDiscount([], { percent: 0, fixedAmount: 0 });
  assert.equal(zeroDiscountOnEmpty.ok, true);
});

test("pack and strip unit pricing and pack deduction ceiling work deterministically", () => {
  assert.equal(computeLineUnitPrice(sampleLine), 60);
  assert.equal(computeLineSubtotal(sampleLine), 120);
  assert.equal(computePackDeductionQuantity(sampleLine), 2);

  const stripLine: PosBasketLine = {
    ...sampleLine,
    unit: "strip",
    stripsPerPack: 3,
    quantity: 4, // 4 strips out of 3-strip pack -> 2 packs physical ceiling
  };
  assert.equal(computeLineUnitPrice(stripLine), 20);
  assert.equal(computeLineSubtotal(stripLine), 80);
  assert.equal(computePackDeductionQuantity(stripLine), 2);
});

test("computePosTotals splits insurance claim and patient co-pay without rounding drift", () => {
  const totals = computePosTotals(
    [sampleLine],
    { percent: 10, fixedAmount: 0 },
    { enabled: true, carrier: "AXA", claimRef: "CLM-100", coveragePercent: 80 },
  );
  assert.equal(totals.subtotal, 120);
  assert.equal(totals.discountAmount, 12);
  assert.equal(totals.netTotal, 108);
  assert.equal(totals.insuranceClaimAmount, 86.4);
  assert.equal(totals.patientCoPayAmount, 21.6);
  assert.equal(totals.insuranceClaimAmount + totals.patientCoPayAmount, totals.netTotal);
});

test("POS-RX-GATE-01: checkout requires a prescription reference when any line requires prescription", () => {
  const rxLine: PosBasketLine = { ...sampleLine, requiresPrescription: true };

  const blocked = validatePosCheckout({
    basket: [rxLine],
    discount: { percent: 0, fixedAmount: 0 },
    rxReference: "",
    openShiftId: "shift-1",
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, "prescription_reference_required");

  const allowed = validatePosCheckout({
    basket: [rxLine],
    discount: { percent: 0, fixedAmount: 0 },
    rxReference: "RX-DR-AHMED-992",
    openShiftId: "shift-1",
  });
  assert.equal(allowed.ok, true);
});

test("checkout validates open shift, stock availability, and idempotency keys", () => {
  const noShift = validatePosCheckout({
    basket: [sampleLine],
    discount: { percent: 0, fixedAmount: 0 },
    rxReference: "",
    openShiftId: null,
  });
  assert.equal(noShift.ok, false);
  assert.equal(noShift.code, "shift_required");

  const overStock = validatePosCheckout({
    basket: [{ ...sampleLine, quantity: 25 }],
    discount: { percent: 0, fixedAmount: 0 },
    rxReference: "",
    openShiftId: "shift-1",
  });
  assert.equal(overStock.ok, false);
  assert.equal(overStock.code, "stock_exceeded");

  assert.equal(
    buildPosStockIdempotencyKey("sale-abc", "prod-1"),
    "pos-sale-sale-abc-prod-1",
  );
  const reason = buildPosMovementReason("POS-101", { ...sampleLine, fefoLotCode: "LOT-2027" }, "RX-1");
  assert.ok(reason.includes("POS-101"));
  assert.ok(reason.includes("LOT-2027"));
});
