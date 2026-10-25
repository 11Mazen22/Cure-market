/**
 * AdminLayout.tsx — Cohesive Light/White Design System shell, role-aware routing,
 * RTL/LTR support, and direct top-bar navigation into the Unified AI Business
 * Command Center (§2.4, §2.6, §4A.1–4A.3).
 */

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeftOnRectangleIcon,
  ArrowTopRightOnSquareIcon,
  Bars3Icon,
  GlobeAltIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantBrandName } from "../../config/merchantConfig";
import { cn } from "../components/UI";
import AdminSidebar from "./AdminSidebar";

const SIDEBAR_STORAGE_KEY = "curemarket_admin_sidebar_collapsed";

export function getAdminRouteMeta(pathname: string, lang: "ar" | "en") {
  if (pathname === "/admin" || pathname === "/admin/")
    return {
      title: lang === "ar" ? "مركز القيادة الذكي للأعمال" : "AI Business Command Center",
      subtitle:
        lang === "ar"
          ? "مساحة العمل الموحدة للاستعلام، التحليل، تجهيز القرارات، وتنفيذ العمليات المعتمدة عبر كامل أنظمة الصيدلية."
          : "Unified intelligent workspace to ask, analyze, prepare, approve, and execute authorized pharmacy operations.",
    };

  if (pathname.startsWith("/admin/overview"))
    return {
      title: lang === "ar" ? "لوحة المؤشرات التشغيلية" : "Operational Dashboard",
      subtitle:
        lang === "ar"
          ? "ملخص تشغيلي مباشر للمبيعات والطلبات وصحة الكتالوج والرسوم البيانية."
          : "Live operational summary of sales, orders, catalog health, and dual-axis trends.",
    };

  if (pathname.startsWith("/admin/pos"))
    return {
      title: lang === "ar" ? "نقطة البيع والكاشير" : "POS & Cashier Counter",
      subtitle:
        lang === "ar"
          ? "صرف فوري بالكاونتر مع فحص الباركود، تخصيص التشغيلات FEFO، بوابة الوصفات، والترحيل المباشر للخزينة."
          : "Walk-in counter sales with barcode scan, FEFO batch preview, Rx safety gate, and live cashier shift posting.",
    };

  if (pathname.startsWith("/admin/orders"))
    return {
      title: lang === "ar" ? "إدارة الطلبات" : "Orders Management",
      subtitle:
        lang === "ar"
          ? "متابعة الحالات اليومية وتحديث الطلبات وتكليف السائقين من شاشة واحدة."
          : "Track daily order states, verify payments, and assign delivery drivers from one place.",
    };

  if (pathname.startsWith("/admin/special-orders"))
    return {
      title: lang === "ar" ? "دفتر النواقص" : "Shortage Notebook",
      subtitle:
        lang === "ar"
          ? "طابور موحّد لطلبات العملاء للنواقص مع مطابقة فورية لرصيد الكتالوج والتواصل."
          : "Unified queue for medication shortage requests with live catalog stock matching.",
    };

  if (pathname.startsWith("/admin/returns"))
    return {
      title: lang === "ar" ? "المرتجعات والاسترداد" : "Returns & Refunds",
      subtitle:
        lang === "ar"
          ? "مراجعة طلبات الإرجاع، فحص حالة الأصناف، وإتمام الاسترداد المالي بأمان."
          : "Review return requests, inspect item condition, and process audited refunds.",
    };

  if (pathname.startsWith("/admin/products/fast-entry"))
    return {
      title: lang === "ar" ? "الإدخال السريع للأصناف" : "Fast Product Entry",
      subtitle:
        lang === "ar"
          ? "تدفق سريع لالتقاط الباركود والصورة ثم حفظ مسودة منظمة للمراجعة."
          : "Fast workflow for barcode capture, image intake, and structured catalog entry.",
    };

  if (pathname.startsWith("/admin/products"))
    return {
      title: lang === "ar" ? "كتالوج المنتجات والأدوية" : "Product Catalog",
      subtitle:
        lang === "ar"
          ? "تحكم مباشر في الكتالوج والتسعير والمخزون والتنبيهات المرتبطة بالمنتجات."
          : "Direct control over the catalog, pricing, stock levels, and product alerts.",
    };

  if (pathname.startsWith("/admin/labels"))
    return {
      title: lang === "ar" ? "طباعة ملصقات الباركود" : "Barcode Labels",
      subtitle:
        lang === "ar"
          ? "تصميم وطباعة ملصقات الباركود والتسعير للأصناف والتشغيلات بمقاسات متعددة."
          : "Configure and print product and batch barcode shelf labels.",
    };

  if (pathname.startsWith("/admin/inventory-batches"))
    return {
      title: lang === "ar" ? "التشغيلات والصلاحية (FEFO)" : "Batch Inventory & Expiry (FEFO)",
      subtitle:
        lang === "ar"
          ? "استلام التشغيلات، مراقبة تواريخ الصلاحية، شطب التالف، وخطة الصرف وفق الأقرب انتهاءً (FEFO)."
          : "Receive batch lots, track expiry windows, write off expired stock, and run FEFO allocation.",
    };

  if (pathname.startsWith("/admin/inventory-adjustments") || pathname.startsWith("/admin/inventory"))
    return {
      title: lang === "ar" ? "الجرد الفعلي وتسويات المخزون" : "Stocktake & Inventory Adjustments",
      subtitle:
        lang === "ar"
          ? "ورقة الجرد المخزني الفعلي للرفوف ومراجعة سجل حركات الأصناف المدقق."
          : "Physical shelf stocktake worksheet and complete audited stock movement ledger.",
    };

  if (pathname.startsWith("/admin/promotions"))
    return {
      title: lang === "ar" ? "العروض والخصومات" : "Promotions & Discounts",
      subtitle:
        lang === "ar"
          ? "إدارة الخصومات المجدولة والمنتجات بحفظ معاملات محكم."
          : "Manage scheduled discounts and product assignments with transactional saves.",
    };

  if (pathname.startsWith("/admin/prescriptions"))
    return {
      title: lang === "ar" ? "مراجعة الوصفات الطبية" : "Prescription Review",
      subtitle:
        lang === "ar"
          ? "مراجعة الوصفات المرفوعة وطلبات إعادة الصرف بدقة وسرعة."
          : "Review uploaded customer prescriptions and refill requests.",
    };

  if (pathname.startsWith("/admin/finance"))
    return {
      title: lang === "ar" ? "غرفة المالية والأرباح" : "Finance & Profit Cockpit",
      subtitle:
        lang === "ar"
          ? "الإيراد المحقق، تكلفة البضاعة المباعة، المصروفات، ورديات الكاشير، والتقارير المصدرة."
          : "Authoritative realized revenue, COGS, operating expenses, cashier shifts, and exports.",
    };

  if (pathname.startsWith("/admin/purchasing"))
    return {
      title: lang === "ar" ? "المشتريات والموردون" : "Purchasing & Suppliers",
      subtitle:
        lang === "ar"
          ? "إدارة الموردين، فواتير الشراء، سداد المستحقات، واستلام ومرتجعات البضاعة."
          : "Manage suppliers, purchase invoices, payable settlements, goods receipts, and supplier returns.",
    };

  if (pathname.startsWith("/admin/insurance"))
    return {
      title: lang === "ar" ? "مطالبات التأمين الطبي" : "Insurance Claims & Receivables",
      subtitle:
        lang === "ar"
          ? "متابعة مطالبات شركات التأمين، المبالغ المعتمدة، والتحصيلات."
          : "Track insurance carrier claims, approved coverage amounts, and settlements.",
    };

  if (pathname.startsWith("/admin/branches"))
    return {
      title: lang === "ar" ? "الفروع ومناطق التوصيل" : "Branches & Delivery Zones",
      subtitle:
        lang === "ar"
          ? "إدارة شبكة الفروع، المخزون الفرعي، ونطاقات التغطية الجغرافية."
          : "Manage pharmacy branches, branch stock summaries, and delivery polygons.",
    };

  if (pathname.startsWith("/admin/staff"))
    return {
      title: lang === "ar" ? "فريق العمل والصلاحيات" : "Staff & Role Permissions",
      subtitle:
        lang === "ar"
          ? "تنظيم الفريق والصلاحيات وتعيينات الفروع وحالة التشغيل."
          : "Organize staff accounts, permissions, branch assignments, and operating status.",
    };

  if (pathname.startsWith("/admin/users"))
    return {
      title: lang === "ar" ? "حسابات العملاء والمستخدمين" : "Customer Accounts & Users",
      subtitle:
        lang === "ar"
          ? "إدارة حسابات العملاء والصلاحيات والتعليق والحذف من لوحة شاملة."
          : "Manage customer accounts, permissions, suspensions, and deletions from one panel.",
    };

  if (pathname.startsWith("/admin/audit"))
    return {
      title: lang === "ar" ? "الحوكمة، الإعدادات والنسخ الاحتياطي" : "Governance, Settings & Backups",
      subtitle:
        lang === "ar"
          ? "سجل التدقيق غير القابل للتعديل، إعدادات الهوية، وفحص سلامة البيانات والنسخ الاحتياطي."
          : "Immutable audit trail, white-label system settings, and operational backup readiness.",
    };

  if (pathname.startsWith("/admin/notifications"))
    return {
      title: lang === "ar" ? "مركز الإشعارات" : "Notifications Center",
      subtitle:
        lang === "ar"
          ? "إرسال ومتابعة الإشعارات الفورية للمستخدمين عبر النظام."
          : "Send and monitor real-time customer and staff notifications.",
    };

  return {
    title: lang === "ar" ? "مركز القيادة الذكي للأعمال" : "AI Business Command Center",
    subtitle:
      lang === "ar"
        ? "مساحة العمل الموحدة للاستعلام، التحليل، وتنفيذ العمليات المعتمدة."
        : "Unified intelligent workspace for pharmacy operations and analytics.",
  };
}

