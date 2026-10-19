const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const { test } = require('node:test');

const orderId = '11111111-1111-4111-8111-111111111111';
const qrToken = 'a'.repeat(32);
const order = {
  id: orderId,
  user_id: 'owner-user',
  qr_token: qrToken,
  status: 'out_for_delivery',
  customer_address: { streetLine: 'private address' },
  customer_lat: 30.01,
  customer_lng: 31.01,
  assigned_driver_id: null,
};

function createHandler() {
  const selections = [];
  let handler;
  const createClient = (_url, key, options) => {
    if (key === 'anon-key') {
      return {
        auth: {
          getUser: async () => ({
            data: {
              user: options.global.headers.Authorization === 'Bearer owner'
                ? { id: 'owner-user' }
                : options.global.headers.Authorization === 'Bearer other'
                  ? { id: 'other-user' }
                  : null,
            },
          }),
        },
      };
    }
    assert.equal(key, 'service-key');
    return {
      from(table) {
        assert.equal(table, 'orders');
        const filters = {};
        let selected;
        return {
          select(columns) {
            selected = columns.split(',');
            selections.push(selected);
            return this;
          },
          eq(column, value) {
            filters[column] = value;
            return this;
          },
          async maybeSingle() {
            const matches = Object.entries(filters).every(([column, value]) => order[column] === value);
            return {
              data: matches ? Object.fromEntries(selected.map((column) => [column, order[column]])) : null,
              error: null,
            };
          },
        };
      },
    };
  };
  const source = fs.readFileSync(path.join(__dirname, 'index.ts'), 'utf8');
  const withoutRemoteImport = source.replace(
    /^import \{ createClient \} from "https:\/\/esm\.sh\/@supabase\/supabase-js@2\.49\.1";$/m,
    'const { createClient } = globalThis.__testCreateClient;',
  );
  assert.notEqual(withoutRemoteImport, source, 'remote import must be replaced only inside the test');
  vm.runInNewContext(stripTypeScriptTypes(withoutRemoteImport), {
    globalThis: { __testCreateClient: { createClient } },
    Deno: {
      env: { get: (name) => ({ SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key' })[name] },
      serve: (value) => { handler = value; },
    },
    Response,
    Date,
    console,
  });
  return { handler, selections };
}

async function invoke(handler, token, authorization) {
  const response = await handler(new Request('https://example.test/track-order', {
    method: 'POST',
    headers: authorization ? { Authorization: authorization } : {},
    body: JSON.stringify({ order_id: orderId, ...(token === undefined ? {} : { token }) }),
  }));
  return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
}

test('a valid QR guest sees status only and never receives private fields', async () => {
  const { handler, selections } = createHandler();
  const result = await invoke(handler, qrToken, 'Bearer anon');
  assert.equal(result.status, 200);
  assert.equal(result.cache, 'no-store');
  assert.equal(result.body.access_scope, 'guest_status');
  assert.deepEqual({ ...result.body.order }, {
    id: orderId,
    status: 'out_for_delivery',
    destination: {},
    customer_lat: null,
    customer_lng: null,
  });
  assert.equal(result.body.driver, null);
  assert.equal(result.body.location, null);
  assert.deepEqual(selections, [['id', 'status', 'qr_token']]);
  assert.doesNotMatch(JSON.stringify(result.body), /private address|30\.01|31\.01|qr_token/);
});

test('an authenticated owner retains full tracking without a QR token', async () => {
  const { handler, selections } = createHandler();
  const result = await invoke(handler, undefined, 'Bearer owner');
  assert.equal(result.status, 200);
  assert.deepEqual({ ...result.body.order.destination }, order.customer_address);
  assert.equal(result.body.order.customer_lat, order.customer_lat);
  assert.ok(selections[0].includes('customer_address'));
  assert.doesNotMatch(JSON.stringify(result.body), /qr_token/);
});

test('another signed-in customer with the QR token remains status-only', async () => {
  const { handler, selections } = createHandler();
  const result = await invoke(handler, qrToken, 'Bearer other');
  assert.equal(result.status, 200);
  assert.equal(result.body.access_scope, 'guest_status');
  assert.deepEqual(selections.at(-1), ['id', 'status', 'qr_token']);
});

test('an order ID or incorrect token cannot access tracking', async () => {
  const { handler } = createHandler();
  assert.equal((await invoke(handler, undefined, 'Bearer anon')).status, 401);
  assert.equal((await invoke(handler, 'b'.repeat(32), 'Bearer anon')).status, 404);
  assert.equal((await invoke(handler, 'short', 'Bearer anon')).status, 401);
});

test('a signed-in non-owner without a token cannot read tracking', async () => {
  const { handler, selections } = createHandler();
  const result = await invoke(handler, undefined, 'Bearer other');
  assert.equal(result.status, 404);
  assert.deepEqual(selections, [[
    'id',
    'status',
    'customer_address',
    'customer_lat',
    'customer_lng',
    'assigned_driver_id',
  ]]);
});

test('a guest token never unlocks driver or location data', async () => {
  const { handler } = createHandler();
  const result = await invoke(handler, qrToken, 'Bearer anon');
  assert.equal(result.body.driver, null);
  assert.equal(result.body.location, null);
  assert.equal(result.body.last_location_at, undefined);
});
