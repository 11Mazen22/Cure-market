/**
 * ReturnsManager — staff console for the returns & refunds engine.
 *
 * The engine (`process-return` Edge Function + `transition_return_status`)
 * already existed with no operator surface on the web admin: customers could
 * request returns and pharmacies could only process them from the native
 * pharmacist app. This page gives admin/manager/pharmacist staff the full
 * queue, item-level inspection, timeline and refund actions, with the same
 * server-side authorization as every other client.
 */

import { useCallback, useEffect, useState } from "react";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../components/ui/sheet";
import { cn } from "../components/UI";
import { useRealtimeSync } from "../../hooks/useRealtimeSync";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  AdminConfirmDialog,
  AdminEmptyState,
  AdminErrorBanner,
  AdminPaginationBar,
  AdminSearchField,
  AdminSectionCard,
  AdminTabBar,
  AdminTableSkeleton,
  useDebouncedValue,
} from "./adminShared";
import {
  fetchAssignableDrivers,
  fetchReturnCounts,
  fetchReturnDetail,
  fetchReturnRequests,
  transitionReturn,
  type AdminReturnRequest,
  type AssignableDriver,
  type ReturnDetail,
  type ReturnListPage,
} from "../../services/adminReturnsApi";
import {
  INSPECTION_DISPOSITIONS,
  allowedStaffActions,
  requiresConfirmation,
  requiresReason,
  type InspectionDisposition,
  type ReturnBucket,
  type ReturnStaffAction,
  type ReturnStaffRole,
} from "../../services/returnsWorkflow";

const ITEMS_PER_PAGE = 20;

// ─── Copy ───────────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<string, [string, string, string]> = {
  REQUESTED: ["تم إرسال الطلب", "Requested", "border-amber-200 bg-amber-50 text-amber-800"],
  UNDER_REVIEW: ["قيد المراجعة", "Under review", "border-amber-200 bg-amber-50 text-amber-800"],
  APPROVED: ["تمت الموافقة", "Approved", "border-teal-200 bg-teal-50 text-teal-800"],
  REJECTED: ["مرفوض", "Rejected", "border-rose-200 bg-rose-50 text-rose-800"],
  AWAITING_PICKUP: ["بانتظار الاستلام", "Awaiting pickup", "border-sky-200 bg-sky-50 text-sky-800"],
  DRIVER_ASSIGNED: ["تم تعيين السائق", "Driver assigned", "border-sky-200 bg-sky-50 text-sky-800"],
  PICKUP_IN_PROGRESS: ["جارٍ الاستلام", "Pickup in progress", "border-sky-200 bg-sky-50 text-sky-800"],
  PICKUP_FAILED: ["تعذّر الاستلام", "Pickup failed", "border-rose-200 bg-rose-50 text-rose-800"],
  PICKED_UP: ["تم الاستلام", "Picked up", "border-sky-200 bg-sky-50 text-sky-800"],
  RETURN_IN_TRANSIT: ["في طريق العودة", "In transit", "border-sky-200 bg-sky-50 text-sky-800"],
  RECEIVED: ["وصل إلى الصيدلية", "Received", "border-violet-200 bg-violet-50 text-violet-800"],
  INSPECTION: ["قيد الفحص", "Under inspection", "border-violet-200 bg-violet-50 text-violet-800"],
  RETURN_REJECTED: ["رُفض بعد الفحص", "Rejected after inspection", "border-rose-200 bg-rose-50 text-rose-800"],
  APPROVED_FOR_REFUND: ["موافقة على الاسترداد", "Approved for refund", "border-emerald-200 bg-emerald-50 text-emerald-800"],
  REFUND_PENDING: ["الاسترداد قيد المعالجة", "Refund pending", "border-emerald-200 bg-emerald-50 text-emerald-800"],
  COMPLETED: ["مكتمل", "Completed", "border-slate-200 bg-slate-50 text-slate-700"],
};

const ACTION_LABELS: Record<ReturnStaffAction, [string, string]> = {
  approve_request: ["اعتماد الطلب", "Approve request"],
  reject_request: ["رفض الطلب", "Reject request"],
  assign_driver: ["تعيين سائق", "Assign driver"],
  receive_pharmacy: ["تأكيد وصول المرتجع", "Mark received"],
  start_inspection: ["بدء الفحص", "Start inspection"],
  complete_inspection: ["إتمام الفحص", "Complete inspection"],
  approve_refund: ["الموافقة على الاسترداد", "Approve refund"],
  complete_refund: ["إتمام الاسترداد", "Mark refund completed"],
};

