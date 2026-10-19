const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  'https://gntpxffonjvnvadjclpl.supabase.co',
  '<redacted-jwt>'
);

async function test() {
  const { data, error } = await supabase.rpc('validate_inventory', {
    p_product_id: 'cae659a6-cfa3-4baa-b5e3-e62d4a22583b',
    p_requested: 1
  });
  console.log('Data:', data);
  console.log('Error:', error);
}

test();
