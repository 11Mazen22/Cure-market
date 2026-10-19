import { isLiveDriverLocation, isOpenOrderStatus, trackingPhaseForStatus } from "../trackingState";

describe("customer tracking state", () => {
  it.each([
    ["pending", "placed"],
    ["verification", "placed"],
    ["payment_approved", "placed"],
    ["preparing", "preparing"],
    ["processing", "preparing"],
    ["ready", "ready"],
    ["packed", "ready"],
    ["driver_assigned", "assigned"],
    ["driver_accepted", "assigned"],
    ["out_for_delivery", "on_the_way"],
    ["shipped", "on_the_way"],
    ["picked_up", "on_the_way"],
    ["delivered", "delivered"],
    ["cancelled", "cancelled"],
    ["archived", "archived"],
  ])("maps %s to %s", (status, phase) => {
    expect(trackingPhaseForStatus(status)).toBe(phase);
  });

  it("never advertises archived or finished orders as an active delivery", () => {
    expect(isOpenOrderStatus("driver_assigned")).toBe(true);
    expect(isOpenOrderStatus("shipped")).toBe(true);
    expect(isOpenOrderStatus("archived")).toBe(false);
    expect(isOpenOrderStatus("cancelled")).toBe(false);
    expect(isOpenOrderStatus("delivered")).toBe(false);
    expect(isOpenOrderStatus("unexpected_status")).toBe(false);
  });

  it("never treats old, future or malformed GPS as live", () => {
    const now = Date.parse("2026-09-26T09:00:00.000Z");
    expect(isLiveDriverLocation("2026-09-26T08:59:00.000Z", now)).toBe(true);
    expect(isLiveDriverLocation("2026-09-26T08:58:00.000Z", now)).toBe(false);
    expect(isLiveDriverLocation("2026-09-26T09:01:00.000Z", now)).toBe(false);
    expect(isLiveDriverLocation("not-a-date", now)).toBe(false);
  });
});
