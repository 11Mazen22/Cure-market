/**
 * OrdersManager.tsx
 * Macro-level order operations list for admin and manager roles.
 */

import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { downloadWebPaymentReceipt } from "../../services/webPaymentApi";
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ClipboardDocumentListIcon,
  EyeIcon,
  FunnelIcon,
  TruckIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";

import { normalizeOrderStatus as normalizeCanonicalStatus } from "@pharmacy/contracts";
import {
  assignDriver,
  listDrivers,
  listOpenAssignments,
  reassignDriver,
  rankAvailableDrivers,
  type AssignmentKind,
  type LogisticsProfile,
  type RankedDriverCandidate,
} from "../../services/logisticsApi";
import {
  fetchAdminOrders,
  adminUpdateOrderStatus,
  adminCompleteDeliveryOverride,
  adminConfirmPickupOverride,
  adminCancelOrder,
  adminVerifyPayment,
  adminRejectPayment,
  type AdminOrder as SupabaseAdminOrder,
  type AdminOrderItem,
} from "../../services/adminOrdersApi";
import { cn } from "../components/UI";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { fetchBranches, type ApiBranch } from "../../services/branchesApi";
import { matchesBranchFilter, UNASSIGNED_BRANCH_FILTER } from "../../services/orderBranchFilter";
import { useRealtimeSync } from "../../hooks/useRealtimeSync";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminFilterChip,
  AdminMetricCard,
  AdminPaginationBar,
  AdminSearchField,
  AdminSectionCard,
  AdminTabBar,
  AdminTableSkeleton,
  AdminUnauthorized,
  BdiValue,
  type AdminRole,
  useDebouncedValue,
} from "./adminShared";
import {
  formatEgp,
  isSyntheticQaOrder,
  normalizeUserErrorMessage,
} from "../../lib/adminFormatting";
import {
  formatDate,
  formatDateOnly,
  isWithinSelectedDateRange,
} from "./adminDateFilters";
import { OrderDetailDrawer, type OrderDetailDrawerSummary } from "./OrderDetailDrawer";

type OrderStatus = "Pending" | "Processing" | "Out for Delivery" | "Delivered" | "Cancelled";
type AdminStageAction = "preparing" | "ready" | "pickup_override" | "delivery_override" | "cancelled";
type ReasonedStageAction = Extract<AdminStageAction, "pickup_override" | "delivery_override" | "cancelled">;
type Language = "ar" | "en";

function requiresStaffReason(action: AdminStageAction): action is ReasonedStageAction {
  return action === "pickup_override" || action === "delivery_override" || action === "cancelled";
}

// Presentation adapter for the Supabase order contract. This deliberately
// stays local so the workspace does not depend on the retired Sheets facade.
type AdminOrder = {
  id: string;
  branchId?: string | null;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  productCodes: string[];
  totalPrice: number;
  address: string;
  note: string;
  orderDate: string;
  status: OrderStatus;
  dispatchStatus: string;
  paymentMethod: string;
  paymentLabel: string;
  requestPosMachine: boolean;
  assignedDriver?: string;
  assignedDriverId?: string;
  paymentStatus: string;
  paymentProofUrl: string | null;
  transferNumber: string | null;
  items: AdminOrderItem[];
};

function supabaseToAdminOrder(o: SupabaseAdminOrder): WorkflowOrder {
  const addr = o.customerAddress as Record<string, string> | null;
  const formattedAddress =
    typeof addr?.formatted === "string"
      ? addr.formatted
      : [addr?.streetLine, addr?.city].filter(Boolean).join(", ");

  // Map every canonical DB status (see @pharmacy/contracts orderStatus.ts)
  // to the 5-bucket legacy Title-Case enum this screen displays. Buckets
  // confirmed/ready alongside their adjacent stage so nothing silently
  // falls back to "Pending" just because this screen predates them.
  //
  // verification/payment_pending/payment_approved/driver_assigned/
  // driver_accepted/out_for_delivery were previously missing here entirely
  // and fell through to the `?? "Pending"` default below — confirmed live
  // via transition_order's real state graph (supabase/migrations/
  // 20260827090000_pharmacist_backend_fixes.sql), which is what actually
  // produces these values. Worst case was out_for_delivery: an order with
  // a driver actively en route showed the exact same amber "Pending" badge
  // as a brand-new, untouched order. Note payment_pending (real, used by
  // transition_order) is a distinct value from pending_payment (legacy,
  // set by create-order before manual-payment orders reach verification) —
  // both map here, but they are not the same string.
  const statusMap: Record<string, OrderStatus> = {
    pending:           "Pending",
    pending_payment:   "Pending",
    confirmed:         "Pending",
    verification:      "Pending",
    payment_pending:   "Pending",
    processing:        "Processing",
    preparing:         "Processing",
    payment_approved:  "Processing",
    ready:             "Out for Delivery",
    shipped:           "Out for Delivery",
    picked_up:         "Out for Delivery",
    driver_assigned:   "Out for Delivery",
    driver_accepted:   "Out for Delivery",
    out_for_delivery:  "Out for Delivery",
    delivered:         "Delivered",
    cancelled:         "Cancelled",
  };

  return {
    id:              o.id,
    branchId:        o.branchId ?? null,
    customerName:    o.customerName,
    customerPhone:   o.customerPhone,
    customerAddress: formattedAddress,
    productCodes:    o.items.map((i) => i.productId),
    totalPrice:      o.total,
    address:         formattedAddress,
    note:            o.note,
    orderDate:       o.createdAt,
    status:          statusMap[normalizeCanonicalStatus(o.status)] ?? "Pending",
    dispatchStatus:  o.dispatchStatus,
    paymentMethod:   o.paymentMethod ?? "cod",
    paymentLabel:    getPaymentLabel(o.paymentMethod),
    requestPosMachine: false,
    assignedDriver:  undefined,
      assignedDriverId: undefined,
      canonicalStatus: normalizeCanonicalStatus(o.status),
      assignmentStatus: undefined,
      // extended
    paymentStatus:   o.paymentStatus,
    paymentProofUrl: o.paymentProofUrl,
    transferNumber:  o.transferNumber,
    items:           o.items,
  };
}

function toDrawerSummary(order: AdminOrder): OrderDetailDrawerSummary {
  return {
    id: order.id,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    customerAddress: order.customerAddress ?? order.address,
    totalPrice: order.totalPrice,
    orderDate: order.orderDate,
    paymentLabel: order.paymentLabel,
    assignedDriver: order.assignedDriver,
    note: order.note || undefined,
  };
}

function getPaymentLabel(method: string | null): string {
  switch (method) {
    case "cod":           return "الدفع عند الاستلام";
    case "vodafone":
    case "vodafone_cash": return "فودافون كاش";
    case "instapay":      return "إنستاباي";
    default:              return method ?? "—";
  }
}

/** Human label for the branch filter chip (the dropdown itself shows branch names). */
function branchFilterLabel(branchFilter: string, branches: ApiBranch[], lang: Language): string {
  if (branchFilter === UNASSIGNED_BRANCH_FILTER) {
    return lang === "ar" ? "الفرع: غير معيّن" : "Branch: unassigned";
  }
  const branch = branches.find((entry) => entry.id === branchFilter);
  const name = branch ? (lang === "ar" ? branch.nameAr : branch.nameEn) : branchFilter;
  return lang === "ar" ? `الفرع: ${name}` : `Branch: ${name}`;
}
type DatePreset = "all" | "today" | "last7" | "last30" | "custom";
type WorkflowStage = "all" | "new" | "verification" | "payment" | "preparation" | "ready" | "assignment" | "accepted" | "out" | "delivered" | "cancelled" | "archived";

type WorkflowOrder = AdminOrder & {
  canonicalStatus: string;
  assignmentStatus?: "offered" | "accepted";
  assignmentKind?: AssignmentKind;
  offerExpiresAt?: string | null;
};

const ORDER_STATUSES: OrderStatus[] = [
  "Pending",
  "Processing",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
];

const ITEMS_PER_PAGE = 15;

/** Create and revoke a browser-local URL for an authenticated receipt Blob. */
function useReceiptObjectUrl(blob: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }

    const nextUrl = URL.createObjectURL(blob);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [blob]);

  return url;
}

