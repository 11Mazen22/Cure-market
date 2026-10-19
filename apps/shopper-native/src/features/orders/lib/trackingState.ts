/** Presentation phases derived only from persisted order states. */
export const TRACKING_PHASES = [
  "placed",
  "preparing",
  "ready",
  "assigned",
  "on_the_way",
  "delivered",
] as const;

export type TrackingPhase = typeof TRACKING_PHASES[number] | "cancelled" | "archived";

const OPEN_ORDER_STATUSES = new Set([
  "pending", "pending_payment", "payment_pending", "confirmed", "verification",
  "payment_approved", "processing", "preparing", "packed", "ready_for_pickup",
  "ready", "driver_assigned", "driver_accepted", "out_for_delivery",
  "shipped", "picked_up", "on_the_way",
]);

export function isOpenOrderStatus(status: string): boolean {
  return OPEN_ORDER_STATUSES.has(status);
}

export function trackingPhaseForStatus(status: string): TrackingPhase {
  switch (status) {
    case "processing":
    case "preparing": return "preparing";
    case "packed":
    case "ready_for_pickup":
    case "ready": return "ready";
    case "driver_assigned":
    case "driver_accepted": return "assigned";
    case "shipped":
    case "picked_up":
    case "on_the_way":
    case "out_for_delivery": return "on_the_way";
    case "delivered": return "delivered";
    case "cancelled": return "cancelled";
    case "archived": return "archived";
    default: return "placed";
  }
}

export function isLiveDriverLocation(
  capturedAt: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!capturedAt) return false;
  const age = now - Date.parse(capturedAt);
  return Number.isFinite(age) && age >= -30_000 && age <= 90_000;
}
