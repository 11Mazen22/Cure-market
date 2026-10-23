#!/usr/bin/env node
/**
 * qa/create-order-rx-gate-verification.mjs — deployment regression for the
 * restored create-order prescription gate and the commit_checkout_order
 * transaction path (session 18, master-prompt §5.1).
 *
 * STATUS 2026-10-21: executed LIVE against deployed create-order v24 with the
 * recorded results in docs/evidence/session-18/RX_GATE_LIVE_REGRESSION.json
 * (T1–T5 of this plan + T6 stale-quote 409 + T7 rx-link). This run needed no
 * service-role key: fixtures were written by the operator SQL session, user
 * sessions were obtained by password grant, storage and pharmacist approval
 * went through the real RLS policies. This script remains the env-keyed
 * variant for future re-runs.
 *
 * Verifies against the live project, synthetic fixtures only:
 *
 *   T1  create-order returns 422 prescription_required when a cart line is a
 *       requires_prescription product and no prescription id is supplied.
 *   T2  create-order returns 422 prescription_not_approved when the supplied
 *       id is NOT owned by the caller (forged id tamper probe).
 *   T3  create-order returns 422 prescription_not_approved when the supplied
 *       id IS the caller's but review_status != 'approved'.
 *   T4  Full happy path: valid own approved prescription -> HTTP 200, order
 *       created with server-computed pricing, order_items +
 *       order_prescriptions + inventory commit all written, idempotent replay
 *       returns the same order id.
 *   T5  Negative idempotency: the same idempotencyKey replays rather than
 *       duplicates the order.
 *
 * Every fixture row is per-run tagged (s18-<runid>) and cleaned to zero in a
 * final phase; cleanup failures are reported, never silent.
 *
 * ENV: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (required —
 * service key is used ONLY for fixture create/cleanup via PostgREST, never
 * written anywhere). Never commit credentials.
 *
 * USAGE: node scripts/qa/create-order-rx-gate-verification.mjs [--json]
 * EXIT: 0 when every test PASSes; 1 otherwise.
 */

const args = process.argv.slice(2);
const jsonOut = args.includes('--json');

const SUPABASE_URL = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

if (!SUPABASE_URL || !anonKey || !serviceKey) {
  console.error('CONFIG ERROR: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
  console.error('Provide them via environment (never hardcode/commit). Refusing to run without all three.');
  process.exit(2);
}

const RUN = 's19-' + Math.random().toString(16).slice(2, 10);
const tests = [];
const fixtures = { productIds: [], productRowIds: [], users: [], orderIds: [], reservationIds: [], prescriptionIds: [], storageObjects: [], profiles: [] };
const record = (name, status, detail) => tests.push({ name, status, detail });
const pass = (name, detail) => record(name, 'PASS', detail);
const fail = (name, detail) => record(name, 'FAIL', detail);

const results = {};

async function http(method, path, { token, body, headers } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  return { status: res.status, text, json };
}

const serviceHeaders = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
  Prefer: 'return=representation',
};

async function svcInsert(table, row) {
  const r = await http('POST', `/rest/v1/${table}`, { headers: serviceHeaders, body: row });
  if (r.status >= 300) throw new Error(`fixture insert ${table} failed: HTTP ${r.status} ${r.text.slice(0, 200)}`);
  return r.json;
}

async function svcDelete(table, column, values) {
  if (!values.length) return [];
  const filter = `${column}=in.(${values.map((v) => `"${v}"`).join(',')})`;
  const r = await http('DELETE', `/rest/v1/${table}?${filter}`, { headers: serviceHeaders });
  // Keep the failure body so cleanup diagnostics point at the real blocker.
  return r.status >= 300 ? { status: r.status, table, detail: r.text.slice(0, 300) } : r.status;
}

