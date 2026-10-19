// Deployment note: this function is deployed as raw source (MCP/dashboard), which is
// NOT pre-bundled. A remote module graph (e.g. https://esm.sh/@supabase/supabase-js)
// is therefore fetched at isolate boot, and that fetch hangs in this project's edge
// runtime (requests never complete; isolate is killed at WallClockTime). This revision
// keeps the previous @supabase/supabase-js behavior using global fetch only:
//   1. GET  /auth/v1/user                (equivalent of auth.getUser())
//   2. POST /rest/v1/rpc/execute_order_cancellation as the caller (auth.uid() intact)
// See docs/SESSION_13_EXECUTION_REPORT.md for the evidence.

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function authHeaders(req: Request) {
  return {
    apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    Authorization: req.headers.get("Authorization") ?? "",
  };
}

export default async function handler(req: Request) {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
    const headers = authHeaders(req);

    // Equivalent of supabase-js auth.getUser(); any error/absent user -> 401.
    let user: { id?: string } | null = null;
    try {
      const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, { headers });
      user = userRes.ok ? await userRes.json().catch(() => null) : null;
    } catch (error) {
      console.error("Auth lookup failed:", error);
      user = null;
    }
    if (!user?.id) {
      return json({ error: "Unauthorized" }, 401);
    }

    const { orderId, reason, note, idempotencyKey } = await req.json();
    if (!orderId || !reason) {
      return json({ error: "Missing orderId or reason" }, 400);
    }

    // Stable per (order, user) — no timestamp. A caller that doesn't supply
    // its own key (the pharmacist app never does; see
    // features/pharmacist/api/orders.ts's transitionOrder) previously got a
    // fresh key on every call via Date.now(), which defeated
    // execute_order_cancellation's idempotency short-circuit for retries the
    // exact same way apps/shopper-native/.../CancelOrderSheet.tsx's own
    // per-submit key generation did (fixed separately). An order can only
    // be cancelled once, so reusing the same key across retries from the
    // same user for the same order is exactly the intended semantics here —
    // there's no legitimate case where a second "distinct" cancel attempt
    // for an already-cancelled order needs to be told apart from a retry.
    const idemKey = idempotencyKey || `cancel-${orderId}-${user.id}`;

    // Must run as the caller so auth.uid() resolves inside the SECURITY DEFINER RPC.
    const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/execute_order_cancellation`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_order_id: orderId,
        p_reason_code: reason,
        p_note: note || "",
        p_idempotency_key: idemKey,
      }),
    });

    const rpcText = await rpcRes.text();
    let cancelData: unknown = null;
    try {
      cancelData = rpcText ? JSON.parse(rpcText) : null;
    } catch {
      cancelData = rpcText;
    }

    if (!rpcRes.ok) {
      const message =
        (cancelData as { message?: string } | null)?.message ||
        (typeof cancelData === "string" && cancelData ? cancelData : "Cancellation failed");
      console.error("Cancellation failed:", rpcRes.status, message);
      return json({ error: message }, 400);
    }

    return json({ success: true, data: cancelData });
  } catch (error: any) {
    console.error("Unhandled error:", error);
    return json({ error: error?.message || "Internal Server Error" }, 500);
  }
}

// B-07 fix: the current Edge Runtime only invokes explicitly registered
// handlers for newly built artifacts. A bare default export boots the isolate
// but never dispatches requests. Keep the default export for compatibility
// with existing tooling/tests and register the handler explicitly.
Deno.serve(handler);
