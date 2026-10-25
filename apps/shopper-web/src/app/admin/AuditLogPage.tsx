/**
 * AuditLogPage — platform-wide view of `public.admin_audit_log`.
 *
 * Every privileged action (role/status changes, suspensions, session resets,
 * staff creation, and returns-engine transitions via `logAdminAction`) writes
 * here; until now the table was only visible per-account inside the user
 * drawer. This page gives administrators the full chronological log with an
 * action filter and pagination.
 */

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CircleStackIcon,
  Cog6ToothIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantConfig } from "../../config/merchantConfig";
import { getSupabaseClient } from "../../lib/supabaseClient";
import { cn } from "../components/UI";
import {
  AdminAuditTimeline,
  AdminErrorBanner,
  AdminPaginationBar,
  AdminSectionCard,
} from "./adminShared";
import { fetchAuditLog, type FetchAuditLogResult } from "../../services/adminUsersApi";

const PER_PAGE = 25;

interface AiAuditRow {
  id: string;
  user_id: string | null;
  role: string | null;
  tool_name: string;
  tier: string;
  status: string;
  created_at: string;
}

interface TableReadiness {
  table: string;
  labelAr: string;
  labelEn: string;
  count: number | null;
}

const BACKUP_TABLES: Array<{ table: string; labelAr: string; labelEn: string }> = [
  { table: "products", labelAr: "المنتجات والأدوية", labelEn: "Products & Medications" },
  { table: "inventory_batches", labelAr: "التشغيلات وتواريخ الصلاحية", labelEn: "Inventory Batches (FEFO)" },
  { table: "orders", labelAr: "الطلبات والمبيعات", labelEn: "Orders & Sales" },
  { table: "prescriptions", labelAr: "الروشتات الطبية", labelEn: "Prescriptions" },
  { table: "suppliers", labelAr: "الموردون", labelEn: "Suppliers" },
  { table: "supplier_invoices", labelAr: "فواتير الموردين", labelEn: "Supplier Invoices" },
  { table: "insurance_claims", labelAr: "مطالبات التأمين", labelEn: "Insurance Claims" },
  { table: "cash_shifts", labelAr: "ورديات الخزينة", labelEn: "Treasury Cash Shifts" },
  { table: "special_order_requests", labelAr: "دفتر النواقص وطلبات التوفير", labelEn: "Shortage Notebook Requests" },
];

/** Known actions — mirrors AUDIT_ACTION_META in adminShared plus returns-engine actions. */
const KNOWN_ACTIONS: Array<{ value: string; ar: string; en: string }> = [
  { value: "change_role", ar: "تغيير الصلاحية", en: "Role changes" },
  { value: "change_status", ar: "تغيير الحالة", en: "Status changes" },
  { value: "suspend_user", ar: "تعليق الحساب", en: "Suspensions" },
  { value: "unsuspend_user", ar: "رفع التعليق", en: "Suspension removals" },
  { value: "delete_user_permanently", ar: "حذف نهائي", en: "Permanent deletions" },
  { value: "lock_account", ar: "قفل الحساب", en: "Account locks" },
  { value: "unlock_account", ar: "فتح القفل", en: "Account unlocks" },
  { value: "reset_sessions", ar: "إعادة تعيين الجلسات", en: "Session resets" },
  { value: "create_staff", ar: "إضافة موظف", en: "Staff creation" },
  { value: "return_approve_request", ar: "اعتماد مرتجع", en: "Return approved" },
  { value: "return_reject_request", ar: "رفض مرتجع", en: "Return rejected" },
  { value: "return_assign_driver", ar: "تعيين سائق مرتجع", en: "Return driver assigned" },
  { value: "return_receive_pharmacy", ar: "استلام مرتجع", en: "Return received" },
  { value: "return_start_inspection", ar: "بدء فحص مرتجع", en: "Return inspection started" },
  { value: "return_complete_inspection", ar: "إتمام فحص مرتجع", en: "Return inspection completed" },
  { value: "return_approve_refund", ar: "اعتماد استرداد", en: "Refund approved" },
  { value: "return_complete_refund", ar: "إتمام استرداد", en: "Refund completed" },
];

