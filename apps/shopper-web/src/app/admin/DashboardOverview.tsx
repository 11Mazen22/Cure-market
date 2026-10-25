/**
 * DashboardOverview.tsx
 * Role-aware dashboard with KPI metrics, trend chart,
 * inventory alerts, and recent orders.
 *
 * Roles:
 *   admin      – full view (revenue, orders, products, staff)
 *   manager    – revenue, orders, products (no staff snapshot)
 *   pharmacist – orders, products only (no revenue totals, no staff)
 *   driver     – redirected to /driver
 *   customer   – should never reach this page (router guard)
 */

import {
  Suspense,
  lazy,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowPathIcon,
  ArrowTrendingUpIcon,

  ClipboardDocumentListIcon,
  CubeIcon,
  UsersIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useCatalog } from "../../contexts/CatalogContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  type AdminOrder,
  type DashboardStats,
  type StaffMember,
  getAdminOrders,
  getCachedAdminOrders,
} from "../../services/googleSheetsApi";
import {
  getSupabaseDashboardStats,
  getSupabaseStaff,
} from "../../services/adminDashboardApi";
import { cn } from "../components/UI";
import { Skeleton } from "../components/ui/skeleton";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminMetricCard,
  AdminSectionCard,
  type AdminRole,
} from "./adminShared";

const DashboardTrendChart = lazy(() => import("./DashboardTrendChart"));

type Language = "ar" | "en";

// ─── Seed from cache ──────────────────────────────────────────────────────────

const initialOrders = getCachedAdminOrders() ?? [];

// ─── Format helpers ───────────────────────────────────────────────────────────

function formatCurrency(value: number, lang: Language): string {
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatCompactNumber(value: number, lang: Language): string {
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDate(value: string, lang: Language): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

function formatDayLabel(value: string, lang: Language): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    weekday: "short",
  }).format(d);
}

function calculateTrend(
  points: DashboardStats["ordersByDay"],
  key: "orders" | "sales",
): number | null {
  if (points.length < 4) return null;
  const split = Math.floor(points.length / 2);
  const prev = points.slice(0, split).reduce((s, p) => s + p[key], 0);
  const curr = points.slice(split).reduce((s, p) => s + p[key], 0);
  if (prev === 0) return curr > 0 ? 100 : 0;
  return ((curr - prev) / prev) * 100;
}

function formatTrend(trend: number | null, lang: Language): string {
  if (trend === null)
    return lang === "ar" ? "لا توجد مقارنة كافية" : "Not enough data yet";
  const prefix = trend > 0 ? "+" : "";
  return lang === "ar"
    ? `${prefix}${trend.toFixed(1)}% مقارنة بالفترة السابقة`
    : `${prefix}${trend.toFixed(1)}% vs previous period`;
}

function getOrderStatusLabel(status: AdminOrder["status"], lang: Language): string {
  const ar: Record<string, string> = {
    Pending:             "في الانتظار",
    Processing:          "قيد التجهيز",
    "Out for Delivery":  "خارج للتسليم",
    Delivered:           "تم التسليم",
    Cancelled:           "ملغي",
  };
  return lang === "ar" ? (ar[status] ?? status) : status;
}

function getOrderStatusTone(status: AdminOrder["status"]): string {
  if (status === "Delivered")        return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "Cancelled")        return "border-rose-200 bg-rose-50 text-rose-700";
  if (status === "Out for Delivery") return "border-sky-200 bg-sky-50 text-sky-700";
  if (status === "Processing")       return "border-violet-200 bg-violet-50 text-violet-700";
  return "border-amber-200 bg-amber-50 text-amber-700";
}

