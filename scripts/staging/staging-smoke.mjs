#!/usr/bin/env node
/**
 * staging-smoke.mjs — read-only acceptance probe for a Supabase STAGING instance.
 *
 * PURPOSE (B-02/B-03): as soon as a genuine isolated staging environment exists
 * (staging project or preview branch with the pending migrations applied), this
 * script verifies — without mutating anything — that:
 *
 *   1. the REST endpoint and anon key are live;
 *   2. the public catalog RPC works for anonymous visitors (UJ-01 contract);
 *   3. anonymous reads of privileged tables return zero rows or are denied
 *      (`orders`, `coupons`, `profiles`, `notifications`) — the SEC-014
 *      least-privilege expectations, and the SEC-012 coupon-scoping gate;
 *   4. `validate_coupon` behaves (no 5xx, no database error leakage);
 *   5. the Auth service answers.
 *
 * SAFETY:
 *   - Read-only. Never inserts, updates, or deletes.
 *   - Refuses to run against the production project ref (hardcoded denylist).
 *   - No secrets are printed; only statuses and HTTP codes.
 *
 * ENV:
 *   STAGING_SUPABASE_URL   e.g. https://<staging-ref>.supabase.co
 *   STAGING_ANON_KEY       the staging instance's anon (publishable) key
 *
 * USAGE:
 *   node scripts/staging/staging-smoke.mjs --dry-run     # config/plan echo, no network
 *   node scripts/staging/staging-smoke.mjs               # run the probes
 *
 * EXIT: 0 = all probes PASS (WARN allowed); 1 = any FAIL; 2 = config error.
 *
 * STATUS: PREPARED — NOT YET RUN (no staging environment exists; B-02 open).
 * Keep release status NOT READY until this runs against real staging and the
 * journey harness (scripts/journeys/run-journeys.mjs) executes.
 */

const PROD_REF = 'gntpxffonjvnvadjclpl';
const dryRun = process.argv.includes('--dry-run');

const url = (process.env.STAGING_SUPABASE_URL ?? '').replace(/\/+$/, '');
const anon = process.env.STAGING_ANON_KEY ?? '';

function envHelp(exitCode) {
  console.log('staging-smoke — environment required:');
  console.log('  STAGING_SUPABASE_URL   e.g. https://<staging-ref>.supabase.co');
  console.log("  STAGING_ANON_KEY       the staging instance's anon key");
  console.log('Options: --dry-run (plan only, no network).');
  console.log('NOTE: no staging environment exists yet (B-02 open) — do NOT point these variables at production.');
  process.exit(exitCode);
}

if (!url || !anon) envHelp(dryRun ? 0 : 2);

if (url.includes(PROD_REF)) {
  console.error(`CONFIG ERROR: URL contains the PRODUCTION project ref (${PROD_REF}).`);
  console.error('Refusing to run — this probe is for isolated staging only.');
  process.exit(2);
}

const PLAN = [
  ['rest-reachable', 'GET  /rest/v1/ — endpoint + anon key live'],
  ['catalog-rpc', 'POST /rest/v1/rpc/get_catalog_light — UJ-01 anon catalog contract'],
  ['anon-orders-closed', 'GET  /rest/v1/orders — zero rows or denied (SEC-014)'],
  ['anon-coupons-closed', 'GET  /rest/v1/coupons — zero rows or denied (SEC-012/SEC-014)'],
  ['anon-profiles-closed', 'GET  /rest/v1/profiles — zero rows or denied (SEC-014)'],
  ['anon-notifications-closed', 'GET  /rest/v1/notifications — zero rows or denied (SEC-014)'],
  ['validate-coupon-rpc', 'POST /rest/v1/rpc/validate_coupon — controlled response, no error leakage'],
  ['auth-reachable', 'GET  /auth/v1/settings — auth service up'],
];

if (dryRun) {
  console.log(`staging-smoke plan (dry-run) — target host: ${new URL(url).host}`);
  for (const [name, what] of PLAN) console.log(`  - ${name.padEnd(24)} ${what}`);
  console.log('Dry-run OK: configuration present, host not the production ref. No network calls made.');
  process.exit(0);
}

const headers = { apikey: anon, Authorization: `Bearer ${anon}` };
const results = [];

function record(status, name, detail) {
  results.push({ status, name, detail });
  console.log(`[${status.padEnd(4)}] ${name} — ${detail}`);
}

