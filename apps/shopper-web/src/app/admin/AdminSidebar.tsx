/**
 * AdminSidebar.tsx — Cohesive Light/White Design System navigation shared by
 * the desktop rail and mobile drawer (§2.4, §3.4, §4A.1–4A.2).
 */

import { type ComponentType, type CSSProperties, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import { publicEnv } from "../env";
import {
  ArrowLeftOnRectangleIcon,
  ArrowTopRightOnSquareIcon,
  ArrowUturnLeftIcon,
  BellIcon,
  BuildingStorefrontIcon,
  CalculatorIcon,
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
  SparklesIcon,
  Squares2X2Icon,
  TagIcon,
  TruckIcon,
  UserGroupIcon,
  UsersIcon,
  VideoCameraIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { cn } from "../components/UI";
import type { AdminRole } from "./adminShared";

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
    labelAr: "مركز القيادة ونقطة البيع",
    labelEn: "Command Center & POS",
    icon: Squares2X2Icon,
    items: [
      {
        to: "/admin",
        end: true,
        labelAr: "مركز القيادة الذكي",
        labelEn: "AI Command Center",
        hintAr: "المشغل الذكي الموحد للأعمال والقرارات",
        hintEn: "Unified AI business operator & workspace",
        icon: SparklesIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/overview",
        labelAr: "لوحة المؤشرات التشغيلية",
        labelEn: "Operational Dashboard",
        hintAr: "النبض اليومي، الرسوم البيانية، والطلبات",
        hintEn: "Live KPIs, dual-axis trends & daily pulse",
        icon: HomeIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/pos",
        labelAr: "نقطة البيع والكاشير",
        labelEn: "POS & Cashier",
        hintAr: "بيع الكاونتر والباركود وFEFO",
        hintEn: "Counter sales, barcode & FEFO",
        icon: ShoppingBagIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
    ],
  },
  {
    key: "finance",
    labelAr: "المالية والمشتريات",
    labelEn: "Finance & Purchasing",
    icon: CalculatorIcon,
    items: [
      {
        to: "/admin/finance",
        labelAr: "غرفة المالية والأرباح",
        labelEn: "Finance Cockpit",
        hintAr: "الإيراد والتكلفة والمصروفات والتسوية",
        hintEn: "Revenue, cost, expenses, reconciliation",
        icon: CalculatorIcon,
        allowedRoles: ["admin", "manager"],
      },
      {
        to: "/admin/purchasing",
        labelAr: "المشتريات والموردون",
        labelEn: "Purchasing & Receiving",
        hintAr: "الموردون والفواتير واستلام ومرتجعات البضاعة",
        hintEn: "Suppliers, invoices, receipts & returns",
        icon: TruckIcon,
        allowedRoles: ["admin", "manager"],
      },
      {
        to: "/admin/insurance",
        labelAr: "مطالبات التأمين",
        labelEn: "Insurance Claims",
        hintAr: "شركات التأمين والمطالبات والتحصيلات",
        hintEn: "Carriers, claims & receivable settlements",
        icon: ShieldCheckIcon,
        allowedRoles: ["admin", "manager"],
      },
      {
        to: "/admin/inventory-batches",
        labelAr: "التشغيلات والصلاحية",
        labelEn: "Lots & Expiry (FEFO)",
        hintAr: "استلام بالتشغيلة وتواريخ الانتهاء",
        hintEn: "Lot receipts, expiry risk, FEFO",
        icon: CubeIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/inventory-adjustments",
        labelAr: "الجرد وتسويات المخزون",
        labelEn: "Stocktake & Adjustments",
        hintAr: "ورقة الجرد الفعلي وسجل الحركات المدقق",
        hintEn: "Physical stocktake & movement ledger",
        icon: ScaleIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
    ],
  },
  {
    key: "orders",
    labelAr: "الطلبات وخدمة العملاء",
    labelEn: "Orders & Customer Care",
    icon: ClipboardDocumentListIcon,
    items: [
      {
        to: "/admin/orders",
        labelAr: "إدارة الطلبات",
        labelEn: "Orders",
        hintAr: "متابعة حالات الطلبات والتوصيل",
        hintEn: "Track and update order fulfillment",
        icon: ClipboardDocumentListIcon,
        allowedRoles: ["admin", "manager"],
      },
      {
        to: "/admin/special-orders",
        labelAr: "دفتر النواقص",
        labelEn: "Shortage Notebook",
        hintAr: "طلبات النواقص ومطابقة الرصيد الفوري",
        hintEn: "Shortage requests & live stock recovery",
        icon: InboxStackIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/returns",
        labelAr: "المرتجعات والاسترداد",
        labelEn: "Returns & Refunds",
        hintAr: "الإرجاع والفحص والاسترداد المالي",
        hintEn: "Return requests, inspection, refunds",
        icon: ArrowUturnLeftIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/prescriptions",
        labelAr: "مراجعة الوصفات الطبية",
        labelEn: "Prescription Review",
        hintAr: "مراجعة الوصفات وطلبات إعادة الصرف",
        hintEn: "Review prescriptions and refill requests",
        icon: HeartIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
    ],
  },
  {
    key: "inventory",
    labelAr: "الكتالوج والفروع",
    labelEn: "Catalog & Branches",
    icon: CubeIcon,
    items: [
      {
        to: "/admin/products/fast-entry",
        labelAr: "الإدخال السريع",
        labelEn: "Fast Entry",
        hintAr: "باركود وصورة وحفظ سريع",
        hintEn: "Barcode scan, snapshot, save",
        icon: VideoCameraIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/products",
        end: true,
        labelAr: "كتالوج المنتجات",
        labelEn: "Product Catalog",
        hintAr: "الكتالوج والتسعير والمخزون الكامل",
        hintEn: "Full catalog, pricing and stock levels",
        icon: CubeIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/labels",
        labelAr: "طباعة الباركود",
        labelEn: "Barcode Labels",
        hintAr: "ملصقات الباركود والتسعير للأصناف",
        hintEn: "Shelf and product barcode labels",
        icon: QrCodeIcon,
        allowedRoles: ["admin", "manager", "pharmacist"],
      },
      {
        to: "/admin/branches",
        labelAr: "الفروع ومناطق التوصيل",
        labelEn: "Branches & Zones",
        hintAr: "شبكة الفروع والموظفين ومناطق التوصيل",
        hintEn: "Branch network, staff, delivery zones",
        icon: BuildingStorefrontIcon,
        allowedRoles: ["admin"],
      },
      {
        to: "/admin/promotions",
        labelAr: "العروض والخصومات",
        labelEn: "Promotions",
        hintAr: "عروض مجدولة وأسعار ترويجية محكمة",
        hintEn: "Scheduled, controlled discounts",
        icon: TagIcon,
        allowedRoles: ["admin", "manager"],
      },
    ],
  },
  {
    key: "users",
    labelAr: "الحوكمة والنظام",
    labelEn: "Governance & System",
    icon: UsersIcon,
    items: [
      {
        to: "/admin/users",
        labelAr: "حسابات العملاء",
        labelEn: "Customers & Users",
        hintAr: "حسابات العملاء والحالة والصلاحيات",
        hintEn: "Customer accounts, status & governance",
        icon: UserGroupIcon,
        allowedRoles: ["admin"],
      },
      {
        to: "/admin/staff",
        labelAr: "فريق العمل والصلاحيات",
        labelEn: "Staff & Roles",
        hintAr: "الموظفون والأدوار وتوزيع الفروع",
        hintEn: "Staff members, roles & branch assignments",
        icon: UsersIcon,
        allowedRoles: ["admin"],
      },
      {
        to: "/admin/notifications",
        labelAr: "مركز الإشعارات",
        labelEn: "Notifications",
        hintAr: "إشعارات فورية عبر النظام",
        hintEn: "Real-time customer & staff notifications",
        icon: BellIcon,
        allowedRoles: ["admin", "manager"],
      },
      {
        to: "/admin/audit",
        labelAr: "التدقيق والإعدادات والنسخ",
        labelEn: "Audit, Settings & Backups",
        hintAr: "سجل التدقيق، إعدادات الهوية، والنسخ الاحتياطي",
        hintEn: "Audit logs, system settings & backups",
        icon: ShieldCheckIcon,
        allowedRoles: ["admin"],
      },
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
      {
        to: "/driver",
        end: false,
        labelAr: "طلباتي المسندة",
        labelEn: "My Assigned Orders",
        hintAr: "عرض الطلبات المسندة إليك",
        hintEn: "Orders assigned to you",
        icon: TruckIcon,
        allowedRoles: ["driver"],
      },
    ],
  },
];

function getAllowedSections(role: AdminRole): NavSection[] {
  if (role === "driver") return DRIVER_SECTIONS;
  return ALL_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => item.allowedRoles.includes(role)),
  })).filter((section) => section.items.length > 0);
}

