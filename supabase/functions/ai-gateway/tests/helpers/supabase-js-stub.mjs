/**
 * Test-only stub for `https://esm.sh/@supabase/supabase-js@2.49.1`.
 *
 * The production gateway imports supabase-js from esm.sh; the Edge Runtime
 * resolves it, plain Node cannot. gateway-e2e.test.ts installs a resolve hook
 * (node:module registerHooks) that points that specifier here, so the REAL
 * index.ts runs under `node --test` with a scriptable database.
 *
 * The stub implements only what index.ts uses at runtime:
 *   createClient(url, key, options).auth.getUser()
 *   createClient(...).from(table)  → chainable, thenable query builder
 *   createClient(...).rpc(fn, args) → chainable, thenable query builder
 *
 * Scripting surface (set by the test before each request):
 *   globalThis.__AI_TEST_SUPABASE__ = {
 *     user: { id } | null,      // auth.getUser() result
 *     resolver(call),           // returns { data, error, count }
 *     calls: [],                // every awaited query, recorded in order
 *   }
 */

function makeBuilder(kind, target, seedOps, ctx) {
  const ops = [...seedOps];
  const api = {};
  const chain = (method) => (...args) => {
    ops.push([method, ...args]);
    return api;
  };
  for (const method of [
    "select", "insert", "update", "delete", "upsert",
    "eq", "neq", "gt", "gte", "lt", "lte",
    "order", "limit", "range", "in", "is", "single", "maybeSingle", "head",
  ]) {
    api[method] = chain(method);
  }
  api.then = (onFulfilled, onRejected) => {
    const call = { kind, target, ops };
    if (Array.isArray(ctx.calls)) ctx.calls.push(call);
    const result = typeof ctx.resolver === "function"
      ? ctx.resolver(call)
      : { data: [], error: null, count: 0 };
    return Promise.resolve(result).then(onFulfilled, onRejected);
  };
  return api;
}

export function createClient(url, key, options = {}) {
  const ctx = globalThis.__AI_TEST_SUPABASE__ ?? {};
  return {
    auth: {
      async getUser() {
        return { data: { user: ctx.user ?? null }, error: null };
      },
    },
    from(table) {
      return makeBuilder("from", table, [], ctx);
    },
    rpc(fn, args) {
      return makeBuilder("rpc", fn, [["args", args ?? {}]], ctx);
    },
    __test: { url, key, options },
  };
}

export default { createClient };
