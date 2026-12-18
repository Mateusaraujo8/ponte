const { Pool } = require('pg');
const { config } = require('./config');

const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });

async function query(text, params) {
  return pool.query(text, params);
}

async function one(text, params) {
  const { rows } = await pool.query(text, params);
  return rows[0] || null;
}

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function audit(userId, action, detail, ip) {
  try {
    await pool.query('INSERT INTO audit_log (user_id, action, detail, ip) VALUES ($1,$2,$3,$4)',
      [userId || null, action, detail ? JSON.stringify(detail) : null, ip || null]);
  } catch (err) {
    console.error('[audit] falhou:', err.message);
  }
}

module.exports = { pool, query, one, tx, audit };
