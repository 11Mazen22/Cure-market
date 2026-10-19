import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export default async function handler(req: Request) {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: { headers: { Authorization: req.headers.get("Authorization")! } },
      }
    );

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { data: { user }, error: userError } = await supabaseClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { 
        status: 401, 
        headers: { ...corsHeaders, "Content-Type": "application/json" } 
      });
    }

    const { data: profile } = await supabaseAdmin.from("profiles").select("role").eq("id", user.id).single();
    const actorRole = profile?.role || "customer";

    const { requestId, action, payload } = await req.json();
    if (!requestId || !action) {
      return new Response(JSON.stringify({ error: "Missing requestId or action" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 1. Determine next state based on action
    let nextStatus = "";
    let reason = payload?.reason || null;
    let actorType = actorRole === "customer" ? "customer" : (actorRole === "driver" ? "driver" : "pharmacist");
    
    // Quick authorization checks
    const isStaff = ["admin", "pharmacist", "manager"].includes(actorRole);

    switch (action) {
      case "approve_request":
        if (!isStaff) throw new Error("Forbidden");
        nextStatus = "APPROVED";
        break;
      case "reject_request":
        if (!isStaff) throw new Error("Forbidden");
        nextStatus = "REJECTED";
        break;
      case "assign_driver":
        if (!isStaff) throw new Error("Forbidden");
        nextStatus = "DRIVER_ASSIGNED";
        break;
      case "driver_pickup_success":
        if (actorType !== "driver" && !isStaff) throw new Error("Forbidden");
        nextStatus = "PICKED_UP";
        break;
      case "driver_pickup_fail":
        if (actorType !== "driver" && !isStaff) throw new Error("Forbidden");
        nextStatus = "PICKUP_FAILED";
        break;
      case "receive_pharmacy":
        if (!isStaff) throw new Error("Forbidden");
        nextStatus = "RECEIVED";
        break;
      case "start_inspection":
        if (!isStaff) throw new Error("Forbidden");
        nextStatus = "INSPECTION";
        break;
      case "complete_inspection": {
        // Pharmacist passes payload.items: { id: return_item_id, disposition: 'RESTOCK', approved_quantity: 1 }
        if (!isStaff) throw new Error("Forbidden");

        // Before transitioning, update the return_items records. Each
        // write is checked -- a failure partway through used to be
        // silently ignored, then the transition below would still fire
        // against a half-updated item set. Safe to fail the whole request
        // here: these are overwrites (not increments), so retrying after
        // a failure just re-applies the same payload.
        if (payload?.items && Array.isArray(payload.items)) {
          for (const item of payload.items) {
            const { error: itemError } = await supabaseAdmin.from("return_items").update({
              disposition: item.disposition,
              approved_quantity: item.approved_quantity
            }).eq("id", item.id);
            if (itemError) throw itemError;
          }
        }
        nextStatus = "APPROVED_FOR_REFUND";
        break;
      }
      case "approve_refund":
        if (!isStaff) throw new Error("Forbidden");
        nextStatus = "REFUND_PENDING";
        break;
      case "complete_refund":
        if (!isStaff) throw new Error("Forbidden");
        nextStatus = "COMPLETED";
        break;
      default:
        throw new Error("Invalid action");
    }

    // 2. Call the RPC to securely transition
    const { data: transitionData, error: transitionError } = await supabaseAdmin.rpc("transition_return_status", {
      p_request_id: requestId,
      p_new_status: nextStatus,
      p_actor_type: actorType,
      p_actor_id: user.id,
      p_reason: reason
    });

    if (transitionError) throw transitionError;

    // 3. Side effects
    // Was previously written before the RPC call above -- a failed
    // transition (network blip, validation error) would still leave the
    // refund marked COMPLETED while the state machine, and whatever
    // inventory effects live inside transition_return_status's COMPLETED
    // branch, never actually ran. Now only runs once the transition is
    // confirmed to have actually happened.
    if (action === "complete_refund") {
      const { error: refundError } = await supabaseAdmin
        .from("refunds")
        .update({ status: "COMPLETED" })
        .eq("idempotency_key", `return-${requestId}`);
      if (refundError) throw refundError;
    }

    // 4. Side effects (Delivery Assignment)
    if (action === "assign_driver") {
      const { data: reqData } = await supabaseAdmin.from("return_requests").select("order_id").eq("id", requestId).single();
      if (reqData && payload?.driver_id) {
        await supabaseAdmin.from("delivery_assignments").insert({
          order_id: reqData.order_id,
          driver_id: payload.driver_id,
          assigned_by: user.id,
          assignment_kind: "return_pickup"
        });
      }
    }

    return new Response(JSON.stringify({ success: true, status: nextStatus, transition: transitionData }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });

  } catch (error: any) {
    console.error("Error processing return:", error);
    const message = error?.message || "Internal server error";
    // Authorization and input-contract failures are client errors, not 500s.
    const status = message === "Forbidden" ? 403 : message === "Invalid action" ? 400 : 500;
    return new Response(JSON.stringify({ error: message }), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
}

// B-07 fix: the current Edge Runtime only invokes explicitly registered
// handlers for newly built artifacts. A bare default export boots the isolate
// but never dispatches requests. Keep the default export for compatibility
// with existing tooling/tests and register the handler explicitly.
Deno.serve(handler);
