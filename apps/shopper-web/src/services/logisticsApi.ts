import { logger } from "../lib/logger";
import {
  FunctionsFetchError,
  FunctionsRelayError,
} from "@supabase/supabase-js";
import {
  normalizeOrderStatus,
  type OrderLifecycleStatus,
} from "../app/orders";
import { getSupabaseClient } from "../lib/supabaseClient";
import { notifyDriverAssigned, notifyDriverUnassigned, notifyIssueResolved } from "./orderNotificationsApi";

export type LogisticsRole = "manager" | "pharmacist" | "driver" | "admin" | "customer";
export type LogisticsOrderStatus = OrderLifecycleStatus;

export type LogisticsProfile = {
  id: string;
  full_name: string;
  phone: string | null;
  role: LogisticsRole;
  is_active: boolean;
};

export type LogisticsOrder = {
  id: string;
  external_ref: string | null;
  customer_name: string;
  customer_phone: string;
  customer_address: Record<string, unknown>;
  customer_lat?: number | null;
  customer_lng?: number | null;
  status: LogisticsOrderStatus;
  assigned_driver_id: string | null;
  updated_at: string;
  created_at?: string | null;
  note?: string | null;
  total: number;
  qr_token?: string | null;
  order_items?: Array<{
    product_id: string | null;
    quantity: number | null;
    product_snapshot?: Record<string, unknown> | null;
  }>;
};

export type DriverManifestOrder = LogisticsOrder & {
  qr_token: string;
};

export type ManagedOrder = {
  id: string;
  externalRef: string | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  rawCustomerAddress: Record<string, unknown>;
  customerLat: number | null;
  customerLng: number | null;
  status: LogisticsOrderStatus;
  assignedDriverId: string | null;
  assignedDriver: string;
  orderDate: string;
  updatedAt: string;
  totalPrice: number;
  note: string;
  productCodes: string[];
  qrToken?: string;
};

export type TrackingConnectionState =
  | "token_live"
  | "order_lookup_fallback"
  | "network_fallback";

export type TrackingSnapshot = {
  order: {
    id: string;
    status: LogisticsOrderStatus;
    destination: Record<string, unknown>;
    customer_lat: number | null;
    customer_lng: number | null;
  };
  driver: {
    first_name: string;
    phone: string;
  } | null;
  location: {
    lat: number;
    lng: number;
    captured_at: string;
  } | null;
  connection: {
    state: TrackingConnectionState;
    usedToken: boolean;
    refreshedAt: string;
  };
};

type RawOpsOrderRow = {
  id: string;
  external_ref: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_address: Record<string, unknown> | null;
  customer_lat: number | null;
  customer_lng: number | null;
  status: string | null;
  assigned_driver_id: string | null;
  updated_at: string | null;
  created_at: string | null;
  note: string | null;
  total: number | string | null;
  qr_token?: string | null;
  order_items?: Array<{
    product_id: string | null;
    quantity: number | null;
    product_snapshot?: Record<string, unknown> | null;
  }> | null;
};

export type BatchScanPayload = {
  session_id: string;
  device_id?: string;
  scans: Array<{ code: string; scanned_at?: string }>;
};

export type DriverLocationPayload = {
  driver_id: string;
  order_id: string;
  lat: number;
  lng: number;
  accuracy_meters?: number;
  speed_kmh?: number;
  heading?: number;
  battery_level?: number;
  captured_at?: string;
};

function normalizeNumber(value: number | string | null | undefined): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatAddress(address: Record<string, unknown> | null | undefined): string {
  const candidate = address ?? {};

  if (typeof candidate.formatted === "string" && candidate.formatted.trim()) {
    return candidate.formatted.trim();
  }

  const streetLine =
    typeof candidate.streetLine === "string"
      ? candidate.streetLine.trim()
      : "";
  const city =
    typeof candidate.city === "string"
      ? candidate.city.trim()
      : "";

  return [streetLine, city].filter(Boolean).join(", ");
}

function extractProductCodes(
  orderItems: RawOpsOrderRow["order_items"] | LogisticsOrder["order_items"],
): string[] {
  return (orderItems ?? []).flatMap((item) => {
    const quantity = Math.max(1, item.quantity ?? 1);
    const snapshotCode =
      typeof item.product_snapshot?.code === "string"
        ? item.product_snapshot.code
        : null;
    const code = snapshotCode ?? item.product_id ?? "";

    return code ? Array.from<string>({ length: quantity }).fill(code) : [];
  });
}

