/** Coarse workflow steps shown to customers across web and native. */
export type PrescriptionWorkflowStep =
  | "uploaded"
  | "under_review"
  | "approved"
  | "rejected"
  | "processed";

export type PrescriptionReviewStatus = "pending_review" | "approved" | "rejected";

/**
 * Maps a stored review status onto the coarse workflow step shown to
 * customers. Unknown/null values stay at `under_review` — never silently
 * promoted to `approved`.
 */
export function workflowStepFor(reviewStatus: string | null | undefined): PrescriptionWorkflowStep {
  if (reviewStatus === "approved") return "approved";
  if (reviewStatus === "rejected") return "rejected";
  return "under_review";
}
