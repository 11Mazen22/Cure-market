import type { Order, OrderStatus } from "@/stores/orders";
import type { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

type StatusVariant = "success" | "warning" | "brand" | "error" | "neutral";
type IconName = ComponentProps<typeof Ionicons>["name"];

export interface TimelineStep {
  key: string;
  labelKey: string;
  done: boolean;
  state: "completed" | "current" | "upcoming" | "failed";
  icon: IconName;
}

export const ORDER_STATUS_META: Record<OrderStatus, { labelKey: string; variant: StatusVariant; icon: IconName }> = {
  pending:          { labelKey: "orders.pending", variant: "warning", icon: "time-outline" },
  pending_payment:  { labelKey: "orders.pendingPayment", variant: "warning", icon: "card-outline" },
  confirmed:        { labelKey: "orders.confirmed", variant: "warning", icon: "checkmark-circle-outline" },
  verification:     { labelKey: "orders.processing", variant: "brand", icon: "shield-checkmark-outline" },
  payment_pending:  { labelKey: "orders.pendingPayment", variant: "warning", icon: "card-outline" },
  payment_approved: { labelKey: "orders.processing", variant: "brand", icon: "checkmark-circle-outline" },
  processing:       { labelKey: "orders.processing", variant: "brand", icon: "refresh-outline" },
  preparing:        { labelKey: "order.statusPreparing", variant: "brand", icon: "refresh-outline" },
  ready:            { labelKey: "order.statusReady", variant: "brand", icon: "cube-outline" },
  driver_assigned:  { labelKey: "order.statusDriverAssigned", variant: "brand", icon: "bicycle-outline" },
  driver_accepted:  { labelKey: "order.statusDriverAssigned", variant: "brand", icon: "bicycle-outline" },
  out_for_delivery: { labelKey: "order.statusOutForDelivery", variant: "brand", icon: "bicycle-outline" },
  shipped:          { labelKey: "order.statusOutForDelivery", variant: "brand", icon: "bicycle-outline" },
  picked_up:        { labelKey: "order.statusOutForDelivery", variant: "brand", icon: "bicycle-outline" },
  delivered:        { labelKey: "orders.delivered", variant: "success", icon: "checkmark-circle-outline" },
  cancelled:        { labelKey: "orders.cancelled", variant: "error", icon: "close-circle-outline" },
  archived:         { labelKey: "pharmacist.statusArchived", variant: "neutral", icon: "archive-outline" },
};

/** A payment review failure is a recoverable payment state, not progress toward preparation. */
export function getOrderStatusMeta(order: Pick<Order, "status" | "paymentMethod" | "paymentStatus">) {
  if (order.status !== "cancelled" && order.status !== "delivered" &&
      order.paymentMethod !== "cod" &&
      ["failed", "rejected"].includes(order.paymentStatus) &&
      ["pending_payment", "payment_pending", "verification"].includes(order.status)) {
    return { labelKey: "orders.paymentStatusFailed", variant: "error" as const, icon: "close-circle-outline" as const };
  }
  return ORDER_STATUS_META[order.status] ?? ORDER_STATUS_META.pending;
}

/** Accept both the deployed RPC's English reasons and the proposed stable codes. */
export function returnEligibilityReasonKey(reason: string | null | undefined): string {
  const legacy: Record<string, string> = {
    "Order must be delivered to be returned": "ORDER_NOT_DELIVERED",
    "Delivery timestamp is missing": "DELIVERY_TIME_MISSING",
    "Order not found": "ORDER_NOT_FOUND",
    "Fully returned or requested": "QUANTITY_ALREADY_REQUESTED",
    "Prescription items cannot be returned (requires support review)": "PRESCRIPTION_REVIEW_REQUIRED",
  };
  const value = reason ?? "";
  return value.startsWith("Return window") ? "RETURN_WINDOW_EXPIRED" : (legacy[value] ?? value) || "UNKNOWN";
}

/** Stages reflect persisted order statuses; assignment is not yet dispatch. */
export function buildTimeline(order: Order): TimelineStep[] {
  const isManual = Boolean(order.paymentMethod && order.paymentMethod !== "cod");
  const s = order.status;
  const ps = order.paymentStatus;
  const step = (key: string, labelKey: string, state: TimelineStep["state"], icon: IconName): TimelineStep =>
    ({ key, labelKey, state, done: state === "completed", icon });
  const base: TimelineStep[] = [step("placed", "orders.stepPlaced", "completed", "bag-check-outline")];
  if (s === "cancelled") {
    return [base[0], step("cancelled_status", "orders.stepCancelled", "completed", "close-circle-outline")];
  }
  if (s === "archived") {
    return [base[0], step("archived_status", "pharmacist.statusArchived", "completed", "archive-outline")];
  }
  if (isManual) {
    const uploaded = ["pending_verification", "verified", "paid", "failed", "rejected"].includes(ps);
    const verified = ["verified", "paid"].includes(ps);
    const failed = ["failed", "rejected"].includes(ps);
    base.push(
      step("payment_uploaded", "orders.stepPaymentUploaded", uploaded ? "completed" : "current", "cloud-upload-outline"),
      step("payment_verified", failed ? "orders.paymentStatusFailed" : "orders.stepPaymentVerified", failed ? "failed" : verified ? "completed" : uploaded ? "current" : "upcoming", "shield-checkmark-outline"),
    );
    // A rejected proof can be replaced. Until it is, no fulfillment milestone
    // is presented as active; the server remains the authority for retry.
    if (failed && ["pending_payment", "payment_pending", "verification"].includes(s)) return base;
  }
  const preparedStates = ["preparing", "ready", "driver_assigned", "driver_accepted", "out_for_delivery", "shipped", "picked_up", "delivered"];
  const readyStates = ["ready", "driver_assigned", "driver_accepted", "out_for_delivery", "shipped", "picked_up", "delivered"];
  const assignedStates = ["driver_assigned", "driver_accepted", "out_for_delivery", "shipped", "picked_up", "delivered"];
  const underwayStates = ["out_for_delivery", "shipped", "picked_up", "delivered"];
  base.push(
    step("preparing", "orders.stepProcessing", s === "preparing" ? "current" : preparedStates.includes(s) ? "completed" : "upcoming", "cube-outline"),
    step("ready", "order.statusReady", s === "ready" ? "current" : readyStates.includes(s) ? "completed" : "upcoming", "checkmark-done-outline"),
    step("assigned", "order.statusDriverAssigned", ["driver_assigned", "driver_accepted"].includes(s) ? "current" : assignedStates.includes(s) ? "completed" : "upcoming", "bicycle-outline"),
    step("underway", "order.statusOutForDelivery", ["out_for_delivery", "shipped", "picked_up"].includes(s) ? "current" : underwayStates.includes(s) ? "completed" : "upcoming", "navigate-outline"),
    step("delivered", "orders.stepDelivered", s === "delivered" ? "completed" : "upcoming", "checkmark-circle-outline"),
  );
  return base;
}