function getStatusLabel(status: OrderStatus, lang: Language): string {
  const map: Record<OrderStatus, [string, string]> = {
    Pending: ["في الانتظار", "Pending"],
    Processing: ["قيد التجهيز", "Processing"],
    "Out for Delivery": ["خارج للتسليم", "Out for Delivery"],
    Delivered: ["تم التسليم", "Delivered"],
    Cancelled: ["ملغي", "Cancelled"],
  };
  return lang === "ar" ? map[status][0] : map[status][1];
}

function getStatusClasses(status: OrderStatus): string {
  if (status === "Delivered") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "Cancelled") return "border-rose-200 bg-rose-50 text-rose-700";
  if (status === "Out for Delivery") return "border-sky-200 bg-sky-50 text-sky-700";
  if (status === "Processing") return "border-violet-200 bg-violet-50 text-violet-700";
  return "border-amber-200 bg-amber-50 text-amber-700";
}

function getStatusDot(status: OrderStatus): string {
  if (status === "Delivered") return "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]";
  if (status === "Cancelled") return "bg-rose-500";
  if (status === "Out for Delivery") return "bg-sky-500 shadow-[0_0_6px_rgba(14,165,233,0.7)]";
  if (status === "Processing") return "bg-violet-500";
  return "bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.7)]";
}

function formatCurrency(value: number, lang: Language): string {
  return formatEgp(value, lang, { maximumFractionDigits: 0 });
}

function allowedStageActions(order: WorkflowOrder, role: AdminRole): AdminStageAction[] {
  if (role !== "admin" && role !== "manager") return [];
  const status = order.canonicalStatus;
  if (["cancelled", "delivered", "archived", "picked_up", "out_for_delivery", "shipped"].includes(status)) {
    return status === "out_for_delivery" ? ["delivery_override"] : [];
  }
  const actions: AdminStageAction[] = [];
  // Never fast-forward through verification/payment or dispatch milestones.
  if (status === "payment_approved" && order.paymentStatus !== "failed") actions.push("preparing");
  if (status === "preparing") actions.push("ready");
  if (status === "driver_accepted") actions.push("pickup_override");
  actions.push("cancelled");
  return actions;
}

function orderMutationError(error: unknown, lang: Language): string {
  const detail = error instanceof Error ? error.message : String(error ?? "");
  const known: Record<string, [string, string]> = {
    custody_handoff_required: ["تم استلام الطلب بالفعل؛ يلزم إجراء تسليم موثّق.", "Pickup already happened; a documented handoff is required."],
    order_not_assignable: ["مرحلة الطلب لا تسمح بتغيير السائق.", "The order stage does not allow changing the driver."],
    assignment_state_inconsistent: ["بيانات التعيين غير متطابقة؛ راجع سجل الطلب قبل المتابعة.", "Assignment state is inconsistent; review the order history."],
    invalid_driver: ["السائق غير معتمد أو غير متاح للتعيين.", "The driver is not approved for assignment."],
    assignment_not_accepted: ["يجب أن يقبل السائق المهمة قبل هذا الإجراء.", "The driver must accept before this action."],
    invalid_order_transition: ["تغيّرت مرحلة الطلب؛ حدّث الصفحة ثم أعد المحاولة.", "The order stage changed; refresh and try again."],
  };
  for (const [code, label] of Object.entries(known)) {
    if (detail.includes(code)) return lang === "ar" ? label[0] : label[1];
  }
  return detail || (lang === "ar" ? "تعذّر تنفيذ الإجراء" : "The action could not be completed");
}

const StatusSelect = memo(function StatusSelect({
  order,
  lang,
  role,
  disabled,
  onChange,
}: {
  order: WorkflowOrder;
  lang: Language;
  role: AdminRole;
  disabled: boolean;
  onChange: (order: WorkflowOrder, next: AdminStageAction) => void;
}) {
  const options = allowedStageActions(order, role);
  if (!options.length) {
    return (
      <span className={cn("admin-badge", getStatusClasses(order.status))}>
        <span className={cn("h-1.5 w-1.5 rounded-full", getStatusDot(order.status))} />
        {getStatusLabel(order.status, lang)}
      </span>
    );
  }

  return (
    <select
      value=""
      disabled={disabled}
      onChange={(event) => onChange(order, event.target.value as AdminStageAction)}
      className="admin-input h-10 min-w-[11rem] rounded-[1rem] border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700"
      aria-label={lang === "ar" ? "تغيير الحالة" : "Change status"}
    >
      <option value="" disabled>{getStatusLabel(order.status, lang)}</option>
      {options.map((action) => (
        <option key={action} value={action}>{({
          preparing: lang === "ar" ? "بدء التجهيز" : "Start preparing",
          ready: lang === "ar" ? "جاهز للتوصيل" : "Ready for dispatch",
          pickup_override: lang === "ar" ? "تأكيد الاستلام (استثناء موثّق)" : "Confirm pickup (audited override)",
          delivery_override: lang === "ar" ? "تأكيد التسليم (استثناء موثّق)" : "Confirm delivery (audited override)",
          cancelled: lang === "ar" ? "إلغاء الطلب مع سبب" : "Cancel with reason",
        } satisfies Record<AdminStageAction, string>)[action]}</option>
      ))}
    </select>
  );
});

// Bucket by canonicalStatus, NOT the collapsed 5-value `status` label or
// assignmentStatus -- both are unreliable here. `status` maps ready through
// out_for_delivery all onto the single "Out for Delivery" string (see the
// statusMap above), so checking it first (as this used to) made "ready",
// "assignment" and "accepted" permanently unreachable -- every dispatch-in-
// progress order silently fell into "out" no matter its real stage.
// assignmentStatus has its own trap: response_status stays 'accepted'
// forever once set (no writer ever moves it to 'completed'), so it can't
// distinguish "driver just accepted" from "order delivered three days ago".
// canonicalStatus doesn't have either problem -- it's exactly what
// transition_order's state graph produces, one value at a time.
function getWorkflowStage(order: WorkflowOrder): WorkflowStage {
  if (order.status === "Cancelled") return "cancelled";
  if (order.status === "Delivered") return "delivered";
  if (order.canonicalStatus === "archived") return "archived";
  if (order.canonicalStatus === "driver_accepted") return "accepted";
  if (order.canonicalStatus === "driver_assigned") return "assignment";
  if (order.canonicalStatus === "ready") return "ready";
  if (order.status === "Out for Delivery") return "out";
  if (order.status === "Processing") return "preparation";
  if (order.paymentStatus === "pending_verification") return "payment";
  if (order.canonicalStatus === "confirmed" || order.canonicalStatus === "pending_payment") return "verification";
  return "new";
}

// Finer-grained dispatch state, shown alongside the 5-value status badge --
// the ready/driver_assigned/driver_accepted canonical statuses each cover
// more than one real situation (idle vs. escalated; auto-offer vs. manual,
// unaccepted), and an operator needs to tell them apart at a glance.
const DispatchBadge = memo(function DispatchBadge({ order, lang }: { order: WorkflowOrder; lang: Language }) {
  const [now, setNow] = useState(() => Date.now());
  const isCountingDown =
    order.canonicalStatus === "driver_assigned" &&
    order.dispatchStatus === "searching" &&
    Boolean(order.offerExpiresAt);

  useEffect(() => {
    if (!isCountingDown) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isCountingDown]);

  if (order.canonicalStatus === "ready" && order.dispatchStatus === "escalated") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-rose-700">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
        {lang === "ar" ? "تعذر إيجاد سائق — عيّن يدوياً" : "No driver found — assign manually"}
      </span>
    );
  }

  if (isCountingDown) {
    const secondsLeft = Math.max(0, Math.round((new Date(order.offerExpiresAt!).getTime() - now) / 1000));
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-sky-700">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500" />
        {lang === "ar" ? "عرض على" : "Offered to"} {order.assignedDriver ?? "—"} · {secondsLeft}s
      </span>
    );
  }

  if (order.canonicalStatus === "driver_assigned" && order.dispatchStatus === "assigned") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-violet-700">
        <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
        {lang === "ar" ? "بانتظار رد" : "Awaiting response"} · {order.assignedDriver ?? "—"}
      </span>
    );
  }

  if (order.canonicalStatus === "driver_accepted") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-emerald-700">
        <CheckCircleIcon className="h-3 w-3 text-emerald-500" />
        {order.assignedDriver ?? (lang === "ar" ? "سائق" : "Driver")}
      </span>
    );
  }

  if (order.assignedDriver && ["out_for_delivery", "shipped", "picked_up"].includes(order.canonicalStatus)) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
        <TruckIcon className="h-3 w-3 text-sky-500" />
        {order.assignedDriver}
      </span>
    );
  }

  return null;
});

