// Cria (ou reseta) um administrador.
// Uso: npm run create-admin -- <login> "<Nome>" <senha-provisoria>
const { assertConfig } = require('./config');
const { pool, one } = require('./db');
const { migrate } = require('./migrate');
const { hashPassword, validatePassword } = require('./auth');

async function main() {
  assertConfig();
  const [username, name, password] = process.argv.slice(2);
  if (!username || !name || !password) {
    console.log('Uso: npm run create-admin -- <login> "<Nome completo>" <senha-provisoria>');
    process.exit(1);
  }
  validatePassword(password);
  await migrate();
  const login = username.trim().toLowerCase();
  const hash = await hashPassword(password);
  const u = await one(
    `INSERT INTO users (username, name, role, password_hash, must_change_password)
     VALUES ($1,$2,'admin',$3,true)
     ON CONFLICT (username) DO UPDATE SET role='admin', active=true, password_hash=EXCLUDED.password_hash,
       must_change_password=true, token_version=users.token_version+1
     RETURNING id`, [login, name.trim(), hash]);
  console.log(`Admin "${login}" pronto (id ${u.id}). Ele vai trocar a senha no primeiro acesso.`);
  await pool.end();
}

main().catch((err) => { console.error(err.message); process.exit(1); });
