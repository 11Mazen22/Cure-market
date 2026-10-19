/**
 * statusMap — Order Status → Display Token Mapper (V3)
 *
 * Resolves an order status string into a display-ready object containing:
 *   label  — localised human-readable string (via i18n TFunction)
 *   tone   — semantic colour role consumed by TodayCare and order screens
 *   icon   — Ionicons icon name reflecting the order lifecycle stage
 *
 * Why a separate mapper (not inline in the component)?
 * ─────────────────────────────────────────────────────
 * Keeps the component layer free of status logic.  New statuses only need
 * a single entry here; the UI automatically inherits the right colour + icon.
 *
 * TFunction overload:
 *   mapOrderStatus(status, t)   — localised label (primary usage)
 *   mapOrderStatus(status)      — English fallback label (legacy / tests)
 */

import type { TFunction } from "i18next";

// ─── Types ────────────────────────────────────────────────────────────────────

export type OrderTone =
  | "neutral"
  | "info"
  | "brand"
  | "success"
  | "warning"
  | "error";

type IoniconsName =
  | "checkmark-circle"
  | "checkmark-circle-outline"
  | "bicycle"
  | "cube-outline"
  | "hourglass-outline"
  | "time-outline"
  | "close-circle"
  | "alert-circle"
  | "refresh-circle"
  | "bag-check-outline"
  | "receipt-outline";

export interface OrderStatusView {
  label: string;
  tone:  OrderTone;
  icon:  IoniconsName;
}

// ─── Status definitions ───────────────────────────────────────────────────────

const STATUS_MAP: Record<
  string,
  { fallback: string; tone: OrderTone; icon: IoniconsName }
> = {
  delivered: {
    fallback: "Delivered",
    tone:     "success",
    icon:     "checkmark-circle",
  },
  completed: {
    fallback: "Completed",
    tone:     "success",
    icon:     "bag-check-outline",
  },
  out_for_delivery: {
    fallback: "Out for Delivery",
    tone:     "brand",
    icon:     "bicycle",
  },
  driver_assigned: {
    fallback: "Driver Assigned",
    tone:     "brand",
    icon:     "bicycle",
  },
  driver_accepted: {
    fallback: "Driver Accepted",
    tone:     "brand",
    icon:     "bicycle",
  },
  on_the_way: {
    fallback: "On the Way",
    tone:     "brand",
    icon:     "bicycle",
  },
  shipped: {
    fallback: "Shipped",
    tone:     "info",
    icon:     "bicycle",
  },
  processing: {
    fallback: "Processing",
    tone:     "info",
    icon:     "hourglass-outline",
  },
  confirmed: {
    fallback: "Confirmed",
    tone:     "info",
    icon:     "cube-outline",
  },
  verification: {
    fallback: "Verification",
    tone:     "warning",
    icon:     "hourglass-outline",
  },
  payment_approved: {
    fallback: "Payment Approved",
    tone:     "success",
    icon:     "checkmark-circle",
  },
  preparing: {
    fallback: "Preparing",
    tone:     "info",
    icon:     "hourglass-outline",
  },
  packed: {
    fallback: "Packed",
    tone:     "info",
    icon:     "cube-outline",
  },
  ready: {
    fallback: "Ready for Pickup",
    tone:     "brand",
    icon:     "bag-check-outline",
  },
  ready_for_pickup: {
    fallback: "Ready for Pickup",
    tone:     "brand",
    icon:     "bag-check-outline",
  },
  picked_up: {
    fallback: "Out for Delivery",
    tone:     "brand",
    icon:     "bicycle",
  },
  pending: {
    fallback: "Pending",
    tone:     "warning",
    icon:     "time-outline",
  },
  pending_payment: {
    fallback: "Payment Pending",
    tone:     "warning",
    icon:     "time-outline",
  },
  payment_pending: {
    fallback: "Payment Pending",
    tone:     "warning",
    icon:     "time-outline",
  },
  cancelled: {
    fallback: "Cancelled",
    tone:     "error",
    icon:     "close-circle",
  },
  failed: {
    fallback: "Failed",
    tone:     "error",
    icon:     "alert-circle",
  },
  refunded: {
    fallback: "Refunded",
    tone:     "neutral",
    icon:     "refresh-circle",
  },
  archived: {
    fallback: "Archived",
    tone:     "neutral",
    icon:     "receipt-outline",
  },
};

const UNKNOWN_VIEW = {
  tone: "neutral" as OrderTone,
  icon: "receipt-outline" as IoniconsName,
};

const STATUS_I18N_KEY: Record<string, string> = {
  delivered:         "order.statusDelivered",
  completed:         "order.statusDelivered",
  out_for_delivery:  "order.statusOutForDelivery",
  driver_assigned:   "order.statusDriverAssigned",
  driver_accepted:   "pharmacist.statusDriverAccepted",
  on_the_way:        "order.statusOutForDelivery",
  shipped:           "order.statusOutForDelivery",
  processing:        "order.statusPreparing",
  preparing:         "order.statusPreparing",
  confirmed:         "order.statusConfirmed",
  verification:      "pharmacist.statusVerification",
  payment_approved:  "pharmacist.statusPaymentApproved",
  packed:            "order.statusReady",
  ready:             "order.statusReady",
  ready_for_pickup:  "order.statusReady",
  picked_up:         "order.statusOutForDelivery",
  pending:           "pharmacist.statusPending",
  pending_payment:   "pharmacist.statusPaymentPending",
  payment_pending:   "pharmacist.statusPaymentPending",
  cancelled:         "pharmacist.statusCancelled",
  failed:            "orders.paymentStatusFailed",
  refunded:          "orders.statusRefunded",
  // archived is reachable from EITHER delivered or cancelled
  // (transition_order's graph: `status IN ('delivered','cancelled') AND
  // p_next_status = 'archived'`), so it must not claim "Delivered" — a
  // cancelled-then-archived order was showing that label, which is simply
  // false for an order the customer knows was cancelled.
  // orders.statusArchived already exists and is used correctly by the
  // pharmacist app's own OrderStatusChip; this just needed to point at it
  // instead of borrowing statusDelivered's key.
  archived:          "pharmacist.statusArchived",
};

export function mapOrderStatus(
  status: string,
  t?: TFunction,
): OrderStatusView {
  const norm = (status ?? "").toLowerCase().replace(/\s+/g, "_");
  const def  = STATUS_MAP[norm];

  if (!def) {
    return {
      label: t ? t("orders.statusUnknown", { defaultValue: status }) : status,
      ...UNKNOWN_VIEW,
    };
  }

  const i18nKey = STATUS_I18N_KEY[norm];
  const label =
    t && i18nKey
      ? t(i18nKey, { defaultValue: def.fallback })
      : def.fallback;

  return {
    label,
    tone: def.tone,
    icon: def.icon,
  };
}