const OrderCard = memo(function OrderCard({
  order,
  lang,
  updating,
  onStatusChange,
  onOpenDetail,
}: {
  order: WorkflowOrder;
  lang: Language;
  updating: boolean;
  onStatusChange: (order: WorkflowOrder, next: AdminStageAction) => void;
  onOpenDetail: (order: WorkflowOrder) => void;
}) {
  return (
    <article
      className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs transition-all hover:border-slate-300 hover:shadow-sm"
    >
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">{lang === "ar" ? "رقم الطلب" : "Order ID"}</p>
            <BdiValue mono className="mt-1 block truncate text-sm font-bold text-slate-900">
              #{order.id.slice(-8).toUpperCase()}
            </BdiValue>
          </div>
          <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold", getStatusClasses(order.status))}>
            <span className={cn("h-1.5 w-1.5 rounded-full", getStatusDot(order.status))} />
            {getStatusLabel(order.status, lang)}
          </span>
        </div>

        <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-3">
          <p className="text-sm font-bold text-slate-900">{order.customerName || (lang === "ar" ? "عميل" : "Customer")}</p>
          <BdiValue mono className="mt-0.5 block text-xs font-semibold text-slate-500">
            {order.customerPhone}
          </BdiValue>
          {order.customerAddress && <p className="mt-1 line-clamp-2 text-xs font-semibold text-slate-500">{order.customerAddress}</p>}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <BdiValue mono className="text-lg font-black text-slate-950">
              {formatCurrency(order.totalPrice, lang)}
            </BdiValue>
            <p className="mt-0.5 text-xs font-semibold text-slate-500">{formatDate(order.orderDate, lang)}</p>
            <div className="mt-1.5">
              <DispatchBadge order={order} lang={lang} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            {updating && <ArrowPathIcon className="h-4 w-4 animate-spin text-teal-600" />}
            <button
              type="button"
              onClick={() => onOpenDetail(order)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-teal-600"
              aria-label={lang === "ar" ? "عرض التفاصيل" : "View details"}
            >
              <EyeIcon className="h-4 w-4" />
            </button>
            <StatusSelect order={order} lang={lang} role="manager" disabled={updating} onChange={onStatusChange} />
          </div>
        </div>
      </div>
    </article>
  );
});

// ─── Payment status helpers ───────────────────────────────────────────────────

function getPaymentStatusBadge(status: string, lang: Language) {
  switch (status) {
    case "pending_verification":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-amber-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shadow-[0_0_4px_rgba(245,158,11,0.6)]" />
          {lang === "ar" ? "بانتظار التحقق" : "Pending verification"}
        </span>
      );
    case "verified":
    case "paid":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-emerald-700">
          <CheckCircleIcon className="h-3 w-3 text-emerald-500" />
          {lang === "ar" ? "تم التحقق" : "Verified"}
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-rose-700">
          <XCircleIcon className="h-3 w-3 text-rose-500" />
          {lang === "ar" ? "مرفوض" : "Rejected"}
        </span>
      );
    default:
      return null;
  }
}

// ─── Expandable order table row ───────────────────────────────────────────────

