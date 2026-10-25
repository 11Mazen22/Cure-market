/**
 * BatchInventoryManager.tsx — batches, expiry risk and FEFO.
 *
 * Pharmacy reality: a shelf is not a number, it is a set of lots with expiry
 * dates. This screen receives goods INTO a named lot with an expiry date,
 * shows what is expiring and what has already expired, writes expired stock
 * off (through the same audited `adjust_inventory` path the receipts use), and
 * previews which lots a quantity would consume (FEFO).
 *
 * Expired lots are never part of a FEFO plan — they are quarantined and shown
 * separately so they can be written off instead of reaching a customer.
 */

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import {
  ArrowDownTrayIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  QrCodeIcon,
  TagIcon,
  TruckIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import { getSupabaseClient } from "../../lib/supabaseClient";
import { cn } from "../components/UI";
import { getOrderPickList, listRecentBatchClaims, type PickList, type RecentBatchClaim } from "../../services/inventoryOpsApi";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminFormField,
  AdminPageShell,
  AdminSectionCard,
  type AdminRole,
} from "./adminShared";

interface BatchRow {
  id: string;
  product_id: string;
  name_ar: string | null;
  name_en: string | null;
  lot_code: string | null;
  expiry_date: string | null;
  quantity: number;
  unit_cost: number | null;
  branch_id: string | null;
}

interface ExpiryReport {
  horizonDays: number;
  expiringSoon: BatchRow[];
  expired: BatchRow[];
}

interface FefoPlan {
  requested: number;
  allocated: number;
  sufficient: boolean;
  plan: Array<{ batchId: string; lotCode: string | null; expiryDate: string | null; available: number; take: number }>;
  quarantined: Array<{ id: string; lot_code: string | null; expiry_date: string | null; quantity: number }>;
}

function fmtMoney(value: number | null, lang: "ar" | "en"): string {
  if (value === null) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 2,
  }).format(value);
}

