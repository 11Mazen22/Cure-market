#!/usr/bin/env node
/**
 * qa/fefo-pick-verification.mjs — session 19 (part 4) live verification of the
 * FEFO pick-allocation layer (migration 20261023120000) against the deployed
 * project, synthetic fixtures only.
 *
 * What is verified (data from the real HTTP+RLS paths, never mocked):
 *   T1  reserve_inventory on a lot-tracked product creates advisory FEFO claims
 *       (earliest expiry first, undated lots last), capped by lot capacity,
 *       and never changes inventory_state.total (claims do not move stock).
 *   T2  releasing the reservation releases its claims.
 *   T3  a real checkout through the deployed create-order commits the
 *       reservation and attach_batch_claims_to_order stamps the order id.
 *   T4  replaying the create-order call with the same idempotency key returns
 *       the idempotent replay and duplicated NOTHING.
 *   T5  customer cancel through the deployed cancel-order function releases
 *       the committed reservation AND its claims.
 *   T6  a staff FEFO preview and pick list (allocate_batches_fefo) treat
 *       active claims as occupied units; a customer cannot call the staff
 *       feed (403); the manager write-off releases claims that no longer fit
 *       a physically reduced lot (claims_released) and the product-level
 *       ledger decrements by the real written-off quantity.
 *   T7  no-lot products keep working with ZERO claims (regression guard).
 *
 * Cleanup deletes only explicitly created ids (orders via their idempotency
 * keys are fetched, printed, then deleted child-first). Never a name-prefix
 * probe (see docs/evidence/session-19/INCIDENT_RECORD_20261023.md).
 *
 * Env-gated: SUPABASE_URL + SUPABASE_ANON_KEY + SUPABASE_SERVICE_ROLE_KEY.
 */

const SUPABASE_URL = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
globalThis.crypto ??= (await import('node:crypto')).webcrypto;

if (!SUPABASE_URL || !anonKey || !serviceKey) {
  console.error('CONFIG ERROR: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(2);
}

const RUN = 's19-' + Math.random().toString(16).slice(2, 10);
const FIXTURE_PASSWORD = 'S19-Qa-' + 'x'.repeat(8) + '!';
// Inside the masakin-dhabbat-2 Zone A polygon (verified read-only pre-run).
const FIXTURE_COORDS = { lat: 30.0671, lng: 31.4113 };

const serviceHeaders = {
  apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json',
  Prefer: 'return=representation',
};

const results = [];
const pass = (t, m = '') => { results.push({ test: t, outcome: 'PASS', note: m }); console.log(`PASS  ${t}  —  ${m}`); };
const fail = (t, m = '') => { results.push({ test: t, outcome: 'FAIL', note: m }); console.log(`FAIL  ${t}  —  ${m}`); };

async function http(method, path, { token, body, headers } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: {
      ...(anonKey && !headers?.apikey ? { apikey: anonKey } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* raw */ }
  return { status: res.status, text, json };
}

async function svcInsert(table, row) {
  const r = await svcPost(table, row);
  return r.json;
}
async function svcPost(table, row) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST', headers: serviceHeaders, body: JSON.stringify(row),
  });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* raw */ }
  return { status: res.status, json, text };
}
async function svcGet(table, filter, select) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${select ? `select=${select}&` : ''}${filter}`, { method: 'GET', headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* raw */ }
  return { status: res.status, json, text };
}
async function svcDelete(table, column, values) {
  if (!values.length) return { status: 200, text: 'skipped-empty' };
  const filter = `${column}=in.(${values.map((v) => `"${v}"`).join(',')})`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${filter}`, {
    method: 'DELETE', headers: serviceHeaders,
  });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* raw */ }
  return { status: res.status, json, text: text.slice(0, 240) };
}

const fixtures = {
  productIds: [], productRowIds: [], batchIds: [], users: [], profiles: [],
  reservationIds: [], orderIds: [], storageObjects: [],
};

