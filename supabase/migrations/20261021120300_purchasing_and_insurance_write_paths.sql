-- =============================================================================
-- 20261021120300_purchasing_and_insurance_write_paths.sql
-- Purchasing, receiving and insurance-claim write paths (session 19, WS3)
--
-- APPLIED AS: 20261021112100 purchasing_and_insurance_write_paths
--              20261021112300 purchasing_receive_stock_cost_resilience
--
-- The tables (suppliers, supplier_invoices, insurance_claims) and the engine's
-- read side landed with the financial engine; this file adds the audited
-- write paths and the goods-receipt operation:
--   upsert_supplier, record_supplier_invoice, pay_supplier_invoice,
--   receive_stock, record_insurance_claim, update_insurance_claim
--
-- `receive_stock` deliberately builds on the EXISTING `adjust_inventory` RPC
-- (idempotent, locks the product, refuses to go below committed stock, and
-- writes a stock movement) instead of re-implementing stock writes, and it
-- can set the product's unit cost in the same operation so the cost master
-- and the stock ledger never drift apart silently. A failure to write the
-- cost record is reported back but never loses the received goods.
-- =============================================================================

create or replace function public.upsert_supplier(
  p_id uuid default null, p_code text default null, p_name_ar text default null,
  p_name_en text default null, p_phone text default null, p_email text default null,
  p_category text default null, p_lead_time_days integer default null, p_notes text default null)
returns uuid
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;

  if p_id is null then
    if p_name_ar is null or btrim(p_name_ar) = '' then raise exception 'name_required' using errcode = '22023'; end if;
    insert into public.suppliers (code, name_ar, name_en, phone, email, category, lead_time_days, notes)
    values (nullif(btrim(coalesce(p_code,'')),''), btrim(p_name_ar), nullif(btrim(coalesce(p_name_en,'')),''),
            nullif(btrim(coalesce(p_phone,'')),''), nullif(btrim(coalesce(p_email,'')),''),
            nullif(btrim(coalesce(p_category,'')),''), p_lead_time_days, nullif(btrim(coalesce(p_notes,'')),''))
    returning id into v_id;
  else
    update public.suppliers
       set code = coalesce(nullif(btrim(coalesce(p_code,'')),''), code),
           name_ar = coalesce(nullif(btrim(coalesce(p_name_ar,'')),''), name_ar),
           name_en = coalesce(nullif(btrim(coalesce(p_name_en,'')),''), name_en),
           phone = coalesce(nullif(btrim(coalesce(p_phone,'')),''), phone),
           email = coalesce(nullif(btrim(coalesce(p_email,'')),''), email),
           category = coalesce(nullif(btrim(coalesce(p_category,'')),''), category),
           lead_time_days = coalesce(p_lead_time_days, lead_time_days),
           notes = coalesce(nullif(btrim(coalesce(p_notes,'')),''), notes),
           updated_at = now()
     where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'supplier_not_found' using errcode = 'P0002'; end if;
  end if;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'purchasing.upsert_supplier', jsonb_build_object('supplier_id', v_id));
  return v_id;
end;
$$;

create or replace function public.record_supplier_invoice(
  p_supplier_id uuid, p_total numeric, p_issued_on date default null, p_due_on date default null,
  p_invoice_ref text default null, p_branch_id text default null, p_note text default null)
returns uuid
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  if p_total is null or p_total <= 0 then raise exception 'invalid_total' using errcode = '22023'; end if;
  if not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'supplier_not_found' using errcode = 'P0002';
  end if;

  insert into public.supplier_invoices (supplier_id, invoice_ref, issued_on, due_on, total, paid, status, branch_id, note, created_by)
  values (p_supplier_id, nullif(btrim(coalesce(p_invoice_ref,'')),''), coalesce(p_issued_on, current_date), p_due_on,
          round(p_total,2), 0, 'open', p_branch_id, nullif(btrim(coalesce(p_note,'')),''), v_actor)
  returning id into v_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'purchasing.record_invoice', jsonb_build_object(
    'invoice_id', v_id, 'supplier_id', p_supplier_id, 'total', round(p_total,2), 'due_on', p_due_on));
  return v_id;