async function cleanup() {
  const out = {};
  // Cleanup order: children → parents. Notification and prescription-review
  // rows are killed by range prefix (no indexed filter needed at these
  // volumes); storage objects are deleted per-path via the Storage API.
  out.order_prescriptions = (await svcDelete('order_prescriptions', 'order_id', fixtures.orderIds)).status;
  out.order_items = (await svcDelete('order_items', 'order_id', fixtures.orderIds)).status;
  out.order_status_history = (await svcDelete('order_status_history', 'order_id', fixtures.orderIds)).status;
  out.orders = (await svcDelete('orders', 'id', fixtures.orderIds)).status;
  out.notifications = (await svcDelete('notifications', 'user_id', fixtures.users)).status;
  // Reservations are committed (state=committed) and must be released/deleted with care:
  // commit_inventory keeps rows referenced by stock_movements — delete movements first where reservation-tagged.
  out.inventory_reservations = (await svcDelete('inventory_reservations', 'id', fixtures.reservationIds)).status;
  out.stock_movements = (await svcDelete('stock_movements', 'reservation_id', fixtures.reservationIds)).status;
  out.prescriptionReviewHistory = (await svcDelete('prescription_review_history', 'prescription_id', fixtures.prescriptionIds)).status;
  out.prescriptions = (await svcDelete('prescriptions', 'id', fixtures.prescriptionIds)).status;
  out.storageObjects = [];
  for (const path of fixtures.storageObjects) {
    const r = await http('DELETE', `/storage/v1/object/prescriptions/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: serviceHeaders });
    out.storageObjects.push(r.status);
  }
  out.products = (await svcDelete('products', 'id', fixtures.productRowIds)).status;
  out.profiles = (await svcDelete('profiles', 'id', fixtures.profiles)).status;
  const userDeletes = [];
  for (const uid of fixtures.users) {
    const r = await http('DELETE', `/auth/v1/admin/users/${uid}`, { headers: serviceHeaders });
    userDeletes.push(r.status);
  }
  out.authUsersPerUser = userDeletes;
  return out;
}

// Deterministic password so the password grant is possible:
const FIXTURE_PASSWORD = 'S18-Qa-' + 'x'.repeat(8) + '!';

async function createAuthUserWithPassword(email) {
  const r = await http('POST', '/auth/v1/admin/users', {
    headers: serviceHeaders,
    body: { email, password: FIXTURE_PASSWORD, email_confirm: true },
  });
  if (r.status >= 300 || !r.json?.id) throw new Error(`auth user create failed: HTTP ${r.status} ${r.text.slice(0, 200)}`);
  const uid = r.json.id;
  fixtures.users.push(uid);
  fixtures.profiles.push(uid);
  const g = await http('POST', '/auth/v1/token?grant_type=password', {
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: { email, password: FIXTURE_PASSWORD },
  });
  if (g.status !== 200 || !g.json?.access_token) throw new Error(`password grant failed: HTTP ${g.status} ${g.text.slice(0, 160)}`);
  return { uid, accessToken: g.json.access_token };
}

// Coordinates inside the Zone A polygon of the masakin-dhabbat-2 branch
// (branch lat/lng 30.0569,31.4005 checked read-only; ~1.9 km away).
const FIXTURE_COORDS = { lat: 30.0671, lng: 31.4113 };

async function main() {
  const runId = RUN;
  try {
    // ── Fixtures ─────────────────────────────────────────────────────────────
    // Two products: one prescription-required (systematic name, synthetic),
    // one OTC control. Priced 10.00 each.
    for (const requiresRx of [true, false]) {
      const productNameEn = `${RUN}-QA-${requiresRx ? 'RX' : 'OTC'}`;
      const product = await svcInsert('products', {
        'Name': productNameEn,
        'Name_Ar': `${RUN}-QA-فئة${requiresRx ? 'RX' : 'OTC'}`,
        'Name_En': `${RUN}-QA-${requiresRx ? 'RX' : 'OTC'}`,
        'Code': `${RUN}-${requiresRx ? 'RX' : 'OTC'}`,
        'Barcode': `${RUN}-${requiresRx ? 'RX' : 'OTC'}`.slice(0, 30),
        'Price': 10,
        'Stock': 50,
        'Category_Name': 'QA-Fixtures',
        'Category_Name_En': 'QA-Fixtures',
        'is_active': true,
        'requires_prescription': requiresRx,
      });
      if (!Array.isArray(product) || !product[0]?.id) throw new Error('product fixture failed');
      fixtures.productRowIds.push(product[0].id);
      fixtures.productIds.push(product[0].id);
    }
    const [rxProductId, otcProductId] = fixtures.productIds;

    // One synthetic customer with a real session.
    const customer = await createAuthUserWithPassword(`${runId}.cust@qa.invalid`);
    const userToken = customer.accessToken;

    // One synthetic pharmacist (reviewer) — used to approve the prescription.
    const pharmacist = await createAuthUserWithPassword(`${runId}.pharm@qa.invalid`);
    // profiles rows are created by the on_auth_user_created trigger; patch the
    // roles explicitly (service-role write; the guard trigger permits this set).
    await http('PATCH', `/rest/v1/profiles?id=eq.${customer.uid}`, {
      headers: serviceHeaders,
      body: { full_name: `${RUN} Cust`, phone: '+201000000001', role: 'customer', status: 'Active' },
    });
    await http('PATCH', `/rest/v1/profiles?id=eq.${pharmacist.uid}`, {
      headers: serviceHeaders,
      body: { full_name: `${RUN} Pharm`, phone: '+201000000002', role: 'pharmacist', status: 'Active' },
    });

    // One private storage object for the prescription evidence
    // (the workflow trigger enforces an existing object on approval).
    // Prescription row id is generated client-side because the integrity guard
    // requires image_path to be exactly `<user_id>/<prescription_id>/…`.
    const prescriptionId = crypto.randomUUID();
    fixtures.prescriptionIds.push(prescriptionId);
    const imagePath = `${customer.uid}/${prescriptionId}/${runId}-rx.jpg`;
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/prescriptions/${imagePath}`, {
      method: 'POST',
      headers: { ...serviceHeaders, 'Content-Type': 'image/jpeg' },
      body: Buffer.from('s18 synthetic prescription evidence, not a real image'),
    });
    if (up.status >= 300) throw new Error(`storage fixture upload failed: HTTP ${up.status}`);
    fixtures.storageObjects.push(imagePath);

    // Prescription submitted by the customer (pending) with the exact
    // `<user_id>/<prescription_id>` path the integrity trigger requires.
    const rxInsert = await http('POST', '/rest/v1/prescriptions', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: { id: prescriptionId, user_id: customer.uid, name: `${RUN} Med`, dose: '1 tab', doctor: `${RUN} Dr`, rx_number: `${RUN}-RX`, image_path: imagePath, submission_source: 'scan' },
    });
    if (rxInsert.status >= 300) throw new Error(`prescription fixture failed: HTTP ${rxInsert.status} ${rxInsert.text.slice(0, 200)}`);

    // Pharmacist approves: the trigger requires staff identity + reviewed_at.
    const approve = await http('PATCH', `/rest/v1/prescriptions?id=eq.${prescriptionId}`, {
      token: pharmacist.accessToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: { review_status: 'approved', reviewed_by: pharmacist.uid, reviewed_at: new Date().toISOString() },
    });
    if (approve.status >= 300) throw new Error(`approve failed: HTTP ${approve.status} ${approve.text.slice(0, 200)}`);

    // T1 — forged foreign prescription id (tamper probe).
    const forgedId = '00000000-0000-4000-8000-000000000000';
    const idempotencyT1 = `${runId}-t1-key-${Math.random().toString(16).slice(2, 10)}`;
    const t1 = await http('POST', '/functions/v1/create-order', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: {
        idempotencyKey: idempotencyT1,
        customer: { userId: customer.uid, email: `${runId}.cust@qa.invalid`, fullName: `${RUN} Cust`, phone: '+201000000001' },
        address: { formatted: `${RUN} St, Cairo`, city: 'Cairo', streetLine: `${RUN} St`, ...FIXTURE_COORDS },
        payment: { method: 'cod', label: 'Cash on delivery' },
        expectedPricing: { subtotal: 10, discount: 0, tax: 0, shipping: 0, total: 10 },
        cartLines: [{ productId: rxProductId, quantity: 1, unitPrice: 10, name: `${RUN} RX` }],
        prescriptionIds: [forgedId],
      },
    });
    if (t1.status === 422 && t1.json?.error === 'prescription_not_approved') {
      pass('T2-forged-prescription-rejected', '422 prescription_not_approved for a foreign id');
    } else {
      fail('T2-forged-prescription-rejected', `HTTP ${t1.status}: ${t1.text.slice(0, 160)}`);
    }

    // T2 — own prescription still pending (not approved yet): must reject.
    // Create a second pending prescription for the same customer.
    const pendingId = crypto.randomUUID();
    fixtures.prescriptionIds.push(pendingId);
    const imagePath2 = `${customer.uid}/${pendingId}/${runId}-rx2.jpg`;
    const up2 = await fetch(`${SUPABASE_URL}/storage/v1/object/prescriptions/${imagePath2}`, {
      method: 'POST',
      headers: { ...serviceHeaders, 'Content-Type': 'image/jpeg' },
      body: Buffer.from('s18 synthetic pending evidence'),
    });
    fixtures.storageObjects.push(imagePath2);
    const rx2 = await http('POST', '/rest/v1/prescriptions', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: { id: pendingId, user_id: customer.uid, name: `${RUN} Med2`, dose: '1 tab', doctor: `${RUN} Dr`, rx_number: `${RUN}-RX2`, image_path: imagePath2, submission_source: 'scan' },
    });
    if (rx2.status >= 300) throw new Error(`pending prescription fixture failed: HTTP ${rx2.status} ${rx2.text.slice(0, 200)}`);

    const t2 = await http('POST', '/functions/v1/create-order', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: {
        idempotencyKey: `${runId}-t2-key-${Math.random().toString(16).slice(2, 10)}`,
        customer: { userId: customer.uid, fullName: `${RUN} Cust`, phone: '+201000000001' },
        address: { formatted: `${RUN} St, Cairo`, city: 'Cairo', streetLine: `${RUN} St`, ...FIXTURE_COORDS },
        payment: { method: 'cod', label: 'Cash on delivery' },
        expectedPricing: { subtotal: 10, discount: 0, tax: 0, shipping: 0, total: 10 },
        cartLines: [{ productId: rxProductId, quantity: 1, unitPrice: 10, name: `${RUN} RX` }],
        prescriptionIds: [pendingId],
      },
    });
    if (t2.status === 422 && t2.json?.error === 'prescription_not_approved') {
      pass('T3-pending-prescription-rejected', '422 prescription_not_approved for own unapproved prescription');
    } else {
      fail('T3-pending-prescription-rejected', `HTTP ${t2.status}: ${t2.text.slice(0, 160)}`);
    }

    // T3 — no prescription at all.
    const t3 = await http('POST', '/functions/v1/create-order', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: {
        idempotencyKey: `${runId}-t3-key-${Math.random().toString(16).slice(2, 10)}`,
        customer: { userId: customer.uid, fullName: `${RUN} Cust`, phone: '+201000000001' },
        address: { formatted: `${RUN} St, Cairo`, city: 'Cairo', streetLine: `${RUN} St`, ...FIXTURE_COORDS },
        payment: { method: 'cod', label: 'Cash on delivery' },
        expectedPricing: { subtotal: 10, discount: 0, tax: 0, shipping: 0, total: 10 },
        cartLines: [{ productId: rxProductId, quantity: 1, unitPrice: 10, name: `${RUN} RX` }],
      },
    });
    if (t3.status === 422 && t3.json?.error === 'prescription_required') {
      pass('T1-prescription-required', '422 prescription_required with no prescription supplied');
    } else {
      fail('T1-prescription-required', `HTTP ${t3.status}: ${t3.text.slice(0, 160)}`);
    }

    // T4 — happy path through the approved own prescription, WITH a valid cart
    // reservation (commit_checkout_order requires a real reservation per line).
    const reserve = await http('POST', '/rest/v1/rpc/reserve_inventory', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: {
        p_product_id: rxProductId,
        p_quantity: 2,
        p_reservation_kind: 'cart',
        p_reservation_ref: `${runId}-cart`,
        p_idempotency_key: `${runId}-reserve-${Math.random().toString(16).slice(2, 10)}`,
        p_expires_in_secs: 900,
      },
    });
    if (reserve.status !== 200) throw new Error(`reserve_inventory failed: HTTP ${reserve.status} ${reserve.text.slice(0, 200)}`);
    const reservationId = reserve.json?.reservation_id;
    fixtures.reservationIds.push(reservationId);

    // Match the live delivery quote the server will compute (zone fee can be
    // surging; expectedPricing must match it exactly or the checkout 409s).
    const zoneProbe = await http('POST', '/rest/v1/rpc/resolve_delivery_zone', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: { p_lat: FIXTURE_COORDS.lat, p_lng: FIXTURE_COORDS.lng, p_subtotal: 20 },
    });
    const zoneRow = Array.isArray(zoneProbe.json) ? zoneProbe.json[0] : null;
    if (!zoneRow) throw new Error(`fixture coordinates do not resolve a delivery zone: ${zoneProbe.text.slice(0, 160)}`);
    const shippingFee = Math.round(Number(zoneRow.effective_fee) * 100) / 100;
    const happyPricing = { subtotal: 20, discount: 0, tax: 0, shipping: shippingFee, total: (20 + shippingFee) };

    const idemKey = `${runId}-order-key-${Math.random().toString(16).slice(2, 10)}`;
    const happy = await http('POST', '/functions/v1/create-order', {
      token: userToken,
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: {
        idempotencyKey: idemKey,
        customer: { userId: customer.uid, email: `${runId}.cust@qa.invalid`, fullName: `${RUN} Cust`, phone: '+201000000001' },
        address: { formatted: `${RUN} St, Cairo`, city: 'Cairo', streetLine: `${RUN} St`, ...FIXTURE_COORDS },
        payment: { method: 'cod', label: 'Cash on delivery' },
        expectedPricing: happyPricing,
        cartLines: [{ productId: rxProductId, quantity: 2, unitPrice: 10, name: `${RUN} OTC`, reservationId }],
        prescriptionIds: [prescriptionId],
      },
    });
    if (happy.status === 200 && happy.json?.order?.id) {
      const orderId = happy.json.order.id;
      fixtures.orderIds.push(orderId);
      pass('T4-happy-path-order-created', `200 order ${orderId} (server total: ${happy.json.order.total})`);

      // Verify the order row, items, prescription link and committed inventory.
      const ord = await http('GET', `/rest/v1/orders?id=eq.${orderId}&select=id,status,subtotal,total,branch_id,user_id`, { headers: serviceHeaders });
      const orderRow = ord.json?.[0];
      if (orderRow && orderRow.status === 'pending' && orderRow.subtotal === 20 && orderRow.branch_id) {
        pass('T4-order-row-authoritative', 'pending / subtotal 20.00 / branch resolved');
      } else {
        fail('T4-order-row-authoritative', JSON.stringify(orderRow ?? ord.text.slice(0, 160)));
      }

      const items = await http('GET', `/rest/v1/order_items?order_id=eq.${orderId}&select=product_id,quantity,unit_price`, { headers: serviceHeaders });
      if (items.json?.length === 1 && items.json[0].quantity === 2) pass('T4-order-items-written', '1 line, qty 2');
      else fail('T4-order-items-written', JSON.stringify(items.json ?? items.text.slice(0, 160)));

      const links = await http('GET', `/rest/v1/order_prescriptions?order_id=eq.${orderId}&select=prescription_id,order_id`, { headers: serviceHeaders });
      if (Array.isArray(links.json) && links.json.some((l) => l.prescription_id === prescriptionId)) {
        pass('T4-prescription-linked', 'approved prescription linked into order_prescriptions');
      } else {
        // Diagnostic second look: did the row land under any other order?
        const byRx = await http('GET', `/rest/v1/order_prescriptions?prescription_id=eq.${prescriptionId}&select=order_id`, { headers: serviceHeaders });
        fail('T4-prescription-linked', `by-order=${JSON.stringify(links.json)} by-rx=${JSON.stringify(byRx.json)} (expected rx ${prescriptionId})`);
      }

      const resv = await http('GET', `/rest/v1/inventory_reservations?id=eq.${reservationId}&select=state,order_id`, { headers: serviceHeaders });
      if (resv.json?.[0]?.state === 'committed' && resv.json[0].order_id === orderId) {
        pass('T4-inventory-committed', 'reservation committed against the order inside the transaction');
      } else {
        fail('T4-inventory-committed', JSON.stringify(resv.json ?? resv.text.slice(0, 160)));
      }

      // T5 — idempotent replay: same key, must return the SAME order id with
      // idempotent_replay or a duplicate-free 200.
      const replay = await http('POST', '/functions/v1/create-order', {
        token: userToken,
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: {
          idempotencyKey: idemKey,
          customer: { userId: customer.uid, fullName: `${RUN} Cust`, phone: '+201000000001' },
          address: { formatted: `${RUN} St, Cairo`, city: 'Cairo', streetLine: `${RUN} St`, ...FIXTURE_COORDS },
          payment: { method: 'cod', label: 'Cash on delivery' },
          expectedPricing: happyPricing,
          cartLines: [{ productId: rxProductId, quantity: 2, unitPrice: 10, name: `${RUN} OTC`, reservationId }],
          prescriptionIds: [prescriptionId],
        },
      });
      if (replay.status === 200 && replay.json?.order?.id === orderId && replay.json?.order?.idempotent_replay === true) {
        pass('T5-idempotent-replay', 'same order id replayed, no duplicate');
      } else {
        fail('T5-idempotent-replay', `HTTP ${replay.status}: ${replay.text.slice(0, 160)}`);
      }

      // T6 — admin lifecycle spot-check (Orders): canonical transitions via
      // admin_transition_order as a pharmacist (the lowest staff tier the
      // gate accepts): a single hop (pending → payment_pending), a multi-hop
      // (payment_pending → preparing, resolved by _order_status_path), the
      // customer rejection, and the history rows. The order is then cancelled
      // out of the fulfillment-lock band so the cleaner can unlink evidence.
      const custTransition = await http('POST', '/rest/v1/rpc/admin_transition_order', {
        token: userToken,
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: { p_order_id: orderId, p_next_status: 'confirmed' },
      });
      const tr1 = await http('POST', '/rest/v1/rpc/admin_transition_order', {
        token: pharmacist.accessToken,
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: { p_order_id: orderId, p_next_status: 'payment_pending' },
      });
      const tr2 = await http('POST', '/rest/v1/rpc/admin_transition_order', {
        token: pharmacist.accessToken,
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: { p_order_id: orderId, p_next_status: 'preparing' },
      });
      const ordAfter = await http('GET', `/rest/v1/orders?id=eq.${orderId}&select=status`, { headers: serviceHeaders });
      const hist = await http('GET', `/rest/v1/order_status_history?order_id=eq.${orderId}&select=previous_status,new_status`, { headers: serviceHeaders });
      const custBlocked = custTransition.status >= 400 && custTransition.text.includes('insufficient_privilege');
      const staffMoved = tr1.status === 200 && tr2.status === 200 && ordAfter.json?.[0]?.status === 'preparing';
      const histWritten = Array.isArray(hist.json)
        && hist.json.some((h) => h.new_status === 'payment_pending')
        && hist.json.some((h) => h.new_status === 'preparing');
      // Leave the fulfillment-lock band (preparing…out_for_delivery):
      // admin_transition_order routes 'cancelled' through execute_order_cancellation.
      const tr3 = await http('POST', '/rest/v1/rpc/admin_transition_order', {
        token: pharmacist.accessToken,
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: { p_order_id: orderId, p_next_status: 'cancelled' },
      });
      const cancelledOut = tr3.status === 200;
      if (custBlocked && staffMoved && histWritten && cancelledOut) {
        pass('T6-admin-order-transitions', 'customer 403 insufficient_privilege; pharmacist pending→payment_pending (hop) →preparing (multi-hop), history rows written, then cancelled out of the fulfillment lock');
      } else {
        fail('T6-admin-order-transitions',
          `cust403=${custBlocked} (HTTP ${custTransition.status} ${custTransition.text.slice(0, 90)})`
          + ` tr1=${tr1.status} tr2=${tr2.status} statusAfter=${JSON.stringify(ordAfter.json)}`
          + ` hist=${JSON.stringify(hist.json ?? hist.text.slice(0, 90))}`
          + ` cancel=${tr3.status} ${tr3.text.slice(0, 90)}`);
      }
    } else {
      fail('T4-happy-path-order-created', `HTTP ${happy.status}: ${happy.text.slice(0, 200)}`);
    }
  } catch (e) {
    fail('harness-error', e instanceof Error ? e.message : String(e));
  } finally {
    const cleanupOut = await cleanup();
    results.runId = RUN;
    results.tests = tests;
    results.cleanup = cleanupOut;
    const failedCleanup = Object.entries(cleanupOut).filter(([, s]) => typeof s === 'number' && s >= 300);
    if (failedCleanup.length) {
      record('cleanup-verification', 'FAIL', JSON.stringify(failedCleanup));
    } else {
      record('cleanup-verification', 'PASS', 'every fixture table returned <300 for deletion');
    }
  }

  const failed = tests.filter((t) => t.status === 'FAIL');
  if (jsonOut) console.log(JSON.stringify(results, null, 2));
  else {
    for (const t of tests) console.log(`${t.status.padEnd(4)}  ${t.name}  —  ${t.detail}`);
    console.log(`\n${tests.length - failed.length}/${tests.length} checks passed (run ${RUN}).`);
  }
  process.exit(failed.length ? 1 : 0);
}

main();