// ─── RoleBadge ────────────────────────────────────────────────────────────────

function RoleBadge({ role, lang }: { role: AdminRole; lang: "ar" | "en" }) {
  const config: Record<AdminRole, { label: string; cls: string }> = {
    admin: {
      label: lang === "ar" ? "مدير النظام" : "Admin",
      cls: "border-teal-200 bg-teal-50 text-teal-800",
    },
    manager: {
      label: lang === "ar" ? "مشرف" : "Manager",
      cls: "border-amber-200 bg-amber-50 text-amber-800",
    },
    pharmacist: {
      label: lang === "ar" ? "صيدلي" : "Pharmacist",
      cls: "border-sky-200 bg-sky-50 text-sky-800",
    },
    driver: {
      label: lang === "ar" ? "سائق" : "Driver",
      cls: "border-indigo-200 bg-indigo-50 text-indigo-800",
    },
    customer: {
      label: lang === "ar" ? "عميل" : "Customer",
      cls: "border-slate-200 bg-slate-100 text-slate-700",
    },
  };
  const { label, cls } = config[role] ?? config.customer;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold tracking-wide",
        cls,
      )}
    >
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
  const activeItem = useMemo(
    () =>
      visibleSections
        .flatMap((section) => section.items)
        .find((item) =>
          item.end
            ? pathname === item.to
            : pathname === item.to || pathname.startsWith(`${item.to}/`),
        ),
    [pathname, visibleSections],
  );

  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(visibleSections.map((s) => [s.key, true])),
  );
  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <aside
      className={cn(
        "fixed inset-y-0 z-50 transition-[width,transform] duration-200 ease-out",
        isRtl ? "right-0" : "left-0",
        mobile
          ? cn(
              "w-[19.5rem] max-w-[calc(100vw-1.5rem)] lg:hidden",
              open ? "translate-x-0" : hiddenTransform,
            )
          : cn("hidden lg:block", desktopCollapsed ? "lg:w-[5.5rem]" : "lg:w-[18.5rem]"),
      )}
      aria-hidden={mobile ? !open : undefined}
    >
      <div className="flex h-screen flex-col overflow-hidden border-e border-slate-200/90 bg-white text-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        {/* ── Brand Header ──────────────────────────────────────────────── */}
        <div className="shrink-0 border-b border-slate-200/80 bg-slate-50/60 px-4 py-4">
          <div className={cn("flex items-center gap-2.5", desktopCollapsed && "justify-center")}>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-teal-200/80 bg-teal-600 text-white shadow-xs">
              <ShieldCheckIcon className="h-5 w-5" />
            </div>

            {!desktopCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[10px] font-black uppercase tracking-[0.14em] text-teal-700">
                  {lang === "ar" ? publicEnv.storeNameAr : publicEnv.storeName}
                </p>
                <h1 className="mt-0.5 truncate text-sm font-black tracking-tight text-slate-900">
                  {lang === "ar" ? "نظام إدارة الصيدلية" : "Pharmacy Operations"}
                </h1>
              </div>
            )}

            <div className="shrink-0">
              {mobile ? (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={lang === "ar" ? "إغلاق القائمة" : "Close navigation"}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                >
                  <XMarkIcon className="h-4 w-4" />
                </button>
              ) : onToggleCollapse ? (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label={
                    lang === "ar"
                      ? desktopCollapsed
                        ? "توسيع القائمة"
                        : "طي القائمة"
                      : desktopCollapsed
                        ? "Expand sidebar"
                        : "Collapse sidebar"
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                >
                  {desktopCollapsed ? (
                    isRtl ? (
                      <ChevronDoubleLeftIcon className="h-4 w-4" />
                    ) : (
                      <ChevronDoubleRightIcon className="h-4 w-4" />
                    )
                  ) : isRtl ? (
                    <ChevronDoubleRightIcon className="h-4 w-4" />
                  ) : (
                    <ChevronDoubleLeftIcon className="h-4 w-4" />
                  )}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {!desktopCollapsed && activeItem && (
          <div className="shrink-0 border-b border-slate-100 bg-teal-50/40 px-4 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700">
              {lang === "ar" ? "القسم النشط" : "Active workspace"}
            </p>
            <p className="mt-0.5 truncate text-xs font-extrabold text-slate-800">
              {lang === "ar" ? activeItem.labelAr : activeItem.labelEn}
            </p>
          </div>
        )}

        {/* ── Navigation ─────────────────────────────────────────────────── */}
        <nav
          className={cn(
            "relative min-h-0 flex-1 overflow-y-auto overscroll-contain py-3",
            desktopCollapsed ? "px-2" : "px-3",
          )}
          aria-label={lang === "ar" ? "القائمة الرئيسية" : "Main navigation"}
        >
          <div className="space-y-3">
            {visibleSections.map((section) => {
              const sectionExpanded = desktopCollapsed
                ? true
                : openSections[section.key] !== false;

              return (
                <div key={section.key}>
                  {!desktopCollapsed && (
                    <button
                      type="button"
                      onClick={() => toggleSection(section.key)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start transition hover:bg-slate-100/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600"
                      aria-expanded={sectionExpanded}
                    >
                      <section.icon className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                      <span className="flex-1 text-start text-[11px] font-extrabold uppercase tracking-[0.06em] text-slate-500">
                        {lang === "ar" ? section.labelAr : section.labelEn}
                      </span>
                      <ChevronDownIcon
                        className={cn(
                          "h-3 w-3 text-slate-400 transition-transform duration-150",
                          sectionExpanded && "rotate-180",
                        )}
                      />
                    </button>
                  )}

                  {sectionExpanded && (
                    <div
                      className={cn(
                        "mt-1 space-y-1",
                        desktopCollapsed && "space-y-1.5",
                      )}
                    >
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
                                "group relative flex min-h-10 items-center gap-2.5 rounded-xl px-2.5 py-2 transition-all duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600",
                                desktopCollapsed && "justify-center",
                                isActive
                                  ? "border border-teal-200/90 bg-teal-50/85 text-teal-950 shadow-2xs"
                                  : "border border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
                              )
                            }
                            aria-label={desktopCollapsed ? itemLabel : undefined}
                          >
                            {({ isActive }) => (
                              <>
                                <span
                                  className={cn(
                                    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150",
                                    isActive
                                      ? "border-teal-600 bg-teal-600 text-white"
                                      : "border-slate-200/80 bg-slate-50 text-slate-600 group-hover:border-slate-300 group-hover:bg-white group-hover:text-slate-900",
                                  )}
                                >
                                  <Icon className="h-4 w-4" />
                                </span>

                                {!desktopCollapsed && (
                                  <span className="min-w-0 flex-1">
                                    <span
                                      className={cn(
                                        "block truncate text-[13px] leading-tight",
                                        isActive ? "font-extrabold text-teal-950" : "font-bold text-slate-700 group-hover:text-slate-900",
                                      )}
                                    >
                                      {itemLabel}
                                    </span>
                                    <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-500">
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

        {/* ── User Footer ────────────────────────────────────────────────── */}
        <div className="shrink-0 border-t border-slate-200/80 bg-slate-50/70 p-3">
          <div className="rounded-xl border border-slate-200/90 bg-white p-2.5 shadow-2xs">
            <div className={cn("flex items-center gap-2.5", desktopCollapsed && "justify-center")}>
              <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-xs font-black text-teal-800">
                {userInitial}
              </div>

              {!desktopCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <RoleBadge role={userRole} lang={lang} />
                  </div>
                  <p className="mt-1 truncate text-xs font-bold text-slate-800">
                    {userFullName || (lang === "ar" ? "مدير النظام" : "Administrator")}
                  </p>
                  {userSecondary && (
                    <p className="truncate text-[10px] font-medium text-slate-500">
                      <bdi dir="ltr">{userSecondary}</bdi>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div
              className={cn(
                "mt-2.5 grid gap-1.5",
                desktopCollapsed ? "grid-cols-1" : "grid-cols-2",
              )}
            >
              <button
                type="button"
                onClick={onNavigateStore}
                title={lang === "ar" ? "المتجر" : "Store"}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                {!desktopCollapsed && <span>{lang === "ar" ? "المتجر" : "Store"}</span>}
              </button>
              <button
                type="button"
                onClick={onSignOut}
                title={lang === "ar" ? "تسجيل الخروج" : "Sign out"}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
              >
                <ArrowLeftOnRectangleIcon className="h-3.5 w-3.5 shrink-0" />
                {!desktopCollapsed && <span>{lang === "ar" ? "خروج" : "Sign out"}</span>}
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
