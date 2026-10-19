/**
 * AdminLayout.tsx – Refined sticky header, role-aware routing, RTL/LTR support.
 * Modern clean design with light gradients, crisp typography, and subtle shadows.
 */

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeftOnRectangleIcon,
  ArrowTopRightOnSquareIcon,
  Bars3Icon,
} from "@heroicons/react/24/outline";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantBrandName } from "../../config/merchantConfig";

import AdminSidebar from "./AdminSidebar";

const SIDEBAR_STORAGE_KEY = "curemarket_admin_sidebar_collapsed";

function getAdminRouteMeta(pathname: string, lang: "ar" | "en") {
  if (pathname.startsWith("/admin/orders"))
    return {
      title: lang === "ar" ? "إدارة الطلبات" : "Orders",
      subtitle: lang === "ar"
        ? "متابعة الحالات اليومية وتحديث الطلبات بسرعة من شاشة واحدة."
        : "Track daily order states and update them quickly from one place.",
    };

  if (pathname.startsWith("/admin/special-orders"))
    return {
      title: lang === "ar" ? "طلبات النواقص" : "Special orders",
      subtitle: lang === "ar"
        ? "طابور موحّد لطلبات العملاء الخاصة التي تحتاج مراجعة أو متابعة."
        : "A single queue for customer special-order requests that need review or follow-up.",
    };



  if (pathname.startsWith("/admin/products/fast-entry"))
    return {
      title: lang === "ar" ? "الإدخال السريع" : "Fast product entry",
      subtitle: lang === "ar"
        ? "تدفق سريع لالتقاط الباركود والصورة ثم حفظ مسودة منظمة للمراجعة."
        : "A fast workflow for barcode capture, image intake, and structured draft saving.",
    };

  if (pathname.startsWith("/admin/products"))
    return {
      title: lang === "ar" ? "إدارة المنتجات" : "Product catalog",
      subtitle: lang === "ar"
        ? "تحكم مباشر في الكتالوج والمخزون والتنبيهات المرتبطة بالمنتجات."
        : "Direct control over the catalog, stock levels, and product alerts.",
    };

  if (pathname.startsWith("/admin/promotions"))
    return {
      title: lang === "ar" ? "العروض" : "Promotions",
      subtitle: lang === "ar" ? "أدر الخصومات المجدولة والمنتجات بحفظ معاملات محكم." : "Manage scheduled discounts and product assignments with transactional saves.",
    };

  if (pathname.startsWith("/admin/prescriptions"))
    return {
      title: lang === "ar" ? "الوصفات الطبية" : "Prescriptions",
      subtitle: lang === "ar"
        ? "مراجعة الوصفات المرفوعة وطلبات إعادة الصرف بدقة وسرعة."
        : "Review uploaded customer prescriptions and refill requests.",
    };

  if (pathname.startsWith("/admin/staff"))
    return {
      title: lang === "ar" ? "إدارة الموظفين" : "Staff",
      subtitle: lang === "ar"
        ? "تنظيم الفريق والصلاحيات وحالة التشغيل من لوحة واضحة."
        : "Organize the team, permissions, and operating status from a cleaner panel.",
    };

  if (pathname.startsWith("/admin/users"))
    return {
      title: lang === "ar" ? "إدارة المستخدمين" : "Users",
      subtitle: lang === "ar"
        ? "إدارة حسابات العملاء والصلاحيات والتعليق والحذف من لوحة شاملة."
        : "Manage customer accounts, permissions, suspensions, and deletions from one panel.",
    };

  if (pathname.startsWith("/admin/notifications"))
    return {
      title: lang === "ar" ? "الإشعارات" : "Notifications",
      subtitle: lang === "ar"
        ? "أرسل إشعارات فورية لجميع المستخدمين أو مستخدم محدد عبر Supabase Realtime."
        : "Push real-time notifications to all users or a specific user via Supabase Realtime.",
    };

  return {
    title: lang === "ar" ? "لوحة التحكم" : "Overview",
    subtitle: lang === "ar"
      ? "ملخص تشغيلي سريع للمبيعات والطلبات وصحة الكتالوج والفريق."
      : "A quick operating summary for sales, orders, catalog health, and team activity.",
  };
}

