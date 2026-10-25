/**
 * posEngine.ts — Pure domain logic for the Pharmacy POS & Cashier Counter (`/admin/pos`).
 *
 * Enforces:
 *   • POS-GUARD-01: Empty-basket discount & checkout guard (discounts and payment
 *     submissions are rejected when the basket has 0 lines).
 *   • POS-RX-GATE-01: Walk-in sales containing prescription-required items require
 *     an explicit pharmacist verification / prescription reference before completion.
 *   • Pack / Strip unit-aware pricing & physical stock integer deduction.
 *   • Exact piastre-rounded insurance co-pay split (claimed + patient co-pay === netTotal).
 *   • Deterministic idempotency keys for `adjust_inventory` and `post_cash_entry`.
 */

export type PosSaleUnit = "pack" | "strip";
export type PosPaymentMethod = "cash" | "card" | "instapay" | "vodafone" | "insurance";

export interface PosBasketLine {
  productId: string;
  code: string;
  barcode: string;
  nameAr: string;
  nameEn: string;
  packPrice: number;
  availableStock: number;
  unit: PosSaleUnit;
  /** Number of strips per pack when selling by strip (default 1 for pack). */
  stripsPerPack: number;
  quantity: number;
  requiresPrescription: boolean;
  categoryName?: string;
  fefoLotCode?: string | null;
  fefoExpiryDate?: string | null;
}

export interface PosDiscountInput {
  percent: number;
  fixedAmount: number;
}

export interface PosInsuranceInput {
  enabled: boolean;
  carrier: string;
  claimRef: string;
  coveragePercent: number;
}

export interface PosTotals {
  lineCount: number;
  totalUnits: number;
  subtotal: number;
  discountAmount: number;
  netTotal: number;
  insuranceClaimAmount: number;
  patientCoPayAmount: number;
  requiresPrescription: boolean;
}

export type PosValidationCode =
  | "empty_basket"
  | "invalid_discount"
  | "stock_exceeded"
  | "prescription_reference_required"
  | "insurance_carrier_required"
  | "shift_required";