export default function BatchInventoryManager() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const isAr = lang === "ar";

  const [report, setReport] = useState<ExpiryReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [horizon, setHorizon] = useState("90");
  const [batchFilter, setBatchFilter] = useState("");
  const [writeOffQtyByBatch, setWriteOffQtyByBatch] = useState<Record<string, string>>({});

  // Receipt
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ id: string; name: string }>>([]);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  const [qty, setQty] = useState("");
  const [expiry, setExpiry] = useState("");
  const [lot, setLot] = useState("");
  const [cost, setCost] = useState("");

  // FEFO preview
  const [fefoProduct, setFefoProduct] = useState("");
  const [fefoQty, setFefoQty] = useState("");
  const [fefo, setFefo] = useState<FefoPlan | null>(null);

  // FEFO claims (advisory pick allocations riding on reservations) + pick list
  const [claims, setClaims] = useState<RecentBatchClaim[]>([]);
  const [claimsBusy, setClaimsBusy] = useState(false);
  const [claimsError, setClaimsError] = useState("");
  const [pickOrderId, setPickOrderId] = useState("");
  const [pickList, setPickList] = useState<PickList | null>(null);

  const rpc = useCallback(async (fn: string, body: Record<string, unknown>) => {
    const supabase = getSupabaseClient();
    const { data, error: rpcError } = await supabase.rpc(fn, body as never);
    if (rpcError) throw new Error(rpcError.message);
    return data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = (await rpc("get_expiry_report", { p_within_days: Number(horizon) || 90, p_branch_id: null })) as ExpiryReport;
      setReport({ horizonDays: data.horizonDays, expiringSoon: data.expiringSoon ?? [], expired: data.expired ?? [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [rpc, horizon]);

  useEffect(() => {
    void load();
  }, [load]);

  const search = async (value: string) => {
    setQuery(value);
    if (value.trim().length < 2) {
      setHits([]);
      return;
    }
    try {
      const supabase = getSupabaseClient();
      const { data, error: rpcError } = await supabase.rpc("search_effective_products", {
        p_query: value.trim(),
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
      setHits(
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
    if (!selected) {
      toast.error(isAr ? "اختر المنتج أولًا" : "Pick a product first");
      return;
    }
    const quantity = Number(qty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast.error(isAr ? "الكمية غير صالحة" : "Invalid quantity");
      return;
    }
    setBusy(true);
    try {
      await rpc("receive_stock_batch", {
        p_product_id: selected.id,
        p_quantity: quantity,
        p_expiry_date: expiry || null,
        p_lot_code: lot.trim() || null,
        p_unit_cost: cost ? Number(cost) : null,
        p_branch_id: null,
        p_supplier_id: null,
        p_reason: "batch_receipt",
        p_idempotency_key: `batch-${selected.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      });
      toast.success(isAr ? "تم استلام التشغيلة" : "Batch received");
      setQty("");
      setExpiry("");
      setLot("");
      setCost("");
      setSelected(null);
      setQuery("");
      setHits([]);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const writeOff = async (batch: BatchRow) => {
    const customQtyRaw = (writeOffQtyByBatch[batch.id] ?? "").trim();
    const customQty = customQtyRaw ? Number(customQtyRaw) : null;
    if (customQty !== null && (!Number.isFinite(customQty) || customQty <= 0 || customQty > batch.quantity)) {
      toast.error(isAr ? "كمية الإتلاف غير صالحة" : "Invalid write-off quantity");
      return;
    }
    setBusy(true);
    try {
      await rpc("write_off_batch", {
        p_batch_id: batch.id,
        p_quantity: customQty,
        p_reason: "expired_write_off",
      });
      toast.success(isAr ? "تم إتلاف التشغيلة" : "Batch written off");
      setWriteOffQtyByBatch((prev) => {
        const next = { ...prev };
        delete next[batch.id];
        return next;
      });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const allRows = [
      ...(report?.expiringSoon ?? []).map((b) => ({ ...b, status: "expiring_soon" })),
      ...(report?.expired ?? []).map((b) => ({ ...b, status: "expired" })),
    ];
    if (allRows.length === 0) {
      toast.error(isAr ? "لا توجد تشغيلات للتصدير" : "No batches to export");
      return;
    }
    const headers = ["status", "product_id", "name_ar", "name_en", "lot_code", "expiry_date", "quantity", "unit_cost", "total_cost"];
    const lines = [headers.join(",")];
    for (const r of allRows) {
      const totalCost = r.unit_cost === null ? "" : (r.quantity * r.unit_cost).toFixed(2);
      lines.push(
        [
          r.status,
          r.product_id,
          `"${(r.name_ar ?? "").replace(/"/g, '""')}"`,
          `"${(r.name_en ?? "").replace(/"/g, '""')}"`,
          `"${(r.lot_code ?? "").replace(/"/g, '""')}"`,
          r.expiry_date ?? "",
          r.quantity,
          r.unit_cost ?? "",
          totalCost,
        ].join(","),
      );
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cure-market-batches-expiry-${horizon}d-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(isAr ? "تم تصدير تقرير الصلاحية CSV" : "Expiry report CSV exported");
  };

  const previewFefo = async () => {
    if (!fefoProduct.trim()) return;
    setBusy(true);
    try {
      const data = (await rpc("allocate_batches_fefo", {
        p_product_id: fefoProduct.trim(),
        p_quantity: fefoQty ? Number(fefoQty) : null,
        p_branch_id: null,
      })) as FefoPlan;
      setFefo(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const loadClaims = useCallback(async () => {
    setClaimsBusy(true);
    setClaimsError("");
    try {
      setClaims(await listRecentBatchClaims(12));
    } catch (err) {
      setClaimsError(err instanceof Error ? err.message : String(err));
    } finally {
      setClaimsBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadClaims();
  }, [loadClaims]);

  const loadPickList = async () => {
    const orderId = pickOrderId.trim();
    if (orderId.length < 10) {
      toast.error(isAr ? "أدخل معرّف الطلب" : "Enter the order id");
      return;
    }
    setClaimsBusy(true);
    try {
      setPickList(await getOrderPickList(orderId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setClaimsBusy(false);
    }
  };

  const filterBatchRows = (rows: BatchRow[]) => {
    const q = batchFilter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (b) =>
        (b.name_ar ?? "").toLowerCase().includes(q) ||
        (b.name_en ?? "").toLowerCase().includes(q) ||
        (b.lot_code ?? "").toLowerCase().includes(q) ||
        b.product_id.toLowerCase().includes(q),
    );
  };

  const filteredSoon = filterBatchRows(report?.expiringSoon ?? []);
  const filteredExpired = filterBatchRows(report?.expired ?? []);
  const soonValue = filteredSoon.reduce((s, b) => s + b.quantity * (b.unit_cost ?? 0), 0);
  const expiredValue = filteredExpired.reduce((s, b) => s + b.quantity * (b.unit_cost ?? 0), 0);

  const BatchTable = ({ rows, expired }: { rows: BatchRow[]; expired: boolean }) =>
    rows.length === 0 ? (
      <p className="text-sm text-slate-400">{isAr ? "لا توجد تشغيلات" : "No batches"}</p>
    ) : (
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 text-start font-bold">{isAr ? "المنتج" : "Product"}</th>
              <th className="px-3 py-2 text-start font-bold">{isAr ? "التشغيلة" : "Lot"}</th>
              <th className="px-3 py-2 text-start font-bold">{isAr ? "الانتهاء" : "Expiry"}</th>
              <th className="px-3 py-2 text-end font-bold">{isAr ? "الكمية" : "Quantity"}</th>
              <th className="px-3 py-2 text-end font-bold">{isAr ? "القيمة" : "Value"}</th>
              <th className="px-3 py-2 text-end font-bold">{isAr ? "إجراء" : "Action"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((b) => (
              <tr key={b.id}>
                <td className="px-3 py-2 font-semibold text-slate-700">
                  <div>{b.name_ar ?? b.name_en ?? b.product_id.slice(0, 8)}</div>
                  <button
                    type="button"
                    onClick={() => setFefoProduct(b.product_id)}
                    className="font-mono text-[10px] text-sky-600 hover:underline"
                    title={isAr ? "معاينة FEFO لهذا المنتج" : "Preview FEFO for this product"}
                  >
                    {b.product_id.slice(0, 8)} · FEFO
                  </button>
                </td>
                <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{b.lot_code ?? "—"}</td>
                <td className="px-3 py-2 text-slate-600">{b.expiry_date ?? "—"}</td>
                <td className="px-3 py-2 text-end font-bold text-slate-900">{b.quantity}</td>
                <td className="px-3 py-2 text-end text-slate-600">{fmtMoney(b.unit_cost === null ? null : b.quantity * b.unit_cost, lang)}</td>
                <td className="px-3 py-2 text-end">
                  {expired ? (
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={b.quantity}
                        value={writeOffQtyByBatch[b.id] ?? ""}
                        onChange={(e) => setWriteOffQtyByBatch((prev) => ({ ...prev, [b.id]: e.target.value }))}
                        placeholder={String(b.quantity)}
                        className="h-7 w-14 rounded-lg border border-slate-200 px-1.5 text-center text-xs font-bold"
                        dir="ltr"
                        title={isAr ? "كمية الإتلاف (اتركه فارغاً لإتلاف الكل)" : "Write-off qty (leave empty for all)"}
                      />
                      <button
                        type="button"
                        onClick={() => void writeOff(b)}
                        disabled={busy}
                        className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                      >
                        {isAr ? "إتلاف" : "Write off"}
                      </button>
                    </div>
                  ) : (
                    <Link
                      to="/admin/promotions"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-100"
                    >
                      <TagIcon className="h-3 w-3" />
                      {isAr ? "عرض ترويجي" : "Promote"}
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  return (
    <AdminPageShell userRole={user?.role as AdminRole | undefined} allowedRoles={["admin", "manager", "pharmacist"]} lang={lang}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
              {isAr ? "التشغيلات وتواريخ الانتهاء" : "Lots & expiry"}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
              {isAr ? "إدارة المخزون بالتشغيلات" : "Batch inventory control"}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              {isAr
                ? "الاستلام يُسجَّل في تشغيلة بتاريخ انتهاء، والتشغيلات المنتهية تُعرض للتلاف ولا تدخل في خطة الصرف."
                : "Receipts land in a lot with an expiry date; expired lots are listed for write-off and never enter a fulfilment plan."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              placeholder={isAr ? "بحث بالمنتج أو رقم التشغيلة..." : "Filter by product or lot code..."}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-teal-400"
            />
            <select
              value={horizon}
              onChange={(e) => setHorizon(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-teal-400"
            >
              <option value="30">30 {isAr ? "يومًا" : "days"}</option>
              <option value="90">90 {isAr ? "يومًا" : "days"}</option>
              <option value="180">180 {isAr ? "يومًا" : "days"}</option>
              <option value="365">365 {isAr ? "يومًا" : "days"}</option>
            </select>
            <Link
              to="/admin/labels"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <QrCodeIcon className="h-4 w-4 text-teal-600" />
              {isAr ? "طباعة ملصقات الباركود" : "Barcode Labels"}
            </Link>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
            >
              <ArrowDownTrayIcon className="h-4 w-4" />
              {isAr ? "تصدير CSV" : "Export CSV"}
            </button>
          </div>
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: isAr ? "تشغيلة قاربت الانتهاء" : "Lots expiring soon", value: filteredSoon.length, cls: "text-amber-600" },
            { label: isAr ? "قيمتها" : "Their value", value: fmtMoney(soonValue, lang), cls: "text-slate-900" },
            { label: isAr ? "تشغيلة منتهية" : "Expired lots", value: filteredExpired.length, cls: "text-rose-600" },
            { label: isAr ? "قيمتها" : "Their value", value: fmtMoney(expiredValue, lang), cls: "text-slate-900" },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">{c.label}</p>
              <p className={cn("mt-2 text-2xl font-black", c.cls)}>{c.value}</p>
            </div>
          ))}
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <AdminSectionCard
            eyebrow={isAr ? "قاربت الانتهاء" : "Expiring soon"}
            title={isAr ? "تشغيلات تنتهي قريبًا" : "Lots expiring soon"}
            accent="amber"
          >
            {loading ? (
              <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
            ) : (
              <BatchTable rows={filteredSoon} expired={false} />
            )}
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow={isAr ? "منتهية" : "Expired"}
            title={isAr ? "تشغيلات منتهية — يلزم إتلافها" : "Expired lots — write-off required"}
            accent="rose"
          >
            {filteredExpired.length > 0 && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5">
                <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <p className="text-[11px] leading-relaxed text-rose-800">
                  {isAr
                    ? "هذه التشغيلات لا تدخل في خطة الصرف (FEFO) حتى يتم إتلافها."
                    : "These lots never enter a FEFO plan until they are written off."}
                </p>
              </div>
            )}
            {loading ? (
              <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
            ) : (
              <BatchTable rows={filteredExpired} expired={true} />
            )}
          </AdminSectionCard>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <AdminSectionCard
            eyebrow={isAr ? "مطالبات الالتقاط (FEFO)" : "FEFO pick claims"}
            title={isAr ? "أحدث مطالبات التشغيلات" : "Recent batch claims"}
            description={
              isAr
                ? "تُسجَّل عند الحجز كدفتر استشاري لا يحرّك المخزون، وتُفرَج مع الحجز أو الالتزام بالطلب."
                : "Recorded at reservation as an advisory ledger that never moves stock; released with the reservation or committed to the order."
            }
            accent="teal"
          >
            {claimsError && <AdminErrorBanner message={claimsError} />}
            {claimsBusy ? (
              <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
            ) : claims.length === 0 ? (
              <AdminEmptyState
                title={isAr ? "لا توجد مطالبات" : "No claims yet"}
                description={
                  isAr
                    ? "المطالبات تظهر هنا بمجرد حجز منتج له تشغيلات."
                    : "Claims appear here as soon as a lot-tracked product is reserved."
                }
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "المنتج" : "Product"}</th>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "التشغيلة" : "Lot"}</th>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "الانتهاء" : "Expiry"}</th>
                      <th className="px-3 py-2 text-end font-bold">{isAr ? "من" : "Out of"}</th>
                      <th className="px-3 py-2 text-end font-bold">{isAr ? "المطالبة" : "Claimed"}</th>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "الحالة" : "State"}</th>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "الطلب" : "Order"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {claims.map((c) => (
                      <tr key={c.id}>
                        <td className="max-w-[150px] truncate px-3 py-2 font-semibold text-slate-700">{c.product_name ?? c.product_id.slice(0, 8)}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{c.lot_code ?? "—"}</td>
                        <td className="px-3 py-2 text-slate-600">{c.expiry_date ?? "—"}</td>
                        <td className="px-3 py-2 text-end text-slate-500">{c.lot_quantity ?? "—"}</td>
                        <td className="px-3 py-2 text-end font-bold text-slate-900">{c.quantity}</td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                              c.state === "active" ? "bg-teal-100 text-teal-800" : "bg-slate-100 text-slate-500",
                            )}
                            dir="ltr"
                          >
                            {c.state}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-slate-400">
                          {c.order_id ? c.order_id.slice(0, 8) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow={isAr ? "قائمة الالتقاط" : "Pick list"}
            title={isAr ? "قائمة التقاط طلب" : "Order pick list"}
            description={
              isAr
                ? "افتح التشغيلة الأقرب انتهاءً أولًا؛ المتبقي بعد الالتقاط يفترض التنفيذ الدقيق."
                : "Open the earliest-expiry lot first; the remainder assumes an exact pick."
            }
            accent="sky"
          >
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <AdminFormField
                label={isAr ? "معرّف الطلب" : "Order id"}
                value={pickOrderId}
                onChange={setPickOrderId}
                placeholder="uuid"
                dir="ltr"
              />
              <button
                type="button"
                onClick={() => void loadPickList()}
                disabled={claimsBusy}
                className="mt-[22px] inline-flex h-10 items-center justify-center rounded-xl border border-sky-300 bg-white px-4 text-sm font-bold text-sky-700 transition hover:bg-sky-50 disabled:opacity-50"
              >
                {isAr ? "استخراج" : "Get list"}
              </button>
            </div>
            {pickList && (
              <div className="mt-4 space-y-2">
                {pickList.claims.length === 0 ? (
                  <AdminEmptyState
                    title={isAr ? "لا مطالبات لهذا الطلب" : "No claims for this order"}
                    description={
                      isAr
                        ? "طلبات المنتجات بلا تشغيلات لا تنتج مطالبات."
                        : "Orders of no-lot products produce no claims."
                    }
                  />
                ) : (
                  <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                    {pickList.claims.map((c) => (
                      <li key={c.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <span className="max-w-[55%] truncate font-semibold text-slate-700">
                          {c.name_ar ?? c.name_en ?? c.product_id.slice(0, 8)}
                          {" · "}
                          <span className="font-mono text-slate-500">{c.lot_code ?? "—"}</span>
                          {" · "}
                          <span className="text-slate-500">{c.expiry_date ?? "—"}</span>
                        </span>
                        <span className="font-bold text-slate-800">
                          {c.quantity}
                          {" / "}
                          <span className="text-slate-500">
                            {c.remainder_after_pick === null ? "—" : c.remainder_after_pick}
                          </span>
                          {" · "}
                          <span className={c.state === "active" ? "text-teal-700" : "text-slate-400"} dir="ltr">{c.state}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[11px] text-slate-400">{pickList.definitions?.order ?? ""}</p>
              </div>
            )}
          </AdminSectionCard>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <AdminSectionCard
            eyebrow={isAr ? "استلام" : "Receiving"}
            title={isAr ? "استلام تشغيلة" : "Receive a lot"}
            accent="teal"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="relative sm:col-span-2">
                <AdminFormField
                  label={isAr ? "ابحث عن المنتج" : "Search the product"}
                  value={query}
                  onChange={(v) => void search(v)}
                  placeholder={isAr ? "اسم المنتج أو الكود" : "Product name or code"}
                />
                {hits.length > 0 && (
                  <ul className="absolute z-20 mt-1 w-full divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                    {hits.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(p);
                            setHits([]);
                            setQuery(p.name);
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
              <AdminFormField label={isAr ? "الكمية" : "Quantity"} value={qty} onChange={setQty} type="number" required />
              <AdminFormField label={isAr ? "تاريخ الانتهاء" : "Expiry date"} value={expiry} onChange={setExpiry} type="date" />
              <AdminFormField label={isAr ? "رقم التشغيلة" : "Lot code"} value={lot} onChange={setLot} />
              <AdminFormField label={isAr ? "سعر التكلفة" : "Unit cost (EGP)"} value={cost} onChange={setCost} type="number" />
            </div>
            {selected && (
              <p className="mt-2 text-xs font-semibold text-teal-700">
                {isAr ? "المنتج" : "Product"}: {selected.name}
              </p>
            )}
            <button
              type="button"
              onClick={receive}
              disabled={busy || !selected}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
            >
              <TruckIcon className="h-4 w-4" />
              {isAr ? "تأكيد الاستلام" : "Confirm receipt"}
            </button>
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow="FEFO"
            title={isAr ? "معاينة خطة الصرف" : "FEFO allocation preview"}
            description={
              isAr
                ? "معاينة فقط: أي التشغيلات ستُصرف أولًا (الأقرب انتهاءً) عند طلب كمية."
                : "Preview only: which lots would be consumed first (nearest expiry) for a requested quantity."
            }
            accent="sky"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminFormField
                label={isAr ? "معرّف المنتج" : "Product id"}
                value={fefoProduct}
                onChange={setFefoProduct}
                placeholder="uuid"
                dir="ltr"
              />
              <AdminFormField
                label={isAr ? "الكمية المطلوبة" : "Requested quantity"}
                value={fefoQty}
                onChange={setFefoQty}
                type="number"
              />
            </div>
            <button
              type="button"
              onClick={previewFefo}
              disabled={busy}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl border border-sky-300 bg-white px-4 text-sm font-bold text-sky-700 transition hover:bg-sky-50 disabled:opacity-50"
            >
              <MagnifyingGlassIcon className="h-4 w-4" />
              {isAr ? "معاينة" : "Preview"}
            </button>

            {fefo && (
              <div className="mt-4 space-y-2">
                <p className="text-xs font-bold text-slate-600">
                  {isAr ? "مخصّص" : "Allocated"}: {fefo.allocated} / {fefo.requested} ·{" "}
                  {fefo.sufficient ? (
                    <span className="text-emerald-600">{isAr ? "كافٍ" : "sufficient"}</span>
                  ) : (
                    <span className="text-rose-600">{isAr ? "غير كافٍ" : "insufficient"}</span>
                  )}
                </p>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                  {fefo.plan.map((p) => (
                    <li key={p.batchId} className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="font-mono text-slate-500">
                        {p.lotCode ?? p.batchId.slice(0, 8)} · {p.expiryDate ?? "—"}
                      </span>
                      <span className="font-bold text-slate-800">
                        {p.take} / {p.available}
                      </span>
                    </li>
                  ))}
                  {fefo.quarantined.map((q) => (
                    <li key={q.id} className="flex items-center justify-between bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      <span className="font-mono">
                        {q.lot_code ?? q.id.slice(0, 8)} · {q.expiry_date}
                      </span>
                      <span className="font-bold">{isAr ? "محجوزة — منتهية" : "quarantined — expired"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!fefo && (
              <div className="mt-4">
                <AdminEmptyState
                  title={isAr ? "لا توجد معاينة بعد" : "No preview yet"}
                  description={
                    isAr
                      ? "أدخل معرّف المنتج والكمية لمعاينة خطة الصرف."
                      : "Enter a product id and a quantity to preview the plan."
                  }
                />
              </div>
            )}
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
              <ClockIcon className="h-3.5 w-3.5" />
              {isAr ? "المعاينة لا تحرّك المخزون إطلاقًا." : "A preview never moves stock."}
            </p>
          </AdminSectionCard>
        </div>
      </div>
    </AdminPageShell>
  );
}