export default function AdminLayout() {
  const { user, signOut } = useAuth();
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  // ── All hooks must run unconditionally before any early return ────────────
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const routeMeta = useMemo(
    () => getAdminRouteMeta(location.pathname, lang),
    [lang, location.pathname],
  );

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
  useEffect(() => { setSidebarOpen(false); }, [location.pathname]);

  // Escape key closes mobile sidebar
  useEffect(() => {
    if (typeof window === "undefined" || !sidebarOpen) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") setSidebarOpen(false); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [sidebarOpen]);

  // Page title
  useEffect(() => {
    document.title = `${routeMeta.title} | ${lang === "ar" ? "لوحة الإدارة" : `${getMerchantBrandName("en")} Admin`}`;
  }, [lang, routeMeta.title]);



  const todayLabel = useMemo(
    () => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-EG", {
      weekday: "long", month: "long", day: "numeric",
    }).format(new Date()),
    [lang],
  );

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  const layoutStyle = {
    "--admin-sidebar-width": sidebarCollapsed ? "5.75rem" : "18.75rem",
  } as CSSProperties;

  // ── Authorization guard — AFTER all hooks (Rules of Hooks) ───────────────
  if (!user || user.role === "customer" || !["admin", "manager", "pharmacist"].includes(user.role)) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return (
    <div
      style={layoutStyle}
      className="admin-layout flex min-h-screen flex-col bg-[#F2F5F9] text-slate-900"
    >
      {/* Subtle background texture */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_80%_50%_at_top_left,rgba(14,126,116,0.03),transparent)]" />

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
            className="fixed inset-0 z-40 bg-slate-950/55 backdrop-blur-[3px] lg:hidden"
            onClick={() => setSidebarOpen(false)}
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
      <div className="relative min-h-screen transition-[padding-inline-start] duration-300 lg:ps-[var(--admin-sidebar-width)]">
        {/* Sticky header */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white shadow-sm">
          <div className="mx-auto flex max-w-[112rem] items-center justify-between gap-4 px-4 py-3 md:px-6 lg:px-8">
            {/* Left: mobile menu toggle + page title */}
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm transition-colors hover:bg-slate-50 active:scale-95 lg:hidden"
                aria-label={lang === "ar" ? "فتح القائمة" : "Open navigation"}
              >
                <Bars3Icon className="h-5 w-5" />
              </button>

              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-teal-600">
                  {lang === "ar" ? "لوحة الإدارة" : "Admin panel"}
                </p>
                <h2 className="whitespace-nowrap text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                  {routeMeta.title}
                </h2>
                <p className="mt-0.5 hidden max-w-xl truncate text-sm font-medium leading-5 text-slate-500 lg:block">
                  {routeMeta.subtitle}
                </p>
              </div>
            </div>

            {/* Right: date + user chip + actions */}
            <div className="flex shrink-0 items-center gap-2 md:gap-2.5">
              {/* Date pill — visible on large screens */}
              <div className="hidden rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-500 2xl:block">
                {todayLabel}
              </div>

              {/* User chip — visible when space allows */}
              <div className="hidden items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm xl:flex">
                <span
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sm font-black text-white"
                  style={{ backgroundColor: "#0A1220" }}
                >
                  {userInitial}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-black text-slate-900">
                    {user?.fullName || (lang === "ar" ? "مدير النظام" : "Administrator")}
                  </p>
                  <p className="truncate text-xs font-medium text-slate-500" dir="ltr">
                    {user?.username || user?.phone}
                  </p>
                </div>
              </div>

              {/* Store link */}
              <button
                type="button"
                onClick={() => navigate("/")}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
              >
                <ArrowTopRightOnSquareIcon className="h-4 w-4 text-teal-600" />
                <span className="hidden sm:inline">{lang === "ar" ? "المتجر" : "Store"}</span>
              </button>

              {/* Sign out */}
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-black text-white shadow-md transition-colors hover:opacity-90 active:scale-95"
                style={{ backgroundColor: "#0A1220" }}
              >
                <ArrowLeftOnRectangleIcon className="h-4 w-4" />
                <span className="hidden sm:inline">{lang === "ar" ? "خروج" : "Logout"}</span>
              </button>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="mx-auto max-w-[112rem] px-4 py-5 md:px-6 md:py-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
