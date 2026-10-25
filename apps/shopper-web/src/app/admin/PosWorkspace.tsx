/**
 * PosWorkspace.tsx — Pharmacy POS & Cashier Counter (`/admin/pos`).
 *
 * Connects walk-in counter sales to Cure Market's audited backend primitives:
 *   • Barcode / code / Arabic & English product lookup (`useCatalog`)
 *   • Pack / Strip unit-aware pricing and physical pack deduction (`posEngine.ts`)
 *   • Live FEFO batch allocation preview (`allocate_batches_fefo` RPC)
 *   • Empty-basket discount & checkout guard (`POS-GUARD-01`)
 *   • Prescription verification gate (`POS-RX-GATE-01`)
 *   • Hold / Resume multiple walk-in baskets
 *   • Audited stock deduction (`adjust_inventory`), cashier shift ledger entry
 *     (`post_cash_entry`), and insurance co-pay claim recording (`record_insurance_claim`)
 *   • Thermal (80mm / 58mm) & A4 receipt preview and printing
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArchiveBoxIcon,
  ArrowPathIcon,
  BanknotesIcon,
  CalculatorIcon,
  ClockIcon,
  CreditCardIcon,
  ExclamationTriangleIcon,
  PauseCircleIcon,
  PlayCircleIcon,
  PlusIcon,
  PrinterIcon,
  QrCodeIcon,
  ShieldCheckIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useCatalog } from "../../contexts/CatalogContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantBrandName } from "../../config/merchantConfig";
import { getSupabaseClient } from "../../lib/supabaseClient";
import { adjustStock } from "../../services/inventoryOpsApi";
import {
  listOpenCashShifts,
  openCashShift,
  postCashEntry,
} from "../../services/financialApi";
import {
  egpToPiastres,
  recordInsuranceClaim,
} from "../../services/erpApi";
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
  type PosDiscountInput,
  type PosInsuranceInput,
  type PosPaymentMethod,
} from "../../services/posEngine";
import {
  AdminErrorBanner,
  AdminMetricCard,
  AdminSectionCard,
  AdminUnauthorized,
  BdiValue,
} from "./adminShared";
import { formatEgp, normalizeUserErrorMessage } from "../../lib/adminFormatting";
import { cn } from "../components/UI";

const HELD_SALES_STORAGE_KEY = "curemarket_pos_held_sales_v1";

interface HeldSaleRecord {
  id: string;
  label: string;
  heldAt: string;
  basket: PosBasketLine[];
  discount: PosDiscountInput;
  rxReference: string;
}

interface CompletedReceipt {
  saleId: string;
  saleRef: string;
  completedAt: string;
  cashierName: string;
  shiftId: string;
  paymentMethod: PosPaymentMethod;
  lines: PosBasketLine[];
  subtotal: number;
  discountAmount: number;
  netTotal: number;
  insuranceCarrier: string | null;
  insuranceClaimAmount: number;
  patientCoPayAmount: number;
  rxReference: string | null;
}

function formatMoney(value: number, lang: "ar" | "en"): string {
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export default function PosWorkspace() {
  const { user } = useAuth();
  const { products, refreshCatalog } = useCatalog();
  const { lang } = useLanguage();
  const userRole = user?.role ?? "customer";
  const authorized = ["admin", "manager", "pharmacist"].includes(userRole);
  const canOpenShift = ["admin", "manager"].includes(userRole);

  // ── Cashier shift state ────────────────────────────────────
  const [openShifts, setOpenShifts] = useState<
    Array<{ id: string; branch_id: string | null; opened_at: string; opening_cash: number; status: string }>
  >([]);
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [shiftsLoading, setShiftsLoading] = useState(true);
  const [openingCashInput, setOpeningCashInput] = useState("0");
  const [openingShiftBusy, setOpeningShiftBusy] = useState(false);

  // ── Search & basket state ──────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [basket, setBasket] = useState<PosBasketLine[]>([]);
  const [discountPercentInput, setDiscountPercentInput] = useState("0");
  const [discountFixedInput, setDiscountFixedInput] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("cash");
  const [rxReference, setRxReference] = useState("");
  const [customerNote, setCustomerNote] = useState("");

  // ── Insurance co-pay state ─────────────────────────────────
  const [insuranceEnabled, setInsuranceEnabled] = useState(false);
  const [insuranceCarrier, setInsuranceCarrier] = useState("");
  const [insuranceClaimRef, setInsuranceClaimRef] = useState("");
  const [insuranceCoverageInput, setInsuranceCoverageInput] = useState("80");

  // ── Held baskets & execution state ─────────────────────────
  const [heldSales, setHeldSales] = useState<HeldSaleRecord[]>([]);
  const [guardBanner, setGuardBanner] = useState<string>("");
  const [fefoLoadingProductId, setFefoLoadingProductId] = useState<string | null>(null);
  const [submittingSale, setSubmittingSale] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<CompletedReceipt | null>(null);
  const [receiptPaperWidth, setReceiptPaperWidth] = useState<"80mm" | "58mm" | "a4">("80mm");

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // ── Load open cash shifts ──────────────────────────────────
  const loadShifts = useCallback(async () => {
    setShiftsLoading(true);
    try {
      const list = await listOpenCashShifts();
      setOpenShifts(list);
      setSelectedShiftId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      // Non-managers may not have direct cash_shifts read access if scoped; handle cleanly.
      setOpenShifts([]);
    } finally {
      setShiftsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  // ── Held sales persistence ─────────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(HELD_SALES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as HeldSaleRecord[];
        if (Array.isArray(parsed)) setHeldSales(parsed);
      }
    } catch {
      // Ignore corrupt localStorage
    }
  }, []);

  const persistHeldSales = useCallback((next: HeldSaleRecord[]) => {
    setHeldSales(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(HELD_SALES_STORAGE_KEY, JSON.stringify(next));
    }
  }, []);

  // ── Product search & barcode matching ──────────────────────
  const matchingProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products.filter((p) => (p.stock ?? 0) > 0).slice(0, 12);
    return products
      .filter((p) => {
        const code = String(p.code ?? "").toLowerCase();
        const barcode = String((p as { barcode?: string }).barcode ?? "").toLowerCase();
        const ar = String(p.nameAr ?? p.name ?? "").toLowerCase();
        const en = String(p.nameEn ?? "").toLowerCase();
        const cat = String(p.category ?? "").toLowerCase();
        return (
          code.includes(q) ||
          barcode.includes(q) ||
          ar.includes(q) ||
          en.includes(q) ||
          cat.includes(q)
        );
      })
      .slice(0, 16);
  }, [products, searchQuery]);

  // ── Add product to basket ──────────────────────────────────
  const addProductToBasket = useCallback(
    (product: (typeof products)[number]) => {
      const available = Math.max(0, Number(product.stock ?? 0));
      if (available <= 0) {
        toast.error(
          lang === "ar"
            ? `الصنف (${product.nameAr || product.name}) غير متوفر بالمخزون حالياً.`
            : `Item (${product.nameEn || product.name}) is currently out of stock.`,
        );
        return;
      }

      setGuardBanner("");
      const catText = `${product.category ?? ""} ${product.nameAr ?? ""} ${product.nameEn ?? ""}`.toLowerCase();
      const inferredRx =
        Boolean((product as { requiresPrescription?: boolean }).requiresPrescription) ||
        catText.includes("مضاد حيوي") ||
        catText.includes("antibiotic") ||
        catText.includes("وصفة");

      setBasket((prev) => {
        const existingIndex = prev.findIndex((item) => item.productId === String(product.id));
        if (existingIndex >= 0) {
          const existing = prev[existingIndex];
          const nextQty = existing.quantity + 1;
          const neededPacks = computePackDeductionQuantity({
            ...existing,
            quantity: nextQty,
          });
          if (neededPacks > available) {
            toast.error(
              lang === "ar"
                ? `الرصيد المتاح (${available} عبوة) لا يكفي لزيادة الكمية.`
                : `Available stock (${available} packs) is insufficient.`,
            );
            return prev;
          }
          const copy = [...prev];
          copy[existingIndex] = { ...existing, quantity: nextQty };
          return copy;
        }

        return [
          ...prev,
          {
            productId: String(product.id),
            code: String(product.code ?? ""),
            barcode: String((product as { barcode?: string }).barcode ?? product.code ?? ""),
            nameAr: product.nameAr || product.name || "",
            nameEn: product.nameEn || product.name || "",
            packPrice: Number(product.price) || 0,
            availableStock: available,
            unit: "pack",
            stripsPerPack: 1,
            quantity: 1,
            requiresPrescription: inferredRx,
            categoryName: product.category,
          },
        ];
      });
    },
    [lang],
  );

  // Barcode Enter shortcut
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && searchQuery.trim()) {
      e.preventDefault();
      const q = searchQuery.trim().toLowerCase();
      const exactMatch =
        matchingProducts.find(
          (p) =>
            String(p.code ?? "").toLowerCase() === q ||
            String((p as { barcode?: string }).barcode ?? "").toLowerCase() === q,
        ) ?? (matchingProducts.length === 1 ? matchingProducts[0] : null);

      if (exactMatch) {
        addProductToBasket(exactMatch);
        setSearchQuery("");
      }
    }
  };

  // ── Preview FEFO lot for a basket line ─────────────────────
  const handlePreviewFefo = async (productId: string, neededPacks: number) => {
    setFefoLoadingProductId(productId);
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.rpc("allocate_batches_fefo", {
        p_product_id: productId,
        p_quantity: Math.max(1, neededPacks),
      });
      if (error) throw new Error(error.message);
      const raw = (data ?? {}) as {
        allocations?: Array<{ lot_code?: string; expiry_date?: string; quantity?: number }>;
      };
      const firstLot = raw.allocations?.[0];
      if (!firstLot) {
        toast.info(
          lang === "ar"
            ? "لا توجد تشغيلات مسجلة لهذا الصنف — سيتم الصرف من الرصيد العام."
            : "No batch lots recorded for this item — dispensing from general stock.",
        );
        return;
      }
      setBasket((prev) =>
        prev.map((line) =>
          line.productId === productId
            ? {
                ...line,
                fefoLotCode: firstLot.lot_code ?? null,
                fefoExpiryDate: firstLot.expiry_date ?? null,
              }
            : line,
        ),
      );
      toast.success(
        lang === "ar"
          ? `أولوية الصرف FEFO: تشغيلة ${firstLot.lot_code} (صلاحية ${firstLot.expiry_date ?? "غير محدد"})`
          : `FEFO pick priority: Lot ${firstLot.lot_code} (Exp ${firstLot.expiry_date ?? "N/A"})`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "FEFO lookup failed");
    } finally {
      setFefoLoadingProductId(null);
    }
  };

  // ── Discount & Totals ──────────────────────────────────────
  const discount: PosDiscountInput = useMemo(
    () => ({
      percent: Number(discountPercentInput) || 0,
      fixedAmount: Number(discountFixedInput) || 0,
    }),
    [discountFixedInput, discountPercentInput],
  );

  const insurance: PosInsuranceInput = useMemo(
    () => ({
      enabled: insuranceEnabled || paymentMethod === "insurance",
      carrier: insuranceCarrier,
      claimRef: insuranceClaimRef,
      coveragePercent: Number(insuranceCoverageInput) || 0,
    }),
    [insuranceCarrier, insuranceClaimRef, insuranceCoverageInput, insuranceEnabled, paymentMethod],
  );

  const totals = useMemo(
    () => computePosTotals(basket, discount, insurance),
    [basket, discount, insurance],
  );

  // Enforce POS-GUARD-01 when user attempts to apply discount on empty basket
  const handleApplyDiscountChange = (type: "percent" | "fixed", rawValue: string) => {
    const numeric = Number(rawValue) || 0;
    if (basket.length === 0 && numeric > 0) {
      const check = validatePosDiscount([], {
        percent: type === "percent" ? numeric : 0,
        fixedAmount: type === "fixed" ? numeric : 0,
      });
      const msg = lang === "ar" ? check.messageAr! : check.messageEn!;
      setGuardBanner(msg);
      toast.error(msg);
      if (type === "percent") setDiscountPercentInput("0");
      else setDiscountFixedInput("0");
      return;
    }
    setGuardBanner("");
    if (type === "percent") setDiscountPercentInput(rawValue);
    else setDiscountFixedInput(rawValue);
  };

  // ── Hold / Resume basket ───────────────────────────────────
  const handleHoldCurrentBasket = () => {
    if (basket.length === 0) {
      toast.error(
        lang === "ar" ? "السلة فارغة — لا يوجد بيع لتعليقه." : "Basket is empty — nothing to hold.",
      );
      return;
    }
    const record: HeldSaleRecord = {
      id: `hold-${Date.now()}`,
      label:
        customerNote.trim() ||
        (lang === "ar" ? `فاتورة معلقة #${heldSales.length + 1}` : `Held Sale #${heldSales.length + 1}`),
      heldAt: new Date().toISOString(),
      basket,
      discount,
      rxReference,
    };
    persistHeldSales([record, ...heldSales]);
    setBasket([]);
    setDiscountPercentInput("0");
    setDiscountFixedInput("0");
    setRxReference("");
    setCustomerNote("");
    toast.success(
      lang === "ar" ? "تم تعليق الفاتورة بنجاح." : "Sale held successfully.",
    );
  };

  const handleResumeHeldSale = (record: HeldSaleRecord) => {
    setBasket(record.basket);
    setDiscountPercentInput(String(record.discount.percent));
    setDiscountFixedInput(String(record.discount.fixedAmount));
    setRxReference(record.rxReference);
    persistHeldSales(heldSales.filter((h) => h.id !== record.id));
    toast.success(
      lang === "ar" ? `تم استئناف: ${record.label}` : `Resumed: ${record.label}`,
    );
  };

  // ── Open shift inline ──────────────────────────────────────
  const handleOpenShift = async () => {
    setOpeningShiftBusy(true);
    try {
      const openingAmount = Math.max(0, Number(openingCashInput) || 0);
      const shiftId = await openCashShift({
        openingCash: openingAmount,
        note: "Opened from POS Workspace",
      });
      await loadShifts();
      setSelectedShiftId(shiftId);
      toast.success(
        lang === "ar"
          ? "تم فتح وردية الخزينة بنجاح."
          : "Cashier shift opened successfully.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open shift");
    } finally {
      setOpeningShiftBusy(false);
    }
  };

  // ── Complete POS Sale (Audited Backend Execution) ──────────
  const handleCompleteSale = async () => {
    setGuardBanner("");
    const validation = validatePosCheckout({
      basket,
      discount,
      rxReference,
      insurance,
      openShiftId: selectedShiftId,
    });

    if (!validation.ok) {
      const msg = lang === "ar" ? validation.messageAr! : validation.messageEn!;
      setGuardBanner(msg);
      toast.error(msg);
      return;
    }

    const saleId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const saleRef = `POS-${saleId.slice(0, 8).toUpperCase()}`;

    setSubmittingSale(true);
    try {
      // 1. Deduct physical stock for each basket line via audited adjust_inventory RPC
      for (const line of basket) {
        const packDeduction = computePackDeductionQuantity(line);
        await adjustStock({
          productId: line.productId,
          delta: -packDeduction,
          reason: buildPosMovementReason(saleRef, line, rxReference),
          idempotencyKey: buildPosStockIdempotencyKey(saleId, line.productId),
        });
      }

      // 2. Post the collected sale amount to the open cashier shift via post_cash_entry RPC
      const collectedAmount = insurance.enabled ? totals.patientCoPayAmount : totals.netTotal;
      if (collectedAmount > 0 && selectedShiftId) {
        await postCashEntry({
          shiftId: selectedShiftId,
          kind: "sale",
          amount: collectedAmount,
          method: paymentMethod === "insurance" ? "cash" : paymentMethod,
          reference: saleRef,
          note:
            [
              `POS walk-in sale (${basket.length} items)`,
              customerNote.trim(),
              rxReference.trim() ? `Rx: ${rxReference.trim()}` : "",
            ]
              .filter(Boolean)
              .join(" | ") || null,
        });
      }

      // 3. If insurance co-pay is active and claimed amount > 0, record audited insurance claim
      if (insurance.enabled && totals.insuranceClaimAmount > 0) {
        await recordInsuranceClaim({
          carrier: insurance.carrier.trim(),
          claimedAmount: egpToPiastres(totals.insuranceClaimAmount),
          claimRef: insurance.claimRef.trim() || saleRef,
          note: `POS co-pay sale ${saleRef} (Net EGP ${totals.netTotal}, Patient Co-Pay EGP ${totals.patientCoPayAmount})`,
        });
      }

      const receipt: CompletedReceipt = {
        saleId,
        saleRef,
        completedAt: new Date().toISOString(),
        cashierName: user?.fullName || user?.username || "Pharmacist",
        shiftId: selectedShiftId!,
        paymentMethod,
        lines: [...basket],
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        netTotal: totals.netTotal,
        insuranceCarrier: insurance.enabled ? insurance.carrier.trim() : null,
        insuranceClaimAmount: totals.insuranceClaimAmount,
        patientCoPayAmount: totals.patientCoPayAmount,
        rxReference: rxReference.trim() || null,
      };

      setLastReceipt(receipt);
      setBasket([]);
      setDiscountPercentInput("0");
      setDiscountFixedInput("0");
      setRxReference("");
      setCustomerNote("");
      void refreshCatalog();

      toast.success(
        lang === "ar"
          ? `تم تسجيل فاتورة الكاشير (${saleRef}) وخصم المخزون بنجاح.`
          : `POS sale (${saleRef}) recorded and stock updated successfully.`,
      );
    } catch (err) {
      const msg = normalizeUserErrorMessage(err, lang).message;
      setGuardBanner(msg);
      toast.error(msg);
    } finally {
      setSubmittingSale(false);
    }
  };

  if (!authorized) return <AdminUnauthorized lang={lang} />;

  return (
    <div className="space-y-6">
      {/* Top KPI strip */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <AdminMetricCard
          label={lang === "ar" ? "حالة وردية الكاشير" : "Cashier shift status"}
          value={
            selectedShiftId
              ? lang === "ar"
                ? "وردية مفتوحة"
                : "Shift Open"
              : lang === "ar"
                ? "غير مفتوحة"
                : "No Open Shift"
          }
          note={
            selectedShiftId
              ? `#${selectedShiftId.slice(0, 8)}`
              : lang === "ar"
                ? "افتح وردية لتسجيل المبيعات"
                : "Open a shift to post sales"
          }
          icon={BanknotesIcon}
          tone={selectedShiftId ? "emerald" : "amber"}
        />
        <AdminMetricCard
          label={lang === "ar" ? "أصناف السلة الحالية" : "Current basket lines"}
          value={`${totals.lineCount} (${totals.totalUnits})`}
          note={
            totals.requiresPrescription
              ? lang === "ar"
                ? "تتضمن أصنافاً تستلزم وصفة طبية"
                : "Contains prescription-required items"
              : lang === "ar"
                ? "جاهزة للصرف المباشر"
                : "Ready for counter dispensing"
          }
          icon={ArchiveBoxIcon}
          tone={totals.requiresPrescription ? "amber" : "teal"}
        />
        <AdminMetricCard
          label={lang === "ar" ? "صافي الفاتورة المستحق" : "Net payable total"}
          value={formatEgp(totals.patientCoPayAmount, lang)}
          note={
            insurance.enabled && totals.insuranceClaimAmount > 0
              ? lang === "ar"
                ? `مطالبة التأمين: ${formatEgp(totals.insuranceClaimAmount, lang)}`
                : `Insurance claim: ${formatEgp(totals.insuranceClaimAmount, lang)}`
              : lang === "ar"
                ? `إجمالي قبل الخصم: ${formatEgp(totals.subtotal, lang)}`
                : `Subtotal before discount: ${formatEgp(totals.subtotal, lang)}`
          }
          icon={CalculatorIcon}
          tone="sky"
        />
        <AdminMetricCard
          label={lang === "ar" ? "فواتير معلقة (Hold)" : "Held sales"}
          value={heldSales.length}
          note={
            lang === "ar"
              ? "محفوظة للاستئناف السريع"
              : "Saved for one-click resume"
          }
          icon={PauseCircleIcon}
        />
      </div>

      {guardBanner && <AdminErrorBanner message={guardBanner} />}

      {/* Cashier shift bar */}
      <AdminSectionCard
        eyebrow={lang === "ar" ? "ربط الخزينة والورديات" : "Cashier shift linkage"}
        title={lang === "ar" ? "الوردية النشطة لنقطة البيع" : "Active POS cashier shift"}
        description={
          lang === "ar"
            ? "كل عملية بيع بالكاونتر تُسجّل في دفتر حركات المخزون وتُرحّل مباشرة إلى وردية الخزينة المفتوحة."
            : "Every counter sale writes to the audited stock movement ledger and posts directly to the open cash shift."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadShifts()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <ArrowPathIcon className={cn("h-4 w-4", shiftsLoading && "animate-spin")} />
              {lang === "ar" ? "تحديث الورديات" : "Refresh Shifts"}
            </button>
            <Link
              to="/admin/finance"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 text-xs font-black text-teal-800 hover:bg-teal-100"
            >
              {lang === "ar" ? "إدارة وتقفيل الورديات" : "Shift Reconciliation"}
            </Link>
          </div>
        }
      >
        {openShifts.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-black text-slate-600">
              {lang === "ar" ? "الوردية المختارة:" : "Selected shift:"}
            </label>
            <select
              value={selectedShiftId ?? ""}
              onChange={(e) => setSelectedShiftId(e.target.value || null)}
              className="admin-input h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800"
            >
              {openShifts.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.id.slice(0, 8)} — {lang === "ar" ? "عهدة افتتاحية:" : "Opening:"} {s.opening_cash} EGP
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex items-center gap-2.5 text-sm font-bold text-amber-900">
              <ExclamationTriangleIcon className="h-5 w-5 shrink-0 text-amber-600" />
              <span>
                {lang === "ar"
                  ? "لا توجد وردية خزينة مفتوحة حالياً. افتح وردية جديدة لبدء تحصيل مبيعات الكاونتر."
                  : "No open cashier shift found. Open a new shift to begin recording counter sales."}
              </span>
            </div>
            {canOpenShift && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={openingCashInput}
                  onChange={(e) => setOpeningCashInput(e.target.value)}
                  placeholder="Opening cash (EGP)"
                  className="admin-input h-10 w-36 rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold text-slate-800"
                />
                <button
                  type="button"
                  disabled={openingShiftBusy}
                  onClick={() => void handleOpenShift()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-black text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  <PlusIcon className="h-4 w-4" />
                  {openingShiftBusy
                    ? lang === "ar"
                      ? "جارٍ الفتح..."
                      : "Opening..."
                    : lang === "ar"
                      ? "فتح وردية الآن"
                      : "Open Shift Now"}
                </button>
              </div>
            )}
          </div>
        )}
      </AdminSectionCard>

      {/* Main 2-column POS layout */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left column: Fast catalog & barcode lookup + Held sales */}
        <div className="space-y-6 xl:col-span-5">
          <AdminSectionCard
            eyebrow={lang === "ar" ? "الماسح الضوئي والكتالوج" : "Barcode scanner & catalog"}
            title={lang === "ar" ? "بحث وإضافة سريعة للسلة" : "Fast item lookup"}
            description={
              lang === "ar"
                ? "امسح الباركود واضغط Enter للإضافة الفورية، أو ابحث بالاسم العربي/الإنجليزي أو الكود."
                : "Scan barcode + Enter for instant add, or search by Arabic/English name or code."
            }
          >
            <div className="relative">
              <QrCodeIcon className="pointer-events-none absolute start-3.5 top-3.5 h-5 w-5 text-teal-600" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={
                  lang === "ar"
                    ? "امسح الباركود أو اكتب اسم الدواء (ثم اضغط Enter)..."
                    : "Scan barcode or type medication name (press Enter)..."
                }
                className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 ps-11 pe-4 text-sm font-bold text-slate-900 outline-none transition-colors focus:border-teal-500 focus:bg-white"
              />
            </div>

            <div className="mt-4 max-h-[28rem] space-y-2 overflow-y-auto pe-1">
              {matchingProducts.map((product) => {
                const stock = Number(product.stock ?? 0);
                return (
                  <div
                    key={product.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-3 transition-colors hover:border-teal-300"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-black text-slate-900">
                        {lang === "ar" ? product.nameAr || product.name : product.nameEn || product.name}
                      </p>
                      <p className="mt-0.5 text-xs font-semibold text-slate-500" dir="ltr">
                        #{product.code} · EGP {formatMoney(Number(product.price) || 0, "en")} ·{" "}
                        <span className={cn(stock > 0 ? "text-emerald-700" : "text-rose-600")}>
                          {stock} {lang === "ar" ? "عبوة" : "in stock"}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={stock <= 0}
                      onClick={() => addProductToBasket(product)}
                      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-black text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <PlusIcon className="h-4 w-4" />
                      {lang === "ar" ? "إضافة" : "Add"}
                    </button>
                  </div>
                );
              })}
            </div>
          </AdminSectionCard>

          {/* Held sales drawer */}
          {heldSales.length > 0 && (
            <AdminSectionCard
              eyebrow={lang === "ar" ? "الفواتير المعلقة" : "Suspended baskets"}
              title={lang === "ar" ? "استئناف فاتورة معلقة" : "Resume held sale"}
            >
              <div className="space-y-2">
                {heldSales.map((held) => (
                  <div
                    key={held.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-black text-slate-900">{held.label}</p>
                      <p className="text-xs font-semibold text-slate-500">
                        {held.basket.length} {lang === "ar" ? "أصناف" : "items"} ·{" "}
                        {new Date(held.heldAt).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-EG")}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleResumeHeldSale(held)}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-black text-white hover:bg-teal-800"
                      >
                        <PlayCircleIcon className="h-4 w-4" />
                        {lang === "ar" ? "استئناف" : "Resume"}
                      </button>
                      <button
                        type="button"
                        onClick={() => persistHeldSales(heldSales.filter((h) => h.id !== held.id))}
                        className="inline-flex items-center rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                        aria-label="Delete held sale"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </AdminSectionCard>
          )}
        </div>

        {/* Right column: Active Basket, Unit Conversion, FEFO, Discount Guard, Payment & Checkout */}
        <div className="space-y-6 xl:col-span-7">
          <AdminSectionCard
            eyebrow={lang === "ar" ? "سلة الكاشير والفاتورة" : "Counter basket & invoice"}
            title={lang === "ar" ? "الأصناف المختارة للصرف" : "Active POS basket"}
            actions={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleHoldCurrentBasket}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 text-xs font-black text-amber-800 hover:bg-amber-100"
                >
                  <PauseCircleIcon className="h-4 w-4" />
                  {lang === "ar" ? "تعليق الفاتورة (Hold)" : "Hold Sale"}
                </button>
                {basket.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBasket([]);
                      setDiscountPercentInput("0");
                      setDiscountFixedInput("0");
                      setGuardBanner("");
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-black text-rose-700 hover:bg-rose-100"
                  >
                    <TrashIcon className="h-4 w-4" />
                    {lang === "ar" ? "إفراغ السلة" : "Clear"}
                  </button>
                )}
              </div>
            }
          >
            {basket.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center">
                <QrCodeIcon className="mx-auto h-10 w-10 text-slate-400" />
                <p className="mt-2 text-sm font-black text-slate-700">
                  {lang === "ar"
                    ? "السلة فارغة — امسح باركود الصنف أو اختره من القائمة الجانبية"
                    : "Basket is empty — scan an item barcode or pick from the catalog list"}
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-500">
                  {lang === "ar"
                    ? "ملاحظة: لا يُسمح بتطبيق خصم أو تحصيل دفعة والسلة فارغة (حماية POS-GUARD-01)."
                    : "Note: Discounts and payment checkout are locked while the basket is empty (POS-GUARD-01)."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {basket.map((line, idx) => {
                  const unitPrice = computeLineUnitPrice(line);
                  const lineTotal = computeLineSubtotal(line);
                  const packDeduction = computePackDeductionQuantity(line);

                  return (
                    <div
                      key={line.productId}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-black text-slate-900">
                              {lang === "ar" ? line.nameAr : line.nameEn}
                            </span>
                            {line.requiresPrescription && (
                              <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[10px] font-black text-amber-900">
                                {lang === "ar" ? "يستلزم وصفة طبية (Rx)" : "Rx Required"}
                              </span>
                            )}
                            {line.fefoLotCode && (
                              <span className="rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-[10px] font-black text-teal-800">
                                FEFO: {line.fefoLotCode} ({line.fefoExpiryDate ?? "—"})
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs font-semibold text-slate-500" dir="ltr">
                            #{line.code} · {lang === "ar" ? "سعر العبوة:" : "Pack:"} EGP{" "}
                            {formatMoney(line.packPrice, "en")} ·{" "}
                            {lang === "ar" ? "سعر الوحدة:" : "Unit:"} EGP {formatMoney(unitPrice, "en")} ·{" "}
                            {lang === "ar" ? "خصم مخزني:" : "Stock deduction:"} {packDeduction}{" "}
                            {lang === "ar" ? "عبوة" : "pack(s)"}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-sm font-black text-teal-800" dir="ltr">
                            EGP {formatMoney(lineTotal, "en")}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setBasket((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                            aria-label="Remove line"
                          >
                            <TrashIcon className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Controls row: unit (pack/strip), strips per pack, quantity, Rx toggle, FEFO button */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5">
                        <select
                          value={line.unit}
                          onChange={(e) => {
                            const nextUnit = e.target.value as "pack" | "strip";
                            setBasket((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      unit: nextUnit,
                                      stripsPerPack: nextUnit === "strip" ? Math.max(2, item.stripsPerPack) : 1,
                                    }
                                  : item,
                              ),
                            );
                          }}
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700"
                        >
                          <option value="pack">{lang === "ar" ? "عبوة كاملة (Pack)" : "Full Pack"}</option>
                          <option value="strip">{lang === "ar" ? "شريط / وحدة فرعية (Strip)" : "Strip / Sub-unit"}</option>
                        </select>

                        {line.unit === "strip" && (
                          <div className="flex items-center gap-1 text-xs font-bold text-slate-600">
                            <span>{lang === "ar" ? "شرائط/عبوة:" : "Strips/pack:"}</span>
                            <input
                              type="number"
                              min={1}
                              max={20}
                              dir="ltr"
                              value={line.stripsPerPack}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                                setBasket((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, stripsPerPack: val } : item,
                                  ),
                                );
                              }}
                              className="h-9 w-16 rounded-lg border border-slate-200 bg-white px-2 text-center text-xs font-black"
                            />
                          </div>
                        )}

                        <div className="flex items-center gap-1 text-xs font-bold text-slate-600">
                          <span>{lang === "ar" ? "الكمية:" : "Qty:"}</span>
                          <input
                            type="number"
                            min={1}
                            dir="ltr"
                            value={line.quantity}
                            onChange={(e) => {
                              const val = Math.max(1, Math.trunc(Number(e.target.value) || 1));
                              setBasket((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, quantity: val } : item,
                                ),
                              );
                            }}
                            className="h-9 w-16 rounded-lg border border-slate-200 bg-white px-2 text-center text-xs font-black"
                          />
                        </div>

                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700">
                          <input
                            type="checkbox"
                            checked={line.requiresPrescription}
                            onChange={(e) =>
                              setBasket((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, requiresPrescription: e.target.checked }
                                    : item,
                                ),
                              )
                            }
                          />
                          <span>{lang === "ar" ? "يتطلب وصفة" : "Rx Item"}</span>
                        </label>

                        <button
                          type="button"
                          disabled={fefoLoadingProductId === line.productId}
                          onClick={() => void handlePreviewFefo(line.productId, packDeduction)}
                          className="ms-auto inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-black text-teal-800 hover:bg-teal-100"
                        >
                          <ClockIcon className="h-3.5 w-3.5" />
                          {lang === "ar" ? "معاينة تشغيلة FEFO" : "FEFO Lot Preview"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Prescription Verification Input when any line is Rx */}
            {totals.requiresPrescription && (
              <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50/90 p-4">
                <div className="flex items-center gap-2 text-sm font-black text-amber-900">
                  <ShieldCheckIcon className="h-5 w-5 text-amber-700" />
                  <span>
                    {lang === "ar"
                      ? "بوابة أمان الوصفات الطبية (POS-RX-GATE-01)"
                      : "Prescription Safety Gate (POS-RX-GATE-01)"}
                  </span>
                </div>
                <p className="mt-1 text-xs font-semibold text-amber-800">
                  {lang === "ar"
                    ? "تحتوي السلة على دواء يستلزم وصفة طبية. أدخل رقم الوصفة المعتمدة أو اسم الطبيب وموافقة الصيدلي لإتمام الصرف."
                    : "Basket includes prescription-required medication. Enter approved Rx ID or doctor/pharmacist verification reference."}
                </p>
                <input
                  value={rxReference}
                  onChange={(e) => setRxReference(e.target.value)}
                  placeholder={
                    lang === "ar"
                      ? "مثال: RX-2026-901 / د. أحمد محمود — مراجعة صيدلي..."
                      : "e.g., RX-2026-901 / Dr. Ahmed — Pharmacist verified..."
                  }
                  className="mt-2.5 h-10 w-full rounded-xl border border-amber-300 bg-white px-3.5 text-sm font-bold text-slate-900"
                />
              </div>
            )}

            {/* Discount, Payment Method, Insurance Co-Pay, and Totals */}
            <div className="mt-5 grid gap-4 border-t border-slate-200 pt-5 md:grid-cols-2">
              <div className="space-y-3">
                <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                  {lang === "ar" ? "الخصم وطريقة الدفع" : "Discount & Payment Method"}
                </p>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      {lang === "ar" ? "خصم نسبة (%)" : "Discount (%)"}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      dir="ltr"
                      value={discountPercentInput}
                      onChange={(e) => handleApplyDiscountChange("percent", e.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      {lang === "ar" ? "خصم مبلغ ثابت (ج.م)" : "Fixed Discount (EGP)"}
                    </label>
                    <input
                      type="number"
                      min={0}
                      dir="ltr"
                      value={discountFixedInput}
                      onChange={(e) => handleApplyDiscountChange("fixed", e.target.value)}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-600">
                    {lang === "ar" ? "طريقة التحصيل" : "Payment Method"}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: "cash", ar: "نقدي (Cash)", en: "Cash", span: false },
                        { id: "card", ar: "بطاقة بنكية (Card)", en: "Bank Card", span: false },
                        { id: "instapay", ar: "إنستا باي (InstaPay)", en: "InstaPay", span: false },
                        { id: "vodafone", ar: "فودافون كاش", en: "Vodafone Cash", span: false },
                        { id: "insurance", ar: "تأمين طبي مشترك (Co-Pay)", en: "Medical Insurance (Co-Pay)", span: true },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setPaymentMethod(m.id);
                          if (m.id === "insurance") setInsuranceEnabled(true);
                        }}
                        className={cn(
                          "flex h-10 items-center justify-center rounded-xl border px-3 text-xs font-black whitespace-nowrap transition-colors",
                          m.span && "col-span-2",
                          paymentMethod === m.id
                            ? "border-teal-700 bg-teal-700 text-white shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
                        )}
                      >
                        {lang === "ar" ? m.ar : m.en}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Insurance Co-Pay toggle & carrier details */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-black text-slate-800">
                    <input
                      type="checkbox"
                      checked={insurance.enabled}
                      onChange={(e) => setInsuranceEnabled(e.target.checked)}
                    />
                    <span>
                      {lang === "ar"
                        ? "تفعيل التغطية التأمينية وحساب تحمل المريض (Co-Pay)"
                        : "Enable Insurance Co-Pay Split & Claim Recording"}
                    </span>
                  </label>

                  {insurance.enabled && (
                    <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                      <input
                        value={insuranceCarrier}
                        onChange={(e) => setInsuranceCarrier(e.target.value)}
                        placeholder={lang === "ar" ? "شركة التأمين *" : "Carrier (e.g. AXA) *"}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                      />
                      <input
                        value={insuranceClaimRef}
                        onChange={(e) => setInsuranceClaimRef(e.target.value)}
                        placeholder={lang === "ar" ? "رقم البوليصة / الموافقة" : "Claim / Policy Ref"}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          dir="ltr"
                          value={insuranceCoverageInput}
                          onChange={(e) => setInsuranceCoverageInput(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                        />
                        <span className="text-xs font-black text-slate-600">%</span>
                      </div>
                    </div>
                  )}
                </div>

                <input
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                  placeholder={
                    lang === "ar"
                      ? "اسم العميل أو ملاحظة الفاتورة (اختياري)..."
                      : "Customer name or invoice note (optional)..."
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800"
                />
              </div>

              {/* Financial totals box & Checkout CTA (Cohesive Light/White surface + separated BdiValue amount) */}
              <div className="flex flex-col justify-between rounded-2xl border border-teal-200/90 bg-teal-50/40 p-5 text-slate-900">
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between text-slate-600">
                    <span className="font-semibold">{lang === "ar" ? "الإجمالي الفرعي:" : "Subtotal:"}</span>
                    <BdiValue mono className="font-bold text-slate-900">
                      {formatEgp(totals.subtotal, lang)}
                    </BdiValue>
                  </div>
                  <div className="flex items-center justify-between text-amber-800">
                    <span className="font-semibold">{lang === "ar" ? "الخصم:" : "Discount:"}</span>
                    <BdiValue mono className="font-bold">
                      - {formatEgp(totals.discountAmount, lang)}
                    </BdiValue>
                  </div>
                  <div className="flex items-center justify-between border-t border-teal-200/80 pt-2.5 text-base font-black text-slate-900">
                    <span>{lang === "ar" ? "صافي الفاتورة:" : "Net Total:"}</span>
                    <BdiValue mono className="text-teal-900">
                      {formatEgp(totals.netTotal, lang)}
                    </BdiValue>
                  </div>

                  {insurance.enabled && (
                    <div className="mt-2 space-y-1.5 rounded-xl border border-teal-200/70 bg-white/90 p-3">
                      <div className="flex items-center justify-between text-xs font-bold text-sky-800">
                        <span>{lang === "ar" ? "مطالبة شركة التأمين:" : "Insurance Claim:"}</span>
                        <BdiValue mono>{formatEgp(totals.insuranceClaimAmount, lang)}</BdiValue>
                      </div>
                      <div className="flex items-center justify-between text-sm font-black text-emerald-800">
                        <span>{lang === "ar" ? "تحمل المريض نقداً (Co-Pay):" : "Patient Co-Pay:"}</span>
                        <BdiValue mono>{formatEgp(totals.patientCoPayAmount, lang)}</BdiValue>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={submittingSale}
                  onClick={() => void handleCompleteSale()}
                  className="mt-5 flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-black text-white shadow-sm transition-all hover:bg-teal-800 disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2">
                    <CreditCardIcon className="h-5 w-5 shrink-0" />
                    <span>
                      {submittingSale
                        ? lang === "ar"
                          ? "جارٍ تسجيل البيع وخصم المخزون..."
                          : "Recording sale & stock..."
                        : lang === "ar"
                          ? "إتمام البيع وتحصيل المبلغ"
                          : "Complete Sale & Collect"}
                    </span>
                  </span>
                  <BdiValue
                    mono
                    className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-black text-white"
                  >
                    {formatEgp(totals.patientCoPayAmount, lang)}
                  </BdiValue>
                </button>
              </div>
            </div>
          </AdminSectionCard>

          {/* Last completed receipt preview & print panel */}
          {lastReceipt && (
            <AdminSectionCard
              eyebrow={lang === "ar" ? "إيصال البيع المعتمد" : "Verified POS receipt"}
              title={
                lang === "ar"
                  ? `فاتورة كاشير رقم ${lastReceipt.saleRef}`
                  : `POS Receipt ${lastReceipt.saleRef}`
              }
              actions={
                <div className="flex items-center gap-2">
                  <select
                    value={receiptPaperWidth}
                    onChange={(e) => setReceiptPaperWidth(e.target.value as "80mm" | "58mm" | "a4")}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700"
                  >
                    <option value="80mm">{lang === "ar" ? "طابعة حرارية 80mm" : "Thermal 80mm"}</option>
                    <option value="58mm">{lang === "ar" ? "طابعة حرارية 58mm" : "Thermal 58mm"}</option>
                    <option value="a4">{lang === "ar" ? "فاتورة قياسية A4" : "Standard A4"}</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-black text-white hover:bg-slate-800"
                  >
                    <PrinterIcon className="h-4 w-4" />
                    {lang === "ar" ? "طباعة الإيصال" : "Print Receipt"}
                  </button>
                </div>
              }
            >
              <div
                className={cn(
                  "mx-auto rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs text-slate-900 shadow-sm",
                  receiptPaperWidth === "58mm"
                    ? "max-w-[16rem]"
                    : receiptPaperWidth === "80mm"
                      ? "max-w-[22rem]"
                      : "max-w-2xl",
                )}
              >
                <div className="border-b border-dashed border-slate-300 pb-2 text-center">
                  <p className="text-sm font-black">{getMerchantBrandName(lang)}</p>
                  <p className="text-[11px] text-slate-500">
                    {lastReceipt.saleRef} · {new Date(lastReceipt.completedAt).toLocaleString(lang === "ar" ? "ar-EG" : "en-EG")}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {lang === "ar" ? "الكاشير:" : "Cashier:"} {lastReceipt.cashierName} · Shift #{lastReceipt.shiftId.slice(0, 8)}
                  </p>
                </div>

                <div className="my-2.5 space-y-1.5 border-b border-dashed border-slate-300 pb-2.5">
                  {lastReceipt.lines.map((line) => (
                    <div key={line.productId} className="flex items-start justify-between gap-2">
                      <span>
                        {lang === "ar" ? line.nameAr : line.nameEn} × {line.quantity} (
                        {line.unit === "strip" ? (lang === "ar" ? "شريط" : "strip") : lang === "ar" ? "عبوة" : "pack"})
                      </span>
                      <span dir="ltr" className="font-bold">
                        {formatMoney(computeLineSubtotal(line), "en")}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span>{lang === "ar" ? "الإجمالي:" : "Subtotal:"}</span>
                    <span dir="ltr">{formatMoney(lastReceipt.subtotal, "en")} EGP</span>
                  </div>
                  {lastReceipt.discountAmount > 0 && (
                    <div className="flex justify-between">
                      <span>{lang === "ar" ? "الخصم:" : "Discount:"}</span>
                      <span dir="ltr">-{formatMoney(lastReceipt.discountAmount, "en")} EGP</span>
                    </div>
                  )}
                  <div className="flex justify-between font-black">
                    <span>{lang === "ar" ? "الصافي:" : "Net Total:"}</span>
                    <span dir="ltr">{formatMoney(lastReceipt.netTotal, "en")} EGP</span>
                  </div>
                  {lastReceipt.insuranceCarrier && (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>
                          {lang === "ar" ? "تأمين" : "Insurance"} ({lastReceipt.insuranceCarrier}):
                        </span>
                        <span dir="ltr">{formatMoney(lastReceipt.insuranceClaimAmount, "en")} EGP</span>
                      </div>
                      <div className="flex justify-between font-black">
                        <span>{lang === "ar" ? "المدفوع من العميل:" : "Customer Paid:"}</span>
                        <span dir="ltr">{formatMoney(lastReceipt.patientCoPayAmount, "en")} EGP</span>
                      </div>
                    </>
                  )}
                  {lastReceipt.rxReference && (
                    <p className="mt-1 border-t border-dashed border-slate-200 pt-1 text-[10px] text-slate-500">
                      Rx Ref: {lastReceipt.rxReference}
                    </p>
                  )}
                </div>
              </div>
            </AdminSectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
