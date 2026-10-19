/**
 * Tests for the pure admin orders branch-filter rules.
 *
 *   npm run test:shopper-web
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  UNASSIGNED_BRANCH_FILTER,
  matchesBranchFilter,
  orderBranchKey,
} from "../src/services/orderBranchFilter.ts";

test("branch key: real branch id passes through, blank/null become unassigned", () => {
  assert.equal(orderBranchKey("maadi"), "maadi");
  assert.equal(orderBranchKey(null), UNASSIGNED_BRANCH_FILTER);
  assert.equal(orderBranchKey(undefined), UNASSIGNED_BRANCH_FILTER);
  assert.equal(orderBranchKey("   "), UNASSIGNED_BRANCH_FILTER);
});

test("filter 'all' matches any order regardless of branch", () => {
  assert.equal(matchesBranchFilter("maadi", "all"), true);
  assert.equal(matchesBranchFilter(null, "all"), true);
});

test("exact branch match is inclusive; other branches are excluded", () => {
  assert.equal(matchesBranchFilter("maadi", "maadi"), true);
  assert.equal(matchesBranchFilter("ismailia-13", "maadi"), false);
});

test("unassigned filter selects only orders with no branch", () => {
  assert.equal(matchesBranchFilter(null, UNASSIGNED_BRANCH_FILTER), true);
  assert.equal(matchesBranchFilter("", UNASSIGNED_BRANCH_FILTER), true);
  assert.equal(matchesBranchFilter("maadi", UNASSIGNED_BRANCH_FILTER), false);
});
