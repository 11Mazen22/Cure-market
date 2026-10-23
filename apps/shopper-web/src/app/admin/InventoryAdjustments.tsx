/**
 * InventoryAdjustments.tsx — audited stock corrections with their ledger.
 *
 * The physical shelf count is the source of truth: when it drifts from the
 * system (damage, miscount, expiry absorbed elsewhere), staff record a SIGNED
 * delta through `adjust_inventory`, the audited server-side path that refuses
 * to drop the shelf below live reservations. Every change lands in the
 * movement ledger (`get_stock_movement_feed`) shown on the same screen, so an
 * adjustment without its audit line is never possible.
 */

import { useCallback, useEffect, useState } from "react";
import {
  ArrowsRightLeftIcon,
  ScaleIcon,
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
import {
  adjustStock,
  getStockMovementFeed,
  type AdjustStockResult,
  type MovementFeed,
  type StockMovement,
} from "../../services/inventoryOpsApi";
const ADJUST_REASONS = ["cycle_count_correction", "damage_write_off", "expired_write_off", "theft_loss", "supplier_dispute"] as const;

function fmtTime(iso: string, lang: "ar" | "en"): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function signedClass(value: number | null): string {
  if (value === null) return "text-slate-400";
  if (value > 0) return "text-emerald-600";
  if (value < 0) return "text-rose-600";
  return "text-slate-500";
}

export default function InventoryAdjustments() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const isAr = lang === "ar";

  const [feed, setFeed] = useState<MovementFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Adjustment form
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ id: string; name: string }>>([]);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState<string>(ADJUST_REASONS[0]);
  const [lastAdjust, setLastAdjust] = useState<AdjustStockResult | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getStockMovementFeed({ productId: null, limit: 30 });
      setFeed(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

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

  const adjust = async () => {
    if (!selected) {
      toast.error(isAr ? "اختر المنتج أولًا" : "Pick a product first");
      return;
    }
    const value = Number(delta);
    if (!Number.isFinite(value) || Math.trunc(value) === 0) {
      toast.error(isAr ? "أدخل فرقًا لا يساوي صفرًا" : "Enter a non-zero delta");
      return;
    }
    setBusy(true);
    try {
      const result = await adjustStock({
        productId: selected.id,
        delta: Math.trunc(value),
        reason,
        idempotencyKey: `adjust-${selected.id.slice(0, 8)}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      });
      setLastAdjust(result);
      toast.success(
        result.replay
          ? isAr ? "كرر الطلب — لم يتغير المخزون" : "Replayed request — stock unchanged"
          : isAr ? "تم تسجيل التسوية" : "Adjustment recorded",
      );
      setDelta("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const refreshFor = async (productId: string | null) => {
    setBusy(true);
    try {
      const data = await getStockMovementFeed({ productId, limit: 30 });
      setFeed(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const adjustCount = (feed?.movements ?? []).filter((m) => m.kind === "adjust").length;
  const movements: StockMovement[] = feed?.movements ?? [];

  return (
    <AdminPageShell userRole={user?.role as AdminRole | undefined} allowedRoles={["admin", "manager", "pharmacist"]} lang={lang}>
      <div className="space-y-5">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
            {isAr ? "تسويات المخزون والسجل" : "Stock adjustments & ledger"}
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
            {isAr ? "تسوية المخزون الفعلي" : "Physical stock adjustment"}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            {isAr
              ? "الفرق يُسجَّل بإشارة سالبة أو موجبة عبر مسار مدقَّق على الخادم، ولا يمكن أن ينزل الرف تحت وحدات مقيّدة مسبقًا."
              : "A signed delta is recorded through an audited server path that refuses to drop the shelf below live reservations."}
          </p>
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-3">
          {[
            { label: isAr ? "حركات مسجَّلة" : "Ledger entries", value: movements.length, cls: "text-slate-900" },
            { label: isAr ? "منها تسويات" : "Of which adjustments", value: adjustCount, cls: "text-amber-600" },
            { label: isAr ? "آخر حركة" : "Last movement", value: movements[0] ? fmtTime(movements[0].created_at, lang) : "—", cls: "text-slate-700" },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">{c.label}</p>
              <p className={cn("mt-2 text-lg font-black", c.cls)}>{c.value}</p>
            </div>
          ))}
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <AdminSectionCard
            eyebrow={isAr ? "تسوية" : "Adjustment"}
            title={isAr ? "تسجيل فرق فعلي" : "Record a stock delta"}
            accent="amber"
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
              <AdminFormField
                label={isAr ? "الفرق (+ / −)" : "Delta (+ / −)"}
                value={delta}
                onChange={setDelta}
                type="number"
                required
              />
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  {isAr ? "السبب" : "Reason"}
                </label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-amber-400"
                  dir="ltr"
                >
                  {ADJUST_REASONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
            </div>
            {selected && (
              <p className="mt-2 text-xs font-semibold text-amber-700">
                {isAr ? "المنتج" : "Product"}: {selected.name}
              </p>
            )}
            <button
              type="button"
              onClick={adjust}
              disabled={busy || !selected}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
            >
              <ScaleIcon className="h-4 w-4" />
              {isAr ? "تسجيل التسوية" : "Record adjustment"}
            </button>
            {lastAdjust && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {isAr ? "الرف بعد التسوية" : "Shelf after adjustment"}: {lastAdjust.total ?? "—"}
                {" · "}
                {isAr ? "متاح" : "available"}: {lastAdjust.available ?? "—"}
                {lastAdjust.replay ? ` · ${isAr ? "إعادة استيفاء" : "idempotent replay"}` : ""}
              </div>
            )}
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow={isAr ? "سجل الحركات" : "Movement ledger"}
            title={isAr ? "حركات المخزون الأخيرة" : "Recent stock movements"}
            description={
              isAr
                ? "كل حركة إخراج/إدخال مدققة: التسوية فقط تغيّر الرف، والحجز والالتزام يغيّران المقاطع الأخرى."
                : "Every audited movement: only adjust moves the shelf; reserve and commit move other counters."
            }
            accent="sky"
          >
            <div className="mb-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void refreshFor(null)}
                disabled={busy}
                className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700 transition hover:bg-sky-50 disabled:opacity-50"
              >
                {isAr ? "كل المنتجات" : "All products"}
              </button>
              {selected && (
                <button
                  type="button"
                  onClick={() => void refreshFor(selected.id)}
                  disabled={busy}
                  className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700 transition hover:bg-sky-50 disabled:opacity-50"
                >
                  {isAr ? "المنتج المختار فقط" : "Selected product only"}
                </button>
              )}
            </div>
            {loading ? (
              <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
            ) : movements.length === 0 ? (
              <AdminEmptyState
                title={isAr ? "لا حركات بعد" : "No movements yet"}
                description={isAr ? "ستظهر الحركات هنا بمجرد تسجيلها." : "Movements appear here as soon as they are recorded."}
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "الوقت" : "When"}</th>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "النوع" : "Kind"}</th>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "المنتج" : "Product"}</th>
                      <th className="px-3 py-2 text-end font-bold">{isAr ? "الفرق" : "Δ shelf"}</th>
                      <th className="px-3 py-2 text-end font-bold">{isAr ? "بعد" : "After"}</th>
                      <th className="px-3 py-2 text-start font-bold">{isAr ? "الموظف" : "Staff"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {movements.map((m) => (
                      <tr key={m.id}>
                        <td className="whitespace-nowrap px-3 py-2 text-[11px] text-slate-500">{fmtTime(m.created_at, lang)}</td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold",
                              m.kind === "adjust" && "bg-amber-100 text-amber-800",
                              m.kind !== "adjust" && "bg-slate-100 text-slate-600",
                            )}
                            dir="ltr"
                          >
                            {m.kind}
                          </span>
                        </td>
                        <td className="max-w-[160px] truncate px-3 py-2 text-slate-700">{m.name_ar ?? m.name_en ?? m.product_id.slice(0, 8)}</td>
                        <td className={cn("px-3 py-2 text-end font-bold", signedClass(m.delta_total))}>
                          {m.delta_total === null ? "—" : m.delta_total > 0 ? `+${m.delta_total}` : m.delta_total}
                        </td>
                        <td className="px-3 py-2 text-end font-mono text-[11px] text-slate-600">{m.total_after ?? "—"}</td>
                        <td className="px-3 py-2 text-[11px] text-slate-500">{m.actor_name ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
              <ArrowsRightLeftIcon className="h-3.5 w-3.5" />
              {feed?.definitions?.kind ?? (isAr ? "kind = adjust | reserve | commit | release | order_commit | expired_release" : "kind = adjust | reserve | commit | release | order_commit | expired_release")}
            </p>
          </AdminSectionCard>
        </div>
      </div>
    </AdminPageShell>
  );
}
