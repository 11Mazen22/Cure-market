import type { Order } from "@/stores/orders";
import { buildTimeline, getOrderStatusMeta, ORDER_STATUS_META, returnEligibilityReasonKey } from "../orderDetailJourney";

function order(status: Order["status"], paymentMethod = "cod"): Order {
  return { status, paymentMethod, paymentStatus: "pending" } as Order;
}

describe("customer order journey", () => {
  it("localizes both deployed and forward-migration return reasons", () => {
    expect(returnEligibilityReasonKey("Fully returned or requested")).toBe("QUANTITY_ALREADY_REQUESTED");
    expect(returnEligibilityReasonKey("Return window (14 days) has expired")).toBe("RETURN_WINDOW_EXPIRED");
    expect(returnEligibilityReasonKey("PRESCRIPTION_REVIEW_REQUIRED")).toBe("PRESCRIPTION_REVIEW_REQUIRED");
  });
  it("keeps assigned and in-transit stages separate", () => {
    const assigned = buildTimeline(order("driver_assigned"));
    expect(assigned.find(step => step.key === "assigned")?.state).toBe("current");
    expect(assigned.find(step => step.key === "underway")?.done).toBe(false);

    const underway = buildTimeline(order("out_for_delivery"));
    expect(underway.find(step => step.key === "underway")?.state).toBe("current");
    expect(underway.find(step => step.key === "delivered")?.done).toBe(false);
  });

  it("shows a rejected manual proof as failure without activating preparation", () => {
    const failed = { ...order("payment_pending", "instapay"), paymentStatus: "failed" };
    expect(getOrderStatusMeta(failed).labelKey).toBe("orders.paymentStatusFailed");
    expect(buildTimeline(failed).map(step => [step.key, step.state])).toEqual([
      ["placed", "completed"],
      ["payment_uploaded", "completed"],
      ["payment_verified", "failed"],
    ]);
  });

  it("keeps payment review ahead of fulfillment and omits it for COD", () => {
    const reviewing = { ...order("payment_pending", "instapay"), paymentStatus: "pending_verification" };
    expect(buildTimeline(reviewing).find(step => step.key === "payment_verified")?.state).toBe("current");
    expect(buildTimeline(reviewing).find(step => step.key === "preparing")?.state).toBe("upcoming");
    expect(buildTimeline(order("preparing", "cod")).some(step => step.key === "payment_verified")).toBe(false);
  });

  it("never presents an unfinished order as delivered", () => {
    for (const status of ["preparing", "ready", "driver_accepted", "out_for_delivery"] as const) {
      expect(buildTimeline(order(status)).find(step => step.key === "delivered")?.done).toBe(false);
    }
  });

  it("uses distinct localized labels for ready, assigned, and out for delivery", () => {
    expect(ORDER_STATUS_META.ready.labelKey).toBe("order.statusReady");
    expect(ORDER_STATUS_META.driver_assigned.labelKey).toBe("order.statusDriverAssigned");
    expect(ORDER_STATUS_META.out_for_delivery.labelKey).toBe("order.statusOutForDelivery");
  });

  it("shows cancellation instead of later delivery stages", () => {
    expect(buildTimeline(order("cancelled")).map(step => step.key)).toEqual(["placed", "cancelled_status"]);
  });

  it("does not infer delivery from an archived status", () => {
    expect(buildTimeline(order("archived")).map(step => step.key)).toEqual(["placed", "archived_status"]);
    expect(ORDER_STATUS_META.archived.labelKey).toBe("pharmacist.statusArchived");
  });
});
