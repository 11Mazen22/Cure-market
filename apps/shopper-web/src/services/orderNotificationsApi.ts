import { logger } from "../lib/logger";
/**
 * orderNotificationsApi.ts — automated customer/driver notifications for
 * order & delivery lifecycle events.
 *
 * This code intentionally mirrors the canonical lifecycle contract in
 * packages/contracts/src/orderStatus.ts and the database migration at
 * supabase/migrations/20260715150000_canonical_order_lifecycle.sql.
 * Legacy status words such as "processing" and "shipped" are only accepted as
 * read-only aliases for older rows; all new notification events and order writes
 * must use the canonical state names.
 */

import { normalizeOrderStatus } from "@pharmacy/contracts";
import { getSupabaseClient } from "../lib/supabaseClient";

type OrderNotifBucket =
  | "payment_approved"
  | "preparing"
  | "ready"
  | "driver_assigned"
  | "driver_accepted"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";

const ORDER_NOTIFICATION_EVENT_MATRIX: Record<OrderNotifBucket, { title: string; body: string }> = {
  payment_approved: {
    title: "تم اعتماد الدفع",
    body: "تمت الموافقة على الدفع وسيبدأ تجهيز طلبك قريبًا.",
  },
  preparing: {
    title: "طلبك قيد التجهيز",
    body: "بدأنا في تجهيز طلبك وسيتم إرساله قريبًا.",
  },
  ready: {
    title: "طلبك جاهز للاستلام",
    body: "تم تجهيز طلبك وانتظار السائق. يمكنك متابعة حالته من صفحة الطلب.",
  },
  driver_assigned: {
    title: "تم تعيين سائق",
    body: "تم تعيين سائق لتوصيل طلبك. سيتم تحديث حالته فور قبوله.",
  },
  driver_accepted: {
    title: "استلم السائق الطلب",
    body: "قام السائق بقبول الطلب وهو في طريقه إلى الصيدلية.",
  },
  out_for_delivery: {
    title: "طلبك في الطريق إليك",
    body: "انطلق طلبك للتوصيل. تابع حالته من صفحة الطلب.",
  },
  delivered: {
    title: "تم توصيل طلبك",
    body: "نتمنى أن تكون قد استلمت طلبك بحالة جيدة.",
  },
  cancelled: {
    title: "تم إلغاء طلبك",
    body: "تم إلغاء الطلب. تواصل معنا إذا كان لديك أي استفسار.",
  },
};

function classifyOrderStatus(status: string): OrderNotifBucket | null {
  const normalized = normalizeOrderStatus(status);

  switch (normalized) {
    case "payment_approved":
      return "payment_approved";
    case "preparing":
      return "preparing";
    case "ready":
      return "ready";
    case "driver_assigned":
      return "driver_assigned";
    case "driver_accepted":
      return "driver_accepted";
    case "out_for_delivery":
      return "out_for_delivery";
    case "delivered":
      return "delivered";
    case "cancelled":
      return "cancelled";
    default:
      return null;
  }
}

async function fetchOrderUserId(orderId: string): Promise<string | null> {
  const { data } = await getSupabaseClient()
    .from("orders")
    .select("user_id")
    .eq("id", orderId)
    .maybeSingle();
  return (data as { user_id: string | null } | null)?.user_id ?? null;
}

async function insertNotification(params: {
  userId: string;
  title: string;
  body: string;
  actionUrl: string;
  data: Record<string, unknown>;
  idempotencyKey: string;
}): Promise<void> {
  // Routes through a SECURITY DEFINER RPC rather than a plain client-side
  // .insert() — every caller here is staff (admin/manager) writing a
  // notification for a DIFFERENT user (the customer or driver), and the
  // raw RLS policy meant to allow that ("Admins can insert notifications
  // for any user") does not fire correctly in practice: its in-policy
  // EXISTS subquery against profiles is evaluated under the caller's own
  // (non-bypassing) context and was confirmed, via direct simulation, to
  // reject the insert even for a genuine admin. insert_staff_notification
  // (database/20260710_fix_staff_notification_insert.sql) sidesteps this
  // by checking permission via the already-proven public.is_manager() and
  // performing the insert as the function owner.
  const { error } = await getSupabaseClient().rpc(
    "enqueue_notification",
    {
      p_recipient_id: params.userId,
      p_event_type: "order",
      p_category: "order_updates",
      p_title: params.title,
      p_body: params.body,
      p_data: params.data,
      p_action_url: params.actionUrl,
      p_idempotency_key: params.idempotencyKey,
    },
  );
  if (error) {
    throw error;
  }
  return;
  /*
  // Legacy browser sender retained temporarily for source compatibility;
  // unreachable by design and will be removed with the next web cleanup.
  const notificationId: string | null = null;
  const inserted = notificationId ? { id: notificationId as string } : null;

  // Forward to the OS notification tray. This used to only happen for
  // admin-composed broadcasts (NotificationsManager) — every automated
  // trigger below only wrote a DB row, invisible unless the app was already
  // open. Routing all of them through this one shared insertNotification()
  // chokepoint means fixing it here covers all six call sites at once.
  //
  // notification_id rides along so the native tap handler can mark this
  // exact row read without an extra round-trip to look it up.
  try {
    await sendExpoPushToUser(params.userId, {
      title: params.title,
      body: params.body,
      data: {
        ...params.data,
        action_url: params.actionUrl,
        notification_id: (inserted as { id?: string } | null)?.id,
      },
    });
  } catch (err) {
    logger.error("[orderNotificationsApi] push forward failed:", err);
  }
  */
}

