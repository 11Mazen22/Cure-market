#!/usr/bin/env node
/**
 * run-journeys.mjs — API-level executor for the 17 authoritative user journeys.
 *
 * SCOPE (B-02/H): runs against a genuine isolated STAGING environment only.
 * Every journey is executed as a live sequence of HTTP calls with explicit
 * assertions; a journey is PASS only when all of its automated checks PASS.
 * Journeys whose positive flow needs UI interaction or seeded state that cannot
 * be created read-only are reported BLOCKED with the exact remaining step and
 * a pointer into docs/STAGING_JOURNEY_RUNBOOK.md.
 *
 * HONESTY RULES BUILT IN:
 *   - Nothing here mutates unless `--mutations` is passed explicitly (write
 *     journeys are BLOCKED by default) and the URL is verified non-production.
 *   - A written/loaded test is never reported as an executed journey: counts
 *     come from real responses of this run only.
 *   - Statuses: PASS | FAIL | BLOCKED | SKIP. No fake passes.
 *
 * ENV:
 *   STAGING_SUPABASE_URL, STAGING_ANON_KEY           (required)
 *   STAGING_CUSTOMER_EMAIL, STAGING_CUSTOMER_PASSWORD (UJ-04/06/09/10/11/12)
 *   STAGING_STAFF_EMAIL,    STAGING_STAFF_PASSWORD    (UJ-14/16)
 *   STAGING_DRIVER_EMAIL,   STAGING_DRIVER_PASSWORD   (UJ-15)
 *
 * USAGE:
 *   node scripts/journeys/run-journeys.mjs --list
 *   node scripts/journeys/run-journeys.mjs                 # read-only probes
 *   node scripts/journeys/run-journeys.mjs --only UJ-01,UJ-13
 *   node scripts/journeys/run-journeys.mjs --mutations     # opt-in writes (staging only)
 *   node scripts/journeys/run-journeys.mjs --json
 *
 * EXIT: 0 = no FAIL; 1 = at least one FAIL; 2 = config error.
 *
 * STATUS: PREPARED — NOT YET EXECUTED (no staging environment exists; B-02 open).
 */

const PROD_REF = 'gntpxffonjvnvadjclpl';
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