end;
$$;

create or replace function public.pay_supplier_invoice(
  p_invoice_id uuid, p_amount numeric, p_paid_on date default null, p_reference text default null)
returns jsonb
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_total numeric; v_paid numeric; v_status text; v_due date;
  v_new_paid numeric; v_new_status text;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;

  select total, paid, status, due_on into v_total, v_paid, v_status, v_due
    from public.supplier_invoices where id = p_invoice_id for update;
  if v_total is null then raise exception 'invoice_not_found' using errcode = 'P0002'; end if;
  if v_status = 'void' then raise exception 'invoice_void' using errcode = '22023'; end if;

  v_new_paid := round(v_paid + p_amount, 2);
  if v_new_paid > v_total then raise exception 'payment_exceeds_invoice' using errcode = '22023'; end if;
  v_new_status := case when v_new_paid >= v_total then 'paid' else 'partial' end;

  update public.supplier_invoices
     set paid = v_new_paid, status = v_new_status, updated_at = now()
   where id = p_invoice_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'purchasing.pay_invoice', jsonb_build_object(
    'invoice_id', p_invoice_id, 'amount', round(p_amount,2), 'paid_total', v_new_paid, 'status', v_new_status));

  return jsonb_build_object('invoice_id', p_invoice_id, 'total', v_total, 'paid', v_new_paid,
    'outstanding', round(v_total - v_new_paid,2), 'status', v_new_status, 'due_on', v_due,
    'overdue', (v_due is not null and v_due < coalesce(p_paid_on, current_date) and v_new_paid < v_total));
end;
$$;

create or replace function public.receive_stock(
  p_product_id text, p_quantity integer, p_reason text default null,
  p_idempotency_key text default null, p_unit_cost numeric default null)
returns jsonb
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_key text := nullif(trim(coalesce(p_idempotency_key,'')), '');
  v_result jsonb;
  v_cost_id uuid;
  v_cost_error text;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'invalid_quantity' using errcode = '22023'; end if;
  if v_key is null or length(v_key) < 16 then raise exception 'idempotency_key_required' using errcode = '22023'; end if;

  -- Stock first: the receipt must land even if the cost record is refused.
  v_result := public.adjust_inventory(p_product_id, p_quantity,
      coalesce(p_reason, 'goods_receipt'), v_key);

  -- The cost record is best effort: a goods receipt that arrived must not be
  -- lost because the cost could not be written. The failure is reported back.
  if p_unit_cost is not null then
    begin
      v_cost_id := public.set_product_cost(public.try_uuid(p_product_id), p_unit_cost, current_date, 'goods_receipt', p_reason);
    exception when others then
      v_cost_error := sqlerrm;
    end;
  end if;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'purchasing.receive_stock', jsonb_build_object(
    'product_id', p_product_id, 'quantity', p_quantity, 'reason', p_reason,
    'cost_id', v_cost_id, 'cost_error', v_cost_error));

  return v_result || jsonb_build_object('cost_id', v_cost_id, 'cost_error', v_cost_error, 'received', p_quantity);
end;
$$;

create or replace function public.record_insurance_claim(
  p_order_id uuid, p_carrier text, p_claimed_amount numeric, p_patient_user_id uuid default null,
  p_claim_ref text default null, p_branch_id text default null, p_note text default null)
returns uuid
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  if p_carrier is null or btrim(p_carrier) = '' then raise exception 'carrier_required' using errcode = '22023'; end if;
  if p_claimed_amount is null or p_claimed_amount <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;

  insert into public.insurance_claims (order_id, patient_user_id, carrier, claim_ref, claimed_amount, status, submitted_on, branch_id, note, created_by)
  values (p_order_id, p_patient_user_id, btrim(p_carrier), nullif(btrim(coalesce(p_claim_ref,'')),''),
          round(p_claimed_amount,2), 'submitted', current_date, p_branch_id, nullif(btrim(coalesce(p_note,'')),''), v_actor)
  returning id into v_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'insurance.record_claim', jsonb_build_object(
    'claim_id', v_id, 'order_id', p_order_id, 'carrier', btrim(p_carrier), 'claimed_amount', round(p_claimed_amount,2)));
  return v_id;
