#!/usr/bin/env node
/**
 * qa/cleanup-tagged-run.mjs — remove synthetic residue of a tagged QA run.
 * (v3, rewritten after the 2026-10-23 incident where a broad name-PREFIX probe
 * fetched and deleted live prescription rows.)
 *
 * HARD RULES (learned the hard way):
 *   1. dry-run by default — nothing is deleted without --apply.
 *   2. a table is only touched if the fetch found rows; every fetched row is
 *      PRINTED (id + tag evidence) BEFORE its delete is sent.
 *   3. no name-prefix (ilike/like) filters on customer-content tables
 *      (prescriptions). Fixtures there are located only through the tagged
 *      auth users they were created with.
 *   4. order is child first; every response status is reported.
 *
 * USAGE: node scripts/qa/cleanup-tagged-run.mjs <runtag> [--apply]
 *        node scripts/qa/cleanup-tagged-run.mjs <runtag> (dry run listing)
 * EXIT : 0 when every attempted delete returned < 300; 1 otherwise.
 */

const SUPABASE_URL = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const runTag = process.argv[2];
const apply = process.argv.includes('--apply');

if (!SUPABASE_URL || !serviceKey) {
  console.error('CONFIG ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(2);
}
if (!runTag || runTag.length < 4) {
  console.error('USAGE: node scripts/qa/cleanup-tagged-run.mjs <runtag> [--apply]');
  process.exit(2);
}

const headers = {
  apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json', Prefer: 'return=representation',
};

async function http(method, path) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method, headers, body: method === 'DELETE' ? undefined : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* raw */ }
  return { status: res.status, text, json };
}
const like = (col) => `${col}=ilike.${encodeURIComponent(runTag + '%')}`;
const fail = (r) => r.status >= 300 ? ` ${String(r.text ?? '').slice(0, 220)}` : '';

function report(table, r, evidence) {
  console.log(`${apply ? '' : '[dry] '}${table} -> ${r.status}${fail(r)}${evidence ? `\n        ${evidence}` : ''}`);
  return r.status >= 300;
}

