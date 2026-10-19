const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  'https://gntpxffonjvnvadjclpl.supabase.co',
  '<redacted-jwt>'
);

async function test() {
  const { data, error } = await supabase.rpc('reserve_inventory', {
    p_product_id: 'cae659a6-cfa3-4baa-b5e3-e62d4a22583b',
    p_quantity: 1,
    p_reservation_kind: 'cart',
    p_reservation_ref: '123e4567-e89b-12d3-a456-426614174000', // a valid UUID string
    p_idempotency_key: 'test' + Date.now(),
    p_expires_in_secs: 900
  });
  console.log('Data:', data);
  console.log('Error:', error);
}

test();