export default function AuditLogPage() {
  const { lang } = useLanguage();
  const isArabic = lang === "ar";
  const merchant = getMerchantConfig();

  const [activeTab, setActiveTab] = useState<"audit" | "settings" | "backup">("audit");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<FetchAuditLogResult | null>(null);
  const [aiAudit, setAiAudit] = useState<AiAuditRow[]>([]);
  const [tableCounts, setTableCounts] = useState<TableReadiness[]>([]);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const [auditRes, aiRes] = await Promise.all([
        fetchAuditLog(undefined, { page, perPage: PER_PAGE, action: action || undefined }),
        supabase
          .from("ai_tool_audit")
          .select("id,user_id,role,tool_name,tier,status,created_at")
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      setResult(auditRes);
      setAiAudit((aiRes.data ?? []) as AiAuditRow[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the audit log.");
    } finally {
      setLoading(false);
    }
  }, [page, action]);

  const loadTableCounts = useCallback(async () => {
    const supabase = getSupabaseClient();
    const counts = await Promise.all(
      BACKUP_TABLES.map(async (item) => {
        try {
          const { count } = await supabase.from(item.table).select("*", { count: "exact", head: true });
          return { ...item, count: count ?? 0 };
        } catch {
          return { ...item, count: null };
        }
      }),
    );
    setTableCounts(counts);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (activeTab === "backup" && tableCounts.length === 0) {
      void loadTableCounts();
    }
  }, [activeTab, tableCounts.length, loadTableCounts]);

  useEffect(() => {
    setPage(1);
  }, [action]);

  const handleExportAuditCsv = () => {
    const entries = result?.entries ?? [];
    if (entries.length === 0) {
      toast.error(isArabic ? "لا توجد سجلات للتصدير" : "No audit entries to export");
      return;
    }
    const headers = ["id", "action", "admin_name", "target_user_id", "details", "created_at"];
    const lines = [headers.join(",")];
    for (const e of entries) {
      lines.push(
        [
          e.id,
          e.action,
          `"${(e.adminName ?? "").replace(/"/g, '""')}"`,
          `"${(e.targetUserId ?? "").replace(/"/g, '""')}"`,
          `"${JSON.stringify(e.details ?? {}).replace(/"/g, '""')}"`,
          e.createdAt,
        ].join(","),
      );
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cure-market-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(isArabic ? "تم تصدير سجل التدقيق CSV" : "Audit log CSV exported");
  };

  const handleExportBackupSnapshot = async () => {
    setExportingBackup(true);
    try {
      const supabase = getSupabaseClient();
      const [products, batches, suppliers, invoices, claims, shifts, shortages] = await Promise.all([
        supabase.from("products").select("id,name,name_en,category,price,stock_quantity,requires_prescription,sku").limit(500),
        supabase.from("inventory_batches").select("*").limit(500),
        supabase.from("suppliers").select("*").limit(200),
        supabase.from("supplier_invoices").select("*").limit(200),
        supabase.from("insurance_claims").select("*").limit(200),
        supabase.from("cash_shifts").select("*").limit(100),
        supabase.from("special_order_requests").select("*").limit(200),
      ]);
      const snapshot = {
        schema: "cure-market-operational-backup-v1",
        exportedAt: new Date().toISOString(),
        merchant: {
          merchantId: merchant.merchantId,
          nameAr: merchant.nameAr,
          nameEn: merchant.nameEn,
        },
        tables: {
          products: products.data ?? [],
          inventory_batches: batches.data ?? [],
          suppliers: suppliers.data ?? [],
          supplier_invoices: invoices.data ?? [],
          insurance_claims: claims.data ?? [],
          cash_shifts: shifts.data ?? [],
          special_order_requests: shortages.data ?? [],
        },
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cure-market-backup-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(isArabic ? "تم تصدير نسخة الاحتياط التشغيلية JSON" : "Operational backup snapshot exported (JSON)");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingBackup(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("audit")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition",
              activeTab === "audit" ? "bg-violet-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
            )}
          >
            <ShieldCheckIcon className="h-4 w-4" />
            {isArabic ? "سجل التدقيق والذكاء الاصطناعي" : "Audit & AI Logs"}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition",
              activeTab === "settings" ? "bg-teal-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
            )}
          >
            <Cog6ToothIcon className="h-4 w-4" />
            {isArabic ? "إعدادات النظام والصلاحيات" : "System Settings & Roles"}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("backup")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition",
              activeTab === "backup" ? "bg-sky-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
            )}
          >
            <CircleStackIcon className="h-4 w-4" />
            {isArabic ? "النسخ الاحتياطي وسلامة البيانات" : "Backup & Database Readiness"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportAuditCsv}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <ArrowDownTrayIcon className="h-3.5 w-3.5" />
            {isArabic ? "تصدير السجل CSV" : "Export Audit CSV"}
          </button>
          <button
            type="button"
            onClick={() => {
              void load();
              if (activeTab === "backup") void loadTableCounts();
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
          >
            <ArrowPathIcon className="h-3.5 w-3.5" />
            {isArabic ? "تحديث" : "Refresh"}
          </button>
        </div>
      </div>

      {activeTab === "audit" && (
        <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <AdminSectionCard
            eyebrow={isArabic ? "الحوكمة" : "Governance"}
            title={isArabic ? "سجل التدقيق الإداري" : "Administrative audit log"}
            description={
              isArabic
                ? "كل إجراء إداري حساس يُسجَّل هنا: تغييرات الأدوار والحالات، التعليق، الجلسات، وإجراءات المرتجعات. السجل للقراءة فقط."
                : "Every sensitive administrative action is recorded here: role and status changes, suspensions, sessions, and returns-engine transitions. The log is read-only."
            }
            accent="violet"
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-bold text-slate-600">
                  {isArabic ? "نوع الإجراء" : "Action type"}
                  <select
                    value={action}
                    onChange={(event) => setAction(event.target.value)}
                    className="ms-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-700"
                  >
                    <option value="">{isArabic ? "كل الإجراءات" : "All actions"}</option>
                    {KNOWN_ACTIONS.map((known) => (
                      <option key={known.value} value={known.value}>
                        {isArabic ? known.ar : known.en}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {error ? <AdminErrorBanner message={error} /> : null}

              <AdminAuditTimeline
                entries={result?.entries ?? []}
                lang={lang}
                loading={loading && !result}
                emptyLabel={isArabic ? "لا توجد إجراءات مسجّلة في هذا التصنيف" : "No recorded actions for this filter"}
              />

              {result && result.total > 0 ? (
                <AdminPaginationBar
                  currentPage={result.page}
                  totalPages={result.totalPages}
                  totalItems={result.total}
                  itemsPerPage={PER_PAGE}
                  lang={lang}
                  onPageChange={setPage}
                />
              ) : null}
            </div>
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow={isArabic ? "حوكمة الذكاء الاصطناعي" : "AI Operator Governance"}
            title={isArabic ? "سجل أدوات المساعد الذكي (ai_tool_audit)" : "AI Operator Tool Audit Trail"}
            description={
              isArabic
                ? "جميع الاستعلامات والإجراءات التنفيذية المعتمدة التي نفذها المساعد الذكي مع التحقق من الصلاحيات."
                : "All queries and approved write actions executed by the AI Business Operator with role enforcement."
            }
            accent="teal"
          >
            {aiAudit.length === 0 ? (
              <p className="text-sm text-slate-400">
                {isArabic ? "لا توجد عمليات مسجلة للمساعد الذكي بعد." : "No AI tool invocations recorded yet."}
              </p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2 text-start font-bold">{isArabic ? "الأداة" : "Tool"}</th>
                      <th className="px-2.5 py-2 text-start font-bold">{isArabic ? "المستوى" : "Tier"}</th>
                      <th className="px-2.5 py-2 text-start font-bold">{isArabic ? "الحالة" : "Status"}</th>
                      <th className="px-2.5 py-2 text-end font-bold">{isArabic ? "التوقيت" : "Time"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {aiAudit.map((row) => (
                      <tr key={row.id}>
                        <td className="px-2.5 py-2 font-mono font-bold text-slate-800">
                          <span className="inline-flex items-center gap-1">
                            <SparklesIcon className="h-3.5 w-3.5 text-teal-600" />
                            {row.tool_name}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-slate-600">{row.tier}</td>
                        <td className="px-2.5 py-2">
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                              row.status === "executed" || row.status === "ok"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-800",
                            )}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-end text-slate-500" dir="ltr">
                          {new Date(row.created_at).toLocaleString(isArabic ? "ar-EG" : "en-GB")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminSectionCard>
        </div>
      )}

      {activeTab === "settings" && (
        <div className="grid gap-5 xl:grid-cols-2">
          <AdminSectionCard
            eyebrow={isArabic ? "الهوية وإعدادات المتجر" : "Brand & Storefront Configuration"}
            title={isArabic ? "إعدادات الهوية الموحدة (White-Label Config)" : "Unified White-Label Merchant Settings"}
            description={
              isArabic
                ? "تُقرأ هذه الإعدادات ديناميكيًا عبر متغيرات البيئة وحزمة @pharmacy/design-tokens."
                : "Resolved dynamically from environment variables and @pharmacy/design-tokens."
            }
            accent="teal"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { label: isArabic ? "معرّف التاجر" : "Merchant ID", value: merchant.merchantId },
                { label: isArabic ? "الاسم بالعربية" : "Arabic Name", value: merchant.nameAr },
                { label: isArabic ? "الاسم بالإنجليزية" : "English Name", value: merchant.nameEn },
                { label: isArabic ? "العملة" : "Currency", value: `${merchant.currency.code} (${merchant.currency.symbolAr})` },
                { label: isArabic ? "حد التوصيل المجاني" : "Free Delivery Threshold", value: `${merchant.currency.freeDeliveryThreshold} ${merchant.currency.code}` },
                { label: isArabic ? "هاتف الدعم" : "Support Phone", value: merchant.contact.supportPhone },
                { label: isArabic ? "واتساب الصيدلية" : "WhatsApp Phone", value: merchant.contact.whatsappPhone },
                { label: isArabic ? "البريد الإلكتروني" : "Support Email", value: merchant.contact.supportEmail },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-bold text-slate-400">{item.label}</p>
                  <p className="mt-1 font-bold text-slate-900">{item.value}</p>
                </div>
              ))}
            </div>
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow={isArabic ? "مصفوفة الصلاحيات والميزات" : "Feature Flags & Role Matrix"}
            title={isArabic ? "الميزات المفعّلة وصلاحيات الأدوار" : "Active Feature Flags & RBAC Matrix"}
            accent="violet"
          >
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(merchant.features).map(([key, enabled]) => (
                  <div key={key} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs">
                    <span className="font-mono font-semibold text-slate-700">{key}</span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-black",
                        enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600",
                      )}
                    >
                      {enabled ? (isArabic ? "مفعّل" : "ON") : (isArabic ? "معطّل" : "OFF")}
                    </span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <p className="font-black text-slate-800">
                  {isArabic ? "أدوار النظام المعتمدة (RBAC + RLS):" : "Enforced System Roles (RBAC + RLS):"}
                </p>
                <ul className="mt-1.5 space-y-1">
                  <li>• <strong>admin / manager</strong>: {isArabic ? "تحكم كامل، التقارير المالية، الخزينة، المشتريات، إدارة المستخدمين" : "Full ERP, Finance Cockpit, Treasury, Purchasing, User Governance"}</li>
                  <li>• <strong>pharmacist / inventory</strong>: {isArabic ? "نقطة البيع POS، مراجعة الروشتات، التشغيلات FEFO، الجرد، النواقص" : "POS, Prescription Queue, FEFO Batches, Stocktake, Shortages"}</li>
                  <li>• <strong>support</strong>: {isArabic ? "متابعة الطلبات، خدمة العملاء، المرتجعات" : "Orders, Customer Support, Returns Queue"}</li>
                </ul>
              </div>
            </div>
          </AdminSectionCard>
        </div>
      )}

      {activeTab === "backup" && (
        <AdminSectionCard
          eyebrow={isArabic ? "النسخ الاحتياطي وسلامة الجداول (R24)" : "Backup & Database Readiness (R24)"}
          title={isArabic ? "لقطة النسخ الاحتياطي التشغيلي وفحص الجداول" : "Operational Backup Snapshot & Table Health"}
          description={
            isArabic
              ? "يعرض عدد السجلات الحية في الجداول الأساسية ويتيح تصدير نسخة احتياطية تشغيلية بصيغة JSON."
              : "Displays live row counts across authoritative operational tables and exports a JSON operational backup snapshot."
          }
          accent="sky"
          actions={
            <button
              type="button"
              onClick={() => void handleExportBackupSnapshot()}
              disabled={exportingBackup}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-black text-white shadow-sm hover:bg-sky-700 disabled:opacity-50"
            >
              <ArrowDownTrayIcon className="h-4 w-4" />
              {exportingBackup
                ? isArabic
                  ? "جارٍ تجهيز النسخة..."
                  : "Preparing snapshot..."
                : isArabic
                  ? "تصدير نسخة احتياطية (JSON)"
                  : "Export Backup Snapshot (JSON)"}
            </button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            {tableCounts.map((item) => (
              <div key={item.table} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="font-mono text-[11px] font-bold text-sky-700">{item.table}</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-600">
                  {isArabic ? item.labelAr : item.labelEn}
                </p>
                <p className="mt-2 text-2xl font-black text-slate-900">
                  {item.count === null ? "—" : item.count}
                </p>
              </div>
            ))}
          </div>
        </AdminSectionCard>
      )}
    </div>
  );
}
