/**
 * Tests for the pure admin returns-workflow rules (Node type-stripping, same
 * pattern as the domain package tests):
 *
 *   npm run test:shopper-web
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  INSPECTION_DISPOSITIONS,
  RETURN_ACTION_NEXT_STATUS,
  RETURN_BUCKET_STATUSES,
  allowedStaffActions,
  requiresConfirmation,
  requiresReason,
  returnStatusBucket,
} from "../src/services/returnsWorkflow.ts";

// ─── allowedStaffActions ────────────────────────────────────────────────────

test("admin sees request decisions only at REQUESTED/UNDER_REVIEW", () => {
  assert.deepEqual(allowedStaffActions("REQUESTED", "admin"), ["approve_request", "reject_request"]);
  assert.deepEqual(allowedStaffActions("UNDER_REVIEW", "admin"), ["approve_request", "reject_request"]);
  assert.deepEqual(allowedStaffActions("APPROVED", "admin"), ["assign_driver"]);
});

test("pharmacist never sees request decisions or driver assignment", () => {
  assert.deepEqual(allowedStaffActions("REQUESTED", "pharmacist"), []);
  assert.deepEqual(allowedStaffActions("APPROVED", "pharmacist"), []);
  assert.deepEqual(allowedStaffActions("AWAITING_PICKUP", "pharmacist"), []);
});

test("pharmacist owns the inspection → refund path", () => {
  assert.deepEqual(allowedStaffActions("RECEIVED", "pharmacist"), ["start_inspection"]);
  assert.deepEqual(allowedStaffActions("INSPECTION", "pharmacist"), ["complete_inspection"]);
  assert.deepEqual(allowedStaffActions("APPROVED_FOR_REFUND", "pharmacist"), ["approve_refund"]);
  assert.deepEqual(allowedStaffActions("REFUND_PENDING", "pharmacist"), ["complete_refund"]);
});

test("manager mirrors admin for every staff action", () => {
  for (const status of ["REQUESTED", "APPROVED", "INSPECTION", "REFUND_PENDING"]) {
    assert.deepEqual(allowedStaffActions(status, "manager"), allowedStaffActions(status, "admin"));
  }
});

test("terminal and driver-owned statuses expose no staff actions", () => {
  for (const status of ["REJECTED", "RETURN_REJECTED", "COMPLETED", "PICKUP_FAILED", "DRIVER_ASSIGNED", "PICKUP_IN_PROGRESS"]) {
    assert.deepEqual(allowedStaffActions(status, "admin"), [], status);
    assert.deepEqual(allowedStaffActions(status, "pharmacist"), [], status);
  }
});

test("unknown or empty statuses are treated as having no actions", () => {
  assert.deepEqual(allowedStaffActions("", "admin"), []);
  assert.deepEqual(allowedStaffActions("SOMETHING_ELSE", "admin"), []);
});

// ─── Action → next status map (must mirror process-return v8) ───────────────

test("every action maps to exactly the server's next status", () => {
  assert.deepEqual(RETURN_ACTION_NEXT_STATUS, {
    approve_request: "APPROVED",
    reject_request: "REJECTED",
    assign_driver: "DRIVER_ASSIGNED",
    receive_pharmacy: "RECEIVED",
    start_inspection: "INSPECTION",
    complete_inspection: "APPROVED_FOR_REFUND",
    approve_refund: "REFUND_PENDING",
    complete_refund: "COMPLETED",
  });
});

// ─── Confirmation / reason policy ───────────────────────────────────────────

test("consequential actions require confirmation", () => {
  assert.equal(requiresConfirmation("reject_request"), true);
  assert.equal(requiresConfirmation("approve_refund"), true);
  assert.equal(requiresConfirmation("complete_refund"), true);
  assert.equal(requiresConfirmation("start_inspection"), false);
  assert.equal(requiresConfirmation("assign_driver"), false);
});

test("only rejection requires a stated reason", () => {
  assert.equal(requiresReason("reject_request"), true);
  for (const action of ["approve_request", "approve_refund", "complete_refund", "assign_driver"] as const) {
    assert.equal(requiresReason(action), false, action);
  }
});

// ─── Buckets ────────────────────────────────────────────────────────────────

test("bucket mapping keeps refunds and inspections separate", () => {
  assert.equal(returnStatusBucket("REQUESTED"), "active");
  assert.equal(returnStatusBucket("RETURN_IN_TRANSIT"), "active");
  assert.equal(returnStatusBucket("RECEIVED"), "inspection");
  assert.equal(returnStatusBucket("INSPECTION"), "inspection");
  assert.equal(returnStatusBucket("APPROVED_FOR_REFUND"), "refund");
  assert.equal(returnStatusBucket("REFUND_PENDING"), "refund");
  assert.equal(returnStatusBucket("COMPLETED"), "closed");
  assert.equal(returnStatusBucket("REJECTED"), "closed");
  assert.equal(returnStatusBucket("UNKNOWN"), "active");
});

test("bucket status lists partition all statuses except the closed tab filter", () => {
  const active = RETURN_BUCKET_STATUSES.active ?? [];
  const inspection = RETURN_BUCKET_STATUSES.inspection ?? [];
  const refund = RETURN_BUCKET_STATUSES.refund ?? [];
  const closed = RETURN_BUCKET_STATUSES.closed ?? [];
  assert.equal(active.length + inspection.length + refund.length + closed.length, 16);
  assert.equal(RETURN_BUCKET_STATUSES.all, null);
  for (const status of [...active, ...inspection, ...refund, ...closed]) {
    assert.ok(!active.includes(status) || !inspection.includes(status));
  }
});

test("inspection dispositions are the four supported by the native flow", () => {
  assert.deepEqual([...INSPECTION_DISPOSITIONS], ["PENDING_INSPECTION", "RESTOCK", "DAMAGED", "EXPIRED"]);
});