const url = (process.env.STAGING_SUPABASE_URL ?? '').replace(/\/+$/, '');
const anon = process.env.STAGING_ANON_KEY ?? '';
const mutations = flag('--mutations');
const only = (opt('--only') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const jsonOut = flag('--json');

const creds = {
  customer: { email: process.env.STAGING_CUSTOMER_EMAIL ?? '', password: process.env.STAGING_CUSTOMER_PASSWORD ?? '' },
  staff:    { email: process.env.STAGING_STAFF_EMAIL ?? '',    password: process.env.STAGING_STAFF_PASSWORD ?? '' },
  driver:   { email: process.env.STAGING_DRIVER_EMAIL ?? '',   password: process.env.STAGING_DRIVER_PASSWORD ?? '' },
};

const JOURNEYS = [
  { id: 'UJ-01', name: 'Anonymous catalog browse',        mode: 'auto' },
  { id: 'UJ-02', name: 'Product search',                  mode: 'auto' },
  { id: 'UJ-03', name: 'Inventory validation',            mode: 'auto' },
  { id: 'UJ-04', name: 'Customer sign-in',                mode: 'auto+creds' },
  { id: 'UJ-05', name: 'Cart (client-side state)',        mode: 'manual' },
  { id: 'UJ-06', name: 'Checkout → order creation',       mode: 'mutating' },
  { id: 'UJ-07', name: 'Manual payment proof + review',   mode: 'manual' },
  { id: 'UJ-08', name: 'Guest QR order tracking',         mode: 'auto' },
  { id: 'UJ-09', name: 'Return request + processing',     mode: 'auto+creds' },
  { id: 'UJ-10', name: 'Prescription submit + review',    mode: 'auto+creds' },
  { id: 'UJ-11', name: 'Special order request',           mode: 'auto+creds' },
  { id: 'UJ-12', name: 'Loyalty balance',                 mode: 'auto+creds' },
  { id: 'UJ-13', name: 'Coupon scope (SEC-012)',          mode: 'auto' },
  { id: 'UJ-14', name: 'Admin console permission probe',  mode: 'auto+staff' },
  { id: 'UJ-15', name: 'Driver assignment flow',          mode: 'auto+creds' },
  { id: 'UJ-16', name: 'Notifications (broadcast/inbox)', mode: 'auto+staff' },
  { id: 'UJ-17', name: 'White-label surfaces',            mode: 'local' },
];

if (flag('--list') || args.length === 0 && (!url || !anon)) {
  console.log('Journeys (17 authoritative; runbook: docs/STAGING_JOURNEY_RUNBOOK.md):');
  for (const j of JOURNEYS) console.log(`  ${j.id}  ${j.mode.padEnd(14)} ${j.name}`);
  if (flag('--list')) process.exit(0);
}

if (!url || !anon) {
  console.error('CONFIG ERROR: STAGING_SUPABASE_URL and STAGING_ANON_KEY are required.');
  console.error('No staging environment exists yet (B-02 open) — these variables must point at an');
  console.error('isolated staging project, never at production. Use --list to see the journeys.');
  process.exit(2);
}
if (url.includes(PROD_REF)) {
  console.error(`CONFIG ERROR: URL contains the PRODUCTION project ref (${PROD_REF}). Refusing to run.`);
  process.exit(2);
}

const baseHeaders = { apikey: anon, 'Content-Type': 'application/json' };
let productId = null;
const tokenCache = {};

async function http(method, path, { token, body } = {}) {
  const headers = { ...baseHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${url}${path}`, {
    method, headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  if (text) { try { json = JSON.parse(text); } catch { /* non-JSON */ } }
  return { status: response.status, text, json };
}

async function getToken(kind) {
  if (tokenCache[kind] !== undefined) return tokenCache[kind];
  const { email, password } = creds[kind];
  if (!email || !password) { tokenCache[kind] = null; return null; }
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = await response.json().catch(() => null);
  tokenCache[kind] = response.ok ? (json?.access_token ?? null) : false;
  return tokenCache[kind];
}

const denied = (status) => status === 401 || status === 403;

const check = (checks, name, status, detail) => checks.push({ name, status, detail });

const RUNNERS = {
  'UJ-01': async () => {
    const checks = [];
    const r = await http('POST', '/rest/v1/rpc/get_catalog_light', { body: {} });
    if (r.status === 200 && Array.isArray(r.json)) {
      productId = r.json[0]?.id ?? r.json[0]?.product_id ?? null;
      check(checks, 'anon-catalog-rpc', r.json.length > 0 ? 'PASS' : 'FAIL',
        r.json.length > 0 ? `HTTP 200, ${r.json.length} item(s)` : 'HTTP 200 but catalog is EMPTY — seed staging fixtures first');
    } else {
      check(checks, 'anon-catalog-rpc', 'FAIL', `HTTP ${r.status}: ${r.text.slice(0, 120)}`);
    }
    return checks;
  },
  'UJ-02': async () => {
    const checks = [];
    const r = await http('POST', '/rest/v1/rpc/search_products', { body: { p_query: 'a', p_limit: 5, p_offset: 0 } });
    if (r.status === 200) check(checks, 'anon-search-rpc', 'PASS', 'HTTP 200 (search responded)');
    else if (r.status === 404) check(checks, 'anon-search-rpc', 'BLOCKED', 'RPC missing — apply pending staging migrations');
    else check(checks, 'anon-search-rpc', 'FAIL', `HTTP ${r.status}: ${r.text.slice(0, 120)}`);
    const inj = await http('POST', '/rest/v1/rpc/search_products', { body: { p_query: "' or 1=1 --", p_limit: 1, p_offset: 0 } });
    if (inj.status === 200 || inj.status === 400) check(checks, 'search-injection-probe', 'PASS', `neutral response (HTTP ${inj.status})`);
    else check(checks, 'search-injection-probe', 'FAIL', `HTTP ${inj.status}`);
    return checks;
  },
  'UJ-03': async () => {
    const checks = [];
    if (!productId) { check(checks, 'validate-inventory', 'BLOCKED', 'no product id available (run UJ-01 first or seed catalog)'); return checks; }
    const r = await http('POST', '/rest/v1/rpc/validate_inventory', { body: { p_product_id: productId, p_requested: 9999999 } });
    if (r.status === 200) {
      const claimsAvailable = r.json === true || r.json?.available === true;
      check(checks, 'validate-inventory', claimsAvailable ? 'FAIL' : 'PASS',
        claimsAvailable ? 'reports 9,999,999 units available — inventory guard broken' : 'correctly rejects impossible quantity');
    } else check(checks, 'validate-inventory', 'FAIL', `HTTP ${r.status}: ${r.text.slice(0, 120)}`);
    return checks;
  },
  'UJ-04': async () => {
    const checks = [];
    const token = await getToken('customer');
    if (token === null) check(checks, 'customer-signin', 'BLOCKED', 'set STAGING_CUSTOMER_EMAIL/PASSWORD');
    else if (token === false) check(checks, 'customer-signin', 'FAIL', 'sign-in rejected with the provided credentials');
    else check(checks, 'customer-signin', 'PASS', 'password grant returned a session');
    return checks;
  },
  'UJ-05': async () => {
    return [{ name: 'manual-ui', status: 'SKIP', detail: 'client-side cart — execute runbook UJ-05 against the staging web build' }];
  },
  'UJ-06': async () => {
    const checks = [];
    const token = await getToken('customer');
    if (token === null) { check(checks, 'checkout', 'BLOCKED', 'set STAGING_CUSTOMER_EMAIL/PASSWORD'); return checks; }
    if (token === false) { check(checks, 'checkout', 'FAIL', 'customer sign-in rejected'); return checks; }
    if (!mutations) { check(checks, 'checkout', 'BLOCKED', 'write journey — rerun with --mutations on confirmed staging'); return checks; }
    if (!productId) { check(checks, 'checkout', 'BLOCKED', 'no product id (run UJ-01 first or seed catalog)'); return checks; }
    const r = await http('POST', '/functions/v1/create-order', {
      token,
      body: {
        idempotencyKey: `staging-harness-${Date.now()}`,
        customer: { fullName: 'Staging Harness', phone: '+201000000000' },
        address: { formatted: 'Staging Harness, Cairo', city: 'Cairo', streetLine: 'Staging Harness St', lat: 30.01, lng: 31.01 },
        payment: { method: 'cod', label: 'Cash on delivery' },
        expectedPricing: { subtotal: 0, discount: 0, tax: 0, shipping: 0, total: 0 },
        cartLines: [{ productId, quantity: 1, unitPrice: 0, name: 'staging-harness-line' }],
      },
    });
    if (r.status === 200 || r.status === 201) check(checks, 'create-order', 'PASS', `HTTP ${r.status} (synthetic order created — clean up per runbook)`);
    else check(checks, 'create-order', 'FAIL', `HTTP ${r.status}: ${r.text.slice(0, 140)}`);
    return checks;
  },
  'UJ-07': async () => {
    return [{ name: 'manual-payment', status: 'SKIP', detail: 'storage upload + staff review — execute runbook UJ-07' }];
  },
  'UJ-08': async () => {
    const checks = [];
    const noToken = await http('POST', '/functions/v1/track-order', { body: { order_id: '00000000-0000-4000-8000-000000000000' } });
    check(checks, 'tracking-no-auth', noToken.status === 401 ? 'PASS' : 'FAIL', `HTTP ${noToken.status} (expected 401)`);
    const dummy = await http('POST', '/functions/v1/track-order', { body: { order_id: '00000000-0000-4000-8000-000000000000', token: '0'.repeat(32) } });
    const leak = /qr_token/.test(dummy.text);
    check(checks, 'tracking-invalid-token', dummy.status === 404 && !leak ? 'PASS' : 'FAIL', `HTTP ${dummy.status}${leak ? ' + token field leaked' : ''} (expected 404)`);
    return checks;
  },
  'UJ-09': async () => {
    const checks = [];
    const anonInsert = await http('POST', '/rest/v1/return_requests', { body: { order_id: '00000000-0000-4000-8000-000000000000' } });
    check(checks, 'anon-return-denied', denied(anonInsert.status) ? 'PASS' : 'FAIL', `HTTP ${anonInsert.status} (anon must not insert)`);
    const token = await getToken('customer');
    if (token === null) check(checks, 'customer-return-flow', 'BLOCKED', 'set STAGING_CUSTOMER_EMAIL/PASSWORD (+ --mutations) for the positive flow');
    else if (!mutations) check(checks, 'customer-return-flow', 'BLOCKED', 'write journey — rerun with --mutations on confirmed staging');
    else check(checks, 'customer-return-flow', 'BLOCKED', 'positive return flow needs a delivered order — follow runbook UJ-09 steps');
    return checks;
  },
  'UJ-10': async () => {
    const checks = [];
    const anonRead = await http('GET', '/rest/v1/prescriptions?select=id&limit=3');
    check(checks, 'anon-prescriptions-closed', (anonRead.status === 200 && Array.isArray(anonRead.json) && anonRead.json.length === 0) || denied(anonRead.status) ? 'PASS' : 'FAIL',
      `HTTP ${anonRead.status}${Array.isArray(anonRead.json) ? `, ${anonRead.json.length} row(s)` : ''}`);
    check(checks, 'prescription-submit-flow', 'BLOCKED', 'storage upload + staff review — runbook UJ-10 (+ customer creds)');
    return checks;
  },
  'UJ-11': async () => {
    const checks = [];
    const anonInsert = await http('POST', '/rest/v1/special_order_requests', { body: { note: 'staging-harness' } });
    check(checks, 'anon-special-order-denied', denied(anonInsert.status) ? 'PASS' : 'FAIL', `HTTP ${anonInsert.status} (anon must not insert)`);
    check(checks, 'customer-special-order-flow', 'BLOCKED', 'needs customer creds + --mutations — runbook UJ-11');
    return checks;
  },
  'UJ-12': async () => {
    const checks = [];
    const anon = await http('POST', '/rest/v1/rpc/get_loyalty_balance', { body: {} });
    check(checks, 'anon-loyalty-denied', denied(anon.status) ? 'PASS' : (anon.status === 404 ? 'BLOCKED' : 'FAIL'), `HTTP ${anon.status} (anon must be denied)`);
    const token = await getToken('customer');
    if (token === null) check(checks, 'customer-loyalty-balance', 'BLOCKED', 'set STAGING_CUSTOMER_EMAIL/PASSWORD');
    else if (token === false) check(checks, 'customer-loyalty-balance', 'FAIL', 'customer sign-in rejected');
    else {
      const r = await http('POST', '/rest/v1/rpc/get_loyalty_balance', { token, body: {} });
      check(checks, 'customer-loyalty-balance', r.status === 200 ? 'PASS' : 'FAIL', `HTTP ${r.status}`);
    }
    return checks;
  },
  'UJ-13': async () => {
    const checks = [];
    const coupons = await http('GET', '/rest/v1/coupons?select=id&limit=3');
    check(checks, 'anon-coupons-closed',
      (coupons.status === 200 && Array.isArray(coupons.json) && coupons.json.length === 0) || denied(coupons.status) ? 'PASS' : 'FAIL',
      `HTTP ${coupons.status}${Array.isArray(coupons.json) ? `, ${coupons.json.length} row(s)` : ''}`);
    const probe = await http('POST', '/rest/v1/rpc/validate_coupon', { body: { p_code: 'WT-SMOKE-NONEXISTENT' } });
    const leak = /PGRST\d|syntax error|relation ".*" does not exist/.test(probe.text);
    check(checks, 'validate-coupon-controlled', probe.status < 500 && !leak ? 'PASS' : 'FAIL', `HTTP ${probe.status}${leak ? ' + error leakage' : ''}`);
    return checks;
  },
  'UJ-14': async () => {
    const checks = [];
    const anon = await http('POST', '/rest/v1/rpc/get_orders_dashboard', { body: {} });
    check(checks, 'anon-admin-rpc-denied', denied(anon.status) ? 'PASS' : (anon.status === 404 ? 'BLOCKED' : 'FAIL'), `HTTP ${anon.status} (anon must be denied)`);
    const token = await getToken('staff');
    if (token === null) check(checks, 'staff-admin-rpc', 'BLOCKED', 'set STAGING_STAFF_EMAIL/PASSWORD');
    else if (token === false) check(checks, 'staff-admin-rpc', 'FAIL', 'staff sign-in rejected');
    else {
      const r = await http('POST', '/rest/v1/rpc/get_orders_dashboard', { token, body: {} });
      check(checks, 'staff-admin-rpc', r.status === 200 ? 'PASS' : 'FAIL', `HTTP ${r.status}`);
    }
    return checks;
  },
  'UJ-15': async () => {
    const checks = [];
    const anon = await http('POST', '/rest/v1/rpc/driver_accept_assignment', { body: { p_assignment_id: '00000000-0000-4000-8000-000000000000' } });
    check(checks, 'anon-driver-rpc-denied', denied(anon.status) ? 'PASS' : (anon.status === 404 ? 'BLOCKED' : 'FAIL'), `HTTP ${anon.status} (anon must be denied)`);
    check(checks, 'driver-assignment-flow', 'BLOCKED', 'needs driver creds + a seeded pending assignment — follow runbook UJ-15 with --mutations');
    return checks;
  },
  'UJ-16': async () => {
    const checks = [];
    const anon = await http('POST', '/rest/v1/rpc/broadcast_notification', { body: { p_type: 'harness', p_category: 'system', p_title: 'x', p_body: 'x', p_data: {} } });
    check(checks, 'anon-broadcast-denied', denied(anon.status) ? 'PASS' : (anon.status === 404 ? 'BLOCKED' : 'FAIL'), `HTTP ${anon.status} (anon must be denied)`);
    const token = await getToken('staff');
    if (token === null) check(checks, 'staff-broadcast', 'BLOCKED', 'set STAGING_STAFF_EMAIL/PASSWORD');
    else if (!mutations) check(checks, 'staff-broadcast', 'BLOCKED', 'broadcast writes notifications — rerun with --mutations on staging');
    else {
      const r = await http('POST', '/rest/v1/rpc/broadcast_notification', { token, body: { p_type: 'harness', p_category: 'system', p_title: 'staging-harness', p_body: 'ignore', p_data: {} } });
      check(checks, 'staff-broadcast', r.status === 200 ? 'PASS' : 'FAIL', `HTTP ${r.status}`);
    }
    return checks;
  },
  'UJ-17': async () => {
    return [{ name: 'local-white-label-gate', status: 'SKIP', detail: 'run `npm run lint` locally (white-label gate, 40/40 surfaces) and record with the release evidence — not a staging journey' }];
  },
};

function journeyStatus(checks) {
  if (checks.some((c) => c.status === 'FAIL')) return 'FAIL';
  if (checks.some((c) => c.status === 'BLOCKED')) return 'BLOCKED';
  if (checks.some((c) => c.status === 'PASS')) return 'PASS';
  return 'SKIP';
}

(async () => {
  const selected = JOURNEYS.filter((j) => only.length === 0 || only.includes(j.id));
  console.log(`journeys — target host: ${new URL(url).host} | mode: ${mutations ? 'mutations ENABLED' : 'read-only'} | selected: ${selected.length}/17`);
  console.log('');

  const results = [];
  for (const j of selected) {
    let checks;
    try {
      checks = await RUNNERS[j.id]();
    } catch (error) {
      checks = [{ name: j.id, status: 'FAIL', detail: `unexpected error: ${String(error).slice(0, 160)}` }];
    }
    const status = journeyStatus(checks);
    results.push({ id: j.id, name: j.name, mode: j.mode, status, checks });
    console.log(`${j.id}  ${status.padEnd(7)} ${j.name}`);
    for (const c of checks) console.log(`        [${c.status.padEnd(7)}] ${c.name} — ${c.detail}`);
  }

  const summary = {
    passed: results.filter((r) => r.status === 'PASS').length,
    failed: results.filter((r) => r.status === 'FAIL').length,
    blocked: results.filter((r) => r.status === 'BLOCKED').length,
    skipped: results.filter((r) => r.status === 'SKIP').length,
    executed: results.filter((r) => r.checks.some((c) => c.status === 'PASS' || c.status === 'FAIL')).length,
  };
  console.log('');
  console.log(`summary: PASS ${summary.passed} / FAIL ${summary.failed} / BLOCKED ${summary.blocked} / SKIP ${summary.skipped} (executed with live probes: ${summary.executed}/${selected.length}).`);
  console.log('Reminder: release tracking counts only journeys actually executed and PASSED on real staging.');

  if (jsonOut) {
    console.log('');
    console.log(JSON.stringify({ target_host: new URL(url).host, mode: mutations ? 'mutations' : 'read-only', generated_at: new Date().toISOString(), summary, journeys: results }, null, 2));
  }

  process.exit(summary.failed > 0 ? 1 : 0);
})().catch((error) => {
  console.error('journeys harness crashed:', error);
  process.exit(2);
});
