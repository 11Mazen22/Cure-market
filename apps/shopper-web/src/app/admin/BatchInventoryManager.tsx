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
import {
  ClockIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  TruckIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import { getSupabaseClient } from "../../lib/supabaseClient";
import { cn } from "../components/UI";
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
    setBusy(true);
    try {
      await rpc("write_off_batch", { p_batch_id: batch.id, p_quantity: null, p_reason: "expired_write_off" });
      toast.success(isAr ? "تم إتلاف التشغيلة" : "Batch written off");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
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

  const soonValue = (report?.expiringSoon ?? []).reduce((s, b) => s + b.quantity * (b.unit_cost ?? 0), 0);
  const expiredValue = (report?.expired ?? []).reduce((s, b) => s + b.quantity * (b.unit_cost ?? 0), 0);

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
              {expired && <th className="px-3 py-2 text-end font-bold" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((b) => (
              <tr key={b.id}>
                <td className="px-3 py-2 font-semibold text-slate-700">{b.name_ar ?? b.product_id.slice(0, 8)}</td>
                <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{b.lot_code ?? "—"}</td>
                <td className="px-3 py-2 text-slate-600">{b.expiry_date ?? "—"}</td>
                <td className="px-3 py-2 text-end font-bold text-slate-900">{b.quantity}</td>
                <td className="px-3 py-2 text-end text-slate-600">{fmtMoney(b.unit_cost === null ? null : b.quantity * b.unit_cost, lang)}</td>
                {expired && (
                  <td className="px-3 py-2 text-end">
                    <button
                      type="button"
                      onClick={() => void writeOff(b)}
                      disabled={busy}
                      className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                    >
                      {isAr ? "إتلاف" : "Write off"}
                    </button>
                  </td>
                )}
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
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: isAr ? "تشغيلة قاربت الانتهاء" : "Lots expiring soon", value: (report?.expiringSoon ?? []).length, cls: "text-amber-600" },
            { label: isAr ? "قيمتها" : "Their value", value: fmtMoney(soonValue, lang), cls: "text-slate-900" },
            { label: isAr ? "تشغيلة منتهية" : "Expired lots", value: (report?.expired ?? []).length, cls: "text-rose-600" },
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
            title={isAr ? "تشغiles تنتهي قريبًا" : "Lots expiring soon"}
            accent="amber"
          >
            {loading ? (
              <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
            ) : (
              <BatchTable rows={report?.expiringSoon ?? []} expired={false} />
            )}
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow={isAr ? "منتهية" : "Expired"}
            title={isAr ? "تشغيلات منتهية — يلزم إتلافها" : "Expired lots — write-off required"}
            accent="rose"
          >
            {(report?.expired ?? []).length > 0 && (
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
              <BatchTable rows={report?.expired ?? []} expired={true} />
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