function getOrderStatusAccent(status: AdminOrder["status"]): string {
  if (status === "Delivered") return "#10b981";
  if (status === "Cancelled") return "#f43f5e";
  if (status === "Out for Delivery") return "#0ea5e9";
  if (status === "Processing") return "#8b5cf6";
  return "#f59e0b";
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const OverviewOrderCard = memo(function OverviewOrderCard({
  order,
  lang,
  showTotal,
}: {
  order: AdminOrder;
  lang: Language;
  showTotal: boolean;
}) {
  const accent = getOrderStatusAccent(order.status);
  return (
    <div
      className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-all hover:shadow-md hover:-translate-y-0.5"
      style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06), inset 0 1px 0 rgba(255,255,255,0.5)" }}
    >
      <div className="h-[3px]" style={{ background: accent }} />
      <div className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900" dir="ltr">
              #{order.id.slice(-8).toUpperCase()}
            </p>
            <p className="mt-1 line-clamp-1 text-sm font-semibold text-slate-600">
              {order.customerName || (lang === "ar" ? "عميل بدون اسم" : "Unnamed customer")}
            </p>
            <p className="mt-1 text-xs font-semibold text-slate-500" dir="ltr">
              {order.customerPhone}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-black uppercase tracking-wide", getOrderStatusTone(order.status))}>
              {getOrderStatusLabel(order.status, lang)}
            </span>
            {showTotal && (
              <span className="text-sm font-black text-slate-900">
                {formatCurrency(order.totalPrice, lang)}
              </span>
            )}
          </div>
        </div>
        <p className="mt-3 text-xs font-semibold text-slate-500">
          {formatDate(order.orderDate, lang)}
        </p>
      </div>
    </div>
  );
});


// ─── MetricSkeleton ───────────────────────────────────────────────────────────

