/**
 * usePharmacistRealtimeSync — mount once in (pharmacist)/_layout.tsx.
 *
 * Subscribes to order, prescription, and inventory changes for the duration
 * of the pharmacist session. On any change it invalidates the relevant query
 * keys so all mounted screens refresh automatically.
 *
 * Built on the shared useRealtimeInvalidate — see shared/hooks for the
 * channel+retry mechanics this used to duplicate per-feature.
 */

import { useRealtimeInvalidate } from "@/shared/hooks/useRealtimeInvalidate";
import { pharmacistQueryKeys } from "./queryKeys";

export function usePharmacistRealtimeSync(userId: string | undefined): void {
  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-orders",
    table: "orders",
    queryKeys: [
      pharmacistQueryKeys.orderQueue(),
      ["pharmacist", "orders"],
      pharmacistQueryKeys.dashboard(),
      pharmacistQueryKeys.recentlyCompleted(),
    ],
  });

  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-prescriptions",
    table: "prescriptions",
    queryKeys: [["pharmacist", "prescriptions"], pharmacistQueryKeys.dashboard()],
  });

  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-inventory",
    table: "inventory_state",
    queryKeys: [pharmacistQueryKeys.lowStock(), ["pharmacist", "products"]],
  });

  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-refills",
    table: "refill_requests",
    queryKeys: [["pharmacist", "refills"], pharmacistQueryKeys.dashboard()],
  });

  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-returns",
    table: "return_requests",
    queryKeys: [pharmacistQueryKeys.returnsQueue(), ["pharmacist", "orders"]],
  });

  // These tables feed order-detail subqueries. Invalidating the orders
  // prefix refreshes the list and every mounted order detail/timeline key.
  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-delivery-assignments",
    table: "delivery_assignments",
    queryKeys: [["pharmacist", "orders"]],
  });

  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-delivery-issues",
    table: "delivery_issues",
    queryKeys: [["pharmacist", "orders"]],
  });

  useRealtimeInvalidate({
    enabled: Boolean(userId),
    channelName: "pharmacist-order-notes",
    table: "order_notes",
    queryKeys: [["pharmacist", "orders"]],
  });
}
