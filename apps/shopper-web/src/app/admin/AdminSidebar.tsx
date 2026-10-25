/** Role-aware navigation shared by the desktop rail and mobile drawer. */

import { type ComponentType, type CSSProperties, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import { publicEnv } from "../env";
import {
  ArrowLeftOnRectangleIcon,
  ArrowTopRightOnSquareIcon,
  ArrowUturnLeftIcon,
  ChevronDoubleLeftIcon,
  ChevronDoubleRightIcon,
  ChevronDownIcon,
  ClipboardDocumentListIcon,
  CubeIcon,
  HeartIcon,
  HomeIcon,
  InboxStackIcon,
  QrCodeIcon,
  ScaleIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  Squares2X2Icon,
  SparklesIcon,
  TruckIcon,
  UsersIcon,
  UserGroupIcon,
  BellIcon,
  BuildingStorefrontIcon,
  CalculatorIcon,
  TagIcon,
  VideoCameraIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { cn } from "../components/UI";
import type { AdminRole } from "./adminShared";

// ─── Brand tokens ─────────────────────────────────────────────────────────────
const INK = "#0A1220";

// ─── Per-section accent color map ─────────────────────────────────────────────
const SECTION_COLOR: Record<string, { accent: string; bg: string; border: string; text: string }> = {
  overview:      { accent: "#0E7E74", bg: "rgba(14,126,116,0.18)",  border: "rgba(14,126,116,0.30)",  text: "#5ee7c8" },
  finance:       { accent: "#0F766E", bg: "rgba(15,118,110,0.18)",  border: "rgba(15,118,110,0.30)",  text: "#5eead4" },
  orders:        { accent: "#0EA5E9", bg: "rgba(14,165,233,0.18)",  border: "rgba(14,165,233,0.30)",  text: "#7dd3fc" },
  inventory:     { accent: "#6366F1", bg: "rgba(99,102,241,0.18)",  border: "rgba(99,102,241,0.30)",  text: "#a5b4fc" },
  promotions:    { accent: "#D946EF", bg: "rgba(217,70,239,0.18)",  border: "rgba(217,70,239,0.30)",  text: "#f0abfc" },

  prescriptions: { accent: "#EF4444", bg: "rgba(239,68,68,0.15)",   border: "rgba(239,68,68,0.28)",   text: "#fca5a5" },
  users:         { accent: "#8B5CF6", bg: "rgba(139,92,246,0.18)", border: "rgba(139,92,246,0.30)",  text: "#c4b5fd" },
  notifications: { accent: "#EC4899", bg: "rgba(236,72,153,0.15)", border: "rgba(236,72,153,0.28)",  text: "#f9a8d4" },
  deliveries:    { accent: "#0EA5E9", bg: "rgba(14,165,233,0.18)",  border: "rgba(14,165,233,0.30)",  text: "#7dd3fc" },
  ai:            { accent: "#22D3EE", bg: "rgba(34,211,238,0.18)",  border: "rgba(34,211,238,0.30)",  text: "#a5f3fc" },
};

// ─── Nav data ─────────────────────────────────────────────────────────────────

interface NavItem {
  to: string;
  end?: boolean;
  labelAr: string;
  labelEn: string;
  hintAr: string;
  hintEn: string;
  icon: ComponentType<{ className?: string; style?: CSSProperties }>;
  allowedRoles: AdminRole[];
}

interface NavSection {
  key: string;
  labelAr: string;
  labelEn: string;
  icon: ComponentType<{ className?: string; style?: CSSProperties }>;
  items: NavItem[];
}

const ALL_SECTIONS: NavSection[] = [
  {
    key: "overview",
    labelAr: "الرئيسية ونقطة البيع",
    labelEn: "Overview & POS",
    icon: Squares2X2Icon,
    items: [
      { to: "/admin", end: true, labelAr: "لوحة المؤشرات", labelEn: "Dashboard", hintAr: "النبض اليومي والمؤشرات", hintEn: "Live KPIs and daily pulse", icon: HomeIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
      { to: "/admin/pos", labelAr: "نقطة البيع والكاشير", labelEn: "POS & Cashier", hintAr: "بيع الكاونتر والباركود وFEFO", hintEn: "Counter sales, barcode & FEFO", icon: ShoppingBagIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
    ],
  },
  {
    key: "finance",
    labelAr: "المالية",
    labelEn: "Finance",
    icon: CalculatorIcon,
    items: [
      { to: "/admin/finance", labelAr: "غرفة المالية", labelEn: "Finance cockpit", hintAr: "الإيراد والتكلفة والمصروفات والتسوية", hintEn: "Revenue, cost, expenses, reconciliation", icon: CalculatorIcon, allowedRoles: ["admin", "manager"] },
      { to: "/admin/purchasing", labelAr: "المشتريات والتوريد", labelEn: "Purchasing & receiving", hintAr: "الموردون والفواتير واستلام البضاعة", hintEn: "Suppliers, invoices, goods receipts", icon: TruckIcon, allowedRoles: ["admin", "manager"] },
      { to: "/admin/insurance", labelAr: "التأمين", labelEn: "Insurance claims", hintAr: "المطالبات والمستحقات", hintEn: "Claims and receivables", icon: ShieldCheckIcon, allowedRoles: ["admin", "manager"] },
      { to: "/admin/inventory-batches", labelAr: "التشغيلات والصلاحية", labelEn: "Lots & expiry", hintAr: "استلام بالتشغيلة وتواريخ الانتهاء", hintEn: "Lot receipts, expiry risk, FEFO", icon: CubeIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
      { to: "/admin/inventory-adjustments", labelAr: "تسويات المخزون", labelEn: "Stock adjustments", hintAr: "تسوية الرف الفعلي وسجل الحركات", hintEn: "Audit trail and shelf corrections", icon: ScaleIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
    ],
  },
  {
    key: "orders",
    labelAr: "معالجة الطلبات",
    labelEn: "Order Processing",
    icon: ClipboardDocumentListIcon,
    items: [
      { to: "/admin/orders", labelAr: "إدارة الطلبات", labelEn: "Orders", hintAr: "متابعة حالات الطلبات", hintEn: "Track and update order states", icon: ClipboardDocumentListIcon, allowedRoles: ["admin", "manager"] },
      { to: "/admin/special-orders", labelAr: "دفتر النواقص", labelEn: "Shortage Notebook", hintAr: "طلبات النواقص ومطابقة الرصيد", hintEn: "Shortage requests & stock recovery", icon: InboxStackIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
      { to: "/admin/returns", labelAr: "المرتجعات والاسترداد", labelEn: "Returns & Refunds", hintAr: "الإرجاع والفحص والاسترداد", hintEn: "Return requests, inspection, refunds", icon: ArrowUturnLeftIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
    ],
  },
  {
    key: "inventory",
    labelAr: "إدارة المخزون",
    labelEn: "Inventory",
    icon: CubeIcon,
    items: [
      { to: "/admin/products/fast-entry", labelAr: "الإدخال السريع", labelEn: "Fast Entry", hintAr: "باركود وصورة وحفظ سريع", hintEn: "Barcode scan, snapshot, save", icon: VideoCameraIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
      { to: "/admin/products", end: true, labelAr: "كتالوج المنتجات", labelEn: "Product Catalog", hintAr: "الكتالوج والمخزون الكامل", hintEn: "Full catalog and stock levels", icon: CubeIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
      { to: "/admin/labels", labelAr: "طباعة الباركود", labelEn: "Barcode Labels", hintAr: "ملصقات الباركود والتسعير للأصناف", hintEn: "Shelf and product barcode labels", icon: QrCodeIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
      { to: "/admin/branches", labelAr: "الفروع ومناطق التوصيل", labelEn: "Branches & Zones", hintAr: "نظرة على الفروع والموظفين ومناطق التوصيل", hintEn: "Branch network, staff, delivery zones", icon: BuildingStorefrontIcon, allowedRoles: ["admin"] },
      { to: "/admin/promotions", labelAr: "العروض", labelEn: "Promotions", hintAr: "عروض مجدولة وأسعار محكمة", hintEn: "Scheduled, controlled discounts", icon: TagIcon, allowedRoles: ["admin", "manager"] },
    ],
  },

  {
    key: "prescriptions",
    labelAr: "الوصفات الطبية",
    labelEn: "Prescriptions",
    icon: HeartIcon,
    items: [
      { to: "/admin/prescriptions", labelAr: "مراجعة الوصفات", labelEn: "Prescription Review", hintAr: "مراجعة الوصفات وطلبات إعادة الصرف", hintEn: "Review prescriptions and refill requests", icon: HeartIcon, allowedRoles: ["admin", "manager", "pharmacist"] },
    ],
  },
  {
    key: "users",
    labelAr: "إدارة المستخدمين",
    labelEn: "User Management",
    icon: UsersIcon,
    items: [
      { to: "/admin/users",  labelAr: "إدارة المستخدمين",  labelEn: "Users",  hintAr: "حسابات العملاء والتعليق والحذف", hintEn: "Customer accounts, suspend, delete", icon: UserGroupIcon, allowedRoles: ["admin"] },
      { to: "/admin/staff",  labelAr: "إدارة الموظفين",    labelEn: "Staff",  hintAr: "الفريق والصلاحيات والأدوار",    hintEn: "Team, permissions, and roles",    icon: UsersIcon,     allowedRoles: ["admin"] },
      { to: "/admin/audit",  labelAr: "سجل التدقيق",       labelEn: "Audit Log", hintAr: "كل الإجراءات الإدارية الحساسة", hintEn: "Every sensitive admin action", icon: ShieldCheckIcon, allowedRoles: ["admin"] },
    ],
  },
  {
    key: "notifications",
    labelAr: "الإشعارات",
    labelEn: "Notifications",
    icon: BellIcon,
    items: [
      { to: "/admin/notifications", labelAr: "إرسال الإشعارات", labelEn: "Send Notifications", hintAr: "إشعارات فورية عبر Supabase Realtime", hintEn: "Push real-time notifications via Supabase", icon: BellIcon, allowedRoles: ["admin", "manager"] },
    ],
  },
  {
    key: "ai",
    labelAr: "الذكاء الاصطناعي",
    labelEn: "AI Operations",
    icon: SparklesIcon,
    items: [
      { to: "/admin/ai", labelAr: "عمليات الذكاء الاصطناعي", labelEn: "AI Operations", hintAr: "حالة البوابة والنماذج والاستخدام", hintEn: "Gateway health, model registry, usage", icon: SparklesIcon, allowedRoles: ["admin", "manager"] },
    ],
  },
];

const DRIVER_SECTIONS: NavSection[] = [
  {
    key: "deliveries",
    labelAr: "طلباتي",
    labelEn: "My Deliveries",
    icon: TruckIcon,
    items: [
      { to: "/driver", end: false, labelAr: "طلباتي المسندة", labelEn: "My Assigned Orders", hintAr: "عرض الطلبات المسندة إليك", hintEn: "Orders assigned to you", icon: TruckIcon, allowedRoles: ["driver"] },
    ],
  },
];

function getAllowedSections(role: AdminRole): NavSection[] {
  if (role === "driver") return DRIVER_SECTIONS;
  return ALL_SECTIONS
    .map((section) => ({ ...section, items: section.items.filter((item) => item.allowedRoles.includes(role)) }))
    .filter((section) => section.items.length > 0);
}

// ─── RoleBadge ────────────────────────────────────────────────────────────────

function RoleBadge({ role, lang }: { role: AdminRole; lang: "ar" | "en" }) {
  const config: Record<AdminRole, { label: string; cls: string }> = {
    admin:      { label: lang === "ar" ? "مدير"  : "Admin",      cls: "border-teal-500/30 bg-teal-500/15 text-teal-300" },
    manager:    { label: lang === "ar" ? "مشرف"  : "Manager",    cls: "border-amber-500/30 bg-amber-500/15 text-amber-300" },
    pharmacist: { label: lang === "ar" ? "صيدلي" : "Pharmacist", cls: "border-violet-500/30 bg-violet-500/15 text-violet-300" },
    driver:     { label: lang === "ar" ? "سائق"  : "Driver",     cls: "border-sky-500/30 bg-sky-500/15 text-sky-300" },
    customer:   { label: lang === "ar" ? "عميل"  : "Customer",   cls: "border-slate-500/30 bg-slate-500/15 text-slate-300" },
  };
  const { label, cls } = config[role] ?? config.customer;
  return (
    <span className={cn("inline-flex items-center rounded-md border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide", cls)}>
      {label}
    </span>
  );
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface AdminSidebarProps {
  lang: "ar" | "en";
  pathname: string;
  userFullName: string;
  userSecondary: string;
  userInitial: string;
  userRole?: AdminRole;
  mobile?: boolean;
  open?: boolean;
  collapsed?: boolean;
  onClose: () => void;
  onNavigateStore: () => void;
  onSignOut: () => void | Promise<void>;
  onToggleCollapse?: () => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AdminSidebar({
  lang,
  pathname,
  userFullName,
  userSecondary,
  userInitial,
  userRole = "admin",
  mobile = false,
  open = false,
  collapsed = false,
  onClose,
  onNavigateStore,
  onSignOut,
  onToggleCollapse,
}: AdminSidebarProps) {
  const isRtl = lang === "ar";
  const desktopCollapsed = !mobile && collapsed;
  const hiddenTransform = isRtl ? "translate-x-full" : "-translate-x-full";

  const visibleSections = useMemo(() => getAllowedSections(userRole), [userRole]);
  const activeItem = useMemo(() => visibleSections.flatMap((section) => section.items)
    .find((item) => item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)),
  [pathname, visibleSections]);

  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(visibleSections.map((s) => [s.key, true])),
  );
  const toggleSection = (key: string) => setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <aside
      className={cn(
        "fixed inset-y-0 z-50 transition-[width,transform] duration-300 ease-out",
        isRtl ? "right-0" : "left-0",
        mobile
          ? cn("w-[19.5rem] max-w-[calc(100vw-1.5rem)] lg:hidden", open ? "translate-x-0" : hiddenTransform)
          : cn("hidden lg:block", desktopCollapsed ? "lg:w-[5.75rem]" : "lg:w-[18.75rem]"),
      )}
      aria-hidden={mobile ? !open : undefined}
    >
      <div
        className="flex h-screen flex-col overflow-hidden shadow-[4px_0_32px_rgba(0,0,0,0.22)]"
        style={{ backgroundColor: INK, borderInlineEnd: "1px solid rgba(255,255,255,0.06)" }}
      >
        {/* ── Logo header ─────────────────────────────────────────────────── */}
        <div className="shrink-0 px-4 pb-4 pt-5" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <div className={cn("flex items-center gap-2", desktopCollapsed && "justify-center")}>
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-md"
              style={{ background: "linear-gradient(135deg, #0E7E74 0%, #0d6b62 100%)" }}
            >
              <ShieldCheckIcon className="h-5 w-5 text-white" />
            </div>

            {!desktopCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-teal-300">
                  {lang === "ar" ? publicEnv.storeNameAr : publicEnv.storeName}
                </p>
                <h1 className="mt-0.5 text-base font-extrabold tracking-tight text-white">
                  {lang === "ar" ? "لوحة الإدارة" : "Admin workspace"}
                </h1>
              </div>
            )}

            <div className="shrink-0">
              {mobile ? (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={lang === "ar" ? "إغلاق" : "Close"}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/8 hover:text-white"
                >
                  <XMarkIcon className="h-4 w-4" />
                </button>
              ) : onToggleCollapse ? (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label={lang === "ar" ? (desktopCollapsed ? "توسيع" : "طي") : (desktopCollapsed ? "Expand" : "Collapse")}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/8 hover:text-white"
                >
                  {desktopCollapsed
                    ? isRtl ? <ChevronDoubleLeftIcon className="h-4 w-4" /> : <ChevronDoubleRightIcon className="h-4 w-4" />
                    : isRtl ? <ChevronDoubleRightIcon className="h-4 w-4" /> : <ChevronDoubleLeftIcon className="h-4 w-4" />}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {!desktopCollapsed && activeItem && (
          <div className="shrink-0 border-b border-white/5 px-5 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {lang === "ar" ? "الصفحة الحالية" : "Current page"}
            </p>
            <p className="mt-0.5 truncate text-sm font-semibold text-slate-200">
              {lang === "ar" ? activeItem.labelAr : activeItem.labelEn}
            </p>
          </div>
        )}

        {/* ── Navigation ─────────────────────────────────────────────────── */}
        <nav
          className={cn("relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 pt-3", desktopCollapsed ? "px-2" : "px-3")}
          aria-label={lang === "ar" ? "القائمة الرئيسية" : "Main navigation"}
        >
          <div className="space-y-2">
            {visibleSections.map((section) => {
              const colors = SECTION_COLOR[section.key] ?? SECTION_COLOR.overview;
              const sectionExpanded = desktopCollapsed ? true : openSections[section.key] !== false;

              return (
                <div key={section.key}>
                  {!desktopCollapsed && (
                    <button
                      type="button"
                      onClick={() => toggleSection(section.key)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
                      aria-expanded={sectionExpanded}
                    >
                      <section.icon className="h-4 w-4 shrink-0" style={{ color: colors.text }} />
                      <span className="flex-1 text-start text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
                        {lang === "ar" ? section.labelAr : section.labelEn}
                      </span>
                      <ChevronDownIcon className={cn("h-3 w-3 text-slate-500 transition-transform duration-200", sectionExpanded && "rotate-180")} />
                    </button>
                  )}

                  {sectionExpanded && (
                    <div className={cn("space-y-0.5", desktopCollapsed && "mt-1 space-y-1")}>
                      {section.items.map((item) => {
                        const Icon = item.icon;
                        const itemLabel = lang === "ar" ? item.labelAr : item.labelEn;

                        return (
                          <NavLink
                            key={item.to}
                            to={item.to}
                            end={item.end}
                            onClick={mobile ? onClose : undefined}
                            title={desktopCollapsed ? itemLabel : undefined}
                            className={({ isActive }) =>
                              cn(
                                "group relative flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400",
                                desktopCollapsed && "justify-center",
                                isActive ? "bg-teal-500/15 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white",
                              )
                            }
                            style={({ isActive }) =>
                              isActive
                                ? { boxShadow: "inset 0 0 0 1px rgba(45,212,191,0.22)" }
                                : {}
                            }
                            aria-label={desktopCollapsed ? itemLabel : undefined}
                            aria-current={pathname === item.to || (!item.end && pathname.startsWith(`${item.to}/`)) ? "page" : undefined}
                          >
                            {({ isActive }) => (
                              <>
                                {isActive && !desktopCollapsed && (
                                  <span
                                    className="absolute inset-y-2 rounded-full"
                                    style={{ [isRtl ? "right" : "left"]: 0, width: "3px", background: "#2dd4bf" }}
                                  />
                                )}

                                <span
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-150"
                                  style={isActive ? { backgroundColor: "#0E7E74" } : { backgroundColor: "rgba(255,255,255,0.06)" }}
                                >
                                  <Icon className="h-[18px] w-[18px]" />
                                </span>

                                {!desktopCollapsed && (
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-semibold leading-tight">
                                      {itemLabel}
                                    </span>
                                    <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-500 group-hover:text-slate-400">
                                      {lang === "ar" ? item.hintAr : item.hintEn}
                                    </span>
                                  </span>
                                )}
                              </>
                            )}
                          </NavLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* ── User footer ─────────────────────────────────────────────────── */}
        <div className="shrink-0 p-3" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
          <div
            className="rounded-xl p-2.5"
            style={{ backgroundColor: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className={cn("flex items-center gap-2.5", desktopCollapsed && "justify-center")}>
              <div
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-black text-white shadow-sm"
                style={{ background: "linear-gradient(135deg, #0E7E74 0%, #0d6b62 100%)" }}
              >
                {userInitial}
              </div>

              {!desktopCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <RoleBadge role={userRole} lang={lang} />
                  </div>
                  <p className="mt-1 truncate text-[13px] font-semibold text-slate-200">
                    {userFullName || (lang === "ar" ? "مدير النظام" : "Administrator")}
                  </p>
                  <p className="truncate text-[10px] text-slate-500" dir="ltr">{userSecondary}</p>
                </div>
              )}
            </div>

            <div className={cn("mt-2 grid gap-1.5", desktopCollapsed ? "grid-cols-1" : "grid-cols-2")}>
              <button
                type="button"
                onClick={onNavigateStore}
                title={lang === "ar" ? "المتجر" : "Store"}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-300 transition hover:bg-white/8 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <ArrowTopRightOnSquareIcon className="h-3 w-3 shrink-0" />
                {!desktopCollapsed && <span>{lang === "ar" ? "المتجر" : "Store"}</span>}
              </button>
              <button
                type="button"
                onClick={onSignOut}
                title={lang === "ar" ? "خروج" : "Sign out"}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-900/30 bg-rose-950/40 px-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-900/40 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-400"
              >
                <ArrowLeftOnRectangleIcon className="h-3 w-3 shrink-0" />
                {!desktopCollapsed && <span>{lang === "ar" ? "خروج" : "Sign out"}</span>}
              </button>
            </div>
          </div>

        </div>
      </div>
    </aside>
  );
}
