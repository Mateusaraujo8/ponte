// Primeira instalacao: cria (ou reaproveita) o usuario e o banco do chat no PostgreSQL.
// O app passa a usar esse usuario proprio, e nao o superusuario postgres.
// Uso: PG_ADMIN_URL=postgres://postgres:SENHA@localhost:5432/postgres node src/prepare-db.js [banco] [usuario]
// A ultima linha impressa e o DATABASE_URL para o .env (com uma senha nova, aleatoria).
const crypto = require('crypto');
const { Client } = require('pg');

async function main() {
  const adminUrl = process.env.PG_ADMIN_URL;
  const banco = process.argv[2] || 'ponte';
  const usuario = process.argv[3] || 'ponte_app';
  if (!adminUrl) { console.error('Defina PG_ADMIN_URL.'); process.exit(2); }
  const nomeOk = (s) => /^[a-z_][a-z0-9_]{0,40}$/.test(s);
  if (!nomeOk(banco) || !nomeOk(usuario)) { console.error('Nome de banco/usuario invalido.'); process.exit(2); }
  // so [0-9a-f]: nao precisa escapar no SQL nem na URL
  const senha = crypto.randomBytes(24).toString('hex');
  const c = new Client({ connectionString: adminUrl });
  await c.connect();
  try {
    const temUsuario = (await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [usuario])).rowCount > 0;
    await c.query(`${temUsuario ? 'ALTER' : 'CREATE'} ROLE ${usuario} LOGIN PASSWORD '${senha}'`);
    console.log(temUsuario ? `Usuario ${usuario} ja existia: senha trocada.` : `Usuario ${usuario} criado.`);
    const temBanco = (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [banco])).rowCount > 0;
    if (temBanco) {
      await c.query(`ALTER DATABASE ${banco} OWNER TO ${usuario}`);
      console.log(`Banco ${banco} ja existia: dono passou a ser ${usuario}.`);
    } else {
      await c.query(`CREATE DATABASE ${banco} OWNER ${usuario}`);
      console.log(`Banco ${banco} criado.`);
    }
    const u = new URL(adminUrl);
    console.log(`postgres://${usuario}:${senha}@${u.hostname}:${u.port || 5432}/${banco}`);
  } finally {
    await c.end();
  }
}

main().catch((e) => { console.error('Erro: ' + e.message); process.exit(1); });