const OrderTableRow = memo(function OrderTableRow({
  order,
  lang,
  updating,
  onStatusChange,
  onVerifyPayment,
  onRejectPayment,
  onOpenDetail,
}: {
  order:           WorkflowOrder;
  lang:            Language;
  updating:        boolean;
  onStatusChange:  (order: WorkflowOrder, next: AdminStageAction) => void;
  onVerifyPayment: (orderId: string) => void;
  onRejectPayment: (orderId: string) => void;
  onOpenDetail:    (order: WorkflowOrder) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [proofOpen, setProofOpen] = useState(false);
  const [proofImageFailed, setProofImageFailed] = useState(false);
  const hasProof    = Boolean(order.paymentProofUrl);
  // Download from the private bucket with the current staff session only
  // when this row is opened. The normalizer behind this call supports both
  // legacy full public URLs and the current bare storage-path format.
  const receiptQuery = useQuery({
    queryKey: ["admin", "order", order.id, "receipt-blob", order.paymentProofUrl],
    queryFn: () => downloadWebPaymentReceipt(order.paymentProofUrl as string),
    enabled: hasProof && (expanded || proofOpen),
    staleTime: Infinity,
    retry: 1,
  });
  const receiptObjectUrl = useReceiptObjectUrl(receiptQuery.data);

  useEffect(() => {
    setProofImageFailed(false);
  }, [receiptObjectUrl]);

  const retryReceipt = useCallback(() => {
    setProofImageFailed(false);
    void receiptQuery.refetch();
  }, [receiptQuery]);
  const isManual    = order.paymentMethod !== "cod" && order.paymentMethod !== "";
  const needsReview = isManual && order.paymentStatus === "pending_verification";

  return (
    <>
      <tr
        className={cn(
          "border-b border-slate-100 transition-colors hover:bg-slate-50/60 cursor-pointer",
          expanded && "bg-slate-50/80",
        )}
        onClick={() => setExpanded((v) => !v)}>
        {/* Order ID */}
        <td className="px-5 py-4">
          <p className="text-sm font-bold text-slate-900" dir="ltr">
            #{order.id.slice(-8).toUpperCase()}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-slate-400" dir="ltr">{order.id}</p>
        </td>

        {/* Customer */}
        <td className="px-5 py-4">
          <p className="text-sm font-bold text-slate-900">{order.customerName || "—"}</p>
          <p className="mt-0.5 text-xs font-semibold text-slate-500" dir="ltr">{order.customerPhone}</p>
        </td>

        {/* Items preview */}
        <td className="px-5 py-4">
          {order.items.length > 0 ? (
            <div className="flex items-center gap-2">
              {order.items.slice(0, 3).map((item) => (
                item.imageUrl ? (
                  <img
                    key={item.productId}
                    src={item.imageUrl}
                    alt={item.name}
                    className="h-8 w-8 rounded-md border border-slate-100 object-contain bg-white"
                  />
                ) : (
                  <div key={item.productId} className="h-8 w-8 rounded-md border border-slate-200 bg-slate-100 flex items-center justify-center">
                    <span className="text-[10px] text-slate-400">💊</span>
                  </div>
                )
              ))}
              {order.items.length > 3 && (
                <span className="text-xs font-semibold text-slate-400">+{order.items.length - 3}</span>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          )}
        </td>

        {/* Status */}
        <td className="px-5 py-4">
          <div className="flex flex-col items-start gap-1.5">
            <span className={cn("admin-badge", getStatusClasses(order.status))}>
              <span className={cn("h-1.5 w-1.5 rounded-full", getStatusDot(order.status))} />
              {getStatusLabel(order.status, lang)}
            </span>
            <DispatchBadge order={order} lang={lang} />
          </div>
        </td>

        {/* Payment */}
        <td className="px-5 py-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-slate-700">{order.paymentLabel}</span>
            {getPaymentStatusBadge(order.paymentStatus, lang)}
          </div>
        </td>

        {/* Total */}
        <td className="px-5 py-4 text-sm font-bold text-slate-900">
          {formatCurrency(order.totalPrice, lang)}
        </td>

        {/* Date */}
        <td className="px-5 py-4 text-xs font-semibold text-slate-500">
          {formatDate(order.orderDate, lang)}
        </td>

        {/* Actions */}
        <td className="px-5 py-4" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2">
            {updating && <ArrowPathIcon className="h-4 w-4 animate-spin text-teal-600" />}
            <button
              type="button"
              onClick={() => onOpenDetail(order)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-teal-600"
              aria-label={lang === "ar" ? "عرض التفاصيل" : "View details"}
            >
              <EyeIcon className="h-4 w-4" />
            </button>
            <StatusSelect order={order} lang={lang} role="manager" disabled={updating} onChange={onStatusChange} />
          </div>
        </td>
      </tr>

      {/* ── Expanded panel ──────────────────────────────────────────────── */}
      {expanded && (
        <tr className="border-b border-slate-100 bg-slate-50/60">
          <td colSpan={8} className="px-6 py-5">
            <div className="grid gap-6 sm:grid-cols-2">

              {/* Items list */}
              <div>
                <p className="mb-3 text-[11px] font-black uppercase tracking-widest text-slate-400">
                  {lang === "ar" ? "المنتجات" : "Items"}
                </p>
                {order.items.length === 0 ? (
                  <p className="text-xs text-slate-400">{lang === "ar" ? "لا توجد منتجات" : "No items"}</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {order.items.map((item) => (
                      <div key={item.productId} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="h-10 w-10 rounded-md border border-slate-100 object-contain"
                          />
                        ) : (
                          <div className="h-10 w-10 rounded-md border border-slate-200 bg-slate-100 flex items-center justify-center text-lg">💊</div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900" dir="rtl">
                            {item.name || (lang === "ar" ? "منتج" : "Product")}
                          </p>
                          <p className="text-xs text-slate-500">
                            {lang === "ar" ? "الكمية" : "Qty"}: {item.quantity} × {formatCurrency(item.unitPrice, lang)}
                          </p>
                        </div>
                        <p className="text-sm font-bold text-slate-900">{formatCurrency(item.lineTotal, lang)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payment proof */}
              <div>
                <p className="mb-3 text-[11px] font-black uppercase tracking-widest text-slate-400">
                  {lang === "ar" ? "الدفع والإيصال" : "Payment & Proof"}
                </p>

                {order.transferNumber && (
                  <div className="mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <p className="text-[10px] font-bold uppercase text-slate-400">{lang === "ar" ? "رقم المُرسِل" : "Transfer number"}</p>
                    <p className="mt-1 text-sm font-bold text-slate-900" dir="ltr">{order.transferNumber}</p>
                  </div>
                )}

                {hasProof ? (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (receiptObjectUrl && !proofImageFailed) setProofOpen(true);
                        else retryReceipt();
                      }}
                      disabled={receiptQuery.isLoading}
                      className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm hover:shadow-md transition-shadow disabled:opacity-60">
                      {receiptQuery.isLoading ? (
                        <div className="flex h-36 w-full items-center justify-center bg-slate-50">
                          <span className="text-xs font-semibold text-slate-400">
                            {lang === "ar" ? "جاري التحميل…" : "Loading…"}
                          </span>
                        </div>
                      ) : receiptObjectUrl && !proofImageFailed ? (
                        <img
                          src={receiptObjectUrl}
                          alt="payment proof"
                          className="h-36 w-full bg-slate-50 object-contain"
                          onError={() => setProofImageFailed(true)}
                        />
                      ) : (
                        <div className="flex h-36 w-full flex-col items-center justify-center gap-1 bg-slate-50 px-4">
                          <span className="text-xs font-semibold text-rose-600">
                            {lang === "ar" ? "تعذّر تحميل الصورة" : "Image unavailable"}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500">
                            {receiptQuery.error instanceof Error
                              ? receiptQuery.error.message
                              : (lang === "ar" ? "اضغط للمحاولة مرة أخرى" : "Click to retry")}
                          </span>
                        </div>
                      )}
                      <p className="py-2 text-center text-xs font-bold text-slate-600">
                        {lang === "ar" ? "انقر لتكبير الإيصال" : "Click to enlarge"}
                      </p>
                    </button>

                    {needsReview && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => onVerifyPayment(order.id)}
                          disabled={!receiptObjectUrl || proofImageFailed}
                          className="flex-1 rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-sm font-bold text-emerald-700 hover:bg-emerald-100 transition-colors disabled:cursor-not-allowed disabled:opacity-50">
                          ✓ {lang === "ar" ? "قبول الدفع" : "Verify Payment"}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectPayment(order.id)}
                          className="flex-1 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-100 transition-colors">
                          ✗ {lang === "ar" ? "رفض الدفع" : "Reject Payment"}
                        </button>
                      </div>
                    )}
                  </div>
                ) : isManual ? (
                  <div className="rounded-lg border border-amber-100 bg-amber-50 px-4 py-3">
                    <p className="text-xs font-semibold text-amber-700">
                      {lang === "ar" ? "لم يُرفع إيصال الدفع بعد" : "No payment proof uploaded yet"}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-100 bg-white px-4 py-3">
                    <p className="text-xs text-slate-400">
                      {lang === "ar" ? "الدفع عند الاستلام — لا يوجد إيصال" : "Cash on delivery — no proof required"}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}

      {/* ── Proof image lightbox ─────────────────────────────────────────── */}
      {proofOpen && receiptObjectUrl && !proofImageFailed && (
        <tr>
          <td colSpan={8}>
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
              onClick={() => setProofOpen(false)}>
              <div className="relative max-h-[90vh] max-w-[90vw] rounded-2xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
                <img
                  src={receiptObjectUrl}
                  alt="payment proof"
                  className="max-h-[85vh] max-w-[88vw] object-contain"
                  onError={() => {
                    setProofImageFailed(true);
                    setProofOpen(false);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setProofOpen(false)}
                  className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70">
                  ✕
                </button>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
});

export default function OrdersManager() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const userRole = (user?.role ?? "customer") as AdminRole;
  const authorized = ["admin", "manager"].includes(userRole);

  const [orders, setOrders] = useState<WorkflowOrder[]>([]);
  const [drivers, setDrivers] = useState<LogisticsProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [detailOrder, setDetailOrder] = useState<WorkflowOrder | null>(null);
  const [reasonAction, setReasonAction] = useState<{ orderId: string; action: ReasonedStageAction } | null>(null);
  const [staffReason, setStaffReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [reasonSubmitting, setReasonSubmitting] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [branches, setBranches] = useState<ApiBranch[]>([]);
  const [activeTab, setActiveTab] = useState<WorkflowStage>("all");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [hideQaFixtures, setHideQaFixtures] = useState(true);
  const [pendingById, setPendingById] = useState<Record<string, true>>({});
  const [rankedDrivers, setRankedDrivers] = useState<RankedDriverCandidate[]>([]);
  const [rankingLoading, setRankingLoading] = useState(false);
  const rankingOrderIdRef = useRef<string | null>(null);
  const firstLoadRef = useRef(true);
  const loadControllerRef = useRef<AbortController | null>(null);
  const latestRequestIdRef = useRef(0);

  const debouncedSearch = useDebouncedValue(search, 250);
  const hasInvalidCustomRange = datePreset === "custom" && Boolean(dateFrom && dateTo && dateFrom > dateTo);

  // `force` lets the manual refresh button interrupt an in-flight load and
  // start a fresh one; a non-forced call (e.g. the initial mount effect)
  // skips itself if a load is already running rather than firing a duplicate.
  const loadOrders = useCallback(async (force = false) => {
    const inFlight = loadControllerRef.current;
    // An aborted-but-not-yet-settled controller (e.g. StrictMode's dev-only
    // mount→cleanup→remount) must NOT count as "still running" -- otherwise
    // this non-forced call silently no-ops while the call it deferred to
    // is the one about to bail out in its own aborted-catch branch, and
    // nothing is ever left to actually finish the load (loading stays true
    // forever). Only a genuinely unsettled controller should suppress a
    // non-forced call.
    if (inFlight && !inFlight.signal.aborted) {
      if (!force) return;
      inFlight.abort();
    }
    const controller = new AbortController();
    loadControllerRef.current = controller;
    const requestId = ++latestRequestIdRef.current;

    if (!firstLoadRef.current) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      // The order API remains the canonical source; logistics enriches it with
      // driver availability and the current assignment state for this workspace.
      const [{ orders: fetched }, nextDrivers, assignments] = await Promise.all([
        fetchAdminOrders({ pageSize: 200, signal: controller.signal }),
        listDrivers(),
        listOpenAssignments(),
      ]);
      const driversById = new Map(nextDrivers.map((driver) => [driver.id, driver]));
      const assignmentsByOrder = new Map(assignments.map((assignment) => [assignment.orderId, assignment]));
      const mapped: WorkflowOrder[] = fetched.map((raw) => {
        const order = supabaseToAdminOrder(raw) as WorkflowOrder;
        const assignment = assignmentsByOrder.get(order.id);
        const driver = assignment ? driversById.get(assignment.driverId) : undefined;
        return {
          ...order,
          assignedDriverId: assignment?.driverId,
          assignedDriver: driver?.full_name,
          assignmentStatus: assignment?.responseStatus === "accepted" ? "accepted" : assignment ? "offered" : undefined,
          assignmentKind: assignment?.assignmentKind,
          offerExpiresAt: assignment?.expiresAt ?? null,
        };
      });
      if (controller.signal.aborted || requestId !== latestRequestIdRef.current) return;
      startTransition(() => {
        setOrders(mapped);
        setDrivers(nextDrivers);
        setLoading(false);
        setRefreshing(false);
        firstLoadRef.current = false;
      });
    } catch (loadError) {
      if (controller.signal.aborted || requestId !== latestRequestIdRef.current) return;
      setError(normalizeUserErrorMessage(loadError, lang).message);
      setLoading(false);
      setRefreshing(false);
    } finally {
      if (loadControllerRef.current === controller) {
        loadControllerRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void loadOrders();
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [loadOrders]);

  // Branch list for the filter dropdown — best-effort: fetchBranches() falls
  // back to the official branch set when the API is unreachable, and a failed
  // fetch simply leaves the filter offering only "all"/"unassigned".
  useEffect(() => {
    let mounted = true;
    void fetchBranches().then((list) => {
      if (mounted) setBranches(list);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Live sync: this was the page the "فشل تحديث الطلب" WebSocket/back-
  // forward-cache report came from -- an order edited from the native app,
  // another admin tab, or a driver accepting/declining an assignment
  // previously only showed up here after a manual refresh. Both tables feed
  // this view (delivery_assignments drives assignedDriver/assignmentStatus
  // above), so either changing re-runs the same loadOrders() the mount
  // effect and the manual refresh button already use.
  const refreshOrders = useCallback(() => void loadOrders(true), [loadOrders]);
  useRealtimeSync("orders", refreshOrders);
  useRealtimeSync("delivery_assignments", refreshOrders);

  const setRowPending = useCallback((orderId: string, value: boolean) => {
    setPendingById((current) => {
      if (value) {
        return { ...current, [orderId]: true };
      }
      const next = { ...current };
      delete next[orderId];
      return next;
    });
  }, []);

  // Keep the open drawer aligned with the server-refreshed row after an RPC.
  // During an optimistic mutation, preserve its temporary state until it settles.
  useEffect(() => {
    if (!detailOrder || pendingById[detailOrder.id]) return;
    const current = orders.find((order) => order.id === detailOrder.id);
    if (current && current !== detailOrder) setDetailOrder(current);
  }, [detailOrder?.id, orders, pendingById]);

  const commitStatusAction = useCallback(async (order: WorkflowOrder, action: AdminStageAction, reason: string | null): Promise<boolean> => {
    if (pendingById[order.id]) return false;
    if (!allowedStageActions(order, userRole).includes(action)) {
      const message = lang === "ar" ? "هذا الإجراء غير متاح في مرحلة الطلب الحالية" : "This action is unavailable at the current order stage";
      toast.error(message);
      setReasonError(message);
      return false;
    }
    const nextStatus: OrderStatus = action === "preparing" ? "Processing"
      : action === "ready" || action === "pickup_override" ? "Out for Delivery"
        : action === "delivery_override" ? "Delivered" : "Cancelled";
    setRowPending(order.id, true);

    try {
      if (action === "pickup_override") {
        await adminConfirmPickupOverride(order.id, reason!);
      } else if (action === "delivery_override") {
        await adminCompleteDeliveryOverride(order.id, reason!);
      } else if (action === "cancelled") {
        await adminCancelOrder(order.id, reason!);
      } else {
        await adminUpdateOrderStatus(order.id, action);
      }
      await loadOrders(true);
      toast.success(
        lang === "ar"
          ? `تم تحديث حالة الطلب إلى "${getStatusLabel(nextStatus, lang)}"`
          : `Order status updated to "${getStatusLabel(nextStatus, lang)}"`,
      );
      return true;
    } catch (statusError) {
      // A failed or raced RPC must not leave a speculative status in the list
      // or drawer. Re-read the server before allowing another action.
      await loadOrders(true);
      const message = orderMutationError(statusError, lang);
      setReasonError(message);
      toast.error(message);
      return false;
    } finally {
      setRowPending(order.id, false);
    }
  }, [lang, loadOrders, pendingById, setRowPending, userRole]);

  const handleStatusChange = useCallback((order: WorkflowOrder, action: AdminStageAction) => {
    if (pendingById[order.id]) return;
    if (!allowedStageActions(order, userRole).includes(action)) {
      toast.error(lang === "ar" ? "هذا الإجراء غير متاح في مرحلة الطلب الحالية" : "This action is unavailable at the current order stage");
      return;
    }
    if (requiresStaffReason(action)) {
      setStaffReason("");
      setReasonError("");
      setReasonAction({ orderId: order.id, action });
      return;
    }
    void commitStatusAction(order, action, null);
  }, [commitStatusAction, lang, pendingById, userRole]);

  const submitReasonAction = useCallback(async () => {
    if (!reasonAction || reasonSubmitting) return;
    const reason = staffReason.trim();
    if (reason.length < 12) {
      setReasonError(lang === "ar" ? "اكتب سبباً واضحاً من 12 حرفاً على الأقل" : "Enter a clear reason of at least 12 characters");
      return;
    }
    const order = orders.find((entry) => entry.id === reasonAction.orderId);
    if (!order) {
      setReasonError(lang === "ar" ? "لم يعد الطلب متاحاً؛ حدّث الصفحة وحاول مجدداً" : "The order is no longer available; refresh and try again");
      return;
    }
    setReasonError("");
    setReasonSubmitting(true);
    try {
      if (await commitStatusAction(order, reasonAction.action, reason)) {
        setReasonAction(null);
        setStaffReason("");
      }
    } finally {
      setReasonSubmitting(false);
    }
  }, [commitStatusAction, lang, orders, reasonAction, reasonSubmitting, staffReason]);

  const handleVerifyPayment = useCallback(async (orderId: string) => {
    if (pendingById[orderId]) return;
    const previousOrder = orders.find((o) => o.id === orderId);
    if (!previousOrder) return;

    setRowPending(orderId, true);
    startTransition(() => {
      setOrders((current) => current.map((entry) =>
        entry.id === orderId ? { ...entry, paymentStatus: "verified" } : entry,
      ));
    });

    try {
      await adminVerifyPayment(orderId);
      await loadOrders(true);
      toast.success(lang === "ar" ? "تم قبول الدفع بنجاح" : "Payment verified successfully");
    } catch (paymentError) {
      startTransition(() => {
        setOrders((current) => current.map((entry) =>
          entry.id === orderId ? previousOrder : entry,
        ));
      });
      await loadOrders(true);
      toast.error(orderMutationError(paymentError, lang));
    } finally {
      setRowPending(orderId, false);
    }
  }, [lang, loadOrders, orders, pendingById, setRowPending]);

  const handleRejectPayment = useCallback(async (orderId: string) => {
    if (pendingById[orderId]) return;
    const previousOrder = orders.find((o) => o.id === orderId);
    if (!previousOrder) return;

    setRowPending(orderId, true);
    startTransition(() => {
      setOrders((current) => current.map((entry) =>
        entry.id === orderId ? { ...entry, paymentStatus: "failed" } : entry,
      ));
    });

    try {
      await adminRejectPayment(orderId);
      await loadOrders(true);
      toast.success(lang === "ar" ? "تم رفض الدفع" : "Payment rejected");
    } catch (paymentError) {
      startTransition(() => {
        setOrders((current) => current.map((entry) =>
          entry.id === orderId ? previousOrder : entry,
        ));
      });
      await loadOrders(true);
      toast.error(orderMutationError(paymentError, lang));
    } finally {
      setRowPending(orderId, false);
    }
  }, [lang, loadOrders, orders, pendingById, setRowPending]);

  // Ranked driver candidates for whichever order the detail drawer is
  // currently showing. Re-fetched every time the drawer switches to a
  // different order; a stale-response guard (requestedOrderId check)
  // prevents a slow response for a previously-open order from overwriting
  // the ranking for the order the operator has since switched to.
  useEffect(() => {
    if (!detailOrder) {
      setRankedDrivers([]);
      return;
    }
    const requestedOrderId = detailOrder.id;
    rankingOrderIdRef.current = requestedOrderId;
    setRankingLoading(true);
    rankAvailableDrivers(requestedOrderId)
      .then((ranked) => {
        if (rankingOrderIdRef.current !== requestedOrderId) return;
        setRankedDrivers(ranked);
      })
      .catch(() => {
        // Ranking is advisory; a failed suggestion request must not leave the
        // drawer loading forever or prevent choosing a driver manually.
        if (rankingOrderIdRef.current === requestedOrderId) setRankedDrivers([]);
      })
      .finally(() => {
        if (rankingOrderIdRef.current === requestedOrderId) setRankingLoading(false);
      });
  }, [detailOrder?.id]);

  const handleDriverAssignment = useCallback(async (driverId: string) => {
    if (!detailOrder || !user?.id || pendingById[detailOrder.id]) return;
    if (!["ready", "driver_assigned", "driver_accepted"].includes(detailOrder.canonicalStatus)) {
      toast.error(lang === "ar" ? "لا يمكن تغيير السائق بعد الاستلام أو إغلاق الطلب" : "The driver cannot be changed after pickup or order closure");
      return;
    }
    const nextDriver = drivers.find((driver) => driver.id === driverId);
    if (!nextDriver) return;
    if (detailOrder.assignedDriverId === driverId) {
      toast.info(lang === "ar" ? "هذا السائق مُعيّن بالفعل" : "This driver is already assigned");
      return;
    }
    const previousOrder = detailOrder;
    setRowPending(detailOrder.id, true);
    const optimistic: WorkflowOrder = {
      ...detailOrder,
      assignedDriverId: driverId,
      assignedDriver: nextDriver.full_name,
      assignmentStatus: "offered",
    };
    setOrders((current) => current.map((order) => order.id === optimistic.id ? optimistic : order));
    setDetailOrder(optimistic);
    try {
      if (previousOrder.assignedDriverId && previousOrder.assignedDriverId !== driverId) {
        await reassignDriver(previousOrder.id, driverId, user.id);
      } else {
        await assignDriver(previousOrder.id, driverId, user.id);
      }
      await loadOrders(true);
      toast.success(lang === "ar" ? "تم إرسال تعيين السائق" : "Driver assignment sent");
    } catch (assignmentError) {
      setOrders((current) => current.map((order) => order.id === previousOrder.id ? previousOrder : order));
      setDetailOrder(previousOrder);
      await loadOrders(true);
      toast.error(orderMutationError(assignmentError, lang));
    } finally {
      setRowPending(previousOrder.id, false);
    }
  }, [detailOrder, drivers, lang, loadOrders, pendingById, setRowPending, user?.id]);

  const handleDriverUnassignment = useCallback(async () => {
    if (!detailOrder?.assignedDriverId || !user?.id || pendingById[detailOrder.id]) return;
    if (!["driver_assigned", "driver_accepted"].includes(detailOrder.canonicalStatus)) {
      toast.error(lang === "ar" ? "لا يمكن إلغاء تعيين السائق بعد الاستلام" : "Cannot unassign after pickup");
      return;
    }
    const previousOrder = detailOrder;
    setRowPending(previousOrder.id, true);
    try {
      await assignDriver(previousOrder.id, null, user.id);
      await loadOrders(true);
      toast.success(lang === "ar" ? "تم إلغاء التعيين وإرجاع الطلب للتوزيع" : "Driver unassigned; order returned to dispatch");
    } catch (unassignError) {
      toast.error(orderMutationError(unassignError, lang));
    } finally {
      setRowPending(previousOrder.id, false);
    }
  }, [detailOrder, lang, loadOrders, pendingById, setRowPending, user?.id]);

  const qaFixtureCount = useMemo(
    () => orders.filter((order) => isSyntheticQaOrder(order)).length,
    [orders],
  );

  const visibleBaseOrders = useMemo(
    () => (hideQaFixtures ? orders.filter((order) => !isSyntheticQaOrder(order)) : orders),
    [orders, hideQaFixtures],
  );

  const filteredOrders = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase();
    return visibleBaseOrders.filter((order) => {
      const tabMatches = activeTab === "all" || getWorkflowStage(order) === activeTab;

      if (!tabMatches) return false;
      if (statusFilter !== "all" && order.status !== statusFilter) return false;
      if (!matchesBranchFilter(order.branchId, branchFilter)) return false;
      if (hasInvalidCustomRange) return false;
      if (!isWithinSelectedDateRange(order.orderDate, datePreset, dateFrom, dateTo)) return false;
      if (!query) return true;

      return [
        order.id,
        order.customerName,
        order.customerPhone,
        order.customerAddress,
        order.assignedDriver,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [activeTab, dateFrom, datePreset, dateTo, debouncedSearch, hasInvalidCustomRange, visibleBaseOrders, statusFilter, branchFilter]);

  const summary = useMemo(() => {
    const counts = Object.fromEntries(([
      "new", "verification", "payment", "preparation", "ready", "assignment",
      "accepted", "out", "delivered", "cancelled", "archived",
    ] as WorkflowStage[]).map((stage) => [stage, visibleBaseOrders.filter((order) => getWorkflowStage(order) === stage).length])) as Record<WorkflowStage, number>;
    return { total: visibleBaseOrders.length, ...counts };
  }, [visibleBaseOrders]);

  const tabs = useMemo(() => ([
    { key: "all", label: lang === "ar" ? "الكل" : "All", count: summary.total },
    { key: "new", label: lang === "ar" ? "طلبات جديدة" : "New orders", count: summary.new },
    { key: "verification", label: lang === "ar" ? "التحقق" : "Verification", count: summary.verification },
    { key: "payment", label: lang === "ar" ? "الدفع" : "Payment", count: summary.payment },
    { key: "preparation", label: lang === "ar" ? "التجهيز" : "Preparation", count: summary.preparation },
    { key: "ready", label: lang === "ar" ? "جاهز للاستلام" : "Ready", count: summary.ready },
    { key: "assignment", label: lang === "ar" ? "تعيين سائق" : "Driver assignment", count: summary.assignment },
    { key: "accepted", label: lang === "ar" ? "قبل السائق" : "Driver accepted", count: summary.accepted },
    { key: "out", label: lang === "ar" ? "قيد التوصيل" : "Out for delivery", count: summary.out },
    { key: "delivered", label: lang === "ar" ? "تم التسليم" : "Delivered", count: summary.delivered },
    { key: "cancelled", label: lang === "ar" ? "ملغي" : "Cancelled", count: summary.cancelled },
    { key: "archived", label: lang === "ar" ? "مؤرشف" : "Archived", count: summary.archived },
  ] satisfies Array<{ key: WorkflowStage; label: string; count: number }>), [lang, summary]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ITEMS_PER_PAGE));

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, debouncedSearch, dateFrom, datePreset, dateTo, statusFilter, branchFilter]);

  useEffect(() => {
    setCurrentPage((current) => Math.min(current, totalPages));
  }, [totalPages]);

  const paginatedOrders = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredOrders.slice(start, start + ITEMS_PER_PAGE);
  }, [currentPage, filteredOrders]);

  const hasActiveFilters = activeTab !== "all"
    || debouncedSearch !== ""
    || statusFilter !== "all"
    || branchFilter !== "all"
    || datePreset !== "all"
    || dateFrom !== ""
    || dateTo !== "";

  const clearFilters = useCallback(() => {
    setSearch("");
    setStatusFilter("all");
    setBranchFilter("all");
    setActiveTab("all");
    setDatePreset("all");
    setDateFrom("");
    setDateTo("");
  }, []);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; tone?: "teal" | "amber" | "rose"; onRemove: () => void }> = [];

    if (activeTab !== "all") {
      chips.push({
        key: "tab",
        label: tabs.find((tab) => tab.key === activeTab)?.label ?? "",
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

    if (statusFilter !== "all") {
      chips.push({
        key: "status",
        label: `${lang === "ar" ? "الحالة" : "Status"}: ${getStatusLabel(statusFilter, lang)}`,
        tone: "amber",
        onRemove: () => setStatusFilter("all"),
      });
    }

    if (branchFilter !== "all") {
      chips.push({
        key: "branch",
        label: branchFilterLabel(branchFilter, branches, lang),
        tone: "amber",
        onRemove: () => setBranchFilter("all"),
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
        label: lang === "ar"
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
  }, [activeTab, dateFrom, datePreset, dateTo, debouncedSearch, hasInvalidCustomRange, lang, statusFilter, tabs, branchFilter, branches]);

  const thClass = "px-5 py-3.5 text-start text-xs font-black uppercase tracking-[0.18em] text-slate-500";

  if (!authorized) return <AdminUnauthorized lang={lang} />;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <AdminMetricCard label={lang === "ar" ? "إجمالي الطلبات" : "Total orders"} value={summary.total} icon={ClipboardDocumentListIcon} />
        <AdminMetricCard label={lang === "ar" ? "بانتظار الدفع" : "Payment review"} value={summary.payment} tone="amber" />
        <AdminMetricCard label={lang === "ar" ? "قيد التجهيز" : "In preparation"} value={summary.preparation} tone="violet" />
        <AdminMetricCard label={lang === "ar" ? "تعيين السائقين" : "Driver assignment"} value={summary.assignment + summary.accepted} icon={TruckIcon} tone="sky" />
        <AdminMetricCard label={lang === "ar" ? "تم التسليم" : "Delivered"} value={summary.delivered} icon={CheckCircleIcon} tone="emerald" />
      </div>

      <AdminErrorBanner message={error} />

      <AdminSectionCard
        eyebrow={lang === "ar" ? "مركز إدارة الطلبات" : "Order management workspace"}
        title={lang === "ar" ? "رحلة الطلب الكاملة" : "End-to-end order lifecycle"}
        description={lang === "ar" ? "مصدر واحد للحالة والدفع والتجهيز والتعيين والتسليم، مع إجراءات آمنة وتحديثات متفائلة قابلة للتراجع." : "One source of truth for verification, payment, preparation, dispatch, and delivery with safe, reversible optimistic updates."}
        bodyClassName="space-y-5 px-0 py-0"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {qaFixtureCount > 0 && (
              <button
                type="button"
                onClick={() => setHideQaFixtures((prev) => !prev)}
                className={cn(
                  "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors",
                  hideQaFixtures
                    ? "border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                    : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
                )}
              >
                {hideQaFixtures
                  ? lang === "ar"
                    ? `تم عزل ${qaFixtureCount} طلب اختباري (QA) — إظهار الكل`
                    : `${qaFixtureCount} QA test fixtures hidden — Show all`
                  : lang === "ar"
                    ? `معروض حاليًا ${qaFixtureCount} طلب اختباري (QA) — إخفاء`
                    : `Showing ${qaFixtureCount} QA test fixtures — Hide`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowFilters((current) => !current)}
              className={cn(
                "inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition-colors",
                showFilters ? "border-teal-200 bg-teal-50 text-teal-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              <FunnelIcon className="h-4 w-4" />
              {lang === "ar" ? "الفلاتر" : "Filters"}
              {hasActiveFilters && (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">!</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void loadOrders(true)}
              disabled={refreshing}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              <ArrowPathIcon className={cn("h-4 w-4", refreshing && "animate-spin")} />
              {lang === "ar" ? "تحديث" : "Refresh"}
            </button>
          </div>
        )}
      >
        <div className="border-b border-slate-100 px-4 pt-4 md:px-6">
          <AdminTabBar
            tabs={tabs}
            activeTab={activeTab}
            onChange={(tab) => setActiveTab(tab as WorkflowStage)}
            className="pb-4"
          />
        </div>

        {showFilters && (
          <div className="border-b border-slate-100 px-4 py-4 md:px-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <AdminSearchField
                value={search}
                onChange={setSearch}
                placeholder={lang === "ar" ? "ابحث بالرقم أو الاسم أو الهاتف" : "Search by ID, name, or phone"}
                className="w-full sm:min-w-0"
              />
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as OrderStatus | "all")}
                className="admin-input h-11 rounded-[1.2rem] border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700"
              >
                <option value="all">{lang === "ar" ? "كل الحالات" : "All statuses"}</option>
                {ORDER_STATUSES.map((status) => (
                  <option key={status} value={status}>{getStatusLabel(status, lang)}</option>
                ))}
              </select>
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
              <select
                value={branchFilter}
                onChange={(event) => setBranchFilter(event.target.value)}
                className="admin-input h-11 rounded-[1.2rem] border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700"
                aria-label={lang === "ar" ? "تصفية حسب الفرع" : "Filter by branch"}
              >
                <option value="all">{lang === "ar" ? "كل الفروع" : "All branches"}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {lang === "ar" ? branch.nameAr : branch.nameEn}
                  </option>
                ))}
                <option value={UNASSIGNED_BRANCH_FILTER}>{lang === "ar" ? "غير معيّن" : "Unassigned"}</option>
              </select>
              <div className="inline-flex items-center gap-2 rounded-[1.2rem] border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-600">
                <CalendarDaysIcon className="h-4 w-4 text-teal-500" />
                {filteredOrders.length} {lang === "ar" ? "طلب مطابق" : "matching orders"}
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
                <AdminFilterChip key={chip.key} label={chip.label} onRemove={chip.onRemove} tone={chip.tone} />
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
                {lang === "ar" ? "تاريخ البداية يجب أن يسبق تاريخ النهاية." : "The start date must be before the end date."}
              </p>
            )}
          </div>
        )}

        <div className="px-4 pb-2 pt-4 md:px-6">
          {loading ? (
            <AdminTableSkeleton rows={8} />
          ) : paginatedOrders.length === 0 ? (
            <AdminEmptyState
              title={lang === "ar" ? "لا توجد طلبات مطابقة" : "No matching orders"}
              description={lang === "ar" ? "جرّب تغيير التبويب أو الفلاتر أو عبارة البحث." : "Try a different tab, filter, or search term."}
            />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:hidden">
                {paginatedOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    lang={lang}
                    updating={Boolean(pendingById[order.id])}
                    onStatusChange={handleStatusChange}
                    onOpenDetail={setDetailOrder}
                  />
                ))}
              </div>

              <div className="hidden xl:block">
                <div className="overflow-hidden rounded-[1.6rem] border border-slate-200">
                  <div className="overflow-x-auto">
                    <table className="admin-table w-full min-w-[62rem]">
                      <thead>
                        <tr className="border-b border-slate-100 bg-slate-50/70">
                          <th className={thClass}>{lang === "ar" ? "رقم الطلب" : "Order ID"}</th>
                          <th className={thClass}>{lang === "ar" ? "العميل" : "Customer"}</th>
                          <th className={thClass}>{lang === "ar" ? "المنتجات" : "Items"}</th>
                          <th className={thClass}>{lang === "ar" ? "الحالة" : "Status"}</th>
                          <th className={thClass}>{lang === "ar" ? "الدفع" : "Payment"}</th>
                          <th className={thClass}>{lang === "ar" ? "الإجمالي" : "Total"}</th>
                          <th className={thClass}>{lang === "ar" ? "التاريخ" : "Date"}</th>
                          <th className={thClass}>{lang === "ar" ? "إجراء" : "Action"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedOrders.map((order) => (
                          <OrderTableRow
                            key={order.id}
                            order={order}
                            lang={lang}
                            updating={Boolean(pendingById[order.id])}
                            onStatusChange={handleStatusChange}
                            onVerifyPayment={handleVerifyPayment}
                            onRejectPayment={handleRejectPayment}
                            onOpenDetail={setDetailOrder}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <AdminPaginationBar
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredOrders.length}
          itemsPerPage={ITEMS_PER_PAGE}
          lang={lang}
          onPageChange={setCurrentPage}
        />
      </AdminSectionCard>

      <Dialog open={Boolean(reasonAction)} onOpenChange={(open) => {
        if (!open && !reasonSubmitting) {
          setReasonAction(null);
          setStaffReason("");
          setReasonError("");
        }
      }}>
        <DialogContent className="sm:max-w-lg" dir={lang === "ar" ? "rtl" : "ltr"}>
          <DialogHeader className="pr-8 text-start">
            <DialogTitle className="text-lg font-bold text-slate-900">
              {reasonAction?.action === "cancelled"
                ? (lang === "ar" ? "إلغاء الطلب" : "Cancel order")
                : reasonAction?.action === "pickup_override"
                  ? (lang === "ar" ? "تأكيد الاستلام باستثناء موثّق" : "Audited pickup override")
                  : (lang === "ar" ? "تأكيد التسليم باستثناء موثّق" : "Audited delivery override")}
            </DialogTitle>
            <DialogDescription className="text-start leading-6">
              {reasonAction?.action === "cancelled"
                ? (lang === "ar" ? "اكتب سبب الإلغاء الفعلي. لن يُلغى الطلب حتى تؤكد هذا الإجراء." : "Enter the actual cancellation reason. The order will not be cancelled until you confirm.")
                : reasonAction?.action === "pickup_override"
                  ? (lang === "ar" ? "اشرح كيف تأكدت من استلام السائق للطلب من الصيدلية. لن يتم اختلاق بيانات الموقع أو أوقات الوصول." : "Explain how you verified the driver physically collected the order from the pharmacy. Location and arrival timestamps will not be fabricated.")
                  : (lang === "ar" ? "اشرح كيف تأكدت من تسليم الطلب للعميل. لن يتم اختلاق بيانات الموقع أو أوقات الوصول." : "Explain how you verified delivery to the customer. Location and arrival timestamps will not be fabricated.")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => { event.preventDefault(); void submitReasonAction(); }} className="space-y-4">
            <div>
              <label htmlFor="admin-order-staff-reason" className="mb-2 block text-sm font-semibold text-slate-700">
                {lang === "ar" ? "سبب الموظف (12 حرفاً على الأقل)" : "Staff reason (at least 12 characters)"}
              </label>
              <textarea
                id="admin-order-staff-reason"
                value={staffReason}
                onChange={(event) => { setStaffReason(event.target.value); setReasonError(""); }}
                rows={4}
                maxLength={1000}
                disabled={reasonSubmitting}
                aria-invalid={Boolean(reasonError)}
                aria-describedby={reasonError ? "admin-order-staff-reason-error" : undefined}
                autoFocus
                className="admin-input w-full resize-y rounded-xl border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:ring-teal-500 disabled:opacity-60"
              />
              {reasonError && (
                <p id="admin-order-staff-reason-error" role="alert" className="mt-2 text-sm font-medium text-rose-700">
                  {reasonError}
                </p>
              )}
            </div>
            <DialogFooter className="gap-2">
              <button type="button" disabled={reasonSubmitting} onClick={() => setReasonAction(null)}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                {lang === "ar" ? "رجوع" : "Back"}
              </button>
              <button type="submit" disabled={reasonSubmitting || staffReason.trim().length < 12}
                className={cn("inline-flex h-10 items-center justify-center rounded-xl px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50",
                  reasonAction?.action === "cancelled" ? "bg-rose-600 hover:bg-rose-700" : "bg-teal-700 hover:bg-teal-800")}
              >
                {reasonSubmitting
                  ? (lang === "ar" ? "جارٍ التنفيذ…" : "Working…")
                  : reasonAction?.action === "cancelled"
                    ? (lang === "ar" ? "تأكيد الإلغاء" : "Confirm cancellation")
                    : (lang === "ar" ? "تأكيد الاستثناء" : "Confirm override")}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <OrderDetailDrawer
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        lang={lang}
        order={detailOrder ? toDrawerSummary(detailOrder) : null}
        statusBadge={detailOrder ? (
          <span className={cn("admin-badge", getStatusClasses(detailOrder.status))}>
            <span className={cn("h-1.5 w-1.5 rounded-full", getStatusDot(detailOrder.status))} />
            {getStatusLabel(detailOrder.status, lang)}
          </span>
        ) : null}
        actions={detailOrder ? (
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-[11px] font-black uppercase tracking-widest text-slate-400">
                {lang === "ar" ? "تعيين السائق" : "Driver assignment"}
              </p>
              {rankingLoading && rankedDrivers.length === 0 ? (
                <div className="flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-400">
                  {lang === "ar" ? "جارٍ ترتيب السائقين المتاحين…" : "Ranking available drivers…"}
                </div>
              ) : rankedDrivers.length > 0 ? (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pe-1">
                  {rankedDrivers.map((candidate, index) => {
                    const isRecommended = index === 0;
                    const isSelected = detailOrder.assignedDriverId === candidate.driverUserId;
                    return (
                      <button
                        key={candidate.driverUserId}
                        type="button"
                        disabled={Boolean(pendingById[detailOrder.id]) || !["ready", "driver_assigned", "driver_accepted"].includes(detailOrder.canonicalStatus)}
                        onClick={() => void handleDriverAssignment(candidate.driverUserId)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start transition-colors disabled:opacity-50",
                          isSelected
                            ? "border-emerald-400 bg-emerald-50"
                            : isRecommended
                              ? "border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50"
                              : "border-slate-200 bg-white hover:bg-slate-50",
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-slate-700">{candidate.fullName}</span>
                            {isRecommended && (
                              <span className="shrink-0 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-white">
                                {lang === "ar" ? "موصى به" : "Recommended"}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {candidate.distanceToBranchKm != null
                              ? (lang === "ar" ? `${candidate.distanceToBranchKm.toFixed(1)} كم من الفرع` : `${candidate.distanceToBranchKm.toFixed(1)} km from branch`)
                              : (lang === "ar" ? "الموقع غير متاح" : "Location unavailable")}
                            {" · "}
                            {candidate.activeDeliveries > 0
                              ? (lang === "ar" ? `${candidate.activeDeliveries} توصيلات نشطة` : `${candidate.activeDeliveries} active`)
                              : (lang === "ar" ? "بلا توصيلات نشطة" : "no active deliveries")}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-xs font-black text-slate-600">{candidate.score}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                  {lang === "ar" ? "لا يوجد سائقون متصلون مؤهلون الآن — اختر يدوياً من القائمة الكاملة." : "No eligible online drivers right now — pick manually from the full list."}
                </p>
              )}

              <details className="mt-2">
                <summary className="cursor-pointer text-[11px] font-bold text-slate-400 hover:text-slate-600">
                  {lang === "ar" ? "كل السائقين (يدوي)" : "All drivers (manual)"}
                </summary>
                <select
                  value={detailOrder.assignedDriverId ?? ""}
                  disabled={Boolean(pendingById[detailOrder.id]) || !["ready", "driver_assigned", "driver_accepted"].includes(detailOrder.canonicalStatus)}
                  onChange={(event) => {
                    if (event.target.value) void handleDriverAssignment(event.target.value);
                  }}
                  className="admin-input mt-1.5 h-10 w-full rounded-xl border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700"
                >
                  <option value="">{lang === "ar" ? "اختر سائقاً" : "Select a driver"}</option>
                  {drivers.filter((driver) => driver.is_active).map((driver) => (
                    <option key={driver.id} value={driver.id}>{driver.full_name}</option>
                  ))}
                </select>
              </details>
              <p className="mt-1 text-xs text-slate-500">
                {detailOrder.assignmentStatus === "accepted"
                  ? (lang === "ar" ? "قبل السائق المهمة — تابع التقدم في الخط الزمني أدناه." : "Driver accepted — follow delivery progress in the timeline below.")
                  : detailOrder.assignmentStatus === "offered"
                    ? (lang === "ar" ? "بانتظار قبول السائق." : "Waiting for the driver to accept.")
                    : (lang === "ar" ? "سيظهر قبول السائق وتقدم التوصيل في الخط الزمني." : "Acceptance and delivery progress appear in the timeline.")}
              </p>
              {detailOrder.assignedDriverId && ["driver_assigned", "driver_accepted"].includes(detailOrder.canonicalStatus) && (
                <button type="button" disabled={Boolean(pendingById[detailOrder.id])}
                  onClick={() => void handleDriverUnassignment()}
                  className="mt-2 rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-800 disabled:opacity-50">
                  {lang === "ar" ? "إلغاء تعيين السائق وإعادة التوزيع" : "Unassign driver and return to dispatch"}
                </button>
              )}
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-black uppercase tracking-widest text-slate-400">
                {lang === "ar" ? "تحديث مرحلة الطلب" : "Update order stage"}
              </p>
              <StatusSelect
                order={detailOrder}
                lang={lang}
                role={userRole}
                disabled={Boolean(pendingById[detailOrder.id])}
                onChange={handleStatusChange}
              />
            </div>
          </div>
        ) : null}
      />
    </div>
  );
}
