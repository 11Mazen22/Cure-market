#!/usr/bin/env node
/**
 * qa/drift-check.mjs — byte-level repo ↔ deployed verification for one Edge
 * Function, matching the workspace's documented FNV-1a region methodology.
 *
 * The deployed bundle is read from JSON produced by the management MCP
 * (get_edge_function → files[0].content), passed as DEPLOYED_JSON_FILE.
 * Nothing here targets the network; it is a pure local comparison.
 *
 * USAGE: node scripts/qa/drift-check.mjs <deployed.json> <repo-relative-path>
 */
import { readFileSync } from 'node:fs';

const [jsonPath, repoPath] = process.argv.slice(2);
if (!jsonPath || !repoPath) {
  console.error('usage: node scripts/qa/drift-check.mjs <deployed.json> <repo-path>');
  process.exit(2);
}

const json = JSON.parse(readFileSync(jsonPath, 'utf8'));
const deployed = json.files?.[0]?.content ?? '';
const repo = readFileSync(repoPath, 'utf8');

const normalize = (s) => s.replace(/\r\n/g, '\n').replace(/\n$/, '');
const repoN = normalize(repo);
const depN = normalize(deployed);

// FNV-1a 32-bit (Math.imul keeps the multiply in 32-bit space)
const fnv = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
    h = h >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

const anchors = [
  'commit_checkout_order RPC',
  'delivery_quote_changed',
  'const { data: committedOrderId',
  'p_reservation_ids:  extractReservationIds(cartLines)',
  'prescription_evidence_required',
  'enqueueOrderCreatedNotification(admin, user.id, orderId)',
  'const orderId = crypto.randomUUID();',
  'resolve_delivery_zone',
  'record_coupon_redemption',
  'function replayResponse',
  '23503',
  'prescription_required',
  'prescription_not_approved',
  'requires_prescription',
  'Deno.serve',
];

const rows = anchors.map((a) => {
  const di = depN.indexOf(a);
  const ri = repoN.indexOf(a);
  return {
    anchor: a,
    deployedIdx: di,
    repoIdx: ri,
    matches: di >= 0 && ri >= 0 && fnv(depN.slice(di, di + 400)) === fnv(repoN.slice(ri, ri + 400)),
  };
});

console.log(`deployed(normalized) chars: ${depN.length}; repo(normalized) chars: ${repoN.length}`);
const identical = depN === repoN;
console.log(`normal-form identical: ${identical}`);
let mismatched = 0;
for (const r of rows) {
  if (!r.matches) mismatched++;
  console.log(`${r.matches ? 'SAME' : 'DIFF'}  idx dep=${r.deployedIdx} repo=${r.repoIdx}  ${r.anchor}`);
}
if (!identical) {
  // report first divergence window
  let i = 0;
  while (i < Math.min(depN.length, repoN.length) && depN[i] === repoN[i]) i++;
  console.log(`first char divergence at ${i}`);
  console.log('deployed :', JSON.stringify(depN.slice(Math.max(0, i - 80), i + 120)));
  console.log('repo     :', JSON.stringify(repoN.slice(Math.max(0, i - 80), i + 120)));
}
process.exit(0);