function mapRawOrderRow(row: RawOpsOrderRow): LogisticsOrder {
  return {
    id: row.id,
    external_ref: row.external_ref,
    customer_name: row.customer_name ?? "",
    customer_phone: row.customer_phone ?? "",
    customer_address: row.customer_address ?? {},
    customer_lat: row.customer_lat ?? null,
    customer_lng: row.customer_lng ?? null,
    status: normalizeOrderStatus(row.status),
    assigned_driver_id: row.assigned_driver_id,
    updated_at: row.updated_at ?? row.created_at ?? new Date().toISOString(),
    created_at: row.created_at ?? row.updated_at ?? null,
    note: row.note ?? "",
    total: normalizeNumber(row.total),
    qr_token: row.qr_token ?? null,
    order_items: row.order_items ?? [],
  };
}

function mapToManagedOrder(
  order: LogisticsOrder,
  driversById: Map<string, LogisticsProfile>,
): ManagedOrder {
  return {
    id: order.id,
    externalRef: order.external_ref,
    customerName: order.customer_name,
    customerPhone: order.customer_phone,
    customerAddress: formatAddress(order.customer_address),
    rawCustomerAddress: order.customer_address ?? {},
    customerLat: order.customer_lat ?? null,
    customerLng: order.customer_lng ?? null,
    status: normalizeOrderStatus(order.status),
    assignedDriverId: order.assigned_driver_id,
    assignedDriver:
      order.assigned_driver_id
        ? driversById.get(order.assigned_driver_id)?.full_name ?? ""
        : "",
    orderDate: order.created_at ?? order.updated_at,
    updatedAt: order.updated_at,
    totalPrice: normalizeNumber(order.total),
    note: order.note ?? "",
    productCodes: extractProductCodes(order.order_items),
    qrToken: order.qr_token ?? undefined,
  };
}

export async function listOpsOrders() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("orders")
    .select(
      "id, external_ref, customer_name, customer_phone, customer_address, customer_lat, customer_lng, status, assigned_driver_id, updated_at, created_at, note, total, qr_token",
    )
    .order("updated_at", { ascending: false })
    .limit(120);

  if (error) {
    throw new Error(error.message);
  }

  const orders = (data ?? []) as RawOpsOrderRow[];

  // Fetch line items for every order in ONE batched query (not one query per
  // order — that was a real N+1: up to 120 round-trips per board load).
  // Still tolerant of the order_items table being unavailable (404/400 from
  // PostgREST when the table doesn't exist or RLS blocks selects) — without
  // this fallback the whole ops board would fail even though the orders
  // rows themselves are fine.
  const itemsByOrderId = new Map<string, RawOpsOrderRow["order_items"]>();
  if (orders.length > 0) {
    try {
      const { data: items, error: itemsErr } = await supabase
        .from("order_items")
        .select("order_id, product_id, quantity, product_snapshot")
        .in("order_id", orders.map((o) => o.id));
      if (!itemsErr) {
        for (const item of (items ?? []) as Array<{ order_id: string } & NonNullable<RawOpsOrderRow["order_items"]>[number]>) {
          const list = itemsByOrderId.get(item.order_id) ?? [];
          list.push(item);
          itemsByOrderId.set(item.order_id, list);
        }
      }
    } catch {
      // order_items unavailable — orders still render, just without line items.
    }
  }

  const ordersWithItems = orders.map((order) => ({
    ...order,
    order_items: itemsByOrderId.get(order.id) ?? [],
  }));

  return ordersWithItems.map(mapRawOrderRow);
}

export async function listDrivers() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, phone, role, status")
    .eq("role", "driver")
    .order("full_name", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as Array<LogisticsProfile & { status?: string | null }>).map((driver) => ({
    id: driver.id,
    full_name: driver.full_name,
    phone: driver.phone,
    role: driver.role,
    is_active: driver.status ? driver.status === "Active" : true,
  }));
}

export interface RankedDriverCandidate {
  driverUserId: string;
  driverProfileId: string;
  fullName: string;
  phone: string | null;
  vehicleType: string | null;
  rating: number | null;
  distanceToBranchKm: number | null;
  activeDeliveries: number;
  score: number;
}

interface RankedDriverRow {
  driver_user_id: string;
  driver_profile_id: string;
  full_name: string;
  phone: string | null;
  vehicle_type: string | null;
  rating: number | null;
  distance_to_branch_km: number | null;
  active_deliveries: number;
  score: number;
}

