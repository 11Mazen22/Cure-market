/**
 * PurchasingManager.tsx — Suppliers, Purchase Invoices, Payables, FEFO Batch
 * Goods Receipts, and Purchase Returns (`/admin/purchasing`).
 *
 * Every write is an audited database function (`upsert_supplier`,
 * `record_supplier_invoice`, `pay_supplier_invoice`, `receive_stock`,
 * `receive_stock_batch`, `adjust_inventory`). A goods receipt increases the
 * authoritative stock exactly once (idempotent) and can record a named FEFO
 * batch (`lot_code` + `expiry_date`) and unit cost at the same time. Purchase
 * returns deduct damaged/near-expiry supplier goods through the audited
 * `adjust_inventory` path (`supplier_dispute`).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownTrayIcon,
  ArrowUturnLeftIcon,
  BanknotesIcon,
  BuildingStorefrontIcon,
  PlusIcon,
  ReceiptPercentIcon,
  TruckIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import { getSupabaseClient } from "../../lib/supabaseClient";
import {
  type Supplier,
  type SupplierInvoice,
  listSuppliers,
  listSupplierInvoices,
  paySupplierInvoice,
  receiveStock,
  recordSupplierInvoice,
  upsertSupplier,
} from "../../services/erpApi";
import { adjustStock } from "../../services/inventoryOpsApi";
import { cn } from "../components/UI";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminFormField,
  AdminPageShell,
  AdminSectionCard,
  BdiValue,
  type AdminRole,
} from "./adminShared";
import { formatEgp, normalizeUserErrorMessage } from "../../lib/adminFormatting";

function fmtMoney(value: number, lang: "ar" | "en"): string {
  return formatEgp(value, lang);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const PURCHASE_RETURN_REASONS = [
  { value: "damaged_on_arrival", ar: "تالف عند الاستلام", en: "Damaged on arrival" },
  { value: "near_expiry_return", ar: "قرب انتهاء الصلاحية (مرتجع للمورد)", en: "Near-expiry supplier return" },
  { value: "over_supplied", ar: "كمية زائدة عن الطلب", en: "Over-supplied quantity" },
  { value: "supplier_recall", ar: "سحب تشغيلة من المورد", en: "Supplier batch recall" },
] as const;

interface PurchaseReturnRecord {
  id: string;
  createdAt: string;
  supplierName: string;
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number | null;
  reason: string;
  remainingShelf: number | null;
}

export default function PurchasingManager() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const isAr = lang === "ar";

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Filters
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<string>("all");

  // New supplier
  const [supplierName, setSupplierName] = useState("");
  const [supplierNameEn, setSupplierNameEn] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierLead, setSupplierLead] = useState("");

  // New invoice
  const [invoiceSupplier, setInvoiceSupplier] = useState("");
  const [invoiceTotal, setInvoiceTotal] = useState("");
  const [invoiceRef, setInvoiceRef] = useState("");
  const [invoiceDue, setInvoiceDue] = useState("");

  // Payment
  const [payAmount, setPayAmount] = useState<Record<string, string>>({});

  // Goods receipt (supports optional FEFO lot & expiry)
  const [receiptProduct, setReceiptProduct] = useState("");
  const [receiptHits, setReceiptHits] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedReceipt, setSelectedReceipt] = useState<{ id: string; name: string } | null>(null);
  const [receiptQty, setReceiptQty] = useState("");
  const [receiptCost, setReceiptCost] = useState("");
  const [receiptLot, setReceiptLot] = useState("");
  const [receiptExpiry, setReceiptExpiry] = useState("");
  const [receiptSupplierId, setReceiptSupplierId] = useState("");
  const [receiptReason, setReceiptReason] = useState("");

  // Purchase return to supplier (`مرتجعات المشتريات`)
  const [returnSupplierId, setReturnSupplierId] = useState("");
  const [returnProductQuery, setReturnProductQuery] = useState("");
  const [returnHits, setReturnHits] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedReturnProduct, setSelectedReturnProduct] = useState<{ id: string; name: string } | null>(null);
  const [returnQty, setReturnQty] = useState("");
  const [returnUnitCost, setReturnUnitCost] = useState("");
  const [returnReason, setReturnReason] = useState<string>(PURCHASE_RETURN_REASONS[0].value);
  const [recentPurchaseReturns, setRecentPurchaseReturns] = useState<PurchaseReturnRecord[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, i] = await Promise.all([listSuppliers(), listSupplierInvoices()]);
      setSuppliers(s);
      setInvoices(i);
      if (!invoiceSupplier && s.length > 0) setInvoiceSupplier(s[0].id);
      if (!returnSupplierId && s.length > 0) setReturnSupplierId(s[0].id);
    } catch (err) {
      setError(normalizeUserErrorMessage(err, lang).message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const totalInvoiced = invoices.reduce((sum, i) => sum + i.total, 0);
    const totalPaid = invoices.reduce((sum, i) => sum + i.paid, 0);
    const outstanding = invoices
      .filter((i) => i.status === "open" || i.status === "partial")
      .reduce((sum, i) => sum + (i.total - i.paid), 0);
    const overdue = invoices
      .filter((i) => (i.status === "open" || i.status === "partial") && i.due_on && i.due_on < today())
      .reduce((sum, i) => sum + (i.total - i.paid), 0);
    return { totalInvoiced, totalPaid, outstanding, overdue };
  }, [invoices]);

  // Per-supplier statement balance
  const supplierBalances = useMemo(() => {
    const map: Record<string, { invoiced: number; paid: number; outstanding: number; count: number }> = {};
    for (const inv of invoices) {
      const cur = map[inv.supplier_id] ?? { invoiced: 0, paid: 0, outstanding: 0, count: 0 };
      cur.invoiced += inv.total;
      cur.paid += inv.paid;
      if (inv.status === "open" || inv.status === "partial") {
        cur.outstanding += inv.total - inv.paid;
      }
      cur.count += 1;
      map[inv.supplier_id] = cur;
    }
    return map;
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (supplierFilter !== "all" && inv.supplier_id !== supplierFilter) return false;
      if (invoiceStatusFilter === "overdue") {
        return (inv.status === "open" || inv.status === "partial") && !!inv.due_on && inv.due_on < today();
      }
      if (invoiceStatusFilter !== "all" && inv.status !== invoiceStatusFilter) return false;
      return true;
    });
  }, [invoices, supplierFilter, invoiceStatusFilter]);

  const exportPurchasingCsv = () => {
    const lines = [
      ["invoice_id", "supplier_name", "invoice_ref", "issued_on", "due_on", "total_egp", "paid_egp", "outstanding_egp", "status"].join(","),
      ...filteredInvoices.map((inv) => {
        const sup = suppliers.find((s) => s.id === inv.supplier_id);
        const outstanding = Math.max(0, inv.total - inv.paid);
        return [
          inv.id,
          `"${(sup?.name_ar ?? sup?.name_en ?? "").replace(/"/g, '""')}"`,
          `"${(inv.invoice_ref ?? "").replace(/"/g, '""')}"`,
          inv.issued_on,
          inv.due_on ?? "",
          inv.total.toFixed(2),
          inv.paid.toFixed(2),
          outstanding.toFixed(2),
          inv.status,
        ].join(",");
      }),
    ];
    downloadCsv(`curemarket-supplier-invoices-${today()}.csv`, lines.join("\n"));
    toast.success(isAr ? "تم تصدير كشف فواتير الموردين CSV" : "Supplier invoices exported to CSV");
  };

  const addSupplier = async () => {
    if (!supplierName.trim()) {
      toast.error(isAr ? "اسم المورد مطلوب" : "Supplier name is required");
      return;
    }
    setBusy(true);
    try {
      await upsertSupplier({
        nameAr: supplierName.trim(),
        nameEn: supplierNameEn.trim() || null,
        phone: supplierPhone.trim() || null,
        leadTimeDays: supplierLead ? Number(supplierLead) : null,
      });
      toast.success(isAr ? "تمت إضافة المورد" : "Supplier added");
      setSupplierName("");
      setSupplierNameEn("");
      setSupplierPhone("");
      setSupplierLead("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const addInvoice = async () => {
    const total = Number(invoiceTotal);
    if (!invoiceSupplier) {
      toast.error(isAr ? "اختر المورد" : "Pick a supplier");
      return;
    }
    if (!Number.isFinite(total) || total <= 0) {
      toast.error(isAr ? "المبلغ غير صالح" : "Invalid amount");
      return;
    }
    setBusy(true);
    try {
      await recordSupplierInvoice({
        supplierId: invoiceSupplier,
        total,
        issuedOn: today(),
        dueOn: invoiceDue || null,
        invoiceRef: invoiceRef.trim() || null,
      });
      toast.success(isAr ? "تم تسجيل الفاتورة" : "Invoice recorded");
      setInvoiceTotal("");
      setInvoiceRef("");
      setInvoiceDue("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const pay = async (invoice: SupplierInvoice, overrideAmount?: number) => {
    const raw = overrideAmount !== undefined ? String(overrideAmount) : payAmount[invoice.id];
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error(isAr ? "المبلغ غير صالح" : "Invalid amount");
      return;
    }
    setBusy(true);
    try {
      const res = await paySupplierInvoice({ invoiceId: invoice.id, amount, paidOn: today() });
      toast.success(
        isAr
          ? `تم الدفع — المتبقي ${fmtMoney(res.outstanding, lang)}`
          : `Paid — ${fmtMoney(res.outstanding, lang)} outstanding`,
      );
      setPayAmount((prev) => ({ ...prev, [invoice.id]: "" }));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const searchProducts = async (
    query: string,
    setQueryState: (v: string) => void,
    setHitsState: (rows: Array<{ id: string; name: string }>) => void,
  ) => {
    setQueryState(query);
    if (query.trim().length < 2) {
      setHitsState([]);
      return;
    }
    try {
      const supabase = getSupabaseClient();
      const { data, error: rpcError } = await supabase.rpc("search_effective_products", {
        p_query: query.trim(),
        p_category: null,
        p_in_stock: false,
        p_min_price: null,
        p_max_price: null,
        p_is_sale: false,
        p_sort: "newest",
        p_limit: 6,
        p_offset: 0,
      });
      if (rpcError) throw new Error(rpcError.message);
      setHitsState(
        (data ?? []).map((row: any) => ({
          id: String(row.id),
          name: String(row.name_ar ?? row.name_en ?? row.id).slice(0, 50),
        })),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const receive = async () => {
    if (!selectedReceipt) {
      toast.error(isAr ? "اختر المنتج أولًا" : "Pick a product first");
      return;
    }
    const qty = Number(receiptQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error(isAr ? "الكمية غير صالحة" : "Invalid quantity");
      return;
    }
    const cost = receiptCost ? Number(receiptCost) : null;
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      toast.error(isAr ? "التكلفة غير صالحة" : "Invalid cost");
      return;
    }
    setBusy(true);
    try {
      const idempKey = `s20-receipt-${selectedReceipt.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      if (receiptLot.trim() || receiptExpiry.trim()) {
        const supabase = getSupabaseClient();
        const { error: batchErr } = await supabase.rpc("receive_stock_batch", {
          p_product_id: selectedReceipt.id,
          p_quantity: Math.trunc(qty),
          p_expiry_date: receiptExpiry.trim() || null,
          p_lot_code: receiptLot.trim() || null,
          p_unit_cost: cost,
          p_branch_id: null,
          p_supplier_id: receiptSupplierId || null,
          p_reason: receiptReason.trim() || "goods_receipt_batch",
          p_idempotency_key: idempKey,
        });
        if (batchErr) throw new Error(batchErr.message);
        toast.success(
          isAr
            ? `تم استلام ${Math.trunc(qty)} وحدة في تشغيلة FEFO (${receiptLot.trim() || "بدون كود"})`
            : `Received ${Math.trunc(qty)} units into FEFO batch (${receiptLot.trim() || "unnamed"})`,
        );
      } else {
        const res = await receiveStock({
          productId: selectedReceipt.id,
          quantity: Math.trunc(qty),
          reason: receiptReason.trim() || "goods_receipt",
          idempotencyKey: idempKey,
          unitCost: cost,
        });
        toast.success(
          res.replay
            ? isAr
              ? "تم استلام الكمية مسبقًا — لم يتكرر التوريد"
              : "Already received — not applied twice"
            : isAr
              ? `تم استلام ${res.received} وحدة`
              : `Received ${res.received} units`,
        );
        if (res.cost_error) {
          toast.error(
            isAr
              ? `تم التوريد لكن تعذّر تسجيل التكلفة: ${res.cost_error}`
              : `Received, but the cost was not recorded: ${res.cost_error}`,
          );
        }
      }
      setReceiptQty("");
      setReceiptCost("");
      setReceiptLot("");
      setReceiptExpiry("");
      setReceiptReason("");
      setReceiptProduct("");
      setSelectedReceipt(null);
      setReceiptHits([]);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const executePurchaseReturn = async () => {
    if (!selectedReturnProduct) {
      toast.error(isAr ? "اختر المنتج المراد إرجاعه للمورد" : "Select the product to return to the supplier");
      return;
    }
    const qty = Number(returnQty);
    if (!Number.isFinite(qty) || Math.trunc(qty) <= 0) {
      toast.error(isAr ? "أدخل كمية مرتجع صحيحة أكبر من صفر" : "Enter a valid return quantity greater than zero");
      return;
    }
    const unitCostVal = returnUnitCost.trim() ? Number(returnUnitCost) : null;
    setBusy(true);
    try {
      const cleanQty = Math.trunc(qty);
      const res = await adjustStock({
        productId: selectedReturnProduct.id,
        delta: -cleanQty,
        reason: "supplier_dispute",
        idempotencyKey: `purchase-return-${selectedReturnProduct.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      });
      const sup = suppliers.find((s) => s.id === returnSupplierId);
      setRecentPurchaseReturns((prev) => [
        {
          id: `pr-${Date.now()}`,
          createdAt: new Date().toISOString(),
          supplierName: sup?.name_ar ?? sup?.name_en ?? (isAr ? "مورد عام" : "General Supplier"),
          productId: selectedReturnProduct.id,
          productName: selectedReturnProduct.name,
          quantity: cleanQty,
          unitCost: unitCostVal && Number.isFinite(unitCostVal) ? unitCostVal : null,
          reason: returnReason,
          remainingShelf: res.total,
        },
        ...prev,
      ]);
      toast.success(
        isAr
          ? `تم تسجيل مرتجع مشتريات (${cleanQty} وحدة) وخصمها من المخزون بنجاح`
          : `Recorded purchase return (${cleanQty} units) and deducted from shelf stock`,
      );
      setReturnQty("");
      setReturnUnitCost("");
      setReturnProductQuery("");
      setSelectedReturnProduct(null);
      setReturnHits([]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminPageShell
      userRole={user?.role as AdminRole | undefined}
      allowedRoles={["admin", "manager"]}
      lang={lang}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
              {isAr ? "المشتريات والتوريد ومرتجعات الموردين" : "Purchasing, receiving & supplier returns"}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
              {isAr ? "الموردون والفواتير واستلام التشغيلات" : "Suppliers, Invoices & Batch Receiving"}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              {isAr
                ? "إدارة حسابات الموردين، فواتير الشراء والسداد، استلام البضاعة بالتشغيلة والصلاحية، ومرتجعات المشتريات المدققة."
                : "Manage supplier accounts, purchase invoices, payments, FEFO batch goods receipts, and audited supplier purchase returns."}
            </p>
          </div>
          <button
            type="button"
            onClick={exportPurchasingCsv}
            disabled={invoices.length === 0}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
          >
            <ArrowDownTrayIcon className="h-4 w-4" />
            {isAr ? "تصدير كشف الفواتير CSV" : "Export Invoices CSV"}
          </button>
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
              {isAr ? "إجمالي الفواتير المسجلة" : "Total invoiced"}
            </p>
            <BdiValue mono className="mt-2 block text-2xl font-black text-slate-900">
              {fmtMoney(totals.totalInvoiced, lang)}
            </BdiValue>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
              {isAr ? "مستحقات الموردين القائمة" : "Payables outstanding"}
            </p>
            <BdiValue mono className="mt-2 block text-2xl font-black text-amber-600">
              {fmtMoney(totals.outstanding, lang)}
            </BdiValue>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
              {isAr ? "متأخر السداد" : "Overdue payables"}
            </p>
            <BdiValue mono className="mt-2 block text-2xl font-black text-rose-600">
              {fmtMoney(totals.overdue, lang)}
            </BdiValue>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
              {isAr ? "عدد الموردين" : "Active suppliers"}
            </p>
            <BdiValue mono className="mt-2 block text-2xl font-black text-teal-700">
              {suppliers.length}
            </BdiValue>
          </div>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          {/* Suppliers */}
          <AdminSectionCard
            eyebrow={isAr ? "الموردون وكشف الأرصدة" : "Suppliers & balances"}
            title={isAr ? "قائمة الموردين وأرصدتهم" : "Supplier directory & payable balances"}
            accent="sky"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminFormField
                label={isAr ? "اسم المورد (عربي)" : "Supplier name (Arabic)"}
                value={supplierName}
                onChange={setSupplierName}
                required
              />
              <AdminFormField
                label={isAr ? "اسم المورد (إنجليزي)" : "Supplier name (English)"}
                value={supplierNameEn}
                onChange={setSupplierNameEn}
              />
              <AdminFormField
                label={isAr ? "الهاتف" : "Phone"}
                value={supplierPhone}
                onChange={setSupplierPhone}
                dir="ltr"
              />
              <AdminFormField
                label={isAr ? "مدة التوريد (أيام)" : "Lead time (days)"}
                value={supplierLead}
                onChange={setSupplierLead}
                type="number"
              />
            </div>
            <button
              type="button"
              onClick={addSupplier}
              disabled={busy}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-sky-700 px-4 text-sm font-bold text-white transition hover:bg-sky-800 disabled:opacity-50"
            >
              <PlusIcon className="h-4 w-4" />
              {isAr ? "إضافة مورد" : "Add supplier"}
            </button>

            <div className="mt-5">
              {loading ? (
                <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
              ) : suppliers.length === 0 ? (
                <AdminEmptyState
                  title={isAr ? "لا يوجد موردون" : "No suppliers yet"}
                  description={
                    isAr
                      ? "أضف أول مورد لتسجيل الفواتير."
                      : "Add the first supplier to start recording invoices."
                  }
                />
              ) : (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                  {suppliers.map((s) => {
                    const bal = supplierBalances[s.id] ?? { invoiced: 0, paid: 0, outstanding: 0, count: 0 };
                    return (
                      <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-800">{s.name_ar}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {s.name_en ?? "—"}
                            {s.phone ? ` · ${s.phone}` : ""}
                            {s.lead_time_days ? ` · ${s.lead_time_days}d` : ""}
                            {` · ${bal.count} ${isAr ? "فاتورة" : "invoices"}`}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "rounded-lg px-2.5 py-1 text-xs font-black",
                              bal.outstanding > 0
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-emerald-50 text-emerald-700 border border-emerald-200",
                            )}
                          >
                            {bal.outstanding > 0
                              ? `${isAr ? "مستحق:" : "Due:"} ${fmtMoney(bal.outstanding, lang)}`
                              : isAr
                                ? "خالص"
                                : "Settled"}
                          </span>
                          <BuildingStorefrontIcon className="h-4 w-4 shrink-0 text-slate-300" />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </AdminSectionCard>

          {/* Invoices + payments */}
          <AdminSectionCard
            eyebrow={isAr ? "الفواتير والسداد" : "Invoices & settlements"}
            title={isAr ? "فواتير الموردين والسداد" : "Supplier invoices & payments"}
            accent="amber"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <label className="text-sm font-medium text-slate-700">{isAr ? "المورد" : "Supplier"}</label>
                <select
                  value={invoiceSupplier}
                  onChange={(e) => setInvoiceSupplier(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-500/10"
                >
                  <option value="">{isAr ? "اختر موردًا" : "Pick a supplier"}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <AdminFormField
                label={isAr ? "قيمة الفاتورة" : "Invoice total (EGP)"}
                value={invoiceTotal}
                onChange={setInvoiceTotal}
                type="number"
                required
              />
              <AdminFormField
                label={isAr ? "رقم الفاتورة" : "Invoice reference"}
                value={invoiceRef}
                onChange={setInvoiceRef}
              />
              <AdminFormField
                label={isAr ? "تاريخ الاستحقاق" : "Due date"}
                value={invoiceDue}
                onChange={setInvoiceDue}
                type="date"
              />
            </div>
            <button
              type="button"
              onClick={addInvoice}
              disabled={busy}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
            >
              <ReceiptPercentIcon className="h-4 w-4" />
              {isAr ? "تسجيل فاتورة" : "Record invoice"}
            </button>

            {/* Filter bar */}
            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700"
              >
                <option value="all">{isAr ? "كل الموردين" : "All suppliers"}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name_ar}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-1">
                {[
                  { key: "all", ar: "الكل", en: "All" },
                  { key: "open", ar: "مفتوحة", en: "Open" },
                  { key: "partial", ar: "مسددة جزئياً", en: "Partial" },
                  { key: "overdue", ar: "متأخرة", en: "Overdue" },
                  { key: "paid", ar: "مسددة", en: "Paid" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setInvoiceStatusFilter(tab.key)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-[11px] font-bold transition",
                      invoiceStatusFilter === tab.key
                        ? "border-amber-600 bg-amber-600 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                    )}
                  >
                    {isAr ? tab.ar : tab.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 max-h-96 space-y-2 overflow-y-auto">
              {filteredInvoices.length === 0 ? (
                <p className="py-4 text-sm text-slate-400">
                  {isAr ? "لا توجد فواتير مطابقة للفلتر" : "No matching invoices"}
                </p>
              ) : (
                filteredInvoices.map((inv) => {
                  const supplier = suppliers.find((s) => s.id === inv.supplier_id);
                  const outstanding = Math.max(0, inv.total - inv.paid);
                  const isOverdue =
                    (inv.status === "open" || inv.status === "partial") &&
                    !!inv.due_on &&
                    inv.due_on < today();
                  return (
                    <div key={inv.id} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-800">
                            {supplier?.name_ar ?? inv.invoice_ref ?? inv.id.slice(0, 8)}
                            {inv.invoice_ref ? ` · #${inv.invoice_ref}` : ""}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {isAr ? "الإجمالي" : "Total"} {fmtMoney(inv.total, lang)} ·{" "}
                            {isAr ? "المدفوع" : "Paid"} {fmtMoney(inv.paid, lang)} ·{" "}
                            <span className="font-bold text-slate-700">
                              {isAr ? "المتبقي" : "Remaining"} {fmtMoney(outstanding, lang)}
                            </span>
                            {inv.due_on ? ` · ${isAr ? "استحقاق" : "due"} ${inv.due_on}` : ""}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wide",
                            inv.status === "paid"
                              ? "bg-emerald-100 text-emerald-700"
                              : isOverdue
                                ? "bg-rose-100 text-rose-700"
                                : "bg-amber-100 text-amber-700",
                          )}
                        >
                          {isOverdue ? (isAr ? "متأخرة" : "overdue") : inv.status}
                        </span>
                      </div>
                      {outstanding > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <input
                            type="number"
                            value={payAmount[inv.id] ?? ""}
                            onChange={(e) =>
                              setPayAmount((prev) => ({ ...prev, [inv.id]: e.target.value }))
                            }
                            placeholder={isAr ? "مبلغ السداد" : "Payment amount"}
                            className="h-9 w-32 rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-teal-400"
                          />
                          <button
                            type="button"
                            onClick={() => void pay(inv)}
                            disabled={busy}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
                          >
                            <BanknotesIcon className="h-4 w-4" />
                            {isAr ? "سداد" : "Pay"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void pay(inv, outstanding)}
                            disabled={busy}
                            className="inline-flex h-9 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
                          >
                            {isAr ? `سداد كامل (${fmtMoney(outstanding, lang)})` : `Pay Full (${fmtMoney(outstanding, lang)})`}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </AdminSectionCard>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          {/* Goods receipt (general or FEFO batch) */}
          <AdminSectionCard
            eyebrow={isAr ? "التوريد واستلام التشغيلات" : "Receiving & FEFO batches"}
            title={isAr ? "استلام بضاعة وتغذية المخزون" : "Receive goods & FEFO lots"}
            description={
              isAr
                ? "يزيد المخزون الرسمي مرّة واحدة (مفتاح تفرّد)، ويمكن إدخال رقم التشغيلة وتاريخ الصلاحية لتسجيلها مباشرة في نظام FEFO."
                : "Increases authoritative stock once (idempotency key) and optionally records a named FEFO batch with expiry date and unit cost."
            }
            accent="teal"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="relative sm:col-span-2">
                <AdminFormField
                  label={isAr ? "ابحث عن المنتج" : "Search the product"}
                  value={receiptProduct}
                  onChange={(v) => void searchProducts(v, setReceiptProduct, setReceiptHits)}
                  placeholder={isAr ? "اسم المنتج أو الكود" : "Product name or code"}
                />
                {receiptHits.length > 0 && (
                  <ul className="absolute z-20 mt-1 w-full divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                    {receiptHits.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedReceipt(p);
                            setReceiptHits([]);
                            setReceiptProduct(p.name);
                          }}
                          className="w-full px-3 py-2 text-start text-sm hover:bg-slate-50"
                        >
                          {p.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <AdminFormField
                label={isAr ? "الكمية المستلمة" : "Quantity received"}
                value={receiptQty}
                onChange={setReceiptQty}
                type="number"
                required
              />
              <AdminFormField
                label={isAr ? "سعر التكلفة للوحدة (ج.م)" : "Unit cost (EGP)"}
                value={receiptCost}
                onChange={setReceiptCost}
                type="number"
              />
              <AdminFormField
                label={isAr ? "رقم التشغيلة (Lot — اختياري)" : "Batch lot code (optional)"}
                value={receiptLot}
                onChange={setReceiptLot}
                placeholder="LOT-2026-A"
                dir="ltr"
              />
              <AdminFormField
                label={isAr ? "تاريخ الصلاحية (اختياري)" : "Expiry date (optional)"}
                value={receiptExpiry}
                onChange={setReceiptExpiry}
                type="date"
              />
              <div className="grid gap-1.5">
                <label className="text-sm font-medium text-slate-700">
                  {isAr ? "المورد المورِّد (اختياري)" : "Supplier (optional)"}
                </label>
                <select
                  value={receiptSupplierId}
                  onChange={(e) => setReceiptSupplierId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-teal-400"
                >
                  <option value="">{isAr ? "— بدون ربط بمورد —" : "— None —"}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <AdminFormField
                label={isAr ? "ملاحظة التوريد" : "Receipt note"}
                value={receiptReason}
                onChange={setReceiptReason}
              />
            </div>
            {selectedReceipt && (
              <p className="mt-2 text-xs font-semibold text-teal-700">
                {isAr ? "المنتج المختار" : "Selected product"}: {selectedReceipt.name}
              </p>
            )}
            <button
              type="button"
              onClick={receive}
              disabled={busy || !selectedReceipt}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
            >
              <TruckIcon className="h-4 w-4" />
              {isAr ? "تأكيد الاستلام وتغذية الرصيد" : "Confirm receipt"}
            </button>
          </AdminSectionCard>

          {/* Purchase Returns to Supplier (`مرتجعات المشتريات للمورد`) */}
          <AdminSectionCard
            eyebrow={isAr ? "مرتجعات المشتريات" : "Purchase returns"}
            title={isAr ? "إرجاع بضاعة للمورد وخصم الرصيد" : "Return goods to supplier"}
            description={
              isAr
                ? "خصم البضاعة التالفة أو قريبة الانتهاء المُعادة للمورد من رصيد الرف الفعلي عبر المسار المدقق (adjust_inventory)."
                : "Deduct damaged, recalled, or near-expiry supplier returns from physical shelf stock via the audited adjust_inventory path."
            }
            accent="rose"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <label className="text-sm font-medium text-slate-700">{isAr ? "المورد" : "Supplier"}</label>
                <select
                  value={returnSupplierId}
                  onChange={(e) => setReturnSupplierId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-rose-400"
                >
                  <option value="">{isAr ? "اختر المورد" : "Select supplier"}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <label className="text-sm font-medium text-slate-700">
                  {isAr ? "سبب الإرجاع للمورد" : "Return reason"}
                </label>
                <select
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-rose-400"
                >
                  {PURCHASE_RETURN_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {isAr ? r.ar : r.en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative sm:col-span-2">
                <AdminFormField
                  label={isAr ? "ابحث عن الصنف المُرتجع" : "Search product to return"}
                  value={returnProductQuery}
                  onChange={(v) => void searchProducts(v, setReturnProductQuery, setReturnHits)}
                  placeholder={isAr ? "اسم الدواء أو الكود..." : "Medication name or code..."}
                />
                {returnHits.length > 0 && (
                  <ul className="absolute z-20 mt-1 w-full divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                    {returnHits.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedReturnProduct(p);
                            setReturnHits([]);
                            setReturnProductQuery(p.name);
                          }}
                          className="w-full px-3 py-2 text-start text-sm hover:bg-slate-50"
                        >
                          {p.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <AdminFormField
                label={isAr ? "الكمية المُرتجعة للمورد" : "Return quantity"}
                value={returnQty}
                onChange={setReturnQty}
                type="number"
                required
              />
              <AdminFormField
                label={isAr ? "تكلفة الوحدة (اختياري لحساب الإشعار الدائن)" : "Unit cost (optional for credit note)"}
                value={returnUnitCost}
                onChange={setReturnUnitCost}
                type="number"
              />
            </div>

            {selectedReturnProduct && (
              <p className="mt-2 text-xs font-semibold text-rose-700">
                {isAr ? "الصنف المُرتجع" : "Product to return"}: {selectedReturnProduct.name}
              </p>
            )}

            <button
              type="button"
              onClick={() => void executePurchaseReturn()}
              disabled={busy || !selectedReturnProduct}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
            >
              <ArrowUturnLeftIcon className="h-4 w-4" />
              {isAr ? "تأكيد مرتجع المشتريات وخصم الرصيد" : "Execute purchase return & deduct stock"}
            </button>

            {recentPurchaseReturns.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">
                  {isAr ? "مرتجعات المشتريات المنفذة بهذه الجلسة" : "Purchase returns executed this session"}
                </p>
                {recentPurchaseReturns.map((pr) => (
                  <div
                    key={pr.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-black text-slate-900">{pr.productName}</span>
                      <span className="ms-2 text-slate-600">({pr.supplierName})</span>
                      <span className="ms-2 font-bold text-rose-700">-{pr.quantity}</span>
                      {pr.unitCost !== null && (
                        <span className="ms-2 font-semibold text-slate-700">
                          · {fmtMoney(pr.quantity * pr.unitCost, lang)}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">
                      {isAr ? "الرصيد المتبقي:" : "Shelf after:"} {pr.remainingShelf ?? "—"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </AdminSectionCard>
        </div>
      </div>
    </AdminPageShell>
  );
}