export default function AdminLayout() {
  const { user, signOut } = useAuth();
  const { lang, toggleLanguage } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  // ── All hooks must run unconditionally before any early return ────────────
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const routeMeta = useMemo(
    () => getAdminRouteMeta(location.pathname, lang),
    [lang, location.pathname],
  );

  const isOnCommandCenter =
    location.pathname === "/admin" || location.pathname === "/admin/";

  const userInitial = (user?.fullName || user?.username || user?.phone || "A")
    .slice(0, 1)
    .toUpperCase();

  // Sidebar persistence
  useEffect(() => {
    if (typeof window === "undefined") return;
    setSidebarCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1");
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarCollapsed ? "1" : "0");
  }, [sidebarCollapsed]);

  // Auto-close mobile sidebar on route change
  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  // Escape key closes mobile sidebar
  useEffect(() => {
    if (typeof window === "undefined" || !sidebarOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [sidebarOpen]);

  // Page title
  useEffect(() => {
    document.title = `${routeMeta.title} | ${
      lang === "ar" ? "إدارة كيور ماركت" : `${getMerchantBrandName("en")} Admin`
    }`;
  }, [lang, routeMeta.title]);

  const todayLabel = useMemo(
    () =>
      new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-EG", {
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(new Date()),
    [lang],
  );

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  const handleOpenCommandCenter = () => {
    if (isOnCommandCenter) {
      const composer = document.getElementById("ai-command-center-composer");
      composer?.focus();
      return;
    }
    navigate("/admin", {
      state: {
        fromRoute: location.pathname,
        fromTitleAr: getAdminRouteMeta(location.pathname, "ar").title,
        fromTitleEn: getAdminRouteMeta(location.pathname, "en").title,
      },
    });
  };

  const layoutStyle = {
    "--admin-sidebar-width": sidebarCollapsed ? "5.5rem" : "18.5rem",
  } as CSSProperties;

  // ── Authorization guard — AFTER all hooks (Rules of Hooks) ───────────────
  if (
    !user ||
    user.role === "customer" ||
    !["admin", "manager", "pharmacist"].includes(user.role)
  ) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return (
    <div
      style={layoutStyle}
      className="admin-layout flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900"
    >
      {/* Desktop sidebar */}
      <AdminSidebar
        lang={lang}
        pathname={location.pathname}
        userFullName={user?.fullName || ""}
        userSecondary={user?.username || user?.phone || ""}
        userInitial={userInitial}
        userRole={user?.role ?? "customer"}
        collapsed={sidebarCollapsed}
        onClose={() => setSidebarOpen(false)}
        onNavigateStore={() => navigate("/")}
        onSignOut={handleSignOut}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      {/* Mobile sidebar */}
      {sidebarOpen && (
        <>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[2px] lg:hidden"
            aria-label={lang === "ar" ? "إغلاق القائمة" : "Close navigation"}
          />
          <AdminSidebar
            mobile
            open={sidebarOpen}
            lang={lang}
            pathname={location.pathname}
            userFullName={user?.fullName || ""}
            userSecondary={user?.username || user?.phone || ""}
            userInitial={userInitial}
            userRole={user?.role ?? "customer"}
            onClose={() => setSidebarOpen(false)}
            onNavigateStore={() => navigate("/")}
            onSignOut={handleSignOut}
          />
        </>
      )}

      {/* Main content area */}
      <div className="relative min-h-screen transition-[padding-inline-start] duration-200 lg:ps-[var(--admin-sidebar-width)]">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-[112rem] items-center justify-between gap-3 px-4 py-3 md:px-6 lg:px-8">
            {/* Left: mobile menu toggle + page title */}
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition hover:bg-slate-50 lg:hidden"
                aria-label={lang === "ar" ? "فتح القائمة" : "Open navigation"}
              >
                <Bars3Icon className="h-5 w-5" />
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-[0.2em] text-teal-700">
                    {lang === "ar" ? "كيور ماركت — الإدارة" : "Cure Market Admin"}
                  </span>
                  <span className="hidden text-xs text-slate-300 sm:inline">•</span>
                  <span className="hidden text-xs font-semibold text-slate-500 sm:inline">
                    {todayLabel}
                  </span>
                </div>
                <h2 className="truncate text-lg font-black tracking-tight text-slate-900 sm:text-xl">
                  {routeMeta.title}
                </h2>
              </div>
            </div>

            {/* Right: Unified AI Command Center button + Language toggle + User chip + Store & Logout */}
            <div className="flex shrink-0 items-center gap-2">
              {/* Redesigned Top-Bar AI Business Operator Entry Point (§4A.3) */}
              <button
                type="button"
                onClick={handleOpenCommandCenter}
                className={cn(
                  "inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-3.5 text-xs font-black transition",
                  isOnCommandCenter
                    ? "border-teal-600 bg-teal-600 text-white shadow-xs"
                    : "border-teal-200 bg-teal-50/90 text-teal-900 hover:border-teal-300 hover:bg-teal-100/80",
                )}
                title={
                  lang === "ar"
                    ? "الانتقال إلى مركز القيادة الذكي للأعمال مع الاحتفاظ بسياق الصفحة"
                    : "Open the Unified AI Business Command Center with current page context"
                }
              >
                <SparklesIcon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    isOnCommandCenter ? "text-white" : "text-teal-700",
                  )}
                />
                <span>
                  {lang === "ar" ? "المشغل الذكي للأعمال" : "AI Business Operator"}
                </span>
              </button>

              {/* Language Switcher (AR / EN) */}
              <button
                type="button"
                onClick={toggleLanguage}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50"
                title={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              >
                <GlobeAltIcon className="h-4 w-4 text-slate-500" />
                <span>{lang === "ar" ? "EN" : "عربي"}</span>
              </button>

              {/* User chip — visible on large screens */}
              <div className="hidden items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 xl:flex">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-xs font-black text-teal-800">
                  {userInitial}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-800">
                    {user?.fullName || (lang === "ar" ? "مدير النظام" : "Administrator")}
                  </p>
                  <p className="truncate text-[10px] font-medium text-slate-500">
                    <bdi dir="ltr">{user?.username || user?.phone}</bdi>
                  </p>
                </div>
              </div>

              {/* Store link */}
              <button
                type="button"
                onClick={() => navigate("/")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50"
              >
                <ArrowTopRightOnSquareIcon className="h-4 w-4 text-teal-700" />
                <span className="hidden sm:inline">{lang === "ar" ? "المتجر" : "Store"}</span>
              </button>

              {/* Sign out */}
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
              >
                <ArrowLeftOnRectangleIcon className="h-4 w-4" />
                <span className="hidden sm:inline">{lang === "ar" ? "خروج" : "Logout"}</span>
              </button>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="mx-auto max-w-[112rem] px-4 py-5 md:px-6 md:py-6 lg:px-8 lg:py-7">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
