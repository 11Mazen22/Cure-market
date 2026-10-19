/**
 * track-order — Supabase Edge Function
 *
 * Returns full tracking to the authenticated order owner. A valid QR token
 * allows guests to read only the order status.
 *
 * Called by:
 *   - apps/shopper-web/src/services/logisticsApi.ts  fetchTrackingSnapshot()
 *
 * Expected request body:
 *   {
 *     order_id: string   // UUID
 *     token?:   string   // 128-bit QR bearer token; status-only for guests
 *   }
 *
 * Response contract — must match TrackingSnapshot exactly as defined in
 * apps/shopper-web/src/services/logisticsApi.ts lines 74–95:
 *   {
 *     order: {
 *       id:           string
 *       status:       string
 *       destination:  Record<string, unknown>   // customer_address JSON blob
 *       customer_lat: number | null
 *       customer_lng: number | null
 *     }
 *     driver: {
 *       first_name: string
 *       phone:      string
 *     } | null
 *     location: {
 *       lat:         number
 *       lng:         number
 *       captured_at: string
 *     } | null
 *   }
 *
 * Auth model: getUser verifies the caller's JWT, then the full-order query
 * checks orders.user_id. A valid 128-bit QR token can read only order id and
 * status. An order ID alone is insufficient for either path.
 *
 * Stale location policy:
 *   If the most recent driver_locations row has captured_at older than
 *   STALE_THRESHOLD_MS (90 seconds), location is returned as null. Location
 *   is never returned for completed/cancelled/pre-pickup orders.
 *
 * Driver name resolution:
 *   orders.assigned_driver_id → auth.users.id = profiles.id
 *   We select first_name from profiles.full_name (split on first space)
 *   and phone from profiles.phone — matching the fields the web client
 *   renders in its driver card.
 *
 * Deploy: supabase functions deploy track-order
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/**
 * Location pings older than this are treated as unavailable.
 * Three missed 20-second pings plus a small network allowance.
 */
const STALE_THRESHOLD_MS = 90 * 1000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Extract a driver's display first name from a full_name string. */
function firstNameFrom(fullName: string | null | undefined): string {
  if (!fullName) return "";
  return fullName.trim().split(/\s+/)[0] ?? "";
}

function qrTokenMatches(stored: unknown, presented: string): boolean {
  if (typeof stored !== "string" || !/^[a-f0-9]{32}$/i.test(stored)) return false;
  const expected = stored.toLowerCase();
  const actual = presented.toLowerCase();
  let difference = 0;
  for (let index = 0; index < 32; index++) {
    difference |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  }
  return difference === 0;
}