/** Ranks online, approved/active drivers for a given order by an
 *  explainable score (distance to the order's real resolved branch,
 *  current active-delivery workload) via rank_available_drivers(). Purely
 *  advisory -- staff still makes the final call through assignDriver()
 *  above; this only replaces the alphabetical dropdown with an informed
 *  one. Empty array (not an error) if the order has no resolved branch or
 *  no driver is currently online/eligible. */
export async function rankAvailableDrivers(orderId: string): Promise<RankedDriverCandidate[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("rank_available_drivers", { p_order_id: orderId });
  if (error) {
    logger.error("[logisticsApi] rank_available_drivers failed:", error.message);
    return [];
  }
  return ((data ?? []) as RankedDriverRow[]).map((row) => ({
    driverUserId: row.driver_user_id,
    driverProfileId: row.driver_profile_id,
    fullName: row.full_name,
    phone: row.phone,
    vehicleType: row.vehicle_type,
    rating: row.rating,
    distanceToBranchKm: row.distance_to_branch_km,
    activeDeliveries: row.active_deliveries,
    score: row.score,
  }));
}

export async function listIntegrationEvents() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("integration_events")
    .select("id, event_type, aggregate_type, aggregate_id, occurred_at, processed_at, error_message")
    .order("occurred_at", { ascending: false })
    .limit(30);

  if (error) {
    throw new Error(error.message);
  }

  return data ?? [];
}

// staffId is no longer used directly -- manual_assign_driver derives the
// acting staff member from auth.uid() itself (the RPC is the authorization
// boundary, so it doesn't trust a client-supplied id) -- kept as a
// parameter so existing call sites don't need to change.
export async function assignDriver(orderId: string, driverId: string | null, _staffId?: string) {
  const supabase = getSupabaseClient();
  let updatedRow: RawOpsOrderRow;

  if (driverId) {
    // Routes through manual_assign_driver -- one atomic transaction that
    // supersedes any currently-open auto-dispatch offer, inserts the new
    // assignment row, sets assigned_driver_id/dispatch_status, and (for a
    // first-time assignment from 'ready') advances the lifecycle status via
    // transition_order -- all under a single order-row lock. Previously
    // this was three separate client round-trips (update, transition_order,
    // insert), which is exactly the gap that let an in-flight automatic
    // offer and a manual override corrupt each other's state.
    const { data, error } = await supabase.rpc("manual_assign_driver", {
      p_order_id: orderId,
      p_driver_id: driverId,
    });
    if (error) throw new Error(error.message);
    updatedRow = data as RawOpsOrderRow;

    const { data: assignmentRow } = await supabase
      .from("delivery_assignments")
      .select("id")
      .eq("order_id", orderId)
      .eq("driver_id", driverId)
      .eq("response_status", "offered")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    notifyDriverAssigned(orderId, driverId, (assignmentRow as { id: string } | null)?.id);
  } else {
    // Unassignment must retire the open offer and reset the order together.
    // A direct order UPDATE left the old assignment actionable.
    const { data, error } = await supabase.rpc("manual_unassign_driver", {
      p_order_id: orderId,
    });
    if (error) throw new Error(error.message);
    updatedRow = data as RawOpsOrderRow;
  }

  // Fetch line items and the driver list so the caller can build a
  // ManagedOrder identical to what updateManagedOrderStatus returns.
  let items: Array<{ product_id: string | null; quantity: number | null; product_snapshot?: Record<string, unknown> | null }> = [];
  try {
    const { data: itemsData } = await supabase
      .from("order_items")
      .select("product_id, quantity, product_snapshot")
      .eq("order_id", orderId);
    items = itemsData ?? [];
  } catch {
    items = [];
  }

  const drivers = await listDrivers();
  const driversById = new Map(drivers.map((d) => [d.id, d]));
  const orderWithItems = { ...updatedRow, order_items: items } as RawOpsOrderRow;
  return mapToManagedOrder(mapRawOrderRow(orderWithItems), driversById);
}

export async function listManagedOrders(options?: {
  role?: LogisticsRole;
  userId?: string;
}): Promise<ManagedOrder[]> {
  const [orders, drivers] = await Promise.all([
    listOpsOrders(),
    listDrivers(),
  ]);

  const driversById = new Map(drivers.map((driver) => [driver.id, driver]));
  const role = options?.role;
  const userId = options?.userId?.trim();

  return orders
    .filter((order) => !(role === "driver" && userId && order.assigned_driver_id !== userId))
    .map((order) => mapToManagedOrder(order, driversById));
}