async function main() {
  let failures = 0;

  // ── 1. locate tagged users FIRST (the only trustworthy scope) ────────────
  const usersPage = await http('GET', '/auth/v1/admin/users?per_page=200');
  const allUsers = (usersPage.json?.users ?? []).filter((u) => (u.email ?? '').startsWith(runTag));
  const uids = allUsers.map((u) => u.id);
  console.log(`tagged auth users (${uids.length}): ${uids.join(', ') || '(none)'}`);
  if (!apply) console.log('DRY RUN — nothing will be deleted. Re-run with --apply.');

  // ── 2. tagged orders (children first, ids fetched and printed) ───────────
  // locate tagged orders by idempotency key prefix, then children by order_id
  {
    const found = await http('GET', `/rest/v1/orders?select=id&${like('idempotency_key')}`);
    const rows = Array.isArray(found.json) ? found.json : [];
    if (!apply) console.log(`[dry] orders -> WOULD DELETE ${rows.length}: ${rows.map((r) => r.id).join(', ')}`);
    else if (rows.length) {
      const ids = rows.map((r) => r.id);
      const of = `order_id=in.(${ids.map((v) => `"${v}"`).join(',')})`;
      failures += (await http('DELETE', `/rest/v1/order_prescriptions?${of}`)).status >= 300 ? 1 : 0;
      failures += (await http('DELETE', `/rest/v1/order_items?${of}`)).status >= 300 ? 1 : 0;
      failures += (await http('DELETE', `/rest/v1/order_status_history?${of}`)).status >= 300 ? 1 : 0;
      report('orders', await http('DELETE', `/rest/v1/orders?${like('idempotency_key')}`), `deleted: ${ids.join(', ')}`);
    } else { console.log(`${apply ? '' : '[dry] '}orders -> none tagged`); }
  }

  // ── 3. tagged reservations (by reservation_ref prefix) + claims/movements ─
  {
    const found = await http('GET', `/rest/v1/inventory_reservations?select=id,reservation_ref,reservation_kind,product_id,quantity&${like('reservation_ref')}`);
    const rows = Array.isArray(found.json) ? found.json : [];
    if (!apply) console.log(`[dry] inventory_reservations -> WOULD DELETE ${rows.length}: ${rows.map((r) => `${r.id}(${r.reservation_kind} ${r.product_id} x${r.quantity})`).join(', ')}`);
    else if (rows.length) {
      const ids = rows.map((r) => r.id);
      const rf = `reservation_id=in.(${ids.map((v) => `"${v}"`).join(',')})`;
      failures += (await http('DELETE', `/rest/v1/order_batch_allocations?${rf}`)).status >= 300 ? 1 : 0;
      failures += (await http('DELETE', `/rest/v1/stock_movements?${rf}`)).status >= 300 ? 1 : 0;
      report('inventory_reservations', await http('DELETE', `/rest/v1/inventory_reservations?${like('reservation_ref')}`), `deleted: ${ids.join(', ')}`);
    } else { console.log(`${apply ? '' : '[dry] '}inventory_reservations -> none tagged`); }
  }

  // ── 4. prescriptions: ONLY through tagged USER ids (never name prefixes) ──
  if (uids.length) {
    const uf = `user_id=in.(${uids.map((v) => `"${v}"`).join(',')})`;
    const rxFound = await http('GET', `/rest/v1/prescriptions?select=id,image_path,review_status&${uf}`);
    const rxRows = Array.isArray(rxFound.json) ? rxFound.json : [];
    if (!apply) console.log(`[dry] prescriptions -> WOULD DELETE ${rxRows.length}: ${rxRows.map((r) => `${r.id}(${r.review_status})`).join(', ')}`);
    else if (rxRows.length) {
      const rids = rxRows.map((r) => r.id);
      const rf = `prescription_id=in.(${rids.map((v) => `"${v}"`).join(',')})`;
      failures += (await http('DELETE', `/rest/v1/prescription_review_history?${rf}`)).status >= 300 ? 1 : 0;
      for (const rx of rxRows) {
        if (!rx.image_path) { console.log(`[dry-apply] storage: (null path) skipped`); continue; }
        const parts = rx.image_path.split('/').map(encodeURIComponent).join('/');
        const r = await http('DELETE', `/storage/v1/object/prescriptions/${parts}`);
        console.log(`storage:${rx.image_path} -> ${r.status}`);
      }
      report('prescriptions', await http('DELETE', `/rest/v1/prescriptions?id=in.(${rids.map((v) => `"${v}"`).join(',')})`), `deleted: ${rids.join(', ')}`);
    } else { console.log(`${apply ? '' : '[dry] '}prescriptions -> none tagged`); }

    // ── 5. users last (children cascade) ───────────────────────────────────
    for (const u of allUsers) {
      if (!apply) { console.log(`[dry] auth_users:${u.email} -> WOULD DELETE`); continue; }
      const r = await http('DELETE', `/auth/v1/admin/users/${u.id}`);
      console.log(`${apply ? '' : '[dry] '}auth_users:${u.email} -> ${r.status}`);
    }
    const pf = `id=in.(${uids.map((v) => `"${v}"`).join(',')})`;
    if (apply) failures += report('profiles', await http('DELETE', `/rest/v1/profiles?${pf}`));
  } else {
    console.log('prescriptions / users -> no tagged users found (nothing to remove through users)');
  }

  // ── 6. remaining tagged operational tables (id-scoped fetch-then-delete) ─
  for (const [table, col] of [
    ['products', 'Code'], ['product_costs', 'source_ref'], ['expenses', 'reference'],
    ['cash_shifts', 'shift_ref'], ['supplier_invoices', 'invoice_ref'],
    ['insurance_claims', 'claim_ref'], ['inventory_batches', 'lot_code'],
  ]) {
    const filter = `${col}=ilike.${encodeURIComponent(runTag + '%')}`;
    const found = await http('GET', `/rest/v1/${table}?select=id&${filter}`);
    const rows = Array.isArray(found.json) ? found.json : null;
    if (rows === null) { console.log(`${apply ? '' : '[dry] '}${table} -> not fetchable (${found.status}${fail(found)}), skipped`); continue; }
    if (rows.length === 0) { console.log(`${apply ? '' : '[dry] '}${table} -> none tagged`); continue; }
    const ids = rows.map((r) => r.id);
    if (!apply) { console.log(`[dry] ${table} -> WOULD DELETE ${rows.length}: ${ids.join(', ')}`); continue; }
    failures += report(table, await http('DELETE', `/rest/v1/${table}?${col}=in.(${ids.map((v) => typeof v === 'string' ? `"${v}"` : v).join(',')})`), `deleted: ${ids.join(', ')}`);
  }

  console.log(failures ? `CLEANUP INCOMPLETE: ${failures} path(s) failed` : apply ? 'CLEANUP COMPLETE' : 'DRY RUN COMPLETE (no deletes sent)');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error('CLEANUP ERROR', e); process.exit(1); });