Deno.serve(async (req: Request) => {
  // ── CORS preflight ──────────────────────────────────────────────────────────
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  // ── Environment ─────────────────────────────────────────────────────────────
  const SUPABASE_URL     = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ANON_KEY         = Deno.env.get("SUPABASE_ANON_KEY")!;

  // ── Parse body ───────────────────────────────────────────────────────────────
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const order_id = typeof body.order_id === "string" ? body.order_id.trim() : "";
  if (!order_id) return json({ error: "order_id is required" }, 400);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(order_id)) {
    return json({ error: "Invalid order_id" }, 400);
  }
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const validToken = /^[0-9a-f]{32}$/i.test(token);

  const authHeader = req.headers.get("Authorization");
  const caller = authHeader ? createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  }) : null;
  const { data: { user }, error: userError } = caller
    ? await caller.auth.getUser()
    : { data: { user: null }, error: null };
  if (userError && !validToken) return json({ error: "Invalid or expired session" }, 401);
  if (!user && !validToken) return json({ error: "Authentication or valid QR token required" }, 401);

  // Service-role reads are scoped to the verified owner. Guest token checks
  // select only the minimum fields and compare the bearer token in constant time.
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  const { data: order, error: orderError } = user
    ? await db.from("orders")
      .select("id,status,customer_address,customer_lat,customer_lng,assigned_driver_id")
      .eq("id", order_id)
      .eq("user_id", user.id)
      .maybeSingle()
    : { data: null, error: null };

  if (orderError) {
    console.error("[track-order] order lookup failed:", orderError.message);
    return json({ error: "Failed to retrieve order" }, 500);
  }
  if (!order) {
    if (validToken) {
      // Keep the token out of the PostgREST URL and access logs.
      const { data: guestOrder, error: guestError } = await db.from("orders")
        .select("id,status,qr_token")
        .eq("id", order_id)
        .maybeSingle();
      if (guestError) {
        console.error("[track-order] guest lookup failed:", guestError.message);
        return json({ error: "Failed to retrieve order" }, 500);
      }
      if (guestOrder && qrTokenMatches(guestOrder.qr_token, token)) {
        return json({
          order: { id: guestOrder.id, status: guestOrder.status, destination: {}, customer_lat: null, customer_lng: null },
          driver: null,
          location: null,
          access_scope: "guest_status",
        });
      }
    }
    // A missing order, another customer's order, and a bad token are alike.
    return json({ error: "Order not found" }, 404);
  }

  const assignedDriverId: string | null = order.assigned_driver_id ?? null;

  // ── Driver profile ───────────────────────────────────────────────────────────
  // Resolve only if an assigned_driver_id is present. full_name → first_name
  // split happens here so the raw name is never forwarded to the client.
  let driverPayload: { first_name: string; phone: string } | null = null;

  if (assignedDriverId) {
    const { data: profile } = await db
      .from("profiles")
      .select("full_name, phone")
      .eq("id", assignedDriverId)
      .maybeSingle();

    if (profile) {
      driverPayload = {
        first_name: firstNameFrom(profile.full_name as string | null),
        phone:      (profile.phone as string | null) ?? "",
      };
    }
  }

  // ── Latest driver location ────────────────────────────────────────────────────
  // Uses the (order_id, captured_at desc) index created in the migration.
  // Only returns a ping if it is within STALE_THRESHOLD_MS — stale pings
  // are suppressed so the client shows "location unavailable" rather than
  // an outdated map marker.
  let locationPayload: { lat: number; lng: number; captured_at: string } | null = null;

  const trackingActive = order.status === "out_for_delivery" && !!assignedDriverId;
  const { data: ping, error: pingError } = trackingActive
    ? await db.from("driver_locations")
      .select("lat, lng, captured_at")
      .eq("order_id", order_id)
      .eq("driver_id", assignedDriverId)
      .order("captured_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    : { data: null, error: null };

  if (pingError) {
    // Non-fatal: location is optional in the TrackingSnapshot contract.
    // Log and continue — the client will show the status-only view.
    console.error("[track-order] location lookup failed:", pingError.message);
  } else if (ping) {
    const ageMs = Date.now() - Date.parse(ping.captured_at as string);
    if (Number.isFinite(ageMs) && ageMs >= -30_000 && ageMs <= STALE_THRESHOLD_MS) {
      locationPayload = {
        lat:         ping.lat as number,
        lng:         ping.lng as number,
        captured_at: ping.captured_at as string,
      };
    }
    // If ageMs > STALE_THRESHOLD_MS, locationPayload remains null.
    // The client renders a "location temporarily unavailable" state.
  }

  // ── Build and return TrackingSnapshot ────────────────────────────────────────
  // Shape must match apps/shopper-web/src/services/logisticsApi.ts TrackingSnapshot.
  return json({
    order: {
      id:           order.id as string,
      status:       (order.status as string) ?? "pending",
      destination:  (order.customer_address as Record<string, unknown>) ?? {},
      customer_lat: (order.customer_lat as number | null) ?? null,
      customer_lng: (order.customer_lng as number | null) ?? null,
    },
    driver:   driverPayload,
    location: locationPayload,
    last_location_at: ping?.captured_at ?? null,
  });
});
