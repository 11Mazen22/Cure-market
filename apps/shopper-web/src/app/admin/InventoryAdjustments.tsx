/**
 * InventoryAdjustments.tsx — Physical Stocktake Worksheet (`ورقة الجرد المخزني`)
 * & Audited Stock Adjustments Ledger (`/admin/inventory`).
 *
 * The physical shelf count is the source of truth: when it drifts from the
 * system (damage, miscount, expiry absorbed elsewhere), staff either:
 *   1. Run a multi-item Physical Stocktake Worksheet (`الجرد المخزني الفعلي`),
 *      entering physical counts against system stock and committing all
 *      non-zero variances in one audited batch via `adjust_inventory`, OR
 *   2. Record a single signed delta (`+ / −`) directly.
 *
 * Every change lands in the movement ledger (`get_stock_movement_feed`) shown
 * on the same screen, so an adjustment without its audit line is never possible.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownTrayIcon,
  ArrowsRightLeftIcon,
  CheckBadgeIcon,
  ClipboardDocumentCheckIcon,
  PlusIcon,
  PrinterIcon,
  ScaleIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import { useCatalog } from "../../contexts/CatalogContext";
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
  buildStocktakeAdjustments,
  buildStocktakeCsv,
  computeStocktakeVariance,
  getStockMovementFeed,
  type AdjustStockResult,
  type MovementFeed,
  type StockMovement,
  type StocktakeWorksheetRow,
} from "../../services/inventoryOpsApi";

const ADJUST_REASONS = [
  "cycle_count_correction",
  "damage_write_off",
  "expired_write_off",
  "theft_loss",
  "supplier_dispute",
] as const;

function fmtTime(iso: string, lang: "ar" | "en"): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function fmtMoney(value: number | null, lang: "ar" | "en"): string {
  if (value === null) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 2,
  }).format(value);
}

function signedClass(value: number | null): string {
  if (value === null) return "text-slate-400";
  if (value > 0) return "text-emerald-600";
  if (value < 0) return "text-rose-600";
  return "text-slate-500";
}

function downloadTextFile(filename: string, content: string, mime = "text/csv;charset=utf-8;") {
  const blob = new Blob(["\uFEFF" + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function InventoryAdjustments() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const { products, refreshCatalog } = useCatalog();
  const isAr = lang === "ar";

  const [activeTab, setActiveTab] = useState<"worksheet" | "single">("worksheet");
  const [feed, setFeed] = useState<MovementFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [kindFilter, setKindFilter] = useState<string>("all");

  // Single Adjustment form
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ id: string; name: string }>>([]);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState<string>(ADJUST_REASONS[0]);
  const [lastAdjust, setLastAdjust] = useState<AdjustStockResult | null>(null);

  // Physical Stocktake Worksheet state
  const [worksheetSearch, setWorksheetSearch] = useState("");
  const [worksheetRows, setWorksheetRows] = useState<StocktakeWorksheetRow[]>([]);
  const [stocktakeSessionId, setStocktakeSessionId] = useState(() => `st-${Date.now()}`);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getStockMovementFeed({ productId: null, limit: 50 });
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

  // Seed worksheet with low-stock or first 12 catalog items when empty
  const populateWorksheetSample = useCallback(
    (mode: "low_stock" | "top_catalog") => {
      const candidates =
        mode === "low_stock"
          ? products.filter((p) => (p.stock ?? 0) <= 10).slice(0, 20)
          : products.slice(0, 20);
      if (candidates.length === 0) {
        toast.info(isAr ? "لا توجد أصناف مطابقة في الكتالوج حالياً" : "No matching catalog products found");
        return;
      }
      setWorksheetRows((prev) => {
        const existingIds = new Set(prev.map((r) => r.productId));
        const added: StocktakeWorksheetRow[] = candidates
          .filter((p) => !existingIds.has(String(p.id)))
          .map((p) => ({
            productId: String(p.id),
            nameAr: p.name || p.nameEn || String(p.id),
            nameEn: p.nameEn || null,
            barcode: p.barcode || p.code || null,
            systemStock: Math.max(0, Math.trunc(p.stock ?? 0)),
            physicalCount: null,
            unitPrice: Number(p.price) || 0,
          }));
        return [...prev, ...added];
      });
    },
    [products, isAr],
  );

  const worksheetSearchCandidates = useMemo(() => {
    const q = worksheetSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    const existingIds = new Set(worksheetRows.map((r) => r.productId));
    return products
      .filter((p) => {
        if (existingIds.has(String(p.id))) return false;
        const nAr = (p.name ?? "").toLowerCase();
        const nEn = (p.nameEn ?? "").toLowerCase();
        const bc = String(p.barcode ?? p.code ?? "").toLowerCase();
        return nAr.includes(q) || nEn.includes(q) || bc.includes(q);
      })
      .slice(0, 8);
  }, [worksheetSearch, products, worksheetRows]);

  const addProductToWorksheet = (p: (typeof products)[number]) => {
    setWorksheetRows((prev) => [
      ...prev,
      {
        productId: String(p.id),
        nameAr: p.name || p.nameEn || String(p.id),
        nameEn: p.nameEn || null,
        barcode: p.barcode || p.code || null,
        systemStock: Math.max(0, Math.trunc(p.stock ?? 0)),
        physicalCount: Math.max(0, Math.trunc(p.stock ?? 0)),
        unitPrice: Number(p.price) || 0,
      },
    ]);
    setWorksheetSearch("");
  };

  const updatePhysicalCount = (productId: string, rawValue: string) => {
    setWorksheetRows((prev) =>
      prev.map((row) => {
        if (row.productId !== productId) return row;
        if (rawValue.trim() === "") {
          return { ...row, physicalCount: null };
        }
        const parsed = Number(rawValue);
        return {
          ...row,
          physicalCount: Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : null,
        };
      }),
    );
  };

  const removeWorksheetRow = (productId: string) => {
    setWorksheetRows((prev) => prev.filter((r) => r.productId !== productId));
  };

  const stocktakeSummary = useMemo(() => {
    let counted = 0;
    let shortageUnits = 0;
    let surplusUnits = 0;
    let netValueImpact = 0;
    for (const r of worksheetRows) {
      const v = computeStocktakeVariance(r.systemStock, r.physicalCount, r.unitPrice);
      if (v.delta !== null) {
        counted += 1;
        if (v.delta < 0) shortageUnits += Math.abs(v.delta);
        if (v.delta > 0) surplusUnits += v.delta;
        netValueImpact += v.valueImpactEgp ?? 0;
      }
    }
    const plan = buildStocktakeAdjustments(stocktakeSessionId, worksheetRows);
    return {
      totalRows: worksheetRows.length,
      counted,
      shortageUnits,
      surplusUnits,
      netValueImpact: Math.round(netValueImpact * 100) / 100,
      plan,
    };
  }, [worksheetRows, stocktakeSessionId]);

  const commitStocktakeVariances = async () => {
    if (stocktakeSummary.plan.length === 0) {
      toast.info(
        isAr
          ? "لا توجد فروق جرد غير صفرية لاعتمادها."
          : "No non-zero stocktake variances to commit.",
      );
      return;
    }
    setBusy(true);
    let applied = 0;
    try {
      for (const item of stocktakeSummary.plan) {
        const res = await adjustStock({
          productId: item.productId,
          delta: item.delta,
          reason: item.reason,
          idempotencyKey: item.idempotencyKey,
        });
        applied += 1;
        if (res.total !== null) {
          const newTotal = res.total;
          setWorksheetRows((prev) =>
            prev.map((r) =>
              r.productId === item.productId
                ? { ...r, systemStock: newTotal, physicalCount: newTotal }
                : r,
            ),
          );
        }
      }
      toast.success(
        isAr
          ? `تم اعتماد الجرد وتطبيق ${applied} تسوية مخزنية مدققة بنجاح`
          : `Committed stocktake and applied ${applied} audited stock adjustments`,
      );
      setStocktakeSessionId(`st-${Date.now()}`);
      await Promise.all([load(), refreshCatalog()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const exportWorksheetCsv = () => {
    if (worksheetRows.length === 0) {
      toast.error(isAr ? "ورقة الجرد فارغة" : "Stocktake worksheet is empty");
      return;
    }
    const csv = buildStocktakeCsv(worksheetRows);
    downloadTextFile(`curemarket-stocktake-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    toast.success(isAr ? "تم تصدير ورقة الجرد CSV" : "Stocktake worksheet exported to CSV");
  };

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
          ? isAr
            ? "كرر الطلب — لم يتغير المخزون"
            : "Replayed request — stock unchanged"
          : isAr
            ? "تم تسجيل التسوية"
            : "Adjustment recorded",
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
      const data = await getStockMovementFeed({ productId, limit: 50 });
      setFeed(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const allMovements: StockMovement[] = feed?.movements ?? [];
  const adjustCount = allMovements.filter((m) => m.kind === "adjust").length;
  const movements = useMemo(
    () => (kindFilter === "all" ? allMovements : allMovements.filter((m) => m.kind === kindFilter)),
    [allMovements, kindFilter],
  );

  const exportMovementsCsv = () => {
    if (movements.length === 0) {
      toast.error(isAr ? "لا توجد حركات لتصديرها" : "No movements to export");
      return;
    }
    const lines = [
      ["id", "created_at", "kind", "product_id", "product_name", "delta_total", "total_after", "actor_name"].join(","),
      ...movements.map((m) =>
        [
          m.id,
          m.created_at,
          m.kind,
          m.product_id,
          `"${(m.name_ar ?? m.name_en ?? "").replace(/"/g, '""')}"`,
          m.delta_total ?? "",
          m.total_after ?? "",
          `"${(m.actor_name ?? "").replace(/"/g, '""')}"`,
        ].join(","),
      ),
    ];
    downloadTextFile(`curemarket-stock-movements-${new Date().toISOString().slice(0, 10)}.csv`, lines.join("\n"));
    toast.success(isAr ? "تم تصدير سجل الحركات CSV" : "Stock movements exported to CSV");
  };

  return (
    <AdminPageShell
      userRole={user?.role as AdminRole | undefined}
      allowedRoles={["admin", "manager", "pharmacist"]}
      lang={lang}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
              {isAr ? "الجرد المخزني وتسويات الرصيد" : "Stocktake & stock adjustments"}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
              {isAr ? "الجرد المخزني الفعلي وسجل الحركات" : "Physical Stocktake & Movement Ledger"}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              {isAr
                ? "نفّذ جرداً فعلياً للأصناف مع حساب تلقائي للعجز والزيادة واعتماد الفروق دفعة واحدة، أو سجّل تسوية فردية مدققة."
                : "Run a multi-item physical stocktake worksheet with automatic shortage/surplus variance calculation, or record single audited adjustments."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("worksheet")}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black transition",
                activeTab === "worksheet"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              <ClipboardDocumentCheckIcon className="h-4 w-4" />
              {isAr ? "ورقة الجرد المخزني (Stocktake)" : "Stocktake Worksheet"}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("single")}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black transition",
                activeTab === "single"
                  ? "bg-teal-700 text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              <ScaleIcon className="h-4 w-4" />
              {isAr ? "تسوية سريعة لصنف" : "Single Item Delta"}
            </button>
          </div>
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: isAr ? "حركات مسجَّلة بالسجل" : "Ledger entries",
              value: allMovements.length,
              cls: "text-slate-900",
            },
            {
              label: isAr ? "منها تسويات جرد" : "Audited adjustments",
              value: adjustCount,
              cls: "text-amber-600",
            },
            {
              label: isAr ? "أصناف بورقة الجرد الحالية" : "Worksheet items",
              value: `${stocktakeSummary.counted} / ${stocktakeSummary.totalRows}`,
              cls: "text-teal-700",
            },
            {
              label: isAr ? "صافي أثر فروق الجرد" : "Net worksheet variance",
              value: fmtMoney(stocktakeSummary.netValueImpact, lang),
              cls:
                stocktakeSummary.netValueImpact < 0
                  ? "text-rose-600"
                  : stocktakeSummary.netValueImpact > 0
                    ? "text-emerald-600"
                    : "text-slate-700",
            },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
                {c.label}
              </p>
              <p className={cn("mt-2 text-lg font-black", c.cls)}>{c.value}</p>
            </div>
          ))}
        </div>

        {activeTab === "worksheet" ? (
          <AdminSectionCard
            eyebrow={isAr ? "الجرد المخزني الفعلي" : "Physical Stocktake Worksheet"}
            title={isAr ? "مطابقة الرصيد الدفتري بالجرد الفعلي على الرف" : "Reconcile System Stock vs Physical Shelf Count"}
            description={
              isAr
                ? "أضف الأصناف بالباركود أو البحث أو حمّل الأصناف منخفضة الرصيد، ثم أدخل الكمية الفعلية على الرف واضغط «اعتماد الجرد وتطبيق الفروق»."
                : "Add items by barcode/search or load low-stock items, enter physical shelf counts, and click Commit Stocktake Variances."
            }
            accent="teal"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => populateWorksheetSample("low_stock")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  {isAr ? "تحميل النواقص والأصناف الحرجة" : "Load Low-Stock Items"}
                </button>
                <button
                  type="button"
                  onClick={() => populateWorksheetSample("top_catalog")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  {isAr ? "تحميل عينة (20 صنف)" : "Load Top 20 Items"}
                </button>
                <button
                  type="button"
                  onClick={exportWorksheetCsv}
                  disabled={worksheetRows.length === 0}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <ArrowDownTrayIcon className="h-3.5 w-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={worksheetRows.length === 0}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <PrinterIcon className="h-3.5 w-3.5" />
                  {isAr ? "طباعة" : "Print"}
                </button>
              </div>
            }
          >
            <div className="space-y-4">
              {/* Search / Barcode Add */}
              <div className="relative max-w-xl">
                <AdminFormField
                  label={isAr ? "إضافة صنف لورقة الجرد (بالاسم أو الباركود)" : "Add product to worksheet (by name or barcode)"}
                  value={worksheetSearch}
                  onChange={setWorksheetSearch}
                  placeholder={isAr ? "امسح الباركود أو اكتب اسم الدواء..." : "Scan barcode or type medication name..."}
                />
                {worksheetSearchCandidates.length > 0 && (
                  <ul className="absolute z-20 mt-1 w-full divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                    {worksheetSearchCandidates.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => addProductToWorksheet(p)}
                          className="flex w-full items-center justify-between px-3.5 py-2.5 text-start text-sm hover:bg-teal-50/60"
                        >
                          <span className="font-bold text-slate-800">
                            {isAr ? p.name : p.nameEn || p.name}
                          </span>
                          <span className="text-xs font-semibold text-slate-500">
                            {isAr ? `الرصيد الدفتري: ${p.stock ?? 0}` : `System: ${p.stock ?? 0}`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {worksheetRows.length === 0 ? (
                <AdminEmptyState
                  title={isAr ? "ورقة الجرد فارغة حالياً" : "Stocktake worksheet is empty"}
                  description={
                    isAr
                      ? "ابحث عن صنف أعلاه أو اضغط «تحميل النواقص والأصناف الحرجة» لبدء الجرد الفعلي."
                      : "Search for a product above or click 'Load Low-Stock Items' to start counting."
                  }
                />
              ) : (
                <>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full min-w-[46rem] text-sm">
                      <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3 py-2.5 text-start">{isAr ? "الصنف" : "Product"}</th>
                          <th className="px-3 py-2.5 text-start">{isAr ? "الباركود / الكود" : "Barcode"}</th>
                          <th className="px-3 py-2.5 text-end">{isAr ? "الرصيد الدفتري" : "System Stock"}</th>
                          <th className="px-3 py-2.5 text-center">{isAr ? "الجرد الفعلي" : "Physical Count"}</th>
                          <th className="px-3 py-2.5 text-end">{isAr ? "الفرق (Δ)" : "Variance (Δ)"}</th>
                          <th className="px-3 py-2.5 text-end">{isAr ? "الأثر القيمي" : "Retail Impact"}</th>
                          <th className="px-3 py-2.5 text-center">{isAr ? "الحالة" : "Status"}</th>
                          <th className="px-3 py-2.5 text-end" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {worksheetRows.map((row) => {
                          const v = computeStocktakeVariance(row.systemStock, row.physicalCount, row.unitPrice);
                          return (
                            <tr key={row.productId} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2.5 font-bold text-slate-800">
                                {isAr ? row.nameAr : row.nameEn || row.nameAr}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-xs text-slate-500" dir="ltr">
                                {row.barcode ?? row.productId.slice(0, 8)}
                              </td>
                              <td className="px-3 py-2.5 text-end font-mono font-bold text-slate-700">
                                {row.systemStock}
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="number"
                                  min={0}
                                  value={row.physicalCount === null ? "" : row.physicalCount}
                                  onChange={(e) => updatePhysicalCount(row.productId, e.target.value)}
                                  placeholder="—"
                                  dir="ltr"
                                  className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2.5 text-center font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                                />
                              </td>
                              <td className={cn("px-3 py-2.5 text-end font-mono font-black", signedClass(v.delta))}>
                                {v.delta === null ? "—" : v.delta > 0 ? `+${v.delta}` : v.delta}
                              </td>
                              <td className={cn("px-3 py-2.5 text-end text-xs font-bold", signedClass(v.valueImpactEgp))}>
                                {fmtMoney(v.valueImpactEgp, lang)}
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                {v.status === "matched" && (
                                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                                    {isAr ? "مطابق" : "Matched"}
                                  </span>
                                )}
                                {v.status === "shortage" && (
                                  <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                                    {isAr ? "عجز" : "Shortage"}
                                  </span>
                                )}
                                {v.status === "surplus" && (
                                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-700">
                                    {isAr ? "زيادة" : "Surplus"}
                                  </span>
                                )}
                                {v.status === "uncounted" && (
                                  <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-500">
                                    {isAr ? "لم يُجرد" : "Uncounted"}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-end">
                                <button
                                  type="button"
                                  onClick={() => removeWorksheetRow(row.productId)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  aria-label={isAr ? "حذف من الورقة" : "Remove row"}
                                >
                                  <TrashIcon className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Commit Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-4">
                    <div className="space-y-0.5 text-xs font-semibold text-teal-900">
                      <p className="font-black">
                        {isAr
                          ? `إجمالي الفروق الجاهزة للاعتماد: ${stocktakeSummary.plan.length} صنف`
                          : `Variances ready to commit: ${stocktakeSummary.plan.length} item(s)`}
                      </p>
                      <p className="text-teal-700">
                        {isAr
                          ? `إجمالي العجز: ${stocktakeSummary.shortageUnits} وحدة · إجمالي الزيادة: ${stocktakeSummary.surplusUnits} وحدة`
                          : `Total shortage: ${stocktakeSummary.shortageUnits} units · Total surplus: ${stocktakeSummary.surplusUnits} units`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setWorksheetRows([])}
                        disabled={busy}
                        className="h-10 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {isAr ? "تفريغ الورقة" : "Clear Sheet"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void commitStocktakeVariances()}
                        disabled={busy || stocktakeSummary.plan.length === 0}
                        className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-black text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-50"
                      >
                        <CheckBadgeIcon className="h-4 w-4" />
                        {isAr
                          ? `اعتماد الجرد وتطبيق الفروق (${stocktakeSummary.plan.length})`
                          : `Commit Stocktake Variances (${stocktakeSummary.plan.length})`}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </AdminSectionCard>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-2">
          <AdminSectionCard
            eyebrow={isAr ? "تسوية فردية" : "Single adjustment"}
            title={isAr ? "تسجيل فرق فعلي لصنف" : "Record a single stock delta"}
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
                    <option key={r} value={r}>
                      {r}
                    </option>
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
            actions={
              <button
                type="button"
                onClick={exportMovementsCsv}
                disabled={movements.length === 0}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <ArrowDownTrayIcon className="h-3.5 w-3.5" />
                CSV
              </button>
            }
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "all", ar: "الكل", en: "All" },
                  { key: "adjust", ar: "تسويات", en: "Adjust" },
                  { key: "reserve", ar: "حجز", en: "Reserve" },
                  { key: "commit", ar: "صرف", en: "Commit" },
                  { key: "release", ar: "إفراج", en: "Release" },
                ].map((k) => (
                  <button
                    key={k.key}
                    type="button"
                    onClick={() => setKindFilter(k.key)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-[11px] font-bold transition",
                      kindFilter === k.key
                        ? "border-sky-600 bg-sky-600 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                    )}
                  >
                    {isAr ? k.ar : k.en}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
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
            </div>
            {loading ? (
              <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
            ) : movements.length === 0 ? (
              <AdminEmptyState
                title={isAr ? "لا حركات بعد" : "No movements yet"}
                description={
                  isAr
                    ? "ستظهر الحركات هنا بمجرد تسجيلها."
                    : "Movements appear here as soon as they are recorded."
                }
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
                        <td className="whitespace-nowrap px-3 py-2 text-[11px] text-slate-500">
                          {fmtTime(m.created_at, lang)}
                        </td>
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
                        <td className="max-w-[160px] truncate px-3 py-2 text-slate-700">
                          {m.name_ar ?? m.name_en ?? m.product_id.slice(0, 8)}
                        </td>
                        <td className={cn("px-3 py-2 text-end font-bold", signedClass(m.delta_total))}>
                          {m.delta_total === null ? "—" : m.delta_total > 0 ? `+${m.delta_total}` : m.delta_total}
                        </td>
                        <td className="px-3 py-2 text-end font-mono text-[11px] text-slate-600">
                          {m.total_after ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-500">{m.actor_name ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
              <ArrowsRightLeftIcon className="h-3.5 w-3.5" />
              {feed?.definitions?.kind ??
                (isAr
                  ? "kind = adjust | reserve | commit | release | order_commit | expired_release"
                  : "kind = adjust | reserve | commit | release | order_commit | expired_release")}
            </p>
          </AdminSectionCard>
        </div>
      </div>
    </AdminPageShell>
  );
}