export interface PosValidationResult {
  ok: boolean;
  code?: PosValidationCode;
  messageAr?: string;
  messageEn?: string;
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Unit price for a basket line:
 * - "pack" -> packPrice
 * - "strip" -> packPrice / max(1, stripsPerPack)
 */
export function computeLineUnitPrice(line: Pick<PosBasketLine, "packPrice" | "unit" | "stripsPerPack">): number {
  const packPrice = Math.max(0, Number(line.packPrice) || 0);
  if (line.unit === "strip") {
    const divisor = Math.max(1, Math.trunc(Number(line.stripsPerPack) || 1));
    return roundMoney(packPrice / divisor);
  }
  return roundMoney(packPrice);
}

export function computeLineSubtotal(line: Pick<PosBasketLine, "packPrice" | "unit" | "stripsPerPack" | "quantity">): number {
  const qty = Math.max(0, Math.trunc(Number(line.quantity) || 0));
  return roundMoney(computeLineUnitPrice(line) * qty);
}

/**
 * Physical inventory in `inventory_state` is tracked in whole packs.
 * When selling strips, we compute the whole-pack deduction ceiling and
 * record the strip breakdown in the movement reason.
 */
export function computePackDeductionQuantity(line: Pick<PosBasketLine, "unit" | "stripsPerPack" | "quantity">): number {
  const qty = Math.max(0, Math.trunc(Number(line.quantity) || 0));
  if (qty === 0) return 0;
  if (line.unit === "strip") {
    const divisor = Math.max(1, Math.trunc(Number(line.stripsPerPack) || 1));
    return Math.ceil(qty / divisor);
  }
  return qty;
}

/**
 * POS-GUARD-01: Reject any non-zero discount when the basket is empty,
 * and reject discounts that exceed 100% or the basket subtotal.
 */
export function validatePosDiscount(
  basket: readonly PosBasketLine[],
  discount: PosDiscountInput,
): PosValidationResult {
  const pct = Number(discount.percent) || 0;
  const fixed = Number(discount.fixedAmount) || 0;

  if (basket.length === 0 && (pct > 0 || fixed > 0)) {
    return {
      ok: false,
      code: "empty_basket",
      messageAr: "أضف أصنافاً للفاتورة أولاً — لا يمكن تطبيق خصم والسلة فارغة.",
      messageEn: "Add items to the invoice first — cannot apply a discount to an empty basket.",
    };
  }

  if (pct < 0 || pct > 100 || fixed < 0) {
    return {
      ok: false,
      code: "invalid_discount",
      messageAr: "قيمة الخصم غير صالحة (النسبة يجب أن تكون بين 0% و 100%).",
      messageEn: "Invalid discount value (percentage must be between 0% and 100%).",
    };
  }

  const subtotal = roundMoney(basket.reduce((sum, line) => sum + computeLineSubtotal(line), 0));
  const computedDiscount = roundMoney((subtotal * pct) / 100 + fixed);
  if (basket.length > 0 && computedDiscount > subtotal) {
    return {
      ok: false,
      code: "invalid_discount",
      messageAr: "قيمة الخصم تتجاوز إجمالي الفاتورة.",
      messageEn: "Discount amount exceeds the basket subtotal.",
    };
  }

  return { ok: true };
}

export function computePosTotals(
  basket: readonly PosBasketLine[],
  discount: PosDiscountInput,
  insurance?: PosInsuranceInput,
): PosTotals {
  const lineCount = basket.length;
  const totalUnits = basket.reduce((sum, line) => sum + Math.max(0, Math.trunc(line.quantity)), 0);
  const subtotal = roundMoney(basket.reduce((sum, line) => sum + computeLineSubtotal(line), 0));

  const pct = Math.min(100, Math.max(0, Number(discount.percent) || 0));
  const fixed = Math.max(0, Number(discount.fixedAmount) || 0);
  const rawDiscount = lineCount === 0 ? 0 : roundMoney((subtotal * pct) / 100 + fixed);
  const discountAmount = Math.min(subtotal, rawDiscount);
  const netTotal = roundMoney(Math.max(0, subtotal - discountAmount));

  let insuranceClaimAmount = 0;
  if (insurance?.enabled && netTotal > 0) {
    const cov = Math.min(100, Math.max(0, Number(insurance.coveragePercent) || 0));
    insuranceClaimAmount = roundMoney((netTotal * cov) / 100);
  }
  const patientCoPayAmount = roundMoney(Math.max(0, netTotal - insuranceClaimAmount));
  const requiresPrescription = basket.some((line) => line.requiresPrescription);

  return {
    lineCount,
    totalUnits,
    subtotal,
    discountAmount,
    netTotal,
    insuranceClaimAmount,
    patientCoPayAmount,
    requiresPrescription,
  };
}

export function validatePosCheckout(params: {
  basket: readonly PosBasketLine[];
  discount: PosDiscountInput;
  rxReference: string;
  insurance?: PosInsuranceInput;
  openShiftId: string | null;
}): PosValidationResult {
  const { basket, discount, rxReference, insurance, openShiftId } = params;

  if (basket.length === 0) {
    return {
      ok: false,
      code: "empty_basket",
      messageAr: "السلة فارغة — أضف صنفاً واحداً على الأقل لإتمام البيع.",
      messageEn: "Basket is empty — add at least one item to complete the sale.",
    };
  }

  const discountCheck = validatePosDiscount(basket, discount);
  if (!discountCheck.ok) return discountCheck;

  for (const line of basket) {
    const neededPacks = computePackDeductionQuantity(line);
    if (neededPacks <= 0 || neededPacks > line.availableStock) {
      return {
        ok: false,
        code: "stock_exceeded",
        messageAr: `الكمية المطلوبة من (${line.nameAr || line.nameEn}) تتجاوز الرصيد المتاح (${line.availableStock} عبوة).`,
        messageEn: `Requested quantity for (${line.nameEn || line.nameAr}) exceeds available stock (${line.availableStock} packs).`,
      };
    }
  }

  const hasRx = basket.some((line) => line.requiresPrescription);
  if (hasRx && rxReference.trim().length < 3) {
    return {
      ok: false,
      code: "prescription_reference_required",
      messageAr: "تحتوي السلة على أصناف تستلزم وصفة طبية — يرجى إدخال مرجع الوصفة أو اسم الطبيب/موافقة الصيدلي.",
      messageEn: "Basket contains prescription-required items — please enter the prescription reference or pharmacist verification.",
    };
  }

  if (insurance?.enabled && insurance.carrier.trim().length < 2) {
    return {
      ok: false,
      code: "insurance_carrier_required",
      messageAr: "يرجى إدخال اسم شركة التأمين عند تفعيل التغطية التأمينية.",
      messageEn: "Please enter the insurance carrier name when insurance coverage is enabled.",
    };
  }

  if (!openShiftId) {
    return {
      ok: false,
      code: "shift_required",
      messageAr: "لا توجد وردية خزينة مفتوحة — افتح وردية خزينة أولاً لتسجيل المبيعات النقدية وحركة الكاشير.",
      messageEn: "No open cashier shift — please open a cash shift first to record counter sales.",
    };
  }

  return { ok: true };
}

export function buildPosStockIdempotencyKey(saleId: string, productId: string): string {
  return `pos-sale-${saleId.trim()}-${productId.trim()}`;
}

export function buildPosMovementReason(saleRef: string, line: PosBasketLine, rxReference?: string): string {
  const unitDetail =
    line.unit === "strip"
      ? `${line.quantity} strip(s) [1/${line.stripsPerPack} pack]`
      : `${line.quantity} pack(s)`;
  const lotSuffix = line.fefoLotCode ? ` | FEFO lot ${line.fefoLotCode}` : "";
  const rxSuffix = line.requiresPrescription && rxReference?.trim() ? ` | Rx: ${rxReference.trim()}` : "";
  return `POS sale ${saleRef}: ${unitDetail}${lotSuffix}${rxSuffix}`;
}
