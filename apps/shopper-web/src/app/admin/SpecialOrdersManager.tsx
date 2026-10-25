/**
 * SpecialOrdersManager.tsx – Shortage Notebook & Demand Recovery (`/admin/special-orders`).
 *
 * Connected to `public.special_order_requests` via `specialOrdersApi.ts` with:
 *   • Live status transitions (`submitted` → `reviewing` → `fulfilled` / `cancelled`)
 *   • Walk-in / phone shortage quick-entry for pharmacists & managers
 *   • Live catalog availability matching (`useCatalog`) so staff immediately
 *     see when a requested shortage medication is back in stock
 *   • Direct WhatsApp & phone follow-up actions for demand recovery
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  FunnelIcon,
  PhoneIcon,
  PlusIcon,
  QueueListIcon,
  SparklesIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useCatalog } from "../../contexts/CatalogContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantBrandName } from "../../config/merchantConfig";
import { normalizeEgyptianPhone } from "../config";
import {
  fetchSpecialOrderRequests,
  submitSpecialOrder,
  subscribeToSpecialOrderRequests,
  updateSpecialOrderStatus,
  type SpecialOrderRequest as ServiceSpecialOrderRequest,
  type SpecialOrderStatus,
} from "../../services/specialOrdersApi";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminFilterChip,
  AdminMetricCard,
  AdminSearchField,
  AdminSectionCard,
  AdminTabBar,
  AdminTableSkeleton,
  AdminUnauthorized,
  useDebouncedValue,
} from "./adminShared";
import { cn } from "../components/UI";
import {
  formatDate,
  formatDateOnly,
  isWithinSelectedDateRange,
} from "./adminDateFilters";

/* ─── Types ─────────────────────────────────────────────────── */

export type SpecialOrderRequest = {
  id: string;
  product_name: string;
  requester_name: string;
  requester_phone: string;
  requester_email: string | null;
  notes: string | null;
  quantity: string | null;
  status: SpecialOrderStatus;
  created_at: string;
  updated_at: string;
};

type DatePreset = "all" | "today" | "last7" | "last30" | "custom";
type TabKey = "all" | "submitted" | "reviewing" | "fulfilled" | "cancelled";

/* ─── Pure helpers ───────────────────────────────────────────── */

function mapFromServiceRecord(item: ServiceSpecialOrderRequest): SpecialOrderRequest {
  return {
    id: item.id,
    product_name: item.productName,
    requester_name: item.requesterName,
    requester_phone: item.requesterPhone,
    requester_email: item.requesterEmail || null,
    notes: item.notes || null,
    quantity: item.quantity !== null && item.quantity !== undefined ? String(item.quantity) : null,
    status: item.status,
    created_at: item.createdAt,
    updated_at: item.updatedAt ?? item.createdAt,
  };
}

function getStatusLabel(status: SpecialOrderRequest["status"], lang: "ar" | "en") {
  const map: Record<SpecialOrderRequest["status"], [string, string]> = {
    submitted: ["جديد", "New"],
    reviewing: ["قيد المراجعة", "Reviewing"],
    fulfilled: ["تم التنفيذ", "Fulfilled"],
    cancelled: ["ملغي", "Cancelled"],
  };
  return lang === "ar" ? map[status][0] : map[status][1];
}

function getStatusClasses(status: SpecialOrderRequest["status"]): string {
  const map: Record<SpecialOrderRequest["status"], string> = {
    submitted: "border-amber-200/80 bg-amber-50 text-amber-700",
    reviewing: "border-sky-200/80 bg-sky-50 text-sky-700",
    fulfilled: "border-emerald-200/80 bg-emerald-50 text-emerald-700",
    cancelled: "border-slate-200 bg-slate-100 text-slate-500",
  };
  return map[status];
}

function getStatusDot(status: SpecialOrderRequest["status"]): string {
  const map: Record<SpecialOrderRequest["status"], string> = {
    submitted: "bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.6)]",
    reviewing: "bg-sky-500 shadow-[0_0_6px_rgba(14,165,233,0.6)]",
    fulfilled: "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.6)]",
    cancelled: "bg-slate-400",
  };
  return map[status];
}