// updateManagedOrderStatus was removed (2026-09-04): a raw
// `.from("orders").update({ status, ... })` that bypassed transition_order's
// entire state machine and, for "cancelled" specifically, everything
// execute_order_cancellation provides (inventory release, refund tracking,
// audit trail, driver-assignment cleanup, the out_for_delivery block) —
// same class of bug as OrdersManager's status dropdown, fixed separately by
// routing through admin_transition_order. This function had zero live
// callers (its only referrer, googleSheetsApi.ts's updateOrderStatus, itself
// had zero callers — both removed together) — a landmine left in place
// would only invite a future screen to import it and reintroduce the bug.
// Use the narrow admin order actions instead: adjacent preparation changes
// through adminUpdateOrderStatus, audited pickup/delivery overrides, and
// execute_order_cancellation for cancellation.

// Same fix as the native app's listMyManifest (apps/shopper-native/src/
// features/driver/api.ts): filtering orders directly by status IN
// ('ready','picked_up','delivered') missed orders a driver has accepted but
// that are still being prepared — assignment isn't gated on the order
// already being "ready", so an accepted-but-not-ready order was invisible
// here too. Scoped to orders with an ACCEPTED delivery_assignments row for
// this driver, excluding only "cancelled".
export async function listDriverManifest(driverId: string) {
  const supabase = getSupabaseClient();

  const { data: accepted, error: assignmentsError } = await supabase
    .from("delivery_assignments")
    .select("order_id")
    .eq("driver_id", driverId)
    .eq("response_status", "accepted");
  if (assignmentsError) throw new Error(assignmentsError.message);

  const orderIds = Array.from(new Set((accepted ?? []).map((a) => (a as { order_id: string }).order_id)));
  if (orderIds.length === 0) return [];

  const { data, error } = await supabase
    .from("orders")
    .select("id, external_ref, customer_name, customer_phone, customer_address, customer_lat, customer_lng, status, assigned_driver_id, updated_at, created_at, note, total, qr_token")
    .in("id", orderIds)
    .eq("assigned_driver_id", driverId)
    .neq("status", "cancelled")
    .order("updated_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const orders = (data ?? []) as RawOpsOrderRow[];

  // Fetch order items for every order in ONE batched query (not one query
  // per order in the driver's manifest).
  const itemsByOrderId = new Map<string, RawOpsOrderRow["order_items"]>();
  if (orders.length > 0) {
    const { data: items } = await supabase
      .from("order_items")
      .select("order_id, product_id, quantity, product_snapshot")
      .in("order_id", orders.map((o) => o.id));
    for (const item of (items ?? []) as Array<{ order_id: string } & NonNullable<RawOpsOrderRow["order_items"]>[number]>) {
      const list = itemsByOrderId.get(item.order_id) ?? [];
      list.push(item);
      itemsByOrderId.set(item.order_id, list);
    }
  }

  const ordersWithItems = orders.map((order) => ({
    ...order,
    order_items: itemsByOrderId.get(order.id) ?? [],
  }));

  return ordersWithItems.map((row) => {
    const mapped = mapRawOrderRow(row);
    return {
      ...mapped,
      qr_token: mapped.qr_token ?? "",
    };
  });
}

export async function commitDriverBatchScan(payload: BatchScanPayload) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke("driver-batch-scan", {
    body: payload,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as {
    updated: Array<{ order_id: string; status: LogisticsOrderStatus }>;
    rejected: Array<{ code: string; reason: string }>;
  };
}

export async function pushDriverLocation(payload: DriverLocationPayload) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke("driver-location", {
    body: payload,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data as { ok: boolean };
}

async function fetchTrackingSnapshotByOrderId(orderId: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("orders")
    .select("id, status, customer_address, customer_lat, customer_lng")
    .eq("id", orderId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || "Unable to retrieve order tracking information.");
  }

  if (!data) {
    throw new Error("Tracking information is unavailable for this order.");
  }

  return {
    order: {
      id: data.id,
      status: (data.status as LogisticsOrderStatus) ?? "pending",
      destination: data.customer_address ?? {},
      customer_lat: data.customer_lat ?? null,
      customer_lng: data.customer_lng ?? null,
    },
    driver: null,
    location: null,
    connection: {
      state: "order_lookup_fallback" as const,
      usedToken: false,
      refreshedAt: new Date().toISOString(),
    },
  } satisfies TrackingSnapshot;
}

export async function fetchTrackingSnapshot(orderId: string, token: string): Promise<TrackingSnapshot> {
  const supabase = getSupabaseClient();

  if (!token) {
    return fetchTrackingSnapshotByOrderId(orderId);
  }

  try {
    const { data, error } = await supabase.functions.invoke("track-order", {
      body: {
        order_id: orderId,
        token,
      },
    });

    if (error) {
      throw error;
    }

    const payload = data as Omit<TrackingSnapshot, "connection">;
    return {
      ...payload,
      order: {
        ...payload.order,
        status: normalizeOrderStatus(payload.order.status),
      },
      connection: {
        state: "token_live",
        usedToken: true,
        refreshedAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
      const fallback = await fetchTrackingSnapshotByOrderId(orderId);
      return {
        ...fallback,
        connection: {
          state: "network_fallback",
          usedToken: Boolean(token),
          refreshedAt: new Date().toISOString(),
        },
      };
    }

    throw error instanceof Error ? error : new Error("Unable to load tracking details.");
  }
}

// ─── Delivery workflow: assignment ledger + issue reports ────────────────────
// See database/20260708_delivery_assignments_and_issues.sql. orders.assigned_
// driver_id stays the fast "current driver" pointer (unchanged); these tables
// are the audit trail + driver-reported-problem layer behind it.

export type AssignmentResponseStatus = "offered" | "accepted" | "declined" | "superseded" | "completed" | "expired";
export type AssignmentKind = "assigned" | "reassigned";

export type DeliveryAssignment = {
  id: string;
  orderId: string;
  driverId: string;
  assignedBy: string | null;
  assignmentKind: AssignmentKind;
  responseStatus: AssignmentResponseStatus;
  declineReason: string | null;
  offeredAt: string;
  respondedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  arrivedAtPharmacy: string | null;
  arrivedAtCustomer: string | null;
  /** Auto-dispatch offers only (25s waterfall window) -- null for manual assignments, which never expire on their own. */
  expiresAt: string | null;
};

export type DeliveryIssueStatus = "open" | "acknowledged" | "resolved";

export type DeliveryIssue = {
  id: string;
  orderId: string;
  driverId: string;
  reasonCode: string;
  note: string | null;
  status: DeliveryIssueStatus;
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
};

interface RawAssignmentRow {
  id: string;
  order_id: string;
  driver_id: string;
  assigned_by: string | null;
  assignment_kind: AssignmentKind;
  response_status: AssignmentResponseStatus;
  decline_reason: string | null;
  offered_at: string;
  responded_at: string | null;
  picked_up_at: string | null;
  delivered_at: string | null;
  arrived_at_pharmacy: string | null;
  arrived_at_customer: string | null;
  expires_at: string | null;
}

interface RawIssueRow {
  id: string;
  order_id: string;
  driver_id: string;
  reason_code: string;
  note: string | null;
  status: DeliveryIssueStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
}

function mapAssignmentRow(row: RawAssignmentRow): DeliveryAssignment {
  return {
    id: row.id,
    orderId: row.order_id,
    driverId: row.driver_id,
    assignedBy: row.assigned_by,
    assignmentKind: row.assignment_kind,
    responseStatus: row.response_status,
    declineReason: row.decline_reason,
    offeredAt: row.offered_at,
    respondedAt: row.responded_at,
    pickedUpAt: row.picked_up_at,
    deliveredAt: row.delivered_at,
    arrivedAtPharmacy: row.arrived_at_pharmacy,
    arrivedAtCustomer: row.arrived_at_customer,
    expiresAt: row.expires_at,
  };
}

function mapIssueRow(row: RawIssueRow): DeliveryIssue {
  return {
    id: row.id,
    orderId: row.order_id,
    driverId: row.driver_id,
    reasonCode: row.reason_code,
    note: row.note,
    status: row.status,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    resolutionNote: row.resolution_note,
    createdAt: row.created_at,
  };
}

const ASSIGNMENT_COLUMNS =
  "id, order_id, driver_id, assigned_by, assignment_kind, response_status, decline_reason, offered_at, responded_at, picked_up_at, delivered_at, arrived_at_pharmacy, arrived_at_customer, expires_at";
const ISSUE_COLUMNS =
  "id, order_id, driver_id, reason_code, note, status, resolved_by, resolved_at, resolution_note, created_at";

/**
 * Reassign an order to a different driver — now a thin wrapper around
 * manual_assign_driver, the same atomic RPC assignDriver() uses. Previously
 * this superseded the old assignment, inserted the new one, and updated
 * assigned_driver_id as three separate client round-trips; the RPC does all
 * three under one order-row lock, which is what actually makes the "an old
 * offer can never mutate an order after something else has taken its
 * place" invariant hold against a concurrent automatic-dispatch offer.
 */
export async function reassignDriver(
  orderId: string,
  newDriverId: string,
  _staffId: string,
): Promise<ManagedOrder> {
  const supabase = getSupabaseClient();

  const previousOrder = await supabase
    .from("orders")
    .select("assigned_driver_id")
    .eq("id", orderId)
    .maybeSingle();
  const previousDriverId = (previousOrder.data as { assigned_driver_id: string | null } | null)?.assigned_driver_id ?? null;

  const { data: rpcData, error: rpcError } = await supabase.rpc("manual_assign_driver", {
    p_order_id: orderId,
    p_driver_id: newDriverId,
  });
  if (rpcError) throw new Error(rpcError.message);
  const updatedRow = rpcData as RawOpsOrderRow;

  const { data: assignmentRow } = await supabase
    .from("delivery_assignments")
    .select("id")
    .eq("order_id", orderId)
    .eq("driver_id", newDriverId)
    .eq("response_status", "offered")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  notifyDriverAssigned(orderId, newDriverId, (assignmentRow as { id: string } | null)?.id);
  if (previousDriverId && previousDriverId !== newDriverId) {
    notifyDriverUnassigned(orderId, previousDriverId);
  }

  let items: Array<{ product_id: string | null; quantity: number | null; product_snapshot?: Record<string, unknown> | null }> = [];
  try {
    const { data: itemsData } = await supabase
      .from("order_items")
      .select("product_id, quantity, product_snapshot")
      .eq("order_id", orderId);
    items = itemsData ?? [];
  } catch {
    items = [];
  }

  const drivers = await listDrivers();
  const driversById = new Map(drivers.map((d) => [d.id, d]));
  const orderWithItems = { ...updatedRow, order_items: items } as RawOpsOrderRow;
  return mapToManagedOrder(mapRawOrderRow(orderWithItems), driversById);
}

/** Full assignment history for one order (offer → accept/decline →
 * reassignment chain), newest first — for an order-detail audit view. */
export async function listAssignmentHistory(orderId: string): Promise<DeliveryAssignment[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("delivery_assignments")
    .select(ASSIGNMENT_COLUMNS)
    .eq("order_id", orderId)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as RawAssignmentRow[]).map(mapAssignmentRow);
}

/** Every currently-open assignment (offered or accepted) across all orders —
 * ONE query powering every elapsed-time badge in the Ops Hub, not N+1. */
export async function listOpenAssignments(): Promise<DeliveryAssignment[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("delivery_assignments")
    .select(ASSIGNMENT_COLUMNS)
    .in("response_status", ["offered", "accepted"])
    .order("offered_at", { ascending: true });

  if (error) throw new Error(error.message);
  return ((data ?? []) as RawAssignmentRow[]).map(mapAssignmentRow);
}

/** Open (unresolved) delivery issues for the Ops Hub's issues panel. */
export async function listOpenIssues(): Promise<DeliveryIssue[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("delivery_issues")
    .select(ISSUE_COLUMNS)
    .in("status", ["open", "acknowledged"])
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as RawIssueRow[]).map(mapIssueRow);
}

/** Mark a delivery issue resolved and notify the reporting driver. */
export async function resolveIssue(
  issueId: string,
  staffId: string,
  resolutionNote?: string,
): Promise<DeliveryIssue> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("delivery_issues")
    .update({
      status: "resolved",
      resolved_by: staffId,
      resolved_at: new Date().toISOString(),
      resolution_note: resolutionNote ?? null,
    })
    .eq("id", issueId)
    .select(ISSUE_COLUMNS);

  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error("Issue resolution was not applied. Check that your role can update delivery_issues (RLS).");
  }

  const resolved = mapIssueRow(data[0] as RawIssueRow);
  notifyIssueResolved(resolved.orderId, resolved.driverId);
  return resolved;
}