end;
$$;

create or replace function public.update_insurance_claim(
  p_claim_id uuid, p_status text, p_approved_amount numeric default null,
  p_paid_amount numeric default null, p_rejection_reason text default null, p_settled_on date default null)
returns jsonb
language plpgsql volatile security definer set search_path = 'public', 'pg_catalog' as $$
declare
  v_actor uuid := auth.uid();
  v_claimed numeric; v_approved numeric; v_paid numeric; v_status text;
  v_new_approved numeric; v_new_paid numeric; v_settled date;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not public.is_manager() then raise exception 'insufficient_privilege' using errcode = '42501'; end if;

  select claimed_amount, approved_amount, paid_amount, status into v_claimed, v_approved, v_paid, v_status
    from public.insurance_claims where id = p_claim_id for update;
  if v_claimed is null then raise exception 'claim_not_found' using errcode = 'P0002'; end if;
  if v_status = 'void' then raise exception 'claim_void' using errcode = '22023'; end if;

  if p_status not in ('draft','submitted','approved','partially_paid','paid','rejected') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  v_new_approved := coalesce(p_approved_amount, v_approved);
  v_new_paid := coalesce(p_paid_amount, v_paid);

  if p_status = 'rejected' and (p_rejection_reason is null or btrim(p_rejection_reason) = '') then
    raise exception 'rejection_reason_required' using errcode = '22023';
  end if;
  if p_status in ('approved','partially_paid','paid') and v_new_approved is null then
    raise exception 'approved_amount_required' using errcode = '22023';
  end if;
  if v_new_approved is not null and v_new_approved > v_claimed then
    raise exception 'approved_exceeds_claimed' using errcode = '22023';
  end if;
  if v_new_paid > coalesce(v_new_approved, v_claimed) then
    raise exception 'paid_exceeds_approved' using errcode = '22023';
  end if;

  v_settled := case when p_status = 'paid' then coalesce(p_settled_on, current_date) else p_settled_on end;

  update public.insurance_claims
     set status = p_status, approved_amount = v_new_approved, paid_amount = v_new_paid,
         rejection_reason = nullif(btrim(coalesce(p_rejection_reason,'')),''), settled_on = v_settled, updated_at = now()
   where id = p_claim_id;

  insert into public.admin_audit_log (admin_id, action, details)
  values (v_actor, 'insurance.update_claim', jsonb_build_object(
    'claim_id', p_claim_id, 'from', v_status, 'to', p_status, 'approved', v_new_approved, 'paid', v_new_paid));

  return jsonb_build_object('claim_id', p_claim_id, 'status', p_status, 'claimed', v_claimed,
    'approved', v_new_approved, 'paid', v_new_paid,
    'outstanding', round(coalesce(v_new_approved, v_claimed) - v_new_paid, 2), 'settled_on', v_settled);
end;
$$;

grant execute on function public.upsert_supplier(uuid, text, text, text, text, text, text, integer, text) to authenticated, service_role;
grant execute on function public.record_supplier_invoice(uuid, numeric, date, date, text, text, text) to authenticated, service_role;
grant execute on function public.pay_supplier_invoice(uuid, numeric, date, text) to authenticated, service_role;
grant execute on function public.receive_stock(text, integer, text, text, numeric) to authenticated, service_role;
grant execute on function public.record_insurance_claim(uuid, text, numeric, uuid, text, text, text) to authenticated, service_role;
grant execute on function public.update_insurance_claim(uuid, text, numeric, numeric, text, date) to authenticated, service_role;
revoke execute on function public.upsert_supplier(uuid, text, text, text, text, text, text, integer, text) from public, anon;
revoke execute on function public.record_supplier_invoice(uuid, numeric, date, date, text, text, text) from public, anon;
revoke execute on function public.pay_supplier_invoice(uuid, numeric, date, text) from public, anon;
revoke execute on function public.receive_stock(text, integer, text, text, numeric) from public, anon;
revoke execute on function public.record_insurance_claim(uuid, text, numeric, uuid, text, text, text) from public, anon;
revoke execute on function public.update_insurance_claim(uuid, text, numeric, numeric, text, date) from public, anon;