const DISPOSITION_LABELS: Record<InspectionDisposition, [string, string]> = {
  PENDING_INSPECTION: ["بانتظار الفحص", "Pending inspection"],
  RESTOCK: ["إعادة للمخزون", "Restock"],
  DAMAGED: ["تالف", "Damaged"],
  EXPIRED: ["منتهي الصلاحية", "Expired"],
};

// ─── Small pieces ───────────────────────────────────────────────────────────

function StatusBadge({ status, lang }: { status: string; lang: "ar" | "en" }) {
  const [ar, en, cls] = STATUS_LABELS[status] ?? [status, status, "border-slate-200 bg-slate-50 text-slate-600"];
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold", cls)}>
      {lang === "ar" ? ar : en}
    </span>
  );
}

function isInspectionDisposition(value: string): value is InspectionDisposition {
  return (INSPECTION_DISPOSITIONS as readonly string[]).includes(value);
}

function formatDateTime(value: string, isArabic: boolean): string {
  return new Date(value).toLocaleString(isArabic ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
}

// ─── Page ───────────────────────────────────────────────────────────────────

export default function ReturnsManager() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const isArabic = lang === "ar";

  const rawRole = user?.role ?? "customer";
  const staffRole: ReturnStaffRole | null =
    rawRole === "admin" || rawRole === "manager" || rawRole === "pharmacist" ? rawRole : null;

  const [tab, setTab] = useState<ReturnBucket | "all">("active");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 350);
  const [page, setPage] = useState(1);

  const [list, setList] = useState<ReturnListPage | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [counts, setCounts] = useState<Record<ReturnBucket | "all", number> | null>(null);

  const [detailId, setDetailId] = useState("");
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [actionError, setActionError] = useState("");
  const [reason, setReason] = useState("");
  const [driverId, setDriverId] = useState("");
  const [drivers, setDrivers] = useState<AssignableDriver[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { qty: number; disp: InspectionDisposition }>>({});
  const [busyAction, setBusyAction] = useState<ReturnStaffAction | "">("");
  const [confirmAction, setConfirmAction] = useState<ReturnStaffAction | null>(null);

  const loadList = useCallback(async () => {
    setListLoading(true);
    setListError("");
    try {
      setList(await fetchReturnRequests({ page, perPage: ITEMS_PER_PAGE, bucket: tab, search: debouncedSearch }));
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : "Could not load return requests.");
    } finally {
      setListLoading(false);
    }
  }, [page, tab, debouncedSearch]);

  const loadCounts = useCallback(async () => {
    try {
      setCounts(await fetchReturnCounts());
    } catch {
      // Counts are supplementary — a failure must not block the queue.
    }
  }, []);

  const loadDetail = useCallback(async (requestId: string) => {
    setDetailLoading(true);
    setDetailError("");
    try {
      const next = await fetchReturnDetail(requestId);
      setDetail(next);
      if (next) {
        const nextDrafts: Record<string, { qty: number; disp: InspectionDisposition }> = {};
        for (const item of next.items) {
          nextDrafts[item.id] = {
            qty: item.requestedQuantity,
            disp: isInspectionDisposition(item.disposition) ? item.disposition : "PENDING_INSPECTION",
          };
        }
        setDrafts(nextDrafts);
      }
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : "Could not load the return request.");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => { void loadCounts(); }, [loadCounts]);

  useEffect(() => {
    if (!detailId) return;
    void loadDetail(detailId);
    void fetchAssignableDrivers().then(setDrivers).catch(() => setDrivers([]));
  }, [detailId, loadDetail]);

  useRealtimeSync("return_requests", useCallback(() => {
    void loadList();
    void loadCounts();
    if (detailId) void loadDetail(detailId);
  }, [loadList, loadCounts, loadDetail, detailId]));

  useEffect(() => { setPage(1); }, [tab, debouncedSearch]);

  const detailStatus = detail?.request.status ?? "";
  const allowedActions = staffRole && detail ? allowedStaffActions(detailStatus, staffRole) : [];
  const showReasonField = allowedActions.some((action) => requiresReason(action));
  const showDriverField = allowedActions.includes("assign_driver");
  const showInspectionForm = detailStatus === "INSPECTION" && allowedActions.includes("complete_inspection");

  async function runAction(action: ReturnStaffAction) {
    if (!user || !detail) return;
    if (requiresReason(action) && reason.trim().length < 3) {
      setActionError(isArabic ? "سبب الرفض مطلوب (3 أحرف على الأقل)." : "A rejection reason is required (at least 3 characters).");
      return;
    }
    if (action === "assign_driver" && !driverId) {
      setActionError(isArabic ? "اختر سائقاً أولاً." : "Select a driver first.");
      return;
    }

    const payload: Record<string, unknown> = {};
    if (action === "reject_request") payload.reason = reason.trim();
    if (action === "assign_driver") payload.driver_id = driverId;
    if (action === "complete_inspection") {
      const items = Object.entries(drafts).map(([id, draft]) => ({
        id,
        disposition: draft.disp,
        approved_quantity: draft.qty,
      }));
      if (items.length === 0) {
        setActionError(isArabic ? "لا توجد أصناف للفحص." : "There are no items to inspect.");
        return;
      }
      payload.items = items;
    }

    setBusyAction(action);
    setActionError("");
    try {
      await transitionReturn({ requestId: detail.request.id, action, payload, adminId: user.id });
      setReason("");
      setDriverId("");
      setConfirmAction(null);
      await Promise.all([loadList(), loadCounts(), loadDetail(detail.request.id)]);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "The action could not be completed.");
    } finally {
      setBusyAction("");
    }
  }

  function requestAction(action: ReturnStaffAction) {
    if (requiresConfirmation(action)) setConfirmAction(action);
    else void runAction(action);
  }

  const tabs: Array<{ key: ReturnBucket | "all"; label: string; count?: number }> = [
    { key: "active", label: isArabic ? "قيد المعالجة" : "Active", count: counts?.active },
    { key: "inspection", label: isArabic ? "الفحص" : "Inspection", count: counts?.inspection },
    { key: "refund", label: isArabic ? "الاسترداد" : "Refunds", count: counts?.refund },
    { key: "all", label: isArabic ? "الكل" : "All", count: counts?.all },
  ];

  return (
    <div className="space-y-5">
      <AdminSectionCard
        eyebrow={isArabic ? "العمليات" : "Operations"}
        title={isArabic ? "المرتجعات والاسترداد" : "Returns & refunds"}
        description={isArabic
          ? "طلبات الإرجاع من العملاء: الموافقة، تعيين السائق، الفحص الصنفي، ثم الاسترداد — كل خطوة تُنفَّذ عبر محرك المرتجعات مع التحقق من الصلاحية على الخادم."
          : "Customer return requests: approve, assign a driver, inspect item by item, then refund — every step runs through the returns engine with server-side authorization."}
        accent="rose"
        actions={
          <button
            type="button"
            onClick={() => { void loadList(); void loadCounts(); }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
          >
            <ArrowPathIcon className="h-3.5 w-3.5" />
            {isArabic ? "تحديث" : "Refresh"}
          </button>
        }
      >
        <div className="space-y-4">
          <AdminTabBar tabs={tabs} activeTab={tab} onChange={(key) => setTab(key)} />

          <div className="flex flex-wrap items-center gap-3">
            <AdminSearchField
              value={search}
              onChange={setSearch}
              placeholder={isArabic ? "ابحث في السبب أو ملاحظات العميل…" : "Search reason or customer notes…"}
              className="w-full sm:max-w-sm"
            />
          </div>

          {listError ? <AdminErrorBanner message={listError} /> : null}

          {listLoading && !list ? <AdminTableSkeleton rows={8} /> : null}

          {!listLoading && list && list.items.length === 0 ? (
            <AdminEmptyState
              title={isArabic ? "لا توجد طلبات إرجاع في هذه القائمة" : "No return requests in this view"}
              description={isArabic ? "جرّب تبويباً آخر أو امسح البحث." : "Try another tab or clear the search."}
            />
          ) : null}

          {list && list.items.length > 0 ? (
            <>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{isArabic ? "الطلب" : "Order"}</TableHead>
                      <TableHead>{isArabic ? "العميل" : "Customer"}</TableHead>
                      <TableHead>{isArabic ? "السبب" : "Reason"}</TableHead>
                      <TableHead>{isArabic ? "الحالة" : "Status"}</TableHead>
                      <TableHead>{isArabic ? "القيمة" : "Total"}</TableHead>
                      <TableHead>{isArabic ? "التاريخ" : "Created"}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.items.map((row: AdminReturnRequest) => (
                      <TableRow
                        key={row.id}
                        onClick={() => setDetailId(row.id)}
                        className="cursor-pointer transition-colors hover:bg-slate-50"
                      >
                        <TableCell className="font-bold text-slate-800" dir="ltr">
                          #{row.orderId.slice(0, 8)}
                        </TableCell>
                        <TableCell className="text-slate-700" dir="auto">
                          {row.customerName || "—"}
                        </TableCell>
                        <TableCell className="max-w-[16rem] truncate text-slate-600" dir="auto" title={row.reason}>
                          {row.reason}
                        </TableCell>
                        <TableCell><StatusBadge status={row.status} lang={lang} /></TableCell>
                        <TableCell className="text-slate-700" dir="ltr">
                          {row.orderTotal.toFixed(2)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-slate-500">
                          {formatDateTime(row.createdAt, isArabic)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <AdminPaginationBar
                currentPage={list.page}
                totalPages={list.totalPages}
                totalItems={list.total}
                itemsPerPage={ITEMS_PER_PAGE}
                lang={lang}
                onPageChange={setPage}
              />
            </>
          ) : null}
        </div>
      </AdminSectionCard>

      {/* ── Detail drawer ─────────────────────────────────────────────────── */}
      <Sheet open={Boolean(detailId)} onOpenChange={(open) => {
        if (!open) {
          setDetailId("");
          setDetail(null);
          setActionError("");
          setReason("");
          setDriverId("");
          setDrafts({});
        }
      }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>
              {detail
                ? `${isArabic ? "طلب إرجاع" : "Return request"} #${detail.request.orderId.slice(0, 8)}`
                : (isArabic ? "طلب إرجاع" : "Return request")}
            </SheetTitle>
            <SheetDescription asChild>
              <div>{detail ? <StatusBadge status={detail.request.status} lang={lang} /> : null}</div>
            </SheetDescription>
          </SheetHeader>

          {detailLoading && !detail ? (
            <div className="px-4 pb-6"><AdminTableSkeleton rows={4} /></div>
          ) : null}
          {detailError ? <div className="px-4 pb-6"><AdminErrorBanner message={detailError} /></div> : null}

          {detail ? (
            <div className="space-y-6 px-4 pb-8">
              {/* Summary */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">{isArabic ? "العميل" : "Customer"}</p>
                  <p className="mt-1 text-sm font-bold text-slate-800" dir="auto">{detail.request.customerName || "—"}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">{isArabic ? "قيمة الطلب" : "Order total"}</p>
                  <p className="mt-1 text-sm font-bold text-slate-800" dir="ltr">{detail.request.orderTotal.toFixed(2)}</p>
                </div>
                <div className="col-span-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">{isArabic ? "السبب" : "Reason"}</p>
                  <p className="mt-1 text-sm text-slate-800" dir="auto">{detail.request.reason}</p>
                  {detail.request.customerNotes ? <p className="mt-1 text-xs text-slate-500" dir="auto">{detail.request.customerNotes}</p> : null}
                </div>
              </div>

              {/* Actions */}
              {allowedActions.length > 0 ? (
                <div className="rounded-xl border border-teal-100 bg-teal-50/60 p-4">
                  <p className="text-xs font-black uppercase tracking-wide text-teal-800">{isArabic ? "الإجراءات المتاحة" : "Available actions"}</p>

                  {showReasonField ? (
                    <label className="mt-3 block text-xs font-bold text-slate-700">
                      {isArabic ? "سبب الرفض (مطلوب)" : "Rejection reason (required)"}
                      <textarea
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        rows={2}
                        maxLength={500}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      />
                    </label>
                  ) : null}

                  {showDriverField ? (
                    <label className="mt-3 block text-xs font-bold text-slate-700">
                      {isArabic ? "السائق" : "Driver"}
                      <select
                        value={driverId}
                        onChange={(event) => setDriverId(event.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                      >
                        <option value="">{isArabic ? "اختر سائقاً…" : "Select a driver…"}</option>
                        {drivers.map((driver) => (
                          <option key={driver.id} value={driver.id}>{driver.name}</option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  {actionError ? <div className="mt-3"><AdminErrorBanner message={actionError} /></div> : null}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {allowedActions.map((action) => {
                      const [ar, en] = ACTION_LABELS[action];
                      const danger = action === "reject_request" || action === "complete_refund";
                      return (
                        <button
                          key={action}
                          type="button"
                          disabled={busyAction !== ""}
                          onClick={() => requestAction(action)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-50",
                            danger ? "bg-rose-600 hover:bg-rose-700" : "bg-teal-700 hover:bg-teal-800",
                          )}
                        >
                          {busyAction === action ? (isArabic ? "جارٍ التنفيذ…" : "Working…") : (isArabic ? ar : en)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Items */}
              <div>
                <p className="text-xs font-black uppercase tracking-wide text-slate-500">
                  {isArabic ? "الأصناف" : "Items"}
                </p>
                <div className="mt-2 space-y-2">
                  {detail.items.map((item) => (
                    <div key={item.id} className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-800" dir="auto">{item.productName}</p>
                        <span className="text-xs text-slate-500">
                          {isArabic ? "المطلوب" : "Requested"}: {item.requestedQuantity}
                          {item.approvedQuantity > 0 ? ` · ${isArabic ? "المعتمد" : "Approved"}: ${item.approvedQuantity}` : ""}
                          {item.refundAmount > 0 ? ` · ${isArabic ? "استرداد" : "Refund"}: ${item.refundAmount.toFixed(2)}` : ""}
                        </span>
                      </div>

                      {showInspectionForm ? (
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <label className="text-xs font-bold text-slate-600">
                            {isArabic ? "الكمية المعتمدة" : "Approved qty"}
                            <input
                              type="number"
                              min={0}
                              max={item.requestedQuantity}
                              step={1}
                              value={drafts[item.id]?.qty ?? 0}
                              onChange={(event) => {
                                const entered = Number(event.target.value);
                                const qty = Number.isFinite(entered)
                                  ? Math.max(0, Math.min(item.requestedQuantity, Math.floor(entered)))
                                  : 0;
                                setDrafts((current) => ({ ...current, [item.id]: { ...current[item.id], qty } }));
                              }}
                              className="ms-2 w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                            />
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {INSPECTION_DISPOSITIONS.map((disposition) => {
                              const active = drafts[item.id]?.disp === disposition;
                              const [ar, en] = DISPOSITION_LABELS[disposition];
                              return (
                                <button
                                  key={disposition}
                                  type="button"
                                  onClick={() => setDrafts((current) => ({ ...current, [item.id]: { ...current[item.id], disp: disposition } }))}
                                  className={cn(
                                    "rounded-full border px-2.5 py-1 text-[11px] font-bold transition",
                                    active ? "border-teal-500 bg-teal-50 text-teal-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                                  )}
                                >
                                  {isArabic ? ar : en}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : item.disposition && item.disposition !== "PENDING_INSPECTION" ? (
                        <p className="mt-1 text-xs text-slate-500">
                          {isArabic ? "قرار الفحص" : "Inspection"}: {DISPOSITION_LABELS[item.disposition as InspectionDisposition]?.[isArabic ? 0 : 1] ?? item.disposition}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* Refunds */}
              {detail.refunds.length > 0 ? (
                <div>
                  <p className="text-xs font-black uppercase tracking-wide text-slate-500">
                    {isArabic ? "سجلات الاسترداد" : "Refund records"}
                  </p>
                  <div className="mt-2 space-y-2">
                    {detail.refunds.map((refund) => (
                      <div key={refund.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
                        <span className="font-bold text-slate-800" dir="ltr">{refund.amount.toFixed(2)}</span>
                        <span className="text-xs text-slate-500">{refund.status}</span>
                        <span className="text-xs text-slate-500" dir="ltr">{refund.idempotencyKey}</span>
                        <span className="text-xs text-slate-400">{formatDateTime(refund.createdAt, isArabic)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Timeline */}
              <div>
                <p className="text-xs font-black uppercase tracking-wide text-slate-500">
                  {isArabic ? "المسار الزمني" : "Timeline"}
                </p>
                <div className="mt-2 space-y-2">
                  {detail.timeline.length === 0 ? (
                    <p className="text-sm text-slate-500">{isArabic ? "لا يوجد سجل بعد." : "No entries yet."}</p>
                  ) : detail.timeline.map((entry) => (
                    <div key={entry.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-600">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800" dir="ltr">
                          {entry.action}{entry.previousStatus ? ` · ${entry.previousStatus} → ${entry.newStatus ?? "?"}` : ""}
                        </span>
                        <span className="text-slate-400">{formatDateTime(entry.createdAt, isArabic)}</span>
                      </div>
                      <p className="mt-1" dir="auto">
                        {entry.actorType}{entry.reason ? ` — ${entry.reason}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <AdminConfirmDialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => (confirmAction ? runAction(confirmAction) : undefined)}
        title={confirmAction ? (isArabic ? ACTION_LABELS[confirmAction][0] : ACTION_LABELS[confirmAction][1]) : ""}
        description={isArabic
          ? "سيتم تنفيذ هذا الإجراء عبر محرك المرتجعات وتسجيله في سجل التدقيق. هل تريد الاستمرار؟"
          : "This action runs through the returns engine and is recorded in the audit log. Continue?"}
        tone={confirmAction === "reject_request" || confirmAction === "complete_refund" ? "danger" : "warning"}
        confirmLabel={isArabic ? "تأكيد" : "Confirm"}
        cancelLabel={isArabic ? "إلغاء" : "Cancel"}
        lang={lang}
      />
    </div>
  );
}