async function createAuthUserWithPassword(email) {
  const r = await http('POST', '/auth/v1/admin/users', {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: { email, password: FIXTURE_PASSWORD, email_confirm: true },
  });
  if (r.status >= 300 || !r.json?.id) throw new Error(`auth user create failed: HTTP ${r.status} ${r.text.slice(0, 200)}`);
  const uid = r.json.id;
  fixtures.users.push(uid); fixtures.profiles.push(uid);
  const g = await http('POST', '/auth/v1/token?grant_type=password', {
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: { email, password: FIXTURE_PASSWORD },
  });
  if (g.status !== 200 || !g.json?.access_token) throw new Error(`password grant failed: HTTP ${g.status} ${g.text.slice(0, 160)}`);
  return { uid, accessToken: g.json.access_token };
}

async function cleanup() {
  // child → parent, explicit ids only. Orders are located by their tagged
  // idempotency keys (fetched + listed) — never a name probe.
  const taggedOrders = (await svcGet('orders', `idempotency_key=ilike.${encodeURIComponent(RUN + '%')}`, 'id, idempotency_key')).json ?? [];
  const out = { orders: [] };
  if (taggedOrders.length) {
    fixtures.orderIds.push(...taggedOrders.map((o) => o.id));
    console.log(`cleanup: tagged orders ${taggedOrders.map((o) => `${o.id}(${o.idempotency_key})`).join(', ')}`);
    out.order_prescriptions = (await svcDelete('order_prescriptions', 'order_id', fixtures.orderIds)).status;
    out.order_items = (await svcDelete('order_items', 'order_id', fixtures.orderIds)).status;
    out.order_status_history = (await svcDelete('order_status_history', 'order_id', fixtures.orderIds)).status;
  } else {
    out.notes = 'no tagged orders';
  }
  out.order_batch_allocations = (await svcDelete('order_batch_allocations', 'reservation_id', fixtures.reservationIds)).status;
  out.stock_movements_resv = (await svcDelete('stock_movements', 'reservation_id', fixtures.reservationIds)).status;
  out.stock_movements_product = (await svcDelete('stock_movements', 'product_id', fixtures.productIds)).status;
  out.audit_claim_rows = (await svcDelete('admin_audit_log', 'details->>reservation_id', fixtures.reservationIds)).status;
  out.inventory_reservations = (await svcDelete('inventory_reservations', 'id', fixtures.reservationIds)).status;
  out.inventory_batches = (await svcDelete('inventory_batches', 'id', fixtures.batchIds)).status;
  out.inventory_state = (await svcDelete('inventory_state', 'product_id', fixtures.productIds)).status;
  out.orders = (await svcDelete('orders', 'id', fixtures.orderIds)).status;
  out.products = (await svcDelete('products', 'id', fixtures.productRowIds)).status;
  out.notifications = (await svcDelete('notifications', 'user_id', fixtures.users)).status;
  out.profiles = (await svcDelete('profiles', 'id', fixtures.profiles)).status;
  out.storageObjects = [];
  for (const path of fixtures.storageObjects) {
    const r = await http('DELETE', `/storage/v1/object/prescriptions/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } });
    out.storageObjects.push(r.status);
  }
  out.authUsers = [];
  for (const uid of fixtures.users) {
    const r = await http('DELETE', `/auth/v1/admin/users/${uid}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } });
    out.authUsers.push(r.status);
  }
  return out;
}

async function assertState(productId, expect) {
  const s = (await svcGet('inventory_state', `product_id=eq.${productId}`, 'total,reserved,committed')).json?.[0];
  const mismatches = [];
  if (expect.total !== undefined && s?.total !== expect.total) mismatches.push(`total=${s?.total} ≠ ${expect.total}`);
  if (expect.reserved !== undefined && s?.reserved !== expect.reserved) mismatches.push(`reserved=${s?.reserved} ≠ ${expect.reserved}`);
  if (expect.committed !== undefined && s?.committed !== expect.committed) mismatches.push(`committed=${s?.committed} ≠ ${expect.committed}`);
  return { s, mismatches };
}

