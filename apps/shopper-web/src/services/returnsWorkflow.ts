/**
 * Pure returns-workflow rules shared by the admin returns manager and its
 * tests. The authoritative state machine lives in the database
 * (`transition_return_status`) and the `process-return` Edge Function — this
 * module only decides which *staff* actions make sense for the current status
 * and staff role, so the UI never offers an action the server would reject.
 *
 * Keep `RETURN_ACTION_NEXT_STATUS` in sync with `process-return` (v8):
 * each action maps to exactly one next status passed to the RPC.
 */

export const RETURN_STATUSES = [
  "REQUESTED",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
  "AWAITING_PICKUP",
  "DRIVER_ASSIGNED",
  "PICKUP_IN_PROGRESS",
  "PICKUP_FAILED",
  "PICKED_UP",
  "RETURN_IN_TRANSIT",
  "RECEIVED",
  "INSPECTION",
  "RETURN_REJECTED",
  "APPROVED_FOR_REFUND",
  "REFUND_PENDING",
  "COMPLETED",
] as const;

export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export type ReturnStaffRole = "admin" | "manager" | "pharmacist";

export type ReturnStaffAction =
  | "approve_request"
  | "reject_request"
  | "assign_driver"
  | "receive_pharmacy"
  | "start_inspection"
  | "complete_inspection"
  | "approve_refund"
  | "complete_refund";

export const RETURN_ACTION_NEXT_STATUS: Record<ReturnStaffAction, ReturnStatus> = {
  approve_request: "APPROVED",
  reject_request: "REJECTED",
  assign_driver: "DRIVER_ASSIGNED",
  receive_pharmacy: "RECEIVED",
  start_inspection: "INSPECTION",
  complete_inspection: "APPROVED_FOR_REFUND",
  approve_refund: "REFUND_PENDING",
  complete_refund: "COMPLETED",
};

const ACTION_SOURCE_STATUSES: Record<ReturnStaffAction, ReturnStatus[]> = {
  approve_request: ["REQUESTED", "UNDER_REVIEW"],
  reject_request: ["REQUESTED", "UNDER_REVIEW"],
  assign_driver: ["APPROVED", "AWAITING_PICKUP"],
  receive_pharmacy: ["PICKED_UP", "RETURN_IN_TRANSIT"],
  start_inspection: ["RECEIVED"],
  complete_inspection: ["INSPECTION"],
  approve_refund: ["APPROVED_FOR_REFUND"],
  complete_refund: ["REFUND_PENDING"],
};

/**
 * Pharmacists own the clinical/inspection side; request decisions and driver
 * assignment stay with admin/manager. (The server permits every staff role to
 * call these actions — this split is the operational policy used by the web
 * console, matching the native pharmacist toolset.)
 */
const PHARMACIST_ACTIONS: ReadonlySet<ReturnStaffAction> = new Set([
  "receive_pharmacy",
  "start_inspection",
  "complete_inspection",
  "approve_refund",
  "complete_refund",
]);

export function allowedStaffActions(status: string, role: ReturnStaffRole): ReturnStaffAction[] {
  const normalized = (status ?? "").toUpperCase();
  return (Object.keys(ACTION_SOURCE_STATUSES) as ReturnStaffAction[]).filter((action) => {
    if (!(ACTION_SOURCE_STATUSES[action] as readonly string[]).includes(normalized)) return false;
    if (role === "pharmacist" && !PHARMACIST_ACTIONS.has(action)) return false;
    return true;
  });
}

/** Actions whose outcome is consequential enough to require an explicit confirm. */
export function requiresConfirmation(action: ReturnStaffAction): boolean {
  return action === "approve_request" || action === "reject_request"
    || action === "approve_refund" || action === "complete_refund";
}

/** The server requires a stated reason for rejections; the UI mirrors that. */
export function requiresReason(action: ReturnStaffAction): boolean {
  return action === "reject_request";
}

export type ReturnBucket = "active" | "inspection" | "refund" | "closed";

const BUCKET_BY_STATUS: Record<ReturnStatus, ReturnBucket> = {
  REQUESTED: "active",
  UNDER_REVIEW: "active",
  APPROVED: "active",
  REJECTED: "closed",
  AWAITING_PICKUP: "active",
  DRIVER_ASSIGNED: "active",
  PICKUP_IN_PROGRESS: "active",
  PICKUP_FAILED: "closed",
  PICKED_UP: "active",
  RETURN_IN_TRANSIT: "active",
  RECEIVED: "inspection",
  INSPECTION: "inspection",
  RETURN_REJECTED: "closed",
  APPROVED_FOR_REFUND: "refund",
  REFUND_PENDING: "refund",
  COMPLETED: "closed",
};

export function returnStatusBucket(status: string): ReturnBucket {
  return BUCKET_BY_STATUS[(status ?? "").toUpperCase() as ReturnStatus] ?? "active";
}

/** Status lists used to filter each operational tab (null = no filter). */
export const RETURN_BUCKET_STATUSES: Record<ReturnBucket | "all", ReturnStatus[] | null> = {
  active: RETURN_STATUSES.filter((status) => BUCKET_BY_STATUS[status] === "active"),
  inspection: RETURN_STATUSES.filter((status) => BUCKET_BY_STATUS[status] === "inspection"),
  refund: RETURN_STATUSES.filter((status) => BUCKET_BY_STATUS[status] === "refund"),
  closed: RETURN_STATUSES.filter((status) => BUCKET_BY_STATUS[status] === "closed"),
  all: null,
};

/** Dispositions offered by the web inspection form (same set as the native one). */
export const INSPECTION_DISPOSITIONS = ["PENDING_INSPECTION", "RESTOCK", "DAMAGED", "EXPIRED"] as const;
export type InspectionDisposition = (typeof INSPECTION_DISPOSITIONS)[number];
