const { Client } = require('pg');
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.connect().then(async () => {
  try {
    await client.query("BEGIN;");
    await client.query("SET LOCAL request.jwt.claim.sub = '<redacted-uuid>';");
    const res = await client.query("SELECT reserve_inventory('<redacted-uuid>', 1, 'cart', '<redacted-uuid>', 'test' || extract(epoch from now())::text, 900);");
    console.log('Result:', res.rows);
    await client.query("ROLLBACK;");
  } catch (err) {
    console.error('Error:', err);
    await client.query("ROLLBACK;");
  } finally {
    client.end();
  }
});