/** Best-effort: notify the customer their order's status changed. No-op for
 * internal-only statuses (pending, ready, etc.) or orders with no user_id. */
export function notifyOrderStatusChange(orderId: string, status: string): void {
  const bucket = classifyOrderStatus(status);
  if (!bucket) return;

  void (async () => {
    try {
      const userId = await fetchOrderUserId(orderId);
      if (!userId) return;

      const copy = ORDER_NOTIFICATION_EVENT_MATRIX[bucket];
      await insertNotification({
        userId,
        title: copy.title,
        body: copy.body,
        actionUrl: `/order/${orderId}`,
        data: { kind: "order_status", status: bucket, orderId },
        idempotencyKey: `order:${orderId}:status:${bucket}`,
      });
    } catch (err) {
      logger.error("[orderNotificationsApi] notifyOrderStatusChange failed:", err);
    }
  })();
}

/** Best-effort: notify the customer their manual-payment proof was reviewed. */
export function notifyPaymentStatusChange(
  orderId: string,
  decision: "verified" | "rejected",
  reason?: string,
): void {
  void (async () => {
    try {
      const userId = await fetchOrderUserId(orderId);
      if (!userId) return;

      const title = decision === "verified" ? "تم تأكيد الدفع" : "مشكلة في عملية الدفع";
      const body = decision === "verified"
        ? "تم التحقق من عملية الدفع الخاصة بطلبك بنجاح."
        : (reason?.trim() || "تعذّر التحقق من إثبات الدفع. يرجى إعادة رفع الإيصال أو التواصل معنا.");

      await insertNotification({
        userId,
        title,
        body,
        actionUrl: `/order/${orderId}`,
        data: { kind: "payment_status", decision, orderId },
        idempotencyKey: `order:${orderId}:payment:${decision}`,
      });
    } catch (err) {
      logger.error("[orderNotificationsApi] notifyPaymentStatusChange failed:", err);
    }
  })();
}

/** Best-effort: notify the assigned driver they have a new delivery.
 * Drivers are profiles (auth users) with role='driver', so driverId IS a
 * notifications.user_id — same table, same realtime channel as customers. */
export function notifyDriverAssigned(orderId: string, driverId: string, assignmentId?: string): void {
  void (async () => {
    try {
      await insertNotification({
        userId: driverId,
        title: "تم تعيين طلب جديد لك",
        body: "تم تعيينك لتوصيل طلب جديد. راجع قائمة المهام الخاصة بك.",
        // Native app route group (app/(driver)/) — the richer driver
        // experience drivers actually use day-to-day; expo-router resolves
        // this route-group path the same way Redirect href="/(tabs)" does
        // elsewhere in that app. The legacy web driver tool at /driver has
        // no notification bell of its own, so nothing there consumes this.
        // Deep-links straight to the specific offer (accept/decline) when
        // the caller has the new assignment's id; falls back to the offers
        // list (not the bare dashboard) so tapping still lands somewhere
        // actionable rather than requiring the driver to notice and tap
        // into the Offers tab themselves.
        actionUrl: assignmentId ? `/(driver)/offer/${assignmentId}` : "/(driver)/offers",
        data: { kind: "driver_assignment", orderId, assignmentId },
        idempotencyKey: `order:${orderId}:driver:${driverId}:assigned`,
      });
    } catch (err) {
      logger.error("[orderNotificationsApi] notifyDriverAssigned failed:", err);
    }
  })();
}

/** Best-effort: notify a driver that an order they had (or were offered) has
 * been reassigned to someone else — fires when staff manually reassigns. */
export function notifyDriverUnassigned(orderId: string, previousDriverId: string): void {
  void (async () => {
    try {
      await insertNotification({
        userId: previousDriverId,
        title: "تم سحب طلب منك",
        body: "تم إسناد هذا الطلب لسائق آخر. يمكنك متابعة باقي مهامك.",
        // Native app route group (app/(driver)/) — the richer driver
        // experience drivers actually use day-to-day; expo-router resolves
        // this route-group path the same way Redirect href="/(tabs)" does
        // elsewhere in that app. The legacy web driver tool at /driver has
        // no notification bell of its own, so nothing there consumes this.
        actionUrl: "/(driver)",
        data: { kind: "driver_unassigned", orderId },
        idempotencyKey: `order:${orderId}:driver:${previousDriverId}:unassigned`,
      });
    } catch (err) {
      logger.error("[orderNotificationsApi] notifyDriverUnassigned failed:", err);
    }
  })();
}

/** Best-effort: notify a driver that staff reviewed the delivery issue they
 * reported. */
export function notifyIssueResolved(orderId: string, driverId: string): void {
  void (async () => {
    try {
      await insertNotification({
        userId: driverId,
        title: "تم مراجعة المشكلة المُبلغ عنها",
        body: "راجع فريق العمليات مشكلتك الخاصة بالطلب. تحقق من التفاصيل.",
        // Native app route group (app/(driver)/) — the richer driver
        // experience drivers actually use day-to-day; expo-router resolves
        // this route-group path the same way Redirect href="/(tabs)" does
        // elsewhere in that app. The legacy web driver tool at /driver has
        // no notification bell of its own, so nothing there consumes this.
        actionUrl: "/(driver)",
        data: { kind: "issue_resolved", orderId },
        idempotencyKey: `order:${orderId}:driver:${driverId}:issue-resolved`,
      });
    } catch (err) {
      logger.error("[orderNotificationsApi] notifyIssueResolved failed:", err);
    }
  })();
}
