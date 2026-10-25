/**
 * FinanceCockpit.tsx — the operator surface of the authoritative financial
 * engine.
 *
 * Rules this screen follows:
 *   • Every money figure is rendered from `get_financial_summary` (the same
 *     engine the reports, the charts and the AI operator read). Nothing is
 *     re-derived in the browser.
 *   • A figure the engine cannot compute is shown as "not available" with the
 *     reason — never as 0 and never as an estimate.
 *   • The engine's own `definitions` and `data_gaps` are shown next to the
 *     numbers so an operator can see where each number came from and what is
 *     still missing from the books.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BanknotesIcon,
  ChartBarIcon,
  ClipboardDocumentCheckIcon,
  ClockIcon,
  CurrencyPoundIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  MagnifyingGlassIcon,
  ReceiptPercentIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { getSupabaseClient } from "../../lib/supabaseClient";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  type CashShiftReconciliation,
  type CostRecord,
  type ExpenseRecord,
  type FinancialDataGap,
  type FinancialSummary,
  type SalesMixReport,
  buildFinancialReportCsv,
  closeCashShift,
  getCashShiftReport,
  getFinancialSummary,
  getSalesMix,
  listCostRecords,
  listExpenses,
  listOpenCashShifts,
  openCashShift,
  postCashEntry,
  recordExpense,
  setProductCost,
} from "../../services/financialApi";
import { cn } from "../components/UI";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminFormField,
  AdminMetricCard,
  AdminPageShell,
  AdminSectionCard,
} from "./adminShared";

type RangeKey = "7d" | "30d" | "90d" | "all";
type TabKey = "overview" | "costs" | "expenses" | "shift";

const RANGES: Array<{ key: RangeKey; days: number | null }> = [
  { key: "7d", days: 7 },
  { key: "30d", days: 30 },
  { key: "90d", days: 90 },
  { key: "all", days: null },
];

const GAP_TONE: Record<string, { cls: string; label: string }> = {
  high:   { cls: "border-rose-200 bg-rose-50 text-rose-700",        label: "High" },
  medium: { cls: "border-amber-200 bg-amber-50 text-amber-700",     label: "Medium" },
  low:    { cls: "border-sky-200 bg-sky-50 text-sky-700",           label: "Low" },
  info:   { cls: "border-slate-200 bg-slate-50 text-slate-600",      label: "Info" },
};

function fmtMoney(value: number | null, lang: "ar" | "en", opts?: { unavailable?: string }): string {
  if (value === null || value === undefined) {
    return opts?.unavailable ?? (lang === "ar" ? "غير متاح" : "Not available");
  }
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 2,
  }).format(value);
}

function fmtInt(value: number, lang: "ar" | "en"): string {
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG").format(value);
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default function FinanceCockpit() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const isAr = lang === "ar";

  const [range, setRange] = useState<RangeKey>("30d");
  const [tab, setTab] = useState<TabKey>("overview");
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [salesMix, setSalesMix] = useState<SalesMixReport | null>(null);
  const [costs, setCosts] = useState<CostRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [gaps, setGaps] = useState<FinancialDataGap[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Cost master
  const [productQuery, setProductQuery] = useState("");
  const [productHits, setProductHits] = useState<Array<{ id: string; name: string; price: number }>>([]);
  const [selectedProduct, setSelectedProduct] = useState<{ id: string; name: string } | null>(null);
  const [costValue, setCostValue] = useState("");
  const [costBusy, setCostBusy] = useState(false);

  // Expenses
  const [expenseCategory, setExpenseCategory] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(isoDay(new Date()));
  const [expenseNote, setExpenseNote] = useState("");
  const [expenseBusy, setExpenseBusy] = useState(false);

  // Cash shift
  const [openShifts, setOpenShifts] = useState<
    Array<{ id: string; branch_id: string | null; opened_at: string; opening_cash: number; status: string }>
  >([]);
  const [activeShift, setActiveShift] = useState<string | null>(null);
  const [shiftEntries, setShiftEntries] = useState<Array<{ id: string; kind: string; amount: number; method: string; created_at: string }>>([]);
  const [entryKind, setEntryKind] = useState("sale");
  const [entryAmount, setEntryAmount] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [openingCash, setOpeningCash] = useState("0");
  const [reconciliation, setReconciliation] = useState<CashShiftReconciliation | null>(null);
  const [shiftBusy, setShiftBusy] = useState(false);

  const windowParams = useMemo(() => {
    const entry = RANGES.find((r) => r.key === range) ?? RANGES[1];
    if (entry.days === null) return { from: "2000-01-01", to: isoDay(new Date()) };
    return { from: isoDay(new Date(Date.now() - entry.days * 86_400_000)), to: isoDay(new Date()) };
  }, [range]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, c, e, mix] = await Promise.all([
        getFinancialSummary(windowParams),
        listCostRecords(),
        listExpenses(),
        getSalesMix({ ...windowParams, limit: 15 }).catch(() => null),
      ]);
      setSummary(s);
      setSalesMix(mix);
      setCosts(c);
      setExpenses(e);
      setGaps(s.data_gaps);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [windowParams]);

  const handleExportCsv = useCallback(() => {
    if (!summary) return;
    const csv = buildFinancialReportCsv(summary, salesMix);
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `curemarket-financial-report-${summary.window.from}-to-${summary.window.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }, [salesMix, summary]);

  const handleExportJson = useCallback(() => {
    if (!summary) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      summary,
      salesMix,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `curemarket-financial-report-${summary.window.from}-to-${summary.window.to}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }, [salesMix, summary]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadShifts = useCallback(async () => {
    try {
      const shifts = await listOpenCashShifts();
      setOpenShifts(shifts);
      if (!activeShift && shifts.length > 0) setActiveShift(shifts[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [activeShift]);

  useEffect(() => {
    if (tab === "shift") void loadShifts();
  }, [tab, loadShifts]);

  const refreshShift = useCallback(async (shiftId: string) => {
    const report = await getCashShiftReport(shiftId);
    setShiftEntries(report.entries);
  }, []);

  useEffect(() => {
    if (tab === "shift" && activeShift) void refreshShift(activeShift);
  }, [tab, activeShift, refreshShift]);

  // ── Product search for the cost master ─────────────────────────────────────
  const searchProducts = useCallback(async () => {
    const q = productQuery.trim();
    if (q.length < 2) {
      setProductHits([]);
      return;
    }
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.rpc("search_effective_products", {
        p_query: q,
        p_category: null,
        p_in_stock: false,
        p_min_price: null,
        p_max_price: null,
        p_is_sale: false,
        p_sort: "newest",
        p_limit: 8,
        p_offset: 0,
      });
      if (error) throw new Error(error.message);
      setProductHits(
        (data ?? []).map((row: any) => ({
          id: String(row.id),
          name: String(row.name_ar ?? row.name_en ?? row.id).slice(0, 60),
          price: Number(row.effective_price ?? 0),
        })),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }, [productQuery]);

  const submitCost = async () => {
    if (!selectedProduct) {
      toast.error(isAr ? "اختر المنتج أولًا" : "Pick a product first");
      return;
    }
    const amount = Number(costValue);
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error(isAr ? "تكلفة غير صالحة" : "Invalid cost");
      return;
    }
    setCostBusy(true);
    try {
      await setProductCost({ productId: selectedProduct.id, unitCost: amount });
      toast.success(isAr ? "تم تسجيل التكلفة" : "Cost recorded");
      setCostValue("");
      setSelectedProduct(null);
      setProductQuery("");
      setProductHits([]);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCostBusy(false);
    }
  };

  const submitExpense = async () => {
    const amount = Number(expenseAmount);
    if (!expenseCategory.trim()) {
      toast.error(isAr ? "الفئة مطلوبة" : "Category is required");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error(isAr ? "المبلغ غير صالح" : "Invalid amount");
      return;
    }
    setExpenseBusy(true);
    try {
      await recordExpense({
        category: expenseCategory.trim(),
        amount,
        incurredOn: expenseDate,
        note: expenseNote.trim() || null,
      });
      toast.success(isAr ? "تم تسجيل المصروف" : "Expense recorded");
      setExpenseCategory("");
      setExpenseAmount("");
      setExpenseNote("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setExpenseBusy(false);
    }
  };

  const doOpenShift = async () => {
    setShiftBusy(true);
    try {
      const id = await openCashShift({ openingCash: Number(openingCash) || 0 });
      setActiveShift(id);
      await loadShifts();
      await refreshShift(id);
      toast.success(isAr ? "تم فتح الوردية" : "Shift opened");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setShiftBusy(false);
    }
  };

  const doPostEntry = async () => {
    if (!activeShift) return;
    const amount = Number(entryAmount);
    if (!Number.isFinite(amount) || amount === 0) {
      toast.error(isAr ? "مبلغ غير صالح" : "Invalid amount");
      return;
    }
    setShiftBusy(true);
    try {
      await postCashEntry({ shiftId: activeShift, kind: entryKind as any, amount });
      setEntryAmount("");
      await refreshShift(activeShift);
      toast.success(isAr ? "تم تسجيل الحركة" : "Entry recorded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setShiftBusy(false);
    }
  };

  const doCloseShift = async () => {
    if (!activeShift) return;
    setShiftBusy(true);
    try {
      const result = await closeCashShift({
        shiftId: activeShift,
        countedCash: Number(countedCash) || 0,
      });
      setReconciliation(result);
      await loadShifts();
      await refreshShift(activeShift);
      await load();
      toast.success(
        result.reconciled
          ? isAr ? "تمت التسوية والتوازن" : "Shift closed and balanced"
          : isAr ? `فرق ${result.variance}` : `Closed with variance ${result.variance}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setShiftBusy(false);
    }
  };

  // ── Derived view data ──────────────────────────────────────────────────────
  const maxSeries = useMemo(
    () => Math.max(1, ...(summary?.series ?? []).map((p) => Math.max(p.realized_revenue, p.booked_value))),
    [summary],
  );

  const revenue = summary?.revenue;
  const profit = summary?.profit;

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "overview", label: isAr ? "نظرة عامة" : "Overview" },
    { key: "costs", label: isAr ? "سعر التكلفة" : "Cost master" },
    { key: "expenses", label: isAr ? "المصروفات" : "Expenses" },
    { key: "shift", label: isAr ? "وردية الكاشير" : "Cashier shift" },
  ];

  return (
    <AdminPageShell userRole={user?.role} allowedRoles={["admin", "manager"]} lang={lang}>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
              {isAr ? "المحاسبة والتحليل" : "Accounting & analysis"}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
              {isAr ? "غرفة المالية" : "Finance cockpit"}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              {isAr
                ? "كل الأرقام محسوبة من سجل الطلبات والفواتير مباشرة، مع عرض أي نقص في البيانات بدل تقديره."
                : "Every figure is computed from the order and ledger records, with missing data shown as a gap instead of an estimate."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRange(r.key)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-bold transition",
                  range === r.key
                    ? "border-teal-600 bg-teal-600 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300",
                )}
              >
                {r.key === "all" ? (isAr ? "الكل" : "All") : r.key.toUpperCase()}
              </button>
            ))}

            {summary && (
              <>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  {isAr ? "تصدير CSV" : "Export CSV"}
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  {isAr ? "تصدير JSON" : "Export JSON"}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  {isAr ? "طباعة التقرير" : "Print Report"}
                </button>
              </>
            )}
          </div>
        </div>

        {error && <AdminErrorBanner message={error} />}

        {/* Data gaps — always visible, never buried */}
        {gaps.length > 0 && (
          <div className="space-y-2">
            {gaps.map((gap) => {
              const tone = GAP_TONE[gap.severity] ?? GAP_TONE.info;
              return (
                <div key={gap.code} className={cn("flex items-start gap-3 rounded-xl border px-4 py-3", tone.cls)}>
                  {gap.severity === "info" ? (
                    <InformationCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">
                      {gap.code} · {tone.label}
                      {gap.affected_records > 0 && (
                        <span className="ms-2 font-semibold opacity-80">
                          ({fmtInt(gap.affected_records, lang)} {isAr ? "سجل" : "records"})
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed opacity-90">{gap.message}</p>
                    {gap.remedy && (
                      <p className="mt-1 text-[11px] font-semibold opacity-75">
                        {isAr ? "المعالجة" : "Remedy"}: {gap.remedy}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                "rounded-lg px-3.5 py-2 text-xs font-bold transition",
                tab === t.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading && !summary ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {isAr ? "جارٍ تحميل الأرقام…" : "Loading the ledger…"}
          </div>
        ) : null}

        {/* ── OVERVIEW ── */}
        {tab === "overview" && summary && revenue && (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <AdminMetricCard
                tone="emerald"
                icon={BanknotesIcon}
                label={isAr ? "الإيراد المحقق" : "Realized revenue"}
                value={fmtMoney(revenue.realized_revenue, lang)}
                note={
                  isAr
                    ? "الطلبات المسلّمة فقط (تم التسليم)"
                    : "Delivered orders only"
                }
                trend={summary.definitions?.realized_revenue}
              />
              <AdminMetricCard
                tone="teal"
                icon={CurrencyPoundIcon}
                label={isAr ? "صافي الإيراد" : "Net revenue"}
                value={fmtMoney(revenue.net_revenue, lang)}
                note={
                  revenue.refunds_settled > 0
                    ? isAr
                      ? `بعد خصم مستحقات ${fmtMoney(revenue.refunds_settled, lang)}`
                      : `after ${fmtMoney(revenue.refunds_settled, lang)} settled refunds`
                    : isAr
                      ? "لا توجد مستحقات مستقرة"
                      : "no settled refunds"
                }
              />
              <AdminMetricCard
                tone="sky"
                icon={ChartBarIcon}
                label={isAr ? "قيمة قيد التنفيذ" : "Pipeline value"}
                value={fmtMoney(revenue.pipeline_value, lang)}
                note={
                  isAr
                    ? `${fmtInt(summary.orders.in_pipeline, lang)} طلب لم يُسلَّم بعد`
                    : `${fmtInt(summary.orders.in_pipeline, lang)} orders not yet delivered`
                }
              />
              <AdminMetricCard
                tone="blue"
                icon={ClipboardDocumentCheckIcon}
                label={isAr ? "قيمة الطلبات المحجوزة" : "Booked order value"}
                value={fmtMoney(revenue.booked_order_value, lang)}
                note={
                  isAr
                    ? "قيمة الطلبات غير الملغاة (التزام تجاري، لا إيراد محقق)"
                    : "Non-cancelled orders (a promise, not realized revenue)"
                }
              />
              <AdminMetricCard
                tone="rose"
                icon={ShieldCheckIcon}
                label={isAr ? "قيمة الملغى" : "Cancelled value"}
                value={fmtMoney(revenue.cancelled_value, lang)}
                note={
                  isAr
                    ? "لا تُحتسب ضمن الإيراد"
                    : "excluded from revenue"
                }
              />
              <AdminMetricCard
                tone="amber"
                icon={ReceiptPercentIcon}
                label={isAr ? "مستحقات معلّقة" : "Pending refunds"}
                value={fmtMoney(revenue.refunds_pending, lang)}
                note={
                  isAr
                    ? "التزام محتمل — لا يُخصم من الإيراد"
                    : "a contingency — never netted off revenue"
                }
              />
            </div>

            {/* Profit block with honest null states */}
            <AdminSectionCard
              eyebrow={isAr ? "الربحية" : "Profitability"}
              title={isAr ? "التكلفة والربح" : "Cost & profit"}
              description={
                isAr
                  ? "القيم غير المحسوبة تظهر كـ«غير متاح» مع سبب النقص، ولا تُعرض كأصفار."
                  : "Values the engine cannot compute are shown as unavailable with the reason — never as zero."
              }
              accent="violet"
            >
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: isAr ? "تكلفة البضاعة المباعة" : "COGS",
                    value: profit?.cogs ?? null,
                    note: profit?.cogs_available
                      ? `${fmtInt(profit.cogs_lines_costed, lang)} ${isAr ? "سطر مُسعَّر" : "costed lines"}`
                      : isAr
                        ? "لا يوجد سجل تكلفة"
                        : "no cost master yet",
                    tone: "text-slate-900",
                  },
                  {
                    label: isAr ? "إجمالي الربح" : "Gross profit",
                    value: profit?.gross_profit ?? null,
                    note:
                      profit?.gross_margin_pct !== null && profit?.gross_margin_pct !== undefined
                        ? `${profit.gross_margin_pct}%`
                        : isAr
                          ? "يتطلب تكلفة"
                          : "requires cost",
                    tone: "text-slate-900",
                  },
                  {
                    label: isAr ? "المصروفات التشغيلية" : "Operating expenses",
                    value: profit?.operating_expenses ?? null,
                    note: profit?.expenses_recorded
                      ? isAr
                        ? "مسجّلة في الفترة"
                        : "recorded in the window"
                      : isAr
                        ? "لم تُسجَّل مصروفات"
                        : "no expense records",
                    tone: "text-slate-900",
                  },
                  {
                    label: isAr ? "المساهمة بعد المصروفات" : "Contribution",
                    value: profit?.contribution_after_expenses ?? null,
                    note:
                      profit?.contribution_after_expenses === null
                        ? isAr
                          ? "يحتاج تكلفة ومصروفات"
                          : "needs cost and expenses"
                        : isAr
                          ? "بعد خصم المصروفات"
                          : "after operating expenses",
                    tone: "text-slate-900",
                  },
                ].map((cell) => (
                  <div key={cell.label} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">{cell.label}</p>
                    <p className={cn("mt-2 text-xl font-black", cell.tone)}>{fmtMoney(cell.value, lang)}</p>
                    <p className="mt-1 text-[11px] font-medium text-slate-500">{cell.note}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {/* Daily chart */}
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">
                    {isAr ? "الحركة اليومية" : "Daily movement"}
                  </p>
                  <div className="mt-3 flex h-40 items-end gap-1 rounded-xl border border-slate-200 bg-white p-3">
                    {summary.series.length === 0 ? (
                      <p className="m-auto text-xs text-slate-400">
                        {isAr ? "لا توجد حركة في هذه الفترة" : "No movement in this window"}
                      </p>
                    ) : (
                      summary.series.map((p) => {
                        const realizedH = Math.max(2, (p.realized_revenue / maxSeries) * 100);
                        const bookedH = Math.max(2, (p.booked_value / maxSeries) * 100);
                        return (
                          <div key={p.day} className="group relative flex flex-1 flex-col justify-end gap-0.5" title={`${p.day} · ${fmtMoney(p.realized_revenue, lang)}`}>
                            <div className="w-full rounded-t bg-sky-200" style={{ height: `${bookedH}%` }} />
                            <div className="w-full rounded-t bg-emerald-500" style={{ height: `${realizedH}%` }} />
                          </div>
                        );
                      })
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-4 text-[11px] font-semibold text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm bg-emerald-500" /> {isAr ? "محقق" : "Realized"}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-sm bg-sky-200" /> {isAr ? "محجوز" : "Booked"}
                    </span>
                  </div>
                </div>

                {/* Orders by status */}
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">
                    {isAr ? "الطلبات حسب الحالة" : "Orders by status"}
                  </p>
                  <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3 py-2 text-start font-bold">{isAr ? "الحالة" : "Status"}</th>
                          <th className="px-3 py-2 text-end font-bold">{isAr ? "الطلبات" : "Orders"}</th>
                          <th className="px-3 py-2 text-end font-bold">{isAr ? "القيمة" : "Value"}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {summary.orders_by_status.map((row) => (
                          <tr key={row.status}>
                            <td className="px-3 py-2 font-semibold text-slate-700">{row.status}</td>
                            <td className="px-3 py-2 text-end text-slate-600">{fmtInt(row.orders, lang)}</td>
                            <td className="px-3 py-2 text-end font-bold text-slate-900">{fmtMoney(row.value, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Sales Mix by Product (get_sales_mix) */}
              {salesMix && (
                <div className="mt-6 border-t border-slate-200 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">
                        {isAr ? "حسب الصنف (المزيج البيعي)" : "By Product (Sales Mix)"}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {isAr
                          ? "الأصناف المسلّمة في الفترة المختارة؛ يظهر مجمل الربح فقط للأصناف التي لها سعر تكلفة مسجل."
                          : "Delivered items in the selected window; gross profit is computed only where unit cost is recorded."}
                      </p>
                    </div>
                  </div>

                  {salesMix.products.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-400">
                      {isAr ? "لا توجد أصناف مسلّمة في هذه الفترة." : "No delivered product lines in this window."}
                    </p>
                  ) : (
                    <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="px-3 py-2 text-start font-bold">{isAr ? "الصنف" : "Product"}</th>
                            <th className="px-3 py-2 text-end font-bold">{isAr ? "الكمية" : "Qty"}</th>
                            <th className="px-3 py-2 text-end font-bold">{isAr ? "الإيراد المحقق" : "Billed Revenue"}</th>
                            <th className="px-3 py-2 text-end font-bold">{isAr ? "تكلفة الوحدة" : "Unit Cost"}</th>
                            <th className="px-3 py-2 text-end font-bold">{isAr ? "مجمل الربح" : "Gross Profit"}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {salesMix.products.map((item) => (
                            <tr key={item.productId}>
                              <td className="px-3 py-2 font-semibold text-slate-800">
                                {isAr ? item.nameAr || item.name : item.name || item.nameAr}
                              </td>
                              <td className="px-3 py-2 text-end text-slate-600">{fmtInt(item.quantity, lang)}</td>
                              <td className="px-3 py-2 text-end font-bold text-slate-900">
                                {fmtMoney(item.billedRevenue, lang)}
                              </td>
                              <td className="px-3 py-2 text-end text-slate-600">
                                {fmtMoney(item.unitCost, lang)}
                              </td>
                              <td className="px-3 py-2 text-end font-bold text-teal-800">
                                {fmtMoney(item.grossProfit, lang)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </AdminSectionCard>
          </div>
        )}

        {/* ── COST MASTER ── */}
        {tab === "costs" && (
          <div className="space-y-5">
            <AdminSectionCard
              eyebrow={isAr ? "التكلفة" : "Costing"}
              title={isAr ? "سجل سعر التكلفة" : "Unit cost master"}
              description={
                isAr
                  ? "سعر التكلفة هو أساس تكلفة البضاعة المباعة والربح وقيمة المخزون. كل تعديل يُسجَّل في سجل التدقيق."
                  : "Unit cost drives COGS, gross profit and inventory valuation. Every change is written to the audit log."
              }
              accent="violet"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="sm:col-span-2">
                  <AdminFormField
                    label={isAr ? "ابحث عن منتج" : "Search a product"}
                    value={productQuery}
                    onChange={(v) => {
                      setProductQuery(v);
                      if (v.trim().length >= 2) void searchProducts();
                    }}
                    placeholder={isAr ? "اسم المنتج أو الكود" : "Product name or code"}
                  />
                </div>
                <AdminFormField
                  label={isAr ? "تكلفة الوحدة" : "Unit cost (EGP)"}
                  value={costValue}
                  onChange={setCostValue}
                  type="number"
                  disabled={!selectedProduct}
                />
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={submitCost}
                    disabled={costBusy || !selectedProduct}
                    className="h-10 w-full rounded-lg bg-teal-700 px-4 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
                  >
                    {costBusy ? (isAr ? "جارٍ الحفظ…" : "Saving…") : isAr ? "حفظ التكلفة" : "Save cost"}
                  </button>
                </div>
              </div>

              {productHits.length > 0 && (
                <ul className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                  {productHits.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProduct({ id: p.id, name: p.name });
                          setProductHits([]);
                        }}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-sm hover:bg-slate-50"
                      >
                        <span className="font-semibold text-slate-700">{p.name}</span>
                        <span className="text-xs font-bold text-slate-500">{fmtMoney(p.price, lang)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {selectedProduct && (
                <p className="mt-3 text-xs font-semibold text-teal-700">
                  {isAr ? "المنتج المحدد" : "Selected"}: {selectedProduct.name}
                </p>
              )}

              <div className="mt-5">
                {costs.length === 0 ? (
                  <AdminEmptyState
                    title={isAr ? "لا توجد تكاليف مسجلة" : "No cost records yet"}
                    description={
                      isAr
                        ? "سجّل تكلفة المنتج لتفعيل حساب تكلفة البضاعة المباعة والربح."
                        : "Record a unit cost to activate COGS and gross profit."
                    }
                  />
                ) : (
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3 py-2 text-start font-bold">{isAr ? "المنتج" : "Product"}</th>
                          <th className="px-3 py-2 text-end font-bold">{isAr ? "التكلفة" : "Cost"}</th>
                          <th className="px-3 py-2 text-start font-bold">{isAr ? "ساري من" : "Effective from"}</th>
                          <th className="px-3 py-2 text-start font-bold">{isAr ? "المصدر" : "Source"}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {costs.map((c) => (
                          <tr key={c.id}>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{c.product_id.slice(0, 8)}</td>
                            <td className="px-3 py-2 text-end font-bold text-slate-900">{fmtMoney(c.unit_cost, lang)}</td>
                            <td className="px-3 py-2 text-slate-600">{c.effective_from}</td>
                            <td className="px-3 py-2 text-slate-500">{c.source}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </AdminSectionCard>
          </div>
        )}

        {/* ── EXPENSES ── */}
        {tab === "expenses" && (
          <div className="space-y-5">
            <AdminSectionCard
              eyebrow={isAr ? "المصروفات" : "Expenses"}
              title={isAr ? "تسجيل المصروف التشغيلي" : "Record operating expenses"}
              description={
                isAr
                  ? "المصروفات المسجّلة تدخل في حساب المساهمة بعد المصروفات."
                  : "Recorded expenses feed the contribution-after-expenses figure."
              }
              accent="amber"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <AdminFormField
                  label={isAr ? "الفئة" : "Category"}
                  value={expenseCategory}
                  onChange={setExpenseCategory}
                  placeholder={isAr ? "إيجار" : "Rent"}
                  required
                />
                <AdminFormField
                  label={isAr ? "المبلغ" : "Amount (EGP)"}
                  value={expenseAmount}
                  onChange={setExpenseAmount}
                  type="number"
                  required
                />
                <AdminFormField
                  label={isAr ? "التاريخ" : "Date"}
                  value={expenseDate}
                  onChange={setExpenseDate}
                  type="date"
                />
                <AdminFormField
                  label={isAr ? "ملاحظة" : "Note"}
                  value={expenseNote}
                  onChange={setExpenseNote}
                />
              </div>
              <button
                type="button"
                onClick={submitExpense}
                disabled={expenseBusy}
                className="mt-4 h-10 rounded-lg bg-amber-600 px-5 text-sm font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
              >
                {expenseBusy ? (isAr ? "جارٍ الحفظ…" : "Saving…") : isAr ? "تسجيل المصروف" : "Record expense"}
              </button>

              <div className="mt-5">
                {expenses.length === 0 ? (
                  <AdminEmptyState
                    title={isAr ? "لا توجد مصروفات مسجلة" : "No expenses recorded"}
                    description={
                      isAr
                        ? "المحرك يعرض المصروفات كـ«غير متاح» حتى يوجد تسجيل فعلي — الصفر ليس افتراضًا."
                        : "The engine reports expenses as unavailable until something is actually recorded — zero is never assumed."
                    }
                  />
                ) : (
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3 py-2 text-start font-bold">{isAr ? "الفئة" : "Category"}</th>
                          <th className="px-3 py-2 text-end font-bold">{isAr ? "المبلغ" : "Amount"}</th>
                          <th className="px-3 py-2 text-start font-bold">{isAr ? "التاريخ" : "Date"}</th>
                          <th className="px-3 py-2 text-start font-bold">{isAr ? "ملاحظة" : "Note"}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {expenses.map((e) => (
                          <tr key={e.id}>
                            <td className="px-3 py-2 font-semibold text-slate-700">{e.category}</td>
                            <td className="px-3 py-2 text-end font-bold text-slate-900">{fmtMoney(e.amount, lang)}</td>
                            <td className="px-3 py-2 text-slate-600">{e.incurred_on}</td>
                            <td className="px-3 py-2 text-slate-500">{e.note ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </AdminSectionCard>
          </div>
        )}

        {/* ── CASH SHIFT ── */}
        {tab === "shift" && (
          <div className="space-y-5">
            <AdminSectionCard
              eyebrow={isAr ? "الوردية" : "Shift"}
              title={isAr ? "وردية الكاشير والتسوية النقدية" : "Cashier shift & cash reconciliation"}
              description={
                isAr
                  ? "فتح الوردية، تسجيل الحركات النقدية، ثم إغلاقها بمطابقة المبلغ المحسوب مع المبلغ الفعلي."
                  : "Open a shift, record the cash movements, then close it by matching the expected cash with the counted cash."
              }
              accent="teal"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <AdminFormField
                  label={isAr ? "الرصيد الافتتاحي" : "Opening cash"}
                  value={openingCash}
                  onChange={setOpeningCash}
                  type="number"
                />
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={doOpenShift}
                    disabled={shiftBusy}
                    className="h-10 w-full rounded-lg bg-teal-700 px-4 text-sm font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
                  >
                    {isAr ? "فتح وردية" : "Open shift"}
                  </button>
                </div>
                {openShifts.length > 0 && (
                  <div className="sm:col-span-2">
                    <AdminFormField
                      label={isAr ? "الوردية المفتوحة" : "Open shift"}
                      value={activeShift ?? ""}
                      onChange={setActiveShift}
                    />
                  </div>
                )}
              </div>

              {activeShift && (
                <>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <AdminFormField
                      label={isAr ? "نوع الحركة" : "Entry kind"}
                      value={entryKind}
                      onChange={setEntryKind}
                    />
                    <AdminFormField
                      label={isAr ? "المبلغ" : "Amount"}
                      value={entryAmount}
                      onChange={setEntryAmount}
                      type="number"
                    />
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={doPostEntry}
                        disabled={shiftBusy}
                        className="h-10 w-full rounded-lg border border-teal-700 bg-white px-4 text-sm font-bold text-teal-700 transition hover:bg-teal-50 disabled:opacity-50"
                      >
                        {isAr ? "تسجيل حركة" : "Post entry"}
                      </button>
                    </div>
                    <AdminFormField
                      label={isAr ? "المبلغ المعدّ عند الإغلاق" : "Counted cash at close"}
                      value={countedCash}
                      onChange={setCountedCash}
                      type="number"
                    />
                  </div>

                  <div className="mt-4 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={doCloseShift}
                      disabled={shiftBusy}
                      className="h-10 rounded-lg bg-slate-900 px-5 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      {isAr ? "إغلاق وتسوية" : "Close & reconcile"}
                    </button>
                    {reconciliation && (
                      <span
                        className={cn(
                          "rounded-lg border px-3 py-1.5 text-xs font-bold",
                          reconciliation.reconciled
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-rose-200 bg-rose-50 text-rose-700",
                        )}
                      >
                        {reconciliation.reconciled
                          ? isAr
                            ? "متوازنة"
                            : "Balanced"
                          : `${isAr ? "فرق" : "Variance"} ${reconciliation.variance}`}
                      </span>
                    )}
                  </div>

                  {reconciliation && (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {[
                        { label: isAr ? "المتوقع" : "Expected", value: reconciliation.expected_cash },
                        { label: isAr ? "المعدّ" : "Counted", value: reconciliation.counted_cash },
                        { label: isAr ? "الفرق" : "Variance", value: reconciliation.variance },
                        { label: isAr ? "مبيعات نقدية مسجلة" : "Recorded cash sales", value: reconciliation.cash_sales },
                      ].map((cell) => (
                        <div key={cell.label} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">{cell.label}</p>
                          <p className="mt-1.5 text-lg font-black text-slate-900">{fmtMoney(cell.value, lang)}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-5">
                    <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">
                      {isAr ? "حركات الوردية" : "Shift entries"}
                    </p>
                    {shiftEntries.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-400">
                        {isAr ? "لا توجد حركات بعد" : "No entries yet"}
                      </p>
                    ) : (
                      <ul className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                        {shiftEntries.map((e) => (
                          <li key={e.id} className="flex items-center justify-between px-3 py-2 text-sm">
                            <span className="font-semibold text-slate-700">
                              {e.kind} · {e.method}
                            </span>
                            <span className="flex items-center gap-2 text-xs text-slate-400">
                              <ClockIcon className="h-3.5 w-3.5" />
                              {new Date(e.created_at).toLocaleString(lang === "ar" ? "ar-EG" : "en-EG", {
                                dateStyle: "short",
                                timeStyle: "short",
                              })}
                              <span className="font-bold text-slate-900">{fmtMoney(e.amount, lang)}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </AdminSectionCard>
          </div>
        )}

        {/* Source note */}
        {summary && (
          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-400">
            <MagnifyingGlassIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {isAr
              ? "المصدر: دوال المحاسبة في قاعدة البيانات (محرك المالية). المتصفح لا يحسب أي مبلغ."
              : "Source: the database accounting functions (financial engine). The browser computes no money."}
            {summary.generated_at && (
              <span className="ms-1 opacity-70">
                · {new Date(summary.generated_at).toLocaleString(lang === "ar" ? "ar-EG" : "en-EG")}
              </span>
            )}
          </p>
        )}
      </div>
    </AdminPageShell>
  );
}