const LEAK = /PGRST\d|relation ".*" does not exist|syntax error|duplicate key value|violates .*constraint|permission denied for table|failed to parse|stack trace/i;

async function http(method, path, body) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  if (text) { try { json = JSON.parse(text); } catch { /* non-JSON */ } }
  return { status: response.status, text, json };
}

/** PASS when zero rows OR a denial; FAIL when actual rows are exposed. */
function closedTable(name, result) {
  if (result.status === 200 && Array.isArray(result.json)) {
    if (result.json.length === 0) return record('PASS', name, 'HTTP 200, 0 rows visible to anon');
    return record('FAIL', name, `HTTP 200 exposes ${result.json.length} row(s) to anon`);
  }
  if (result.status === 401 || result.status === 403) return record('PASS', name, `denied to anon (HTTP ${result.status})`);
  if (result.status === 404) return record('WARN', name, 'table not exposed via PostgREST (HTTP 404) — verify migration state');
  return record('FAIL', name, `unexpected HTTP ${result.status}: ${result.text.slice(0, 140)}`);
}

(async () => {
  console.log(`staging-smoke — target host: ${new URL(url).host}`);
  console.log('');

  try {
    const r = await http('GET', '/rest/v1/');
    if (r.status === 200) record('PASS', 'rest-reachable', 'HTTP 200');
    else record('FAIL', 'rest-reachable', `HTTP ${r.status}: ${r.text.slice(0, 140)}`);
  } catch (error) {
    record('FAIL', 'rest-reachable', String(error));
  }

  try {
    const r = await http('POST', '/rest/v1/rpc/get_catalog_light', {});
    if (r.status === 200 && Array.isArray(r.json)) {
      if (r.json.length === 0) record('WARN', 'catalog-rpc', 'HTTP 200 but catalog is EMPTY — seed the staging fixture data');
      else record('PASS', 'catalog-rpc', `HTTP 200, ${r.json.length} catalog item(s)`);
    } else {
      record('FAIL', 'catalog-rpc', `HTTP ${r.status}: ${r.text.slice(0, 140)}`);
    }
  } catch (error) {
    record('FAIL', 'catalog-rpc', String(error));
  }

  for (const [name, table] of [
    ['anon-orders-closed', 'orders'],
    ['anon-coupons-closed', 'coupons'],
    ['anon-profiles-closed', 'profiles'],
    ['anon-notifications-closed', 'notifications'],
  ]) {
    try {
      closedTable(name, await http('GET', `/rest/v1/${table}?select=id&limit=3`));
    } catch (error) {
      record('FAIL', name, String(error));
    }
  }

  try {
    const r = await http('POST', '/rest/v1/rpc/validate_coupon', { p_code: 'WT-SMOKE-NONEXISTENT' });
    if (r.status === 404) record('FAIL', 'validate-coupon-rpc', 'RPC not found — staging is missing pending migrations (20261018120000 / 20261018120100)');
    else if (r.status >= 500) record('FAIL', 'validate-coupon-rpc', `HTTP ${r.status} (server error)`);
    else if (LEAK.test(r.text)) record('FAIL', 'validate-coupon-rpc', 'response leaks internal database error detail');
    else record('PASS', 'validate-coupon-rpc', `controlled response (HTTP ${r.status})`);
  } catch (error) {
    record('FAIL', 'validate-coupon-rpc', String(error));
  }

  try {
    const r = await http('GET', '/auth/v1/settings');
    if (r.status === 200) record('PASS', 'auth-reachable', 'HTTP 200');
    else record('FAIL', 'auth-reachable', `HTTP ${r.status}: ${r.text.slice(0, 140)}`);
  } catch (error) {
    record('FAIL', 'auth-reachable', String(error));
  }

  const fails = results.filter((r) => r.status === 'FAIL').length;
  const warns = results.filter((r) => r.status === 'WARN').length;
  const passes = results.filter((r) => r.status === 'PASS').length;
  console.log('');
  console.log(`staging-smoke summary: ${passes} PASS, ${warns} WARN, ${fails} FAIL (of ${results.length}).`);
  process.exit(fails > 0 ? 1 : 0);
})().catch((error) => {
  console.error('staging-smoke crashed:', error);
  process.exit(2);
});