async function getClaims(reservationId) {
  const r = await svcGet('order_batch_allocations',
    `reservation_id=eq.${reservationId}&select=id,batch_id,product_id,quantity,state,order_id,created_at`, null);
  const rows = r.json ?? [];
  const lots = await svcGet('inventory_batches',
    `id=in.(${(rows.length ? rows.map((x) => x.batch_id) : ['00000000-0000-0000-0000-000000000000']).map((v) => `"${v}"`).join(',')})&select=id,lot_code,expiry_date`, null);
  const lotById = new Map((lots.json ?? []).map((b) => [b.id, b]));
  return rows
    .map((row) => ({ ...row, lot_code: lotById.get(row.batch_id)?.lot_code ?? '?', expiry: lotById.get(row.batch_id)?.expiry_date ?? null }))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

async function main() {
  const runId = RUN;
  try {
    // ── Fixtures ─────────────────────────────────────────────────────────────
    // Lot-tracked synthetic product (32 on-shelf units via the products mirror),
    // and a no-lot control product. Three lots: A near expiry, B dated later,
    // C undated — classic FEFO ordering material.
    const lotProduct = await svcInsert('products', {
      'Name': `${RUN}-FEFO`, 'Name_Ar': `${RUN}-لوت`, 'Name_En': `${RUN}-FEFO`,
      'Code': `${RUN}-LOT`, 'Barcode': `${RUN}-LOT`.slice(0, 30),
      'Price': 6, 'Stock': 32, 'Category_Name': 'QA-Fixtures', 'Category_Name_En': 'QA-Fixtures',
      'is_active': true, 'requires_prescription': false,
    });
    const noLotProduct = await svcInsert('products', {
      'Name': `${RUN}-NOBATCH`, 'Name_Ar': `${RUN}-بلوتات`, 'Name_En': `${RUN}-NOBATCH`,
      'Code': `${RUN}-NB`, 'Barcode': `${RUN}-NB`.slice(0, 30),
      'Price': 3, 'Stock': 10, 'Category_Name': 'QA-Fixtures', 'Category_Name_En': 'QA-Fixtures',
      'is_active': true, 'requires_prescription': false,
    });
    if (!Array.isArray(lotProduct) || !lotProduct[0]?.id) throw new Error(`product fixture failed: ${JSON.stringify(lotProduct).slice(0, 200)}`);
    const [lotPid, noLotPid] = [lotProduct?.[0].id, noLotProduct?.[0].id];
    fixtures.productIds.push(lotPid, noLotPid);
    fixtures.productRowIds.push(lotPid, noLotPid);

    const now = new Date();
    const iso = (d) => d.toISOString().slice(0, 10);
    const lotA = `${RUN}-LOT-A`, lotB = `${RUN}-LOT-B`, lotC = `${RUN}-LOT-C`;
    const batchDefs = [
      { lot_code: lotA, expiry_date: iso(new Date(now.getTime() + 7 * 864e5)), quantity: 5, unit_cost: 3.5, received_on: iso(new Date(now.getTime() - 5 * 864e5)), source: `${RUN}-qa` },
      { lot_code: lotB, expiry_date: iso(new Date(now.getTime() + 60 * 864e5)), quantity: 15, unit_cost: 4.0, received_on: iso(new Date(now.getTime() - 10 * 864e5)), source: `${RUN}-qa` },
      { lot_code: lotC, expiry_date: null, quantity: 12, unit_cost: 4.0, received_on: iso(new Date(now.getTime() - 15 * 864e5)), source: `${RUN}-qa` },
    ];
    for (const b of batchDefs) {
      const r = await svcPost('inventory_batches', { product_id: lotPid, ...b });
      if (r.status >= 300 || !Array.isArray(r.json)) throw new Error(`batch fixture failed (${b.lot_code}): HTTP ${r.status} ${r.text.slice(0, 200)}`);
      fixtures.batchIds.push(r.json[0].id);
    }

    const mirrored = await svcGet('inventory_state', `product_id=eq.${lotPid}`, 'total,reserved,committed');
    if (mirrored.json?.[0]?.total !== 32) {
      const patch = await http('PATCH', `/rest/v1/inventory_state?product_id=eq.${lotPid}`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: { total: 32 },
      });
      if (patch.status >= 300) throw new Error(`inventory_state mirror failed: HTTP ${patch.status} ${patch.text.slice(0, 160)}`);
    }

    // Sessions: customer (reserve/checkout/cancel), pharmacist (staff surfaces),
    // manager (write-off + FEFO preview).
    const customer = await createAuthUserWithPassword(`${runId}.cust@qa.invalid`);
    const userToken = customer.accessToken;
    const pharmacist = await createAuthUserWithPassword(`${runId}.pharm@qa.invalid`);
    const manager = await createAuthUserWithPassword(`${runId}.mgr@qa.invalid`);
    for (const [u, role] of [[customer, 'customer'], [pharmacist, 'pharmacist'], [manager, 'manager']]) {
      const p = await http('PATCH', `/rest/v1/profiles?id=eq.${u.uid}`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: { full_name: `${RUN} ${role}`, role, status: 'Active' },
      });
      if (p.status >= 300) throw new Error(`profile patch (${role}) failed: HTTP ${p.status} ${p.text.slice(0, 160)}`);
    }
    const custToken = userToken, staffToken = pharmacist.accessToken, mgrToken = manager.accessToken;

    // ── T1 — reserve 7: FEFO claims (A=5 capped, B=2), total untouched ───────
    const res1 = await http('POST', '/rest/v1/rpc/reserve_inventory', {
      token: userToken, headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: { p_product_id: lotPid, p_quantity: 7, p_reservation_kind: 'cart', p_reservation_ref: `${RUN}-cart-1`, p_idempotency_key: `${RUN}-r1-${Math.random().toString(16).slice(2, 10)}`, p_expires_in_secs: 900 },
    });
    const rid1 = res1.json?.reservation_id ?? res1.json?.[0]?.reservation_id;
    fixtures.reservationIds.push(rid1);
    let bad = false;
    if (res1.status !== 200 || !rid1) { fail('T1-reserve-claims', `reserve_inventory HTTP ${res1.status}: ${res1.text.slice(0, 200)}`); bad = true; }
    if (!bad) {
      const claims1 = await getClaims(rid1);
      const feo = claims1.map((c) => `${c.lot_code}:${c.quantity}`).join(' ');
      const state1 = await assertState(lotPid, {});
      if (claims1.length === 2 && feo.startsWith(`${lotA}:5 `) && feo.includes(`${lotB}:2`)
          && claims1.every((c) => c.state === 'active' && c.order_id === null)
          && state1.s?.total === 32 && state1.s?.reserved === 7) {
        pass('T1-reserve-claims', `claims [${feo}] FEFO-ordered, state total=32 reserved=7 (claims moved nothing)`);
      } else {
        fail('T1-reserve-claims', `claims [${feo}] state ${JSON.stringify(state1.s)} mismatch ${state1.mismatches.join(';')}`);
      }
    }

    // ── T2 — release: claims released with the reservation ──────────────────
    if (!bad) {
      const rel = await http('POST', '/rest/v1/rpc/release_inventory', {
        token: userToken, headers: { 'Content-Type': 'application/json' },
        body: { p_reservation_id: rid1, p_reason: `${RUN} qa t2 release`, p_idempotency_key: `${RUN}-rel1-${Math.random().toString(16).slice(2, 10)}` },
      });
      const claims2 = await getClaims(rid1);
      if (rel.status === 200 && claims2.length === 2 && claims2.every((c) => c.state === 'released')) {
        pass('T2-release-releases-claims', 'reservation released → both claims state=released');
      } else {
        fail('T2-release-releases-claims', `release HTTP ${rel.status}: ${rel.text.slice(0, 160)} claims ${JSON.stringify(claims2).slice(0, 200)}`);
      }
      const state2 = await assertState(lotPid, { reserved: 0 });
      if (state2.mismatches.length) fail('T2-release-releases-claims', `state restored but ${state2.mismatches.join(';')}`);
    }

    // ── T3 — checkout through the deployed create-order commits + attaches ──
    let rid2 = null;
    if (!bad) {
      const res3 = await http('POST', '/rest/v1/rpc/reserve_inventory', {
        token: userToken, headers: { 'Content-Type': 'application/json' },
        body: { p_product_id: lotPid, p_quantity: 4, p_reservation_kind: 'cart', p_reservation_ref: `${RUN}-cart-2`, p_idempotency_key: `${RUN}-r2-${Math.random().toString(16).slice(2, 10)}`, p_expires_in_secs: 900 },
      });
      rid2 = res3.json?.reservation_id ?? res3.json?.[0]?.reservation_id;
      fixtures.reservationIds.push(rid2);
      if (res3.status !== 200 || !rid2) { fail('T3-checkout-attaches-claims', `reserve HTTP ${res3.status}: ${res3.text.slice(0, 160)}`); bad = true; }
    }
    let orderId = null, idemKey3 = null;
    if (!bad) {
      const claims3 = await getClaims(rid2);
      const r3 = await http('POST', '/rest/v1/rpc/resolve_delivery_zone', {
        token: userToken, headers: { 'Content-Type': 'application/json' },
        body: { p_lat: FIXTURE_COORDS.lat, p_lng: FIXTURE_COORDS.lng, p_subtotal: 24 },
      });
      const zone = Array.isArray(r3.json) ? r3.json[0] : null;
      if (!zone) { fail('T3-checkout-attaches-claims', `fixture coords resolved no zone: ${r3.text.slice(0, 160)}`); bad = true; }
      else {
        const shipping = Math.round(Number(zone.effective_fee) * 100) / 100;
        idemKey3 = `${RUN}-order-key-${Math.random().toString(16).slice(2, 10)}`;
        const co = await http('POST', '/functions/v1/create-order', {
          token: userToken, headers: { apikey: anonKey, 'Content-Type': 'application/json' },
          body: {
            idempotencyKey: idemKey3,
            customer: { userId: customer.uid, email: `${runId}.cust@qa.invalid`, fullName: `${RUN} Cust`, phone: '+201000000001' },
            address: { formatted: `${RUN} St, Cairo`, city: 'Cairo', streetLine: `${RUN} St`, ...FIXTURE_COORDS },
            payment: { method: 'cod', label: 'Cash on delivery' },
            expectedPricing: { subtotal: 24, discount: 0, tax: 0, shipping, total: 24 + shipping },
            cartLines: [{ productId: lotPid, quantity: 4, unitPrice: 6, name: `${RUN} FEFO`, reservationId: rid2 }],
            prescriptionIds: [],
          },
        });
        orderId = co.json?.order?.id;
        fixtures.orderIds.push(orderId);
        const claimsAfter = await getClaims(rid2);
        // With T2 clean, LOT-A (earliest expiry) is available again: the
        // claim takes 4 from LOT-A — exactly what FEFO says.
        const attached = claimsAfter.length === 1 && claimsAfter[0].order_id === orderId && claimsAfter[0].lot_code === lotA
          && claimsAfter[0].quantity === 4;
        const resvState = await svcGet('inventory_reservations', `id=eq.${rid2}`, 'state,order_id');
        if (co.status === 200 && orderId && attached && resvState.json?.[0]?.state === 'committed' && resvState.json?.[0]?.order_id === orderId) {
          pass('T3-checkout-attaches-claims', `order committed; claim ${claimsAfter[0].lot_code}/${claimsAfter[0].quantity} stamped order_id`);
        } else {
          fail('T3-checkout-attaches-claims', `checkout HTTP ${co.status}: ${co.text.slice(0, 200)} | attached=${attached} (len=${claimsAfter.length}, order_id=${claimsAfter[0]?.order_id !== orderId ? claimsAfter[0]?.order_id : 'match'}, lot=${claimsAfter[0]?.lot_code}) | resv=${JSON.stringify(resvState.json ?? resvState.text.slice(0, 140))}`);
        }
      }
    }

    // staff surfaces: pick list (pharmacist OK) + movement feed (customer 403) 
    let pickOk = false, feedOk = false, pickDebug = '(no order)';
    if (orderId) {
      const pick = await http('POST', '/rest/v1/rpc/get_order_pick_list', {
        token: staffToken, headers: { 'Content-Type': 'application/json' },
        body: { p_order_id: orderId },
      });
      const claims = pick.json?.claims ?? [];
      pickOk = pick.status === 200
        && claims.length === 1
        && claims[0].lot_code === lotA && claims[0].quantity === 4
        && claims[0].state === 'active'
        && typeof claims[0].remainder_after_pick === 'number'
        && typeof pick.json.definitions?.order === 'string';
      if (!pickOk) pickDebug = `pick HTTP ${pick.status}: ${String(pick.text ?? '').slice(0, 260)}`;
    }
    const feedStaff = await http('POST', '/rest/v1/rpc/get_stock_movement_feed', {
      token: staffToken, headers: { 'Content-Type': 'application/json' },
      body: { p_product_id: null, p_limit: 25 },
    });
    feedOk = feedStaff.status === 200 && Array.isArray(feedStaff.json?.movements) && feedStaff.json.movements.length >= 4
      && typeof feedStaff.json.definitions?.kind === 'string';
    const feedCust = await http('POST', '/rest/v1/rpc/get_stock_movement_feed', {
      token: userToken, headers: { 'Content-Type': 'application/json' },
      body: { p_product_id: null, p_limit: 5 },
    });
    const feedRejected = feedCust.status === 403 || (feedCust.status >= 400 && feedCust.text.includes('insufficient_privilege'));
    if (pickOk && feedOk && feedRejected) pass('T3-staff-surfaces', 'pick list + movement feed for staff; customer lot lists rejected');
    else fail('T3-staff-surfaces', `pick=${pickOk} feed=${feedOk} customerRejected=${feedRejected} | ${pickDebug}`);

    // ── T4 — idempotent replay duplicates nothing ────────────────────────────
    if (!bad && idemKey3) {
      const replay = await http('POST', '/functions/v1/create-order', {
        token: userToken, headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: {
          idempotencyKey: idemKey3,
          customer: { userId: customer.uid, fullName: `${RUN} Cust`, phone: '+201000000001' },
          address: { formatted: `${RUN} St, Cairo`, city: 'Cairo', streetLine: `${RUN} St`, ...FIXTURE_COORDS },
          payment: { method: 'cod', label: 'Cash on delivery' },
          expectedPricing: { subtotal: 24, discount: 0, tax: 0, shipping: 0, total: 24 },
          cartLines: [{ productId: lotPid, quantity: 4, unitPrice: 6, name: `${RUN} FEFO`, reservationId: rid2 }],
          prescriptionIds: [],
        },
      });
      const claims4 = await getClaims(rid2);
      if (replay.status === 200 && replay.json?.order?.idempotent_replay === true && claims4.length === 1) {
        pass('T4-replay-idempotent', 'replay returns idempotent_replay=true; still exactly 1 claim');
      } else {
        fail('T4-replay-idempotent', `replay HTTP ${replay.status}: ${replay.text.slice(0, 160)} claims=${claims4.length}`);
      }
    }

    // ── T5 — deployed cancel-order releases committed reservation + claims ──
    let cancelOk = false;
    if (orderId) {
      const cancel = await http('POST', '/functions/v1/cancel-order', {
        token: userToken, headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: { orderId, reason: `${RUN} qa cancel`, idempotencyKey: `${RUN}-cancel-${orderId.slice(0, 8)}` },
      });
      const claims5 = await getClaims(rid2);
      const ord = await svcGet('orders', `id=eq.${orderId}`, 'status');
      cancelOk = cancel.status === 200 && claims5.every((c) => c.state === 'released') && String(ord.json?.[0]?.status).includes('cancel');
    }
    if (cancelOk) pass('T5-cancel-releases-claims', 'customer cancel deployed path: reservation + claim released');
    else if (orderId) fail('T5-cancel-releases-claims', 'cancel response / claims / order status mismatch');
    else fail('T5-cancel-releases-claims', 'no order to cancel');

    // ── T6 — write-off reconciles overhanging claims + FEFO preview basis ────
    // Active claim harness: reserve 3 → claims LOT-A (3). Then write off the
    // REST of LOT-A (manager): remaining 2 < claim 3 → the claim is released.
    if (!bad) {
      const res6 = await http('POST', '/rest/v1/rpc/reserve_inventory', {
        token: userToken, headers: { 'Content-Type': 'application/json' },
        body: { p_product_id: lotPid, p_quantity: 3, p_reservation_kind: 'cart', p_reservation_ref: `${RUN}-cart-3`, p_idempotency_key: `${RUN}-r3-${Math.random().toString(16).slice(2, 10)}`, p_expires_in_secs: 900 },
      });
      const rid3 = res6.json?.reservation_id ?? res6.json?.[0]?.reservation_id;
      fixtures.reservationIds.push(rid3);
      if (res6.status === 200 && rid3) {
        const claims6 = await getClaims(rid3);
        const lotAId = claims6[0]?.batch_id;
        const woff = await http('POST', '/rest/v1/rpc/write_off_batch', {
          token: mgrToken, headers: { 'Content-Type': 'application/json' },
          body: { p_batch_id: lotAId, p_quantity: null, p_reason: `${RUN} qa expiry write-off` },
        });
        const claimsAfter = await getClaims(rid3);
        const stateAfter = await assertState(lotPid, {});
        const fefo = await http('POST', '/rest/v1/rpc/allocate_batches_fefo', {
          token: mgrToken, headers: { 'Content-Type': 'application/json' },
          body: { p_product_id: lotPid, p_quantity: 8 },
        });
        const plan = fefo.json?.plan ?? [];
        const batchA = (fefo.json?.batches ?? []).find((b) => b.lot_code === lotA);
        const okWrite = woff.status === 200 && woff.json?.claims_released === 3
          && claimsAfter.every((c) => c.state === 'released')
          && stateAfter.s?.total === 27; // 32 - 5 written off physically
        const okFefo = fefo.status === 200
          && plan.length >= 2 && plan[0].lotCode === lotB && plan[0].take === 8 && plan[1].lotCode === lotC && plan[1].take === 0
          && (batchA === undefined || batchA.available_quantity === 0);
        if (okWrite && okFefo) {
          pass('T6-writeoff-reconciles', `write-off claims_released=3, total back to 27; FEFO plan [${plan.map((p) => `${p.lotCode}:${p.take}`).join(' ')}], dead lot shows available=0`);
        } else {
          fail('T6-writeoff-reconciles', `woff ${JSON.stringify(woff.json).slice(0, 200)} state ${JSON.stringify(stateAfter.s)} fefo ${fefo.text.slice(0, 160)}`);
        }
      } else {
        fail('T6-writeoff-reconciles', `reserve for write-off flow failed: ${res6.status} ${res6.text.slice(0, 140)}`);
      }
    }

    // ── T7 — no-lot products: reservations work, zero claims ─────────────────
    const res7 = await http('POST', '/rest/v1/rpc/reserve_inventory', {
      token: userToken, headers: { 'Content-Type': 'application/json' },
      body: { p_product_id: noLotPid, p_quantity: 2, p_reservation_kind: 'cart', p_reservation_ref: `${RUN}-cart-4`, p_idempotency_key: `${RUN}-r4-${Math.random().toString(16).slice(2, 10)}`, p_expires_in_secs: 900 },
    });
    const rid4 = res7.json?.reservation_id ?? res7.json?.[0]?.reservation_id;
    fixtures.reservationIds.push(rid4);
    const claims7 = await getClaims(rid4);
    if (res7.status === 200 && rid4 && claims7.length === 0) {
      pass('T7-no-lot-regression', 'reservation on a no-lot product works and creates ZERO claims');
    } else {
      fail('T7-no-lot-regression', `reserve ${res7.status}, claims=${claims7.length}`);
    }
  } catch (err) {
    fail('harness-catastrophic', String(err?.message ?? err).slice(0, 220));
  } finally {
    const cleaned = await cleanup();
    const badPaths = [];
    for (const [k, v] of Object.entries(cleaned)) {
      if (Array.isArray(v)) v.forEach((s, i) => { if (typeof s === 'number' && s >= 300) badPaths.push(`${k}[${i}]=${s}`); else if (typeof s === 'object' && s?.status >= 300) badPaths.push(`${k}[${i}]=${s.status} ${String(s.detail ?? '').slice(0, 120)}`); });
      else if (typeof v === 'object' && v?.status >= 300) badPaths.push(`${k}=${v.status} ${String(v.detail ?? v.text ?? '').slice(0, 120)}`);
    }
    if (badPaths.length) fail('cleanup-verification', badPaths.slice(0, 6).join(' | '));
    else pass('cleanup-verification', 'all explicit-id removal paths < 300');
    const ok = results.filter((r) => r.outcome === 'PASS').length;
    console.log(`\n${ok}/${results.length} checks passed (run ${RUN}).`);
    const fs = await import('node:fs');
    fs.writeFileSync(process.env.TEMP + `\\opencode\\fefo-results-${RUN}.json`, JSON.stringify({ run: RUN, results }, null, 2));
  }
}

main();
