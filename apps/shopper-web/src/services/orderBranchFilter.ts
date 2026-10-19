/**
 * Pure branch-filter rules for the admin orders workspace.
 *
 * Orders carry the fulfilment branch chosen by `resolve_delivery_zone` when the
 * order was created (`orders.branch_id`, nullable). The admin list filter needs
 * exactly one rule: an order with no branch shows under the "unassigned"
 * bucket, everything else matches its branch id verbatim. Keeping this pure
 * makes it testable without rendering the React page.
 */

export const UNASSIGNED_BRANCH_FILTER = "unassigned";

/** The filter value an order belongs to: its branch id, or "unassigned". */
export function orderBranchKey(branchId: string | null | undefined): string {
  return branchId && branchId.trim() ? branchId : UNASSIGNED_BRANCH_FILTER;
}

/** True when an order with `branchId` should be visible under `filter`. */
export function matchesBranchFilter(
  branchId: string | null | undefined,
  filter: string,
): boolean {
  if (filter === "all") return true;
  return orderBranchKey(branchId) === filter;
}
