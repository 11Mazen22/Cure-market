/**
 * Tests for the stock-operations client mapping (inventoryOpsApi).
 *
 * The contract that matters: figures the database did not compute arrive as
 * null (rendered "—"), never as a fabricated 0; movement kinds and pick-list
 * claims keep their audited shapes; claims joined with product names degrade
 * to the product id when the name row is missing.
 *
 *   npm run test:shopper-web
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildStocktakeAdjustments,
  buildStocktakeCsv,
  computeStocktakeVariance,
  mapMovementFeed,
  mapPickList,
  mapRecentClaims,
  mapStockMovement,
} from "../src/services/inventoryOpsMapping.ts";

test("mapStockMovement keeps the audited row shape and preserves null deltas as null", () => {
  const m = mapStockMovement({
    id: "mv-1",
    product_id: "p-1",
    name_ar: "بانادول",
    name_en: "Panadol",
    kind: "adjust",
    delta_total: -5,
    total_after: 27,
    metadata: { reason: "expired_write_off" },
    created_at: "2026-10-23T01:02:03Z",
  });
  assert.equal(m.id, "mv-1");
  assert.equal(m.kind, "adjust");
  assert.equal(m.delta_total, -5);
  assert.equal(m.total_after, 27);
  // Fields the feed does not compute for this row stay null — the UI renders "—".
  assert.equal(m.delta_reserved, null);
  assert.equal(m.reserved_after, null);
  assert.equal(m.actor_name, null);
  assert.deepEqual(m.metadata, { reason: "expired_write_off" });
});

test("mapMovementFeed never fabricates movements when the RPC returns none", () => {
  const feed = mapMovementFeed({ movements: null, definitions: { kind: "adjust | reserve | commit" } });
  assert.deepEqual(feed.movements, []);
  assert.equal(feed.definitions.kind, "adjust | reserve | commit");

  const empty = mapMovementFeed(null);
  assert.deepEqual(empty.movements, []);
  assert.deepEqual(empty.definitions, {});
});

test("mapMovementFeed filters malformed rows out of the numeric contract", () => {
  const feed = mapMovementFeed({
    movements: [
      { id: "mv-2", product_id: "p-2", kind: "reserve", delta_reserved: "4", total_after: "not-a-number" },
      null,
      "garbage",
    ],
    definitions: {},
  });
  assert.equal(feed.movements.length, 1);
  const m = feed.movements[0];
  assert.equal(m.delta_reserved, 4); // numeric strings coerce
  assert.equal(m.total_after, null); // garbage coerces to null, never 0
});

test("mapPickList keeps FEFO claim order and clamps unknown remainder to 0 for display", () => {
  const pick = mapPickList({
    order_id: "ord-9",
    claims: [
      {
        id: "c-1",
        product_id: "p-1",
        quantity: 4,
        state: "active",
        claimed_at: "2026-10-23T01:00:00Z",
        lot_code: "LOT-A",
        expiry_date: "2026-11-01",
        unit_cost: "3.5000",
        received_on: "2026-10-18",
        name_ar: "بانادول",
        name_en: "Panadol",
        remainder_after_pick: 11,
      },
    ],
    definitions: { order: "FEFO: earliest expiry first" },
  });
  assert.equal(pick.order_id, "ord-9");
  assert.equal(pick.claims.length, 1);
  const c = pick.claims[0];
  assert.equal(c.quantity, 4);
  assert.equal(c.remainder_after_pick, 11);
  assert.equal(c.unit_cost, 3.5);
  assert.equal(c.lot_code, "LOT-A");
  assert.equal(pick.definitions.order, "FEFO: earliest expiry first");

  // A field the RPC omitted (e.g. null unit for an uncosted lot) stays null.
  const noCost = mapPickList({ claims: [{ id: "c-2", product_id: "p-2", quantity: 1, state: "released" }] });
  assert.equal(noCost.claims[0].unit_cost, null);
  assert.equal(noCost.claims[0].remainder_after_pick, 0);
  assert.deepEqual(noCost.definitions, {});
});

test("mapRecentClaims joins product names client-side and degrades to the id slice", () => {
  const rows = [
    {
      id: "cl-1",
      order_id: "11111111-2222-3333-4444-555555555555",
      product_id: "p-with-name",
      quantity: 3,
      state: "active",
      claimed_at: "2026-10-23T01:03:04Z",
      lot_code: "LOT-B",
      expiry_date: "2026-12-01",
      lot_quantity: 15,
    },
    {
      id: "cl-2",
      order_id: "66666666-7777-8888-9999-000000000000",
      product_id: "p-no-name",
      quantity: 2,
      state: "released",
      claimed_at: "2026-10-22T20:00:00Z",
      lot_code: null,
      expiry_date: null,
      lot_quantity: null,
    },
  ];
  const joined = mapRecentClaims(rows, {
    "p-with-name": { name_ar: "دواء", name_en: null },
  });
  assert.equal(joined[0].product_name, "دواء"); // name_ar preferred
  assert.equal(joined[0].state, "active");
  assert.equal(joined[0].lot_quantity, 15);
  assert.equal(joined[1].product_name, null); // missing name row → null → UI falls back to id
  assert.equal(joined[1].lot_code, null);
  assert.equal(joined.length, 2);

  // Empty claims list with no product map must not throw.
  assert.deepEqual(mapRecentClaims([], {}), []);
});

test("mapStockMovement tolerates an entirely empty raw row", () => {
  const m = mapStockMovement(undefined);
  assert.equal(m.id, "");
  assert.equal(m.kind, "");
  assert.equal(m.delta_total, null);
});

test("computeStocktakeVariance, buildStocktakeAdjustments, and buildStocktakeCsv compute physical count variances accurately", () => {
  const uncounted = computeStocktakeVariance(12, null, 50);
  assert.equal(uncounted.delta, null);
  assert.equal(uncounted.status, "uncounted");

  const matched = computeStocktakeVariance(12, 12, 50);
  assert.equal(matched.delta, 0);
  assert.equal(matched.status, "matched");
  assert.equal(matched.valueImpactEgp, 0);

  const shortage = computeStocktakeVariance(12, 9, 40);
  assert.equal(shortage.delta, -3);
  assert.equal(shortage.status, "shortage");
  assert.equal(shortage.valueImpactEgp, -120);

  const surplus = computeStocktakeVariance(5, 8, 25.5);
  assert.equal(surplus.delta, 3);
  assert.equal(surplus.status, "surplus");
  assert.equal(surplus.valueImpactEgp, 76.5);

  const rows = [
    { productId: "p-1", nameAr: "بانادول", nameEn: "Panadol", barcode: "6221001", systemStock: 12, physicalCount: 9, unitPrice: 40 },
    { productId: "p-2", nameAr: "فيتامين سي", nameEn: "Vitamin C", barcode: "6221002", systemStock: 10, physicalCount: 10, unitPrice: 30 },
    { productId: "p-3", nameAr: "أوجمنتين", nameEn: "Augmentin", barcode: null, systemStock: 4, physicalCount: null, unitPrice: 90 },
  ];

  const plan = buildStocktakeAdjustments("sess-100", rows);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].productId, "p-1");
  assert.equal(plan[0].delta, -3);
  assert.equal(plan[0].reason, "cycle_count_correction");
  assert.equal(plan[0].idempotencyKey, "stocktake-sess-100-p-1");

  const csv = buildStocktakeCsv(rows);
  assert.ok(csv.includes("p-1,6221001,بانادول,Panadol,12,9,-3,shortage,-120.00"));
  assert.ok(csv.includes("p-3,,أوجمنتين,Augmentin,4,NOT_COUNTED,NOT_COUNTED,uncounted,NOT_COUNTED"));
});