function getStatusAccentColor(status: SpecialOrderRequest["status"]): string {
  const accentColorMap: Record<SpecialOrderRequest["status"], string> = {
    submitted: "#f59e0b",
    reviewing: "#0ea5e9",
    fulfilled: "#10b981",
    cancelled: "#94a3b8",
  };
  return accentColorMap[status];
}

function buildWhatsAppFollowUpUrl(
  phone: string,
  requesterName: string,
  productName: string,
  lang: "ar" | "en",
): string {
  const digits = phone.replace(/\D/g, "");
  const intlPhone = digits.startsWith("0") ? `2${digits}` : digits;
  const brand = getMerchantBrandName(lang);
  const text =
    lang === "ar"
      ? `مرحباً ${requesterName}، نتواصل معك من ${brand} بخصوص طلب توفير الصنف (${productName}). الصنف متاح الآن للتوفير أو البديل المعتمد.`
      : `Hello ${requesterName}, contacting you from ${brand} regarding your medication request (${productName}). It is now ready for fulfillment.`;
  return `https://wa.me/${intlPhone}?text=${encodeURIComponent(text)}`;
}

/* ─── Main Component ─────────────────────────────────────────── */

export default function SpecialOrdersManager() {
  const { user } = useAuth();
  const { products } = useCatalog();
  const { lang } = useLanguage();
  const userRole = user?.role ?? "customer";
  const authorized = ["admin", "manager", "pharmacist"].includes(userRole);

  // ── State ──────────────────────────────────────────────────
  const [requests, setRequests] = useState<SpecialOrderRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [tableMissing, setTableMissing] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [realtimeState, setRealtimeState] = useState<"connecting" | "live">("connecting");

  // Quick-add walk-in / phone shortage state
  const [quickProduct, setQuickProduct] = useState("");
  const [quickQuantity, setQuickQuantity] = useState("1");
  const [quickName, setQuickName] = useState("");
  const [quickPhone, setQuickPhone] = useState("");
  const [quickNotes, setQuickNotes] = useState("");
  const [quickSubmitting, setQuickSubmitting] = useState(false);

  const firstLoadRef = useRef(true);
  const tableMissingRef = useRef(false);
  const latestRequestIdRef = useRef(0);

  const debouncedSearch = useDebouncedValue(search, 250);
  const hasInvalidCustomRange =
    datePreset === "custom" && Boolean(dateFrom && dateTo && dateFrom > dateTo);

  // ── Catalog availability matcher ───────────────────────────
  const findCatalogMatches = useCallback(
    (productName: string) => {
      const normalized = productName.trim().toLowerCase();
      if (normalized.length < 2) return [];
      return products
        .filter((p) => {
          const ar = (p.nameAr || p.name || "").toLowerCase();
          const en = (p.nameEn || "").toLowerCase();
          return ar.includes(normalized) || en.includes(normalized) || normalized.includes(ar);
        })
        .slice(0, 2);
    },
    [products],
  );

  // ── Data fetching ──────────────────────────────────────────
  const loadRequests = useCallback(
    async (force = false) => {
      if (tableMissingRef.current && !force) return;
      const requestId = ++latestRequestIdRef.current;

      if (firstLoadRef.current) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError("");

      try {
        const rows = await fetchSpecialOrderRequests();
        if (requestId !== latestRequestIdRef.current) return;
        tableMissingRef.current = false;
        setTableMissing(false);
        setRequests(rows.map(mapFromServiceRecord));
      } catch (err) {
        if (requestId !== latestRequestIdRef.current) return;
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("Could not find the table") || message.includes("relation")) {
          tableMissingRef.current = true;
          setTableMissing(true);
          setRequests([]);
        } else {
          setError(
            lang === "ar"
              ? `تعذر تحميل دفتر النواقص: ${message}`
              : `Unable to load shortage notebook: ${message}`,
          );
        }
      } finally {
        if (requestId === latestRequestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
          firstLoadRef.current = false;
        }
      }
    },
    [lang],
  );

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  // ── Realtime subscription ──────────────────────────────────
  useEffect(() => {
    if (firstLoadRef.current || tableMissing) return;

    const subscription = subscribeToSpecialOrderRequests((eventType, record) => {
      setRealtimeState("live");
      if (!record) return;
      const mapped = mapFromServiceRecord(record);
      if (eventType === "INSERT") {
        setRequests((prev) => [mapped, ...prev.filter((r) => r.id !== mapped.id)]);
      } else if (eventType === "UPDATE") {
        setRequests((prev) => prev.map((r) => (r.id === mapped.id ? mapped : r)));
      } else if (eventType === "DELETE") {
        setRequests((prev) => prev.filter((r) => r.id !== mapped.id));
      }
    });
    setRealtimeState("live");

    return () => {
      setRealtimeState("connecting");
      void subscription.unsubscribe();
    };
  }, [loading, tableMissing]);

  // ── Status transition handler ──────────────────────────────
  const handleStatusChange = async (requestId: string, nextStatus: SpecialOrderStatus) => {
    setUpdatingId(requestId);
    try {
      const updated = await updateSpecialOrderStatus(requestId, nextStatus);
      const mapped = mapFromServiceRecord(updated);
      setRequests((prev) => prev.map((r) => (r.id === requestId ? mapped : r)));
      toast.success(
        lang === "ar"
          ? `تم تحديث حالة الطلب إلى: ${getStatusLabel(nextStatus, "ar")}`
          : `Request status updated to: ${getStatusLabel(nextStatus, "en")}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update status");
    } finally {
      setUpdatingId(null);
    }
  };

  // ── Walk-in / phone shortage quick-add handler ─────────────
  const handleQuickAddSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user?.id) return;
    const normalizedPhone = normalizeEgyptianPhone(quickPhone);
    if (!quickProduct.trim() || !quickName.trim() || !/^01[0125]\d{8}$/.test(normalizedPhone)) {
      toast.error(
        lang === "ar"
          ? "يرجى إدخال اسم الدواء واسم العميل ورقم هاتف مصري صحيح (01XXXXXXXXX)."
          : "Please enter medication name, customer name, and a valid Egyptian mobile number.",
      );
      return;
    }

    setQuickSubmitting(true);
    try {
      const parsedQty = quickQuantity.trim() ? Number(quickQuantity.trim()) : null;
      const created = await submitSpecialOrder({
        userId: user.id,
        productName: quickProduct.trim(),
        quantity: parsedQty && Number.isFinite(parsedQty) && parsedQty > 0 ? Math.trunc(parsedQty) : null,
        requesterName: quickName.trim(),
        requesterPhone: normalizedPhone,
        requesterEmail: "",
        notes: quickNotes.trim(),
      });
      const mapped = mapFromServiceRecord(created);
      setRequests((prev) => [mapped, ...prev.filter((r) => r.id !== mapped.id)]);
      setQuickProduct("");
      setQuickQuantity("1");
      setQuickName("");
      setQuickPhone("");
      setQuickNotes("");
      setShowQuickAdd(false);
      toast.success(
        lang === "ar"
          ? "تم تسجيل طلب النواقص في دفتر النواقص بنجاح."
          : "Shortage request recorded in notebook.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record shortage request");
    } finally {
      setQuickSubmitting(false);
    }
  };

  // ── Derived data ───────────────────────────────────────────
  const filteredRequests = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase();
    return requests.filter((r) => {
      if (activeTab !== "all" && r.status !== activeTab) return false;
      if (hasInvalidCustomRange) return false;
      if (!isWithinSelectedDateRange(r.created_at, datePreset, dateFrom, dateTo)) return false;
      if (!query) return true;
      return [r.product_name, r.requester_name, r.requester_phone, r.requester_email, r.notes]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [activeTab, dateFrom, datePreset, dateTo, debouncedSearch, hasInvalidCustomRange, requests]);

  const summary = useMemo(() => {
    const inStockRecoverable = requests.filter((r) => {
      if (r.status === "fulfilled" || r.status === "cancelled") return false;
      return findCatalogMatches(r.product_name).some((m) => (m.stock ?? 0) > 0);
    }).length;
    return {
      total: requests.length,
      submitted: requests.filter((r) => r.status === "submitted").length,
      reviewing: requests.filter((r) => r.status === "reviewing").length,
      fulfilled: requests.filter((r) => r.status === "fulfilled").length,
      cancelled: requests.filter((r) => r.status === "cancelled").length,
      inStockRecoverable,
    };
  }, [findCatalogMatches, requests]);

  const tabs = useMemo(
    () =>
      [
        { key: "all", label: lang === "ar" ? "الكل" : "All", count: summary.total },
        { key: "submitted", label: lang === "ar" ? "جديد" : "New", count: summary.submitted },
        { key: "reviewing", label: lang === "ar" ? "قيد المراجعة" : "Reviewing", count: summary.reviewing },
        { key: "fulfilled", label: lang === "ar" ? "تم التنفيذ" : "Fulfilled", count: summary.fulfilled },
        { key: "cancelled", label: lang === "ar" ? "ملغي" : "Cancelled", count: summary.cancelled },
      ] satisfies Array<{ key: TabKey; label: string; count: number }>,
    [lang, summary],
  );

  const hasActiveFilters =
    activeTab !== "all" ||
    debouncedSearch !== "" ||
    datePreset !== "all" ||
    dateFrom !== "" ||
    dateTo !== "";

  const clearFilters = useCallback(() => {
    setSearch("");
    setActiveTab("all");
    setDatePreset("all");
    setDateFrom("");
    setDateTo("");
  }, []);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{
      key: string;
      label: string;
      tone?: "teal" | "amber" | "rose";
      onRemove: () => void;
    }> = [];

    if (activeTab !== "all") {
      chips.push({
        key: "tab",
        label: tabs.find((t) => t.key === activeTab)?.label ?? "",
        tone: "teal",
        onRemove: () => setActiveTab("all"),
      });
    }

    if (debouncedSearch) {
      chips.push({
        key: "search",
        label: lang === "ar" ? `بحث: ${debouncedSearch}` : `Search: ${debouncedSearch}`,
        tone: "teal",
        onRemove: () => setSearch(""),
      });
    }

    if (datePreset === "today" || datePreset === "last7" || datePreset === "last30") {
      const labelMap = {
        today: lang === "ar" ? "اليوم" : "Today",
        last7: lang === "ar" ? "آخر 7 أيام" : "Last 7 days",
        last30: lang === "ar" ? "آخر 30 يومًا" : "Last 30 days",
      } as const;
      chips.push({
        key: "preset",
        label: `${lang === "ar" ? "التاريخ" : "Date"}: ${labelMap[datePreset]}`,
        tone: "amber",
        onRemove: () => setDatePreset("all"),
      });
    }

    if (datePreset === "custom" && (dateFrom || dateTo)) {
      chips.push({
        key: "custom-date",
        label:
          lang === "ar"
            ? `نطاق مخصص: ${dateFrom ? formatDateOnly(dateFrom, lang) : "…"} - ${dateTo ? formatDateOnly(dateTo, lang) : "…"}`
            : `Custom range: ${dateFrom ? formatDateOnly(dateFrom, lang) : "…"} - ${dateTo ? formatDateOnly(dateTo, lang) : "…"}`,
        tone: hasInvalidCustomRange ? "rose" : "amber",
        onRemove: () => {
          setDatePreset("all");
          setDateFrom("");
          setDateTo("");
        },
      });
    }

    return chips;
  }, [activeTab, dateFrom, datePreset, dateTo, debouncedSearch, hasInvalidCustomRange, lang, tabs]);

  // ── Render ─────────────────────────────────────────────────
  if (!authorized) return <AdminUnauthorized lang={lang} />;

  return (
    <div className="space-y-6">
      {/* Metric cards */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <AdminMetricCard
          label={lang === "ar" ? "إجمالي الطلبات" : "Total requests"}
          value={summary.total}
          note={
            lang === "ar"
              ? "طلبات النواقص المسجلة"
              : "Recorded shortage requests"
          }
          icon={QueueListIcon}
        />
        <AdminMetricCard
          label={lang === "ar" ? "طلبات جديدة" : "New requests"}
          value={summary.submitted}
          icon={ClipboardDocumentListIcon}
          tone="amber"
        />
        <AdminMetricCard
          label={lang === "ar" ? "قيد المراجعة" : "Under review"}
          value={summary.reviewing}
          icon={PhoneIcon}
          tone="sky"
        />
        <AdminMetricCard
          label={lang === "ar" ? "متوفر الآن بالمخزون" : "Available in stock now"}
          value={summary.inStockRecoverable}
          note={
            lang === "ar"
              ? "نواقص مفتوحة لها رصيد متاح للتواصل"
              : "Open requests matching in-stock items"
          }
          icon={SparklesIcon}
          tone="teal"
        />
        <AdminMetricCard
          label={lang === "ar" ? "تم التنفيذ" : "Fulfilled"}
          value={summary.fulfilled}
          icon={CheckCircleIcon}
          tone="emerald"
        />
      </div>

      <AdminErrorBanner message={error} />

      {/* Walk-in / phone shortage quick-add drawer */}
      {showQuickAdd && (
        <AdminSectionCard
          eyebrow={lang === "ar" ? "إدخال سريع للكاونتر والهاتف" : "Counter & phone intake"}
          title={lang === "ar" ? "تسجيل صنف ناقص لعميل" : "Log customer shortage request"}
          description={
            lang === "ar"
              ? "سجّل الدواء غير المتوفر حالياً ليتم تنبيه الفريق فور استلامه في المخزون والتواصل مع العميل."
              : "Record an out-of-stock medication request so staff can follow up as soon as stock is received."
          }
        >
          <form onSubmit={handleQuickAddSubmit} className="grid gap-3 md:grid-cols-5">
            <input
              required
              value={quickProduct}
              onChange={(e) => setQuickProduct(e.target.value)}
              placeholder={lang === "ar" ? "اسم الدواء / التركيز *" : "Medication name / strength *"}
              className="admin-input h-11 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 md:col-span-2"
            />
            <input
              required
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              placeholder={lang === "ar" ? "اسم العميل *" : "Customer name *"}
              className="admin-input h-11 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800"
            />
            <input
              required
              dir="ltr"
              value={quickPhone}
              onChange={(e) => setQuickPhone(normalizeEgyptianPhone(e.target.value))}
              placeholder="010XXXXXXXX *"
              className="admin-input h-11 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800"
            />
            <input
              type="number"
              min={1}
              dir="ltr"
              value={quickQuantity}
              onChange={(e) => setQuickQuantity(e.target.value)}
              placeholder={lang === "ar" ? "الكمية" : "Qty"}
              className="admin-input h-11 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800"
            />
            <input
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value)}
              placeholder={
                lang === "ar"
                  ? "ملاحظات (الفرع، البديل المقبول، أو موعد التوفير المتوقع)..."
                  : "Notes (branch, acceptable alternative, or expected arrival)..."
              }
              className="admin-input h-11 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 md:col-span-3"
            />
            <div className="flex items-center gap-2 md:col-span-2">
              <button
                type="submit"
                disabled={quickSubmitting}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-black text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
              >
                <PlusIcon className="h-4 w-4" />
                {quickSubmitting
                  ? lang === "ar"
                    ? "جارٍ الحفظ..."
                    : "Saving..."
                  : lang === "ar"
                    ? "حفظ في دفتر النواقص"
                    : "Save shortage"}
              </button>
              <button
                type="button"
                onClick={() => setShowQuickAdd(false)}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                {lang === "ar" ? "إلغاء" : "Cancel"}
              </button>
            </div>
          </form>
        </AdminSectionCard>
      )}

      <AdminSectionCard
        eyebrow={lang === "ar" ? "دفتر النواقص واستعادة الطلب" : "Shortage notebook & demand recovery"}
        title={lang === "ar" ? "متابعة طلبات النواقص" : "Special order & shortage intake"}
        description={
          lang === "ar"
            ? "طابور موحّد لطلبات العملاء للنواقص مع مطابقة فورية لرصيد الكتالوج والتواصل عبر واتساب أو الهاتف."
            : "Unified shortage queue with live catalog stock matching and direct WhatsApp or phone follow-up."
        }
        bodyClassName="space-y-5 px-0 py-0"
        actions={
          !tableMissing && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowQuickAdd((prev) => !prev)}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-[1.2rem] bg-teal-700 px-4 text-sm font-black text-white shadow-sm transition-colors hover:bg-teal-800"
              >
                <PlusIcon className="h-4 w-4" />
                {lang === "ar" ? "تسجيل نواقص جديد" : "Log Shortage"}
              </button>

              <button
                type="button"
                onClick={() => setShowFilters((current) => !current)}
                className={cn(
                  "inline-flex h-11 items-center justify-center gap-2 rounded-[1.2rem] border px-4 text-sm font-bold transition-colors",
                  showFilters
                    ? "border-teal-200 bg-teal-50 text-teal-700"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                )}
              >
                <FunnelIcon className="h-4 w-4" />
                {lang === "ar" ? "الفلاتر" : "Filters"}
                {hasActiveFilters && (
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">
                    !
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => void loadRequests(true)}
                disabled={refreshing}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-[1.2rem] border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                <ArrowPathIcon className={cn("h-4 w-4", refreshing && "animate-spin")} />
                {lang === "ar" ? "تحديث" : "Refresh"}
              </button>

              <span
                className={cn(
                  "inline-flex h-11 items-center justify-center gap-2 rounded-[1.2rem] border px-4 text-sm font-bold",
                  realtimeState === "live"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-700",
                )}
              >
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full",
                    realtimeState === "live" ? "bg-emerald-500" : "bg-amber-500",
                  )}
                />
                {realtimeState === "live"
                  ? lang === "ar"
                    ? "مباشر"
                    : "Live"
                  : lang === "ar"
                    ? "جاري الاتصال"
                    : "Connecting"}
              </span>
            </div>
          )
        }
      >
        {/* Tab bar */}
        {!tableMissing && (
          <div className="border-b border-slate-100 px-4 pt-4 md:px-6">
            <AdminTabBar
              tabs={tabs}
              activeTab={activeTab}
              onChange={(tab) => setActiveTab(tab as TabKey)}
              className="pb-4"
            />
          </div>
        )}

        {/* Collapsible filter panel */}
        {!tableMissing && showFilters && (
          <div className="border-b border-slate-100 px-4 py-4 md:px-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <AdminSearchField
                value={search}
                onChange={setSearch}
                placeholder={
                  lang === "ar"
                    ? "ابحث بالمنتج أو الاسم أو الهاتف"
                    : "Search by product, name, or phone"
                }
                className="w-full sm:min-w-0"
              />
              <select
                value={datePreset}
                onChange={(event) => {
                  const nextPreset = event.target.value as DatePreset;
                  setDatePreset(nextPreset);
                  if (nextPreset !== "custom") {
                    setDateFrom("");
                    setDateTo("");
                  }
                }}
                className="admin-input h-11 rounded-[1.2rem] border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700"
              >
                <option value="all">{lang === "ar" ? "كل التواريخ" : "All dates"}</option>
                <option value="today">{lang === "ar" ? "اليوم" : "Today"}</option>
                <option value="last7">{lang === "ar" ? "آخر 7 أيام" : "Last 7 days"}</option>
                <option value="last30">{lang === "ar" ? "آخر 30 يومًا" : "Last 30 days"}</option>
                <option value="custom">{lang === "ar" ? "نطاق مخصص" : "Custom range"}</option>
              </select>
              <div className="inline-flex items-center gap-2 rounded-[1.2rem] border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-600">
                <CalendarDaysIcon className="h-4 w-4 text-teal-500" />
                {filteredRequests.length}{" "}
                {lang === "ar" ? "طلب مطابق" : "matching requests"}
              </div>
            </div>

            {datePreset === "custom" && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(event) => setDateFrom(event.target.value)}
                  className="admin-input h-11 rounded-[1.2rem] border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700"
                  aria-label={lang === "ar" ? "من تاريخ" : "Date from"}
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(event) => setDateTo(event.target.value)}
                  className="admin-input h-11 rounded-[1.2rem] border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700"
                  aria-label={lang === "ar" ? "إلى تاريخ" : "Date to"}
                />
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {activeFilterChips.map((chip) => (
                <AdminFilterChip
                  key={chip.key}
                  label={chip.label}
                  onRemove={chip.onRemove}
                  tone={chip.tone}
                />
              ))}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-100"
                >
                  <XCircleIcon className="h-3.5 w-3.5" />
                  {lang === "ar" ? "مسح الكل" : "Clear all"}
                </button>
              )}
            </div>

            {hasInvalidCustomRange && (
              <p className="mt-3 text-sm font-semibold text-rose-600">
                {lang === "ar"
                  ? "تاريخ البداية يجب أن يسبق تاريخ النهاية."
                  : "The start date must be before the end date."}
              </p>
            )}
          </div>
        )}

        {/* Content area */}
        <div className="px-4 pb-4 pt-4 md:px-6">
          {loading ? (
            <AdminTableSkeleton rows={5} />
          ) : filteredRequests.length === 0 ? (
            <AdminEmptyState
              title={lang === "ar" ? "لا توجد طلبات نواقص مطابقة" : "No matching shortage requests"}
              description={
                lang === "ar"
                  ? "استخدم زر (تسجيل نواقص جديد) لإضافة طلب عميل من الكاونتر أو الهاتف، أو عدّل الفلاتر."
                  : "Use 'Log Shortage' to record a walk-in or phone medication request, or adjust your filters."
              }
            />
          ) : (
            <div className="grid gap-3">
              {filteredRequests.map((request) => {
                const accent = getStatusAccentColor(request.status);
                const matches = findCatalogMatches(request.product_name);
                const inStockMatch = matches.find((m) => (m.stock ?? 0) > 0);
                const isUpdating = updatingId === request.id;

                return (
                  <article
                    key={request.id}
                    className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-all duration-150 hover:shadow-md"
                  >
                    <div className="h-[3px]" style={{ background: accent }} />
                    <div className="p-4">
                      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-base font-black text-slate-950">
                              {request.product_name}
                            </p>
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-black uppercase tracking-wide",
                                getStatusClasses(request.status),
                              )}
                            >
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 rounded-full",
                                  getStatusDot(request.status),
                                )}
                              />
                              {getStatusLabel(request.status, lang)}
                            </span>

                            {inStockMatch && (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-[11px] font-black text-teal-800">
                                <SparklesIcon className="h-3.5 w-3.5 text-teal-600" />
                                {lang === "ar"
                                  ? `متوفر الآن بالمخزون (${inStockMatch.stock} وحدة — ${inStockMatch.price} ج.م)`
                                  : `In Stock Now (${inStockMatch.stock} units — EGP ${inStockMatch.price})`}
                              </span>
                            )}
                          </div>

                          <p className="mt-2 text-sm font-semibold text-slate-600">
                            {request.requester_name}
                            {" · "}
                            <span dir="ltr">{request.requester_phone}</span>
                            {request.requester_email ? ` · ${request.requester_email}` : ""}
                          </p>

                          {request.notes && (
                            <div className="mt-2.5 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5">
                              <p className="text-sm font-medium leading-6 text-slate-500">
                                {request.notes}
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="shrink-0 space-y-2 text-sm font-semibold text-slate-500 md:text-end">
                          <p className="text-xs">{formatDate(request.created_at, lang)}</p>
                          <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-slate-600">
                            {lang === "ar" ? "الكمية" : "Qty"}:{" "}
                            <span dir="ltr">
                              {request.quantity ?? (lang === "ar" ? "غير محددة" : "—")}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Action bar: status transitions + demand recovery contact */}
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-400">
                            {lang === "ar" ? "تغيير الحالة:" : "Set status:"}
                          </span>
                          {(["submitted", "reviewing", "fulfilled", "cancelled"] as SpecialOrderStatus[]).map(
                            (st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={isUpdating || request.status === st}
                                onClick={() => void handleStatusChange(request.id, st)}
                                className={cn(
                                  "rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors disabled:opacity-50",
                                  request.status === st
                                    ? "border-slate-900 bg-slate-900 text-white"
                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                                )}
                              >
                                {getStatusLabel(st, lang)}
                              </button>
                            ),
                          )}
                        </div>

                        {request.requester_phone && (
                          <div className="flex items-center gap-2">
                            <a
                              href={`tel:${request.requester_phone}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                            >
                              <PhoneIcon className="h-3.5 w-3.5 text-teal-600" />
                              {lang === "ar" ? "اتصال" : "Call"}
                            </a>
                            <a
                              href={buildWhatsAppFollowUpUrl(
                                request.requester_phone,
                                request.requester_name,
                                request.product_name,
                                lang,
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white hover:bg-emerald-700"
                            >
                              {lang === "ar" ? "إشعار واتساب بالتوافر" : "WhatsApp Availability"}
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </AdminSectionCard>
    </div>
  );
}
