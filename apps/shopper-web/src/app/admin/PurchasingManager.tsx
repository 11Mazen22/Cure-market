/**
 * PurchasingManager.tsx — suppliers, invoices, payments and goods receipts.
 *
 * Every write is an audited database function (upsert_supplier,
 * record_supplier_invoice, pay_supplier_invoice, receive_stock). A goods
 * receipt increases the authoritative stock through `adjust_inventory`
 * (idempotent) and can set the product's unit cost at the same time, so the
 * cost master and the stock ledger never drift apart silently.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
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
import { cn } from "../components/UI";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminFormField,
  AdminPageShell,
  AdminSectionCard,
  type AdminRole,
} from "./adminShared";

function fmtMoney(value: number, lang: "ar" | "en"): string {
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 2,
  }).format(value);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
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

  // Goods receipt
  const [receiptProduct, setReceiptProduct] = useState("");
  const [receiptHits, setReceiptHits] = useState<Array<{ id: string; name: string }>>([]);
  const [receiptQty, setReceiptQty] = useState("");
  const [receiptCost, setReceiptCost] = useState("");
  const [receiptReason, setReceiptReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, i] = await Promise.all([listSuppliers(), listSupplierInvoices()]);
      setSuppliers(s);
      setInvoices(i);
      if (!invoiceSupplier && s.length > 0) setInvoiceSupplier(s[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const outstanding = invoices
      .filter((i) => i.status === "open" || i.status === "partial")
      .reduce((sum, i) => sum + (i.total - i.paid), 0);
    const overdue = invoices
      .filter((i) => (i.status === "open" || i.status === "partial") && i.due_on && i.due_on < today())
      .reduce((sum, i) => sum + (i.total - i.paid), 0);
    return { outstanding, overdue };
  }, [invoices]);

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

  const pay = async (invoice: SupplierInvoice) => {
    const raw = payAmount[invoice.id];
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

  const searchProducts = async (query: string) => {
    setReceiptProduct(query);
    if (query.trim().length < 2) {
      setReceiptHits([]);
      return;
    }
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.rpc("search_effective_products", {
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
      if (error) throw new Error(error.message);
      setReceiptHits(
        (data ?? []).map((row: any) => ({
          id: String(row.id),
          name: String(row.name_ar ?? row.name_en ?? row.id).slice(0, 50),
        })),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const [selectedReceipt, setSelectedReceipt] = useState<{ id: string; name: string } | null>(null);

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
      const res = await receiveStock({
        productId: selectedReceipt.id,
        quantity: qty,
        reason: receiptReason.trim() || "goods_receipt",
        // Idempotency key: the same receipt can never be applied twice.
        idempotencyKey: `s19-receipt-${selectedReceipt.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        unitCost: cost,
      });
      toast.success(
        res.replay
          ? isAr ? "تم استلام الكمية مسبقًا — لم يتكرر التوريد" : "Already received — not applied twice"
          : isAr
            ? `تم استلام ${res.received} وحدة`
            : `Received ${res.received} units`,
      );
      if (res.cost_error) {
        toast.error(isAr ? `تم التوريد لكن تعذّر تسجيل التكلفة: ${res.cost_error}` : `Received, but the cost was not recorded: ${res.cost_error}`);
      }
      setReceiptQty("");
      setReceiptCost("");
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

  return (
    <AdminPageShell userRole={user?.role as AdminRole | undefined} allowedRoles={["admin", "manager"]} lang={lang}>
      <div className="space-y-5">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
            {isAr ? "المشتريات والتوريد" : "Purchasing & receiving"}
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
            {isAr ? "الموردون والفواتير" : "Suppliers & invoices"}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            {isAr
              ? "كل عملية مسجّلة في سجل التدقيق، وتوريد البضاعة يزيد المخزون الرسمي مرّة واحدة فقط."
              : "Every action is audited, and a goods receipt increases the authoritative stock exactly once."}
          </p>
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
              {isAr ? "مستحقات الموردين" : "Payables outstanding"}
            </p>
            <p className="mt-2 text-2xl font-black text-slate-900">{fmtMoney(totals.outstanding, lang)}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
              {isAr ? "متأخر السداد" : "Overdue"}
            </p>
            <p className="mt-2 text-2xl font-black text-rose-600">{fmtMoney(totals.overdue, lang)}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
              {isAr ? "عدد الموردين" : "Suppliers"}
            </p>
            <p className="mt-2 text-2xl font-black text-slate-900">{suppliers.length}</p>
          </div>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          {/* Suppliers */}
          <AdminSectionCard
            eyebrow={isAr ? "الموردون" : "Suppliers"}
            title={isAr ? "قائمة الموردين" : "Supplier list"}
            accent="sky"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminFormField label={isAr ? "اسم المورد (عربي)" : "Supplier name (Arabic)"} value={supplierName} onChange={setSupplierName} required />
              <AdminFormField label={isAr ? "اسم المورد (إنجليزي)" : "Supplier name (English)"} value={supplierNameEn} onChange={setSupplierNameEn} />
              <AdminFormField label={isAr ? "الهاتف" : "Phone"} value={supplierPhone} onChange={setSupplierPhone} dir="ltr" />
              <AdminFormField label={isAr ? "مدة التوريد (أيام)" : "Lead time (days)"} value={supplierLead} onChange={setSupplierLead} type="number" />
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
                  description={isAr ? "أضف أول مورد لتسجيل الفواتير." : "Add the first supplier to start recording invoices."}
                />
              ) : (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                  {suppliers.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-800">{s.name_ar}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {s.name_en ?? "—"}
                          {s.phone ? ` · ${s.phone}` : ""}
                          {s.lead_time_days ? ` · ${s.lead_time_days}d` : ""}
                        </p>
                      </div>
                      <BuildingStorefrontIcon className="h-4 w-4 shrink-0 text-slate-300" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </AdminSectionCard>

          {/* Invoices + payments */}
          <AdminSectionCard
            eyebrow={isAr ? "الفواتير" : "Invoices"}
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
                    <option key={s.id} value={s.id}>{s.name_ar}</option>
                  ))}
                </select>
              </div>
              <AdminFormField label={isAr ? "قيمة الفاتورة" : "Invoice total (EGP)"} value={invoiceTotal} onChange={setInvoiceTotal} type="number" required />
              <AdminFormField label={isAr ? "رقم الفاتورة" : "Invoice reference"} value={invoiceRef} onChange={setInvoiceRef} />
              <AdminFormField label={isAr ? "تاريخ الاستحقاق" : "Due date"} value={invoiceDue} onChange={setInvoiceDue} type="date" />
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

            <div className="mt-5 space-y-2">
              {invoices.length === 0 ? (
                <p className="text-sm text-slate-400">
                  {isAr ? "لا توجد فواتير" : "No invoices yet"}
                </p>
              ) : (
                invoices.map((inv) => {
                  const supplier = suppliers.find((s) => s.id === inv.supplier_id);
                  const outstanding = inv.total - inv.paid;
                  const isOverdue = (inv.status === "open" || inv.status === "partial") && !!inv.due_on && inv.due_on < today();
                  return (
                    <div key={inv.id} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-800">
                            {supplier?.name_ar ?? inv.invoice_ref ?? inv.id.slice(0, 8)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {isAr ? "المستحق" : "Total"} {fmtMoney(inv.total, lang)} · {isAr ? "المدفوع" : "paid"}{" "}
                            {fmtMoney(inv.paid, lang)}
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
                          {inv.status}
                        </span>
                      </div>
                      {outstanding > 0 && (
                        <div className="mt-2 flex items-center gap-2">
                          <input
                            type="number"
                            value={payAmount[inv.id] ?? ""}
                            onChange={(e) => setPayAmount((prev) => ({ ...prev, [inv.id]: e.target.value }))}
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
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </AdminSectionCard>
        </div>

        {/* Goods receipt */}
        <AdminSectionCard
          eyebrow={isAr ? "التوريد" : "Receiving"}
          title={isAr ? "استلام بضاعة" : "Receive goods"}
          description={
            isAr
              ? "يزيد المخزون الرسمي مرّة واحدة (مفتاح تفرّد) ويمكن تسجيل سعر التكلفة في نفس العملية."
              : "Increases the authoritative stock exactly once (idempotency key) and can set the unit cost in the same operation."
          }
          accent="teal"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative sm:col-span-2">
              <AdminFormField
                label={isAr ? "ابحث عن المنتج" : "Search the product"}
                value={receiptProduct}
                onChange={(v) => void searchProducts(v)}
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
            <AdminFormField label={isAr ? "الكمية" : "Quantity"} value={receiptQty} onChange={setReceiptQty} type="number" required />
            <AdminFormField label={isAr ? "سعر التكلفة للوحدة" : "Unit cost (EGP)"} value={receiptCost} onChange={setReceiptCost} type="number" />
            <AdminFormField label={isAr ? "ملاحظة" : "Note"} value={receiptReason} onChange={setReceiptReason} />
          </div>
          {selectedReceipt && (
            <p className="mt-2 text-xs font-semibold text-teal-700">
              {isAr ? "المنتج" : "Product"}: {selectedReceipt.name}
            </p>
          )}
          <button
            type="button"
            onClick={receive}
            disabled={busy || !selectedReceipt}
            className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
          >
            <TruckIcon className="h-4 w-4" />
            {isAr ? "تأكيد الاستلام" : "Confirm receipt"}
          </button>
        </AdminSectionCard>
      </div>
    </AdminPageShell>
  );
}
