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
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  AdminAuditTimeline,
  AdminErrorBanner,
  AdminPaginationBar,
  AdminSectionCard,
} from "./adminShared";
import { fetchAuditLog, type FetchAuditLogResult } from "../../services/adminUsersApi";

const PER_PAGE = 25;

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

  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<FetchAuditLogResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setResult(await fetchAuditLog(undefined, { page, perPage: PER_PAGE, action: action || undefined }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the audit log.");
    } finally {
      setLoading(false);
    }
  }, [page, action]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [action]);

  return (
    <AdminSectionCard
      eyebrow={isArabic ? "الحوكمة" : "Governance"}
      title={isArabic ? "سجل التدقيق" : "Audit log"}
      description={isArabic
        ? "كل إجراء إداري حساس يُسجَّل هنا: تغييرات الأدوار والحالات، التعليق، الجلسات، وإجراءات المرتجعات. السجل للقراءة فقط."
        : "Every sensitive administrative action is recorded here: role and status changes, suspensions, sessions, and returns-engine transitions. The log is read-only."}
      accent="violet"
      actions={
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
        >
          <ArrowPathIcon className="h-3.5 w-3.5" />
          {isArabic ? "تحديث" : "Refresh"}
        </button>
      }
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
  );
}