function MetricSkeleton() {
  return (
    <div className="admin-card p-5 space-y-3">
      <Skeleton className="h-4 w-28 rounded-full bg-slate-100" />
      <Skeleton className="h-8 w-36 rounded-2xl bg-slate-100" />
      <Skeleton className="h-3 w-44 rounded-full bg-slate-100" />
      <Skeleton className="h-5 w-24 rounded-full bg-slate-100" />
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function DashboardOverview() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();

  const userRole = (user?.role ?? "customer") as AdminRole;

  // Drivers should not see the dashboard – redirect immediately
  useEffect(() => {
    if (userRole === "driver") {
      navigate("/driver", { replace: true });
    }
  }, [userRole, navigate]);

  const {
    metrics,
    lastUpdated,
    isLoading: _catalogLoading,
    error: catalogError,
    refreshCatalog,
  } = useCatalog();

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>(initialOrders);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(!initialOrders.length);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);

  const loadController = useRef<AbortController | null>(null);
  const latestRequestId = useRef(0);

  // Two distinct signals, kept deliberately separate:
  //   • `loading`    — true only for the very first paint (drives skeletons).
  //   • `refreshing` — true for the lifetime of *any* refresh, including the
  //     user-triggered one, so the button always gets visible feedback.
  // On "manual" refreshes we also fan out to `refreshCatalog(true)` so every
  // number on the page — including the catalog-derived product/category
  // metrics and the "last sync" timestamp — updates from one button, instead
  // of silently leaving part of the dashboard stale.
  const loadOverview = useCallback(
    async (mode: "initial" | "manual" = "initial") => {
      // Abort any in-flight load so a slower, older response can never
      // overwrite state populated by a newer one.
      if (loadController.current) {
        loadController.current.abort();
      }
      const controller = new AbortController();
      loadController.current = controller;
      const requestId = ++latestRequestId.current;

      if (mode === "manual") setRefreshing(true);
      else setLoading(true);

      const results = await Promise.allSettled([
        getSupabaseDashboardStats(),
        getAdminOrders(),
        userRole === "admin" ? getSupabaseStaff() : Promise.resolve([]),
        mode === "manual" ? refreshCatalog(true) : Promise.resolve(undefined),
      ]);

      // Stale request (aborted, or superseded by a newer load) – ignore.
      if (controller.signal.aborted || requestId !== latestRequestId.current) {
        return undefined;
      }

      const errors: string[] = [];
      const [statsRes, ordersRes, staffRes] = results;

      startTransition(() => {
        if (statsRes.status === "fulfilled") {
          setStats(statsRes.value);
        } else {
          errors.push(
            statsRes.reason instanceof Error
              ? statsRes.reason.message
              : "Unable to load stats.",
          );
        }
        if (ordersRes.status === "fulfilled") {
          setOrders(ordersRes.value);
        } else {
          errors.push(
            ordersRes.reason instanceof Error
              ? ordersRes.reason.message
              : "Unable to load orders.",
          );
        }
        if (staffRes.status === "fulfilled") {
          setStaff(staffRes.value as StaffMember[]);
        }
        setError(errors.join(" ").trim());
        setLoading(false);
        setRefreshing(false);
        setLastRefreshedAt(new Date().toISOString());
      });

      return { errors };
    },
    [refreshCatalog, userRole],
  );

  const handleManualRefresh = useCallback(async () => {
    const result = await loadOverview("manual");
    if (!result) return; // aborted / superseded — a newer refresh already owns feedback
    if (result.errors.length > 0) {
      toast.error(
        lang === "ar"
          ? `تعذّر تحديث بعض البيانات: ${result.errors.join(" ")}`
          : `Some data couldn't refresh: ${result.errors.join(" ")}`,
      );
    } else {
      toast.success(lang === "ar" ? "تم تحديث اللوحة بنجاح" : "Dashboard refreshed successfully");
    }
  }, [loadOverview, lang]);

  useEffect(() => {
    void loadOverview("initial");
    return () => {
      loadController.current?.abort();
    };
  }, [loadOverview]);

  const chartData = useMemo(
    () =>
      (stats?.ordersByDay ?? []).slice(-7).map((p) => ({
        ...p,
        label: formatDayLabel(p.day || p.label, lang),
      })),
    [lang, stats?.ordersByDay],
  );

  const salesTrend = useMemo(
    () => formatTrend(calculateTrend(stats?.ordersByDay ?? [], "sales"), lang),
    [lang, stats?.ordersByDay],
  );

  const ordersTrend = useMemo(
    () => formatTrend(calculateTrend(stats?.ordersByDay ?? [], "orders"), lang),
    [lang, stats?.ordersByDay],
  );

  const recentOrders = useMemo(
    () =>
      [...orders]
        .sort((a, b) => b.orderDate.localeCompare(a.orderDate))
        .slice(0, 5),
    [orders],
  );

  const activeEmployees = useMemo(
    () => staff.filter((m) => m.status === "Active").length,
    [staff],
  );

  const barcodeCoverage = metrics.totalProducts
    ? Math.round((metrics.barcodedProducts / metrics.totalProducts) * 100)
    : 0;

  const isInitialLoading = loading && !stats && !orders.length;
  const combinedError = [error, catalogError].filter(Boolean).join(" ").trim();

  // Role helpers
  const showRevenue = userRole === "admin" || userRole === "manager";
  const showStaff = userRole === "admin";
  const quickActions = [
    {
      key: "pos",
      label: lang === "ar" ? "نقطة البيع والكاشير" : "POS & Cashier",
      note: lang === "ar" ? "بيع مباشر بالكاونتر وFEFO وإيصال فوري" : "Counter sale, FEFO lot check & receipt",
      onClick: () => navigate("/admin/pos"),
      visible: true,
      accent: "#0d9488",
    },
    {
      key: "orders",
      label: lang === "ar" ? "طلبات المتجر" : "Online orders",
      note: lang === "ar" ? "متابعة التنفيذ والحالات والتوصيل" : "Monitor order workflow and delivery",
      onClick: () => navigate("/admin/orders"),
      visible: true,
      accent: "#0ea5e9",
    },
    {
      key: "batches",
      label: lang === "ar" ? "التشغيلات والصلاحية" : "Batches & expiry",
      note: lang === "ar" ? "متابعة الصلاحيات وتخصيص FEFO" : "Expiry watch, FEFO & write-offs",
      onClick: () => navigate("/admin/inventory-batches"),
      visible: true,
      accent: "#f59e0b",
    },
    {
      key: "shortages",
      label: lang === "ar" ? "دفتر النواقص" : "Shortage notebook",
      note: lang === "ar" ? "طلبات توفير الأدوية ومطابقة الرصيد" : "Medication requests & stock recovery",
      onClick: () => navigate("/admin/special-orders"),
      visible: true,
      accent: "#ec4899",
    },
    {
      key: "purchasing",
      label: lang === "ar" ? "المشتريات والموردون" : "Purchasing & suppliers",
      note: lang === "ar" ? "فواتير الشراء واستلام المخزون والسداد" : "Supplier invoices, receiving & payables",
      onClick: () => navigate("/admin/purchasing"),
      visible: userRole === "admin" || userRole === "manager",
      accent: "#6366f1",
    },
    {
      key: "finance",
      label: lang === "ar" ? "المالية والأرباح" : "Finance & profit",
      note: lang === "ar" ? "الربح الفعلي والورديات والمصروفات" : "Actual profit, shifts & expenses",
      onClick: () => navigate("/admin/finance"),
      visible: userRole === "admin" || userRole === "manager",
      accent: "#10b981",
    },
    {
      key: "labels",
      label: lang === "ar" ? "طباعة الباركود" : "Barcode labels",
      note: lang === "ar" ? "ملصقات التسعير والباركود للأصناف" : "Print shelf & product barcode labels",
      onClick: () => navigate("/admin/labels"),
      visible: true,
      accent: "#8b5cf6",
    },
    {
      key: "ai",
      label: lang === "ar" ? "المشغل الذكي (AI)" : "AI Business Operator",
      note: lang === "ar" ? "تحليل البيانات المحاسبية والمخزنية" : "Audited ERP & financial intelligence",
      onClick: () => navigate("/admin/ai"),
      visible: true,
      accent: "#0f172a",
    },
  ].filter((action) => action.visible);

  if (userRole === "driver") return null; // redirect already fired

  return (
    <div className="space-y-6">
      {/* Refresh bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-400">
          {lastRefreshedAt
            ? (lang === "ar" ? `آخر تحديث: ${formatDate(lastRefreshedAt, lang)}` : `Last refreshed: ${formatDate(lastRefreshedAt, lang)}`)
            : (lang === "ar" ? "جارٍ تحميل اللوحة…" : "Loading dashboard…")}
        </p>
        <button
          type="button"
          onClick={() => void handleManualRefresh()}
          disabled={refreshing}
          aria-busy={refreshing}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-[1.25rem] border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <ArrowPathIcon className={cn("h-4 w-4 text-teal-600", refreshing && "animate-spin")} />
          {refreshing
            ? (lang === "ar" ? "جارٍ التحديث…" : "Refreshing…")
            : (lang === "ar" ? "تحديث اللوحة" : "Refresh dashboard")}
        </button>
      </div>

      <AdminErrorBanner message={combinedError} />

      <AdminSectionCard
        eyebrow={lang === "ar" ? "تشغيل سريع" : "Quick actions"}
        title={lang === "ar" ? "اختصارات العمليات" : "Operations shortcuts"}
        description={lang === "ar" ? "انتقل مباشرة إلى أكثر مراكز العمل استخدامًا في الإدارة." : "Jump directly into the highest-traffic admin workspaces."}
        accent="sky"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((action) => (
            <button
              key={action.key}
              type="button"
              onClick={action.onClick}
              className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 text-start shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
              style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06), inset 0 1px 0 rgba(255,255,255,0.5)" }}
            >
              <div className="absolute inset-x-0 top-0 h-[3px]" style={{ background: action.accent }} />
              <p className="text-sm font-black text-slate-900">{action.label}</p>
              <p className="mt-1 text-xs font-medium text-slate-500">{action.note}</p>
              <p className="mt-3 text-[11px] font-black uppercase tracking-[0.2em]" style={{ color: action.accent }}>
                {lang === "ar" ? "فتح" : "Open"}
              </p>
            </button>
          ))}
        </div>
      </AdminSectionCard>

      {/* ── KPI Metrics ── */}
      <section className="stagger-children grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {isInitialLoading ? (
          Array.from({ length: 4 }).map((_, i) => <MetricSkeleton key={i} />)
        ) : (
          <>
            {showRevenue && (
              <>
                <AdminMetricCard
                  label={lang === "ar" ? "الإيراد المحقق" : "Realized revenue"}
                  value={formatCurrency(stats?.realizedRevenue ?? stats?.totalSales ?? 0, lang)}
                  note={lang === "ar"
                    ? "الطلبات المسلَّمة فقط — الملغى غير محتسب"
                    : "Delivered orders only — cancelled excluded"}
                  trend={salesTrend}
                  icon={ArrowTrendingUpIcon}
                  tone="teal"
                />
                <AdminMetricCard
                  label={lang === "ar" ? "قيمة قيد التنفيذ" : "Pipeline value"}
                  value={formatCurrency(stats?.pipelineValue ?? 0, lang)}
                  note={lang === "ar"
                    ? "طلبات لم تُسلَّم بعد — التزام وليست إيرادًا"
                    : "Orders not yet delivered — a promise, not revenue"}
                  tone="sky"
                />
              </>
            )}
            <AdminMetricCard
              label={lang === "ar" ? "الطلبات" : "Orders"}
              value={formatCompactNumber(stats?.totalOrders ?? orders.length, lang)}
              note={lang === "ar" ? "عدد الطلبات في النظام" : "Total orders in the system"}
              trend={ordersTrend}
              icon={ClipboardDocumentListIcon}
              tone="sky"
            />
            <AdminMetricCard
              label={lang === "ar" ? "المنتجات" : "Products"}
              value={formatCompactNumber(metrics.totalProducts, lang)}
              note={lang === "ar" ? `${metrics.totalCategories} قسم نشط` : `${metrics.totalCategories} active categories`}
              trend={lang === "ar" ? `${barcodeCoverage}% تغطية باركود` : `${barcodeCoverage}% barcode coverage`}
              icon={CubeIcon}
              tone="violet"
            />
            {showStaff && (
              <AdminMetricCard
                label={lang === "ar" ? "الموظفون" : "Employees"}
                value={formatCompactNumber(staff.length, lang)}
                note={lang === "ar" ? `${activeEmployees} موظف نشط` : `${activeEmployees} active employees`}
                trend={lang === "ar"
                  ? `${Math.round((activeEmployees / Math.max(staff.length, 1)) * 100)}% وصول نشط`
                  : `${Math.round((activeEmployees / Math.max(staff.length, 1)) * 100)}% active access`}
                icon={UsersIcon}
                tone="amber"
              />
            )}
            {/* Fill 4th slot for non-admin roles */}
            {!showStaff && (
              <AdminMetricCard
                label={lang === "ar" ? "تغطية الباركود" : "Barcode coverage"}
                value={`${barcodeCoverage}%`}
                note={lang === "ar" ? `${metrics.barcodedProducts} منتج مربوط` : `${metrics.barcodedProducts} products linked`}
                tone="emerald"
              />
            )}
          </>
        )}
      </section>

      {/* ── Financial data gaps (engine-reported, never hidden) ── */}
      {showRevenue && (stats?.dataGaps?.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-black text-amber-900">
                {lang === "ar"
                  ? "نقص في البيانات المحاسبية"
                  : "Gaps in the accounting data"}
              </p>
              <ul className="mt-1.5 space-y-1">
                {(stats?.dataGaps ?? []).slice(0, 3).map((gap) => (
                  <li key={gap.code} className="text-[12px] leading-relaxed text-amber-800">
                    <span className="font-bold">{gap.code}</span> — {gap.message}
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => navigate("/admin/finance")}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
            >
              {lang === "ar" ? "فتح غرفة المالية" : "Open finance cockpit"}
            </button>
          </div>
        </div>
      )}

      {/* ── Trend chart + Catalog health ── */}
      <section className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(22rem,0.95fr)]">
        <AdminSectionCard
          eyebrow={lang === "ar" ? "الطلبات حسب اليوم" : "Orders per day"}
          title={lang === "ar" ? "نبض الطلبات والإيراد" : "Order & revenue pulse"}
          description={lang === "ar"
            ? "متابعة يومية لحجم الطلبات وقيمة الإيراد خلال آخر سبعة أيام."
            : "A daily view of order volume and revenue across the latest seven days."}
        >
          {isInitialLoading ? (
            <Skeleton className="h-[22rem] rounded-[1.6rem] bg-slate-100" />
          ) : chartData.length ? (
            <Suspense fallback={<Skeleton className="h-[22rem] rounded-[1.6rem] bg-slate-100" />}>
              <DashboardTrendChart
                data={chartData}
                lang={lang}
                formatCompactNumber={formatCompactNumber}
              />
            </Suspense>
          ) : (
            <AdminEmptyState
              title={lang === "ar" ? "لا توجد بيانات يومية كافية" : "No daily series available yet"}
              description={lang === "ar"
                ? "ستظهر حركة الطلبات والإيراد بمجرد وجود سجل زمني كافٍ."
                : "Activity will appear here once enough dated order history is available."}
            />
          )}
        </AdminSectionCard>

        {/* Catalog health */}
        <div className="grid gap-6">
          <AdminSectionCard
            eyebrow={lang === "ar" ? "نبض الكتالوج" : "Catalog pulse"}
            title={lang === "ar" ? "صحة الكتالوج" : "Catalog health"}
          >
            <div className="grid gap-3">
              {[
                {
                  label: lang === "ar" ? "إجمالي المنتجات" : "Total products",
                  value: formatCompactNumber(metrics.totalProducts, lang),
                  note: lang === "ar" ? `${metrics.totalCategories} قسم نشط` : `${metrics.totalCategories} active categories`,
                  accent: "#0E7E74",
                },
                {
                  label: lang === "ar" ? "الأقسام النشطة" : "Active categories",
                  value: formatCompactNumber(metrics.totalCategories, lang),
                  note: lang === "ar" ? `${barcodeCoverage}% تغطية باركود` : `${barcodeCoverage}% barcode coverage`,
                  accent: "#10b981",
                },
                {
                  label: lang === "ar" ? "عملاء نشطون" : "Active customers",
                  value: formatCompactNumber(stats?.newCustomers ?? 0, lang),
                  note: lang === "ar" ? "نشاط آخر 7 أيام" : "last 7 days",
                  accent: "#8b5cf6",
                },
                {
                  label: lang === "ar" ? "مخزون منخفض" : "Low stock",
                  value: formatCompactNumber(stats?.lowStockItems ?? 0, lang),
                  note: lang === "ar" ? "منتجات بين 1 و5 وحدات" : "products with 1-5 units left",
                  accent: "#f59e0b",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="relative overflow-hidden flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
                  style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06), inset 0 1px 0 rgba(255,255,255,0.5)" }}
                >
                  <div className="absolute bottom-0 left-0 top-0 w-[3px] rounded-l-2xl" style={{ background: item.accent }} />
                  <p className="ps-2 text-sm font-bold text-slate-700">{item.label}</p>
                  <div className="text-end">
                    <p className="text-xl font-black" style={{ color: item.accent }}>{item.value}</p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500">{item.note}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-500">
              {lang === "ar"
                ? `آخر مزامنة: ${lastUpdated ? formatDate(lastUpdated, lang) : "غير متاحة"}`
                : `Last sync: ${lastUpdated ? formatDate(lastUpdated, lang) : "Not available"}`}
            </div>
          </AdminSectionCard>

          {/* Order status breakdown */}
          <AdminSectionCard
            eyebrow={lang === "ar" ? "العمليات" : "Operations"}
            title={lang === "ar" ? "حالة الطلبات" : "Order status"}
          >
            {isInitialLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 rounded-2xl bg-slate-100" />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {(
                  [
                    { labelAr: "في الانتظار",    labelEn: "Pending",          status: "Pending",          accent: "#f59e0b" },
                    { labelAr: "قيد التجهيز",    labelEn: "Processing",        status: "Processing",        accent: "#8b5cf6" },
                    { labelAr: "خارج للتسليم",   labelEn: "Out for Delivery",  status: "Out for Delivery",  accent: "#0ea5e9" },
                    { labelAr: "تم التسليم",     labelEn: "Delivered",         status: "Delivered",         accent: "#10b981" },
                    { labelAr: "ملغي",           labelEn: "Cancelled",         status: "Cancelled",         accent: "#f43f5e" },
                  ] as const
                ).map(({ labelAr, labelEn, status, accent }) => {
                  const count = orders.filter((o) => o.status === status).length;
                  return (
                    <div
                      key={status}
                      className="relative overflow-hidden flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"
                      style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06), inset 0 1px 0 rgba(255,255,255,0.5)" }}
                    >
                      <div className="absolute bottom-0 left-0 top-0 w-[3px] rounded-l-2xl" style={{ background: accent }} />
                      <p className="ps-2 text-sm font-bold text-slate-700">{lang === "ar" ? labelAr : labelEn}</p>
                      <div className="text-end">
                        <p className="text-xl font-black" style={{ color: accent }}>{count}</p>
                        <p className="mt-0.5 text-xs font-semibold text-slate-500">{lang === "ar" ? "طلب" : "orders"}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </AdminSectionCard>
        </div>
      </section>

      {/* ── Recent orders + Staff snapshot ── */}
      <section className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(20rem,0.8fr)]">
        <AdminSectionCard
          eyebrow={lang === "ar" ? "النشاط الأخير" : "Recent activity"}
          title={lang === "ar" ? "آخر الطلبات" : "Latest orders"}
          description={lang === "ar"
            ? "متابعة سريعة لآخر الطلبات التي دخلت النظام."
            : "A quick operational list of the most recent orders."}
          actions={
            <button
              type="button"
              onClick={() => navigate("/admin/orders")}
              className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              {lang === "ar" ? "عرض كل الطلبات" : "View all orders"}
            </button>
          }
        >
          {isInitialLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-20 rounded-2xl bg-slate-100" />
              ))}
            </div>
          ) : recentOrders.length ? (
            <div className="space-y-3">
              {recentOrders.map((order) => (
                <OverviewOrderCard
                  key={order.id}
                  order={order}
                  lang={lang}
                  showTotal={showRevenue}
                />
              ))}
            </div>
          ) : (
            <AdminEmptyState
              title={lang === "ar" ? "لا توجد طلبات حديثة" : "No recent orders"}
              description={lang === "ar"
                ? "ستظهر أحدث الطلبات هنا بعد وصولها."
                : "Recent orders will appear here once they arrive."}
            />
          )}
        </AdminSectionCard>

        {/* Staff snapshot – admin only */}
        {showStaff && (
          <AdminSectionCard
            eyebrow={lang === "ar" ? "حالة الفريق" : "Team health"}
            title={lang === "ar" ? "الوصول والصلاحيات" : "Access snapshot"}
            actions={
              <button
                type="button"
                onClick={() => navigate("/admin/staff")}
                className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                {lang === "ar" ? "إدارة الفريق" : "Manage team"}
              </button>
            }
          >
            {isInitialLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 rounded-2xl bg-slate-100" />
                ))}
              </div>
            ) : (
              <div className="grid gap-3">
                {[
                  { label: lang === "ar" ? "إجمالي الموظفين" : "Total employees", value: staff.length, accent: "#64748b" },
                  { label: lang === "ar" ? "الموظفون النشطون" : "Active employees", value: activeEmployees, accent: "#10b981" },
                  {
                    label: lang === "ar" ? "الوصول الموقوف" : "Suspended access",
                    value: staff.filter((m) => m.status === "Suspended").length,
                    accent: "#f43f5e",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="relative overflow-hidden flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
                    style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06), inset 0 1px 0 rgba(255,255,255,0.5)" }}
                  >
                    <div className="absolute bottom-0 left-0 top-0 w-[3px] rounded-l-2xl" style={{ background: item.accent }} />
                    <p className="ps-2 text-sm font-bold text-slate-700">{item.label}</p>
                    <p className="text-xl font-black" style={{ color: item.accent }}>
                      {formatCompactNumber(item.value, lang)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </AdminSectionCard>
        )}
      </section>
    </div>
  );
}
