// Teste de ponta a ponta: API REST + Socket.IO num PostgreSQL de verdade.
// Uso: TEST_DATABASE_URL=postgres://.../chat_cartao_test npm test
// ATENCAO: o schema public do banco de teste e apagado.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DB = process.env.TEST_DATABASE_URL;
if (!DB || !/test/.test(DB)) {
  test('TEST_DATABASE_URL nao definido (precisa ter "test" no nome do banco)', { skip: true }, () => {});
  return;
}

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-uploads-'));
process.env.DATABASE_URL = DB;
process.env.JWT_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres!!';
process.env.UPLOAD_DIR = uploadDir;
process.env.DOTENV_CONFIG_PATH = path.join(os.tmpdir(), 'nao-existe.env');

const { pool } = require('../src/db');
const { io: ioClient } = require('socket.io-client');

let srv; let base;

/** Cliente HTTP com "pote" de cookie, como um navegador. */
function client() {
  let cookie = '';
  async function call(method, url, body, { form, csrf = true } = {}) {
    const headers = {};
    if (csrf) headers['x-requested-with'] = 'chat';
    if (cookie) headers.cookie = cookie;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
  return {
    get: (u) => call('GET', u), post: (u, b, o) => call('POST', u, b, o), put: (u, b) => call('PUT', u, b),
    cookie: () => cookie,
  };
}

function socketFor(c) {
  return new Promise((resolve, reject) => {
    const s = ioClient(base, { transports: ['websocket'], extraHeaders: { cookie: c.cookie() }, reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}

function waitFor(socket, event, pred = () => true, ms = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout esperando ${event}`)), ms);
    const fn = (data) => { if (pred(data)) { clearTimeout(t); socket.off(event, fn); resolve(data); } };
    socket.on(event, fn);
  });
}

async function login(username, password) {
  const c = client();
  const r = await c.post('/api/auth/login', { username, password });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return c;
}

const users = {};

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  const { startServer } = require('../src/index');
  srv = await startServer({ port: 0, retention: false, log: () => {} });
  base = `http://localhost:${srv.port}`;
  // admin inicial direto no banco (mesmo que o create-admin faz)
  const { hashPassword } = require('../src/auth');
  await pool.query(`INSERT INTO users (username, name, role, password_hash, must_change_password)
    VALUES ('ti','Equipe TI','admin',$1,true)`, [await hashPassword('provisoria1')]);
});

after(async () => {
  for (const u of Object.values(users)) if (u.socket) u.socket.close();
  if (srv) await srv.close();
  await pool.end();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test('login, troca de senha obrigatoria e protecao CSRF', async () => {
  const bad = await client().post('/api/auth/login', { username: 'ti', password: 'errada123' });
  assert.equal(bad.status, 401);

  const ti = await login('ti', 'provisoria1');
  const blocked = await ti.get('/api/users');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, 'MUST_CHANGE_PASSWORD');

  const noCsrf = await ti.post('/api/auth/change-password', { currentPassword: 'provisoria1', newPassword: 'novaSenha123' }, { csrf: false });
  assert.equal(noCsrf.status, 403);

  const ch = await ti.post('/api/auth/change-password', { currentPassword: 'provisoria1', newPassword: 'novaSenha123' });
  assert.equal(ch.status, 200);
  assert.equal((await ti.get('/api/users')).status, 200);
  users.ti = { c: ti };
});

test('admin cria a equipe e a supervisora nao mexe em admin', async () => {
  const ti = users.ti.c;
  const mk = async (username, name, role) => {
    const r = await ti.post('/api/admin/users', { username, name, role, password: 'provisoria1' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const c = await login(username, 'provisoria1');
    assert.equal((await c.post('/api/auth/change-password', { currentPassword: 'provisoria1', newPassword: 'senhaFinal1' })).status, 200);
    users[username] = { c, id: r.data.user.id };
  };
  await mk('ana', 'Ana Atendimento', 'atendimento');
  await mk('bia', 'Bia Atendimento', 'atendimento');
  await mk('carla', 'Carla Analise', 'analise');
  await mk('sup', 'Sueli Supervisora', 'supervisor');

  const dup = await ti.post('/api/admin/users', { username: 'ana', name: 'Outra', role: 'atendimento', password: 'provisoria1' });
  assert.equal(dup.status, 409);

  const supMkAdmin = await users.sup.c.post('/api/admin/users', { username: 'xyz', name: 'X Y', role: 'admin', password: 'provisoria1' });
  assert.equal(supMkAdmin.status, 403);
  const anaAdmin = await users.ana.c.get('/api/admin/users');
  assert.equal(anaAdmin.status, 403);

  for (const k of ['ana', 'bia', 'carla', 'sup']) users[k].socket = await socketFor(users[k].c);
});

test('conversa individual em tempo real, nao lidas e recibo de leitura', async () => {
  const { ana, carla } = users;
  const open = await ana.c.post('/api/conversations/direct', { userId: carla.id });
  assert.equal(open.status, 201);
  const again = await carla.c.post('/api/conversations/direct', { userId: ana.id });
  assert.equal(again.data.conversationId, open.data.conversationId, 'mesma conversa para o par');
  const convId = open.data.conversationId;

  const got = waitFor(carla.socket, 'message:new', (d) => d.message.conversationId === convId);
  const sent = await ana.c.post(`/api/conversations/${convId}/messages`, undefined, { form: (() => { const f = new FormData(); f.append('body', 'Oi Carla, tudo bem?'); return f; })() });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  const ev = await got;
  assert.equal(ev.message.body, 'Oi Carla, tudo bem?');
  assert.equal(ev.message.userName, 'Ana Atendimento');

  const list = await carla.c.get('/api/conversations');
  const conv = list.data.conversations.find((c) => c.id === convId);
  assert.equal(conv.unread, 1);
  assert.equal(conv.name, 'Ana Atendimento');

  const read = waitFor(ana.socket, 'conversation:read', (d) => d.userId === carla.id);
  await carla.c.post(`/api/conversations/${convId}/read`, {});
  await read;
  const list2 = await carla.c.get('/api/conversations');
  assert.equal(list2.data.conversations.find((c) => c.id === convId).unread, 0);

  // terceiro nao ve a conversa
  assert.equal((await users.bia.c.get(`/api/conversations/${convId}/messages`)).status, 404);

  const typing = waitFor(carla.socket, 'typing', (d) => d.conversationId === convId);
  ana.socket.emit('typing', { conversationId: convId });
  assert.equal((await typing).name, 'Ana Atendimento');
  users.directId = convId;
});

test('anexos: imagem, tipo bloqueado, acesso e retencao LGPD', async () => {
  const { ana, carla, bia } = users;
  const convId = users.directId;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const f = new FormData();
  f.append('body', '');
  f.append('file', new Blob([png], { type: 'image/png' }), 'comprovante ç.png');
  const r = await ana.c.post(`/api/conversations/${convId}/messages`, undefined, { form: f });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const att = r.data.message.attachments[0];
  assert.equal(att.name, 'comprovante ç.png');

  const dl = await carla.c.get(`/api/files/${att.id}`);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'image/png');
  assert.ok(dl.data.equals(png));
  assert.equal((await bia.c.get(`/api/files/${att.id}`)).status, 404, 'quem nao esta na conversa nao baixa');

  const exe = new FormData();
  exe.append('file', new Blob([Buffer.from('MZ')]), 'virus.exe');
  const bad = await ana.c.post(`/api/conversations/${convId}/messages`, undefined, { form: exe });
  assert.equal(bad.status, 400);
  assert.equal(fs.readdirSync(uploadDir).length, 1, 'arquivo recusado nao fica no disco');

  // retencao: envelhece o anexo e roda a limpeza
  await pool.query(`UPDATE attachments SET created_at = now() - interval '91 days' WHERE id=$1`, [att.id]);
  const { purgeOldAttachments } = require('../src/retention');
  assert.equal(await purgeOldAttachments({ log: () => {} }), 1);
  assert.equal(fs.readdirSync(uploadDir).length, 0);
  assert.equal((await carla.c.get(`/api/files/${att.id}`)).status, 410);
  const msgs = await carla.c.get(`/api/conversations/${convId}/messages`);
  assert.equal(msgs.data.messages.at(-1).attachments[0].deleted, true);
});

test('grupos: criacao pela supervisora e eventos para os membros', async () => {
  const { sup, ana, carla, bia } = users;
  assert.equal((await ana.c.post('/api/groups', { name: 'X', memberIds: [] })).status, 403);
  const changed = waitFor(carla.socket, 'conversations:changed');
  const g = await sup.c.post('/api/groups', { name: 'Cartão – Geral', memberIds: [ana.id, carla.id] });
  assert.equal(g.status, 201, JSON.stringify(g.data));
  await changed;
  const gid = g.data.group.id;
  assert.equal((await bia.c.get(`/api/conversations/${gid}`)).status, 404);

  const got = waitFor(ana.socket, 'message:new', (d) => d.message.conversationId === gid && d.message.kind === 'text');
  const f = new FormData(); f.append('body', 'Bom dia, equipe!');
  await carla.c.post(`/api/conversations/${gid}/messages`, undefined, { form: f });
  await got;

  const upd = await sup.c.put(`/api/groups/${gid}`, { name: 'Cartão – Geral', memberIds: [ana.id, carla.id, bia.id, sup.id] });
  assert.equal(upd.status, 200);
  const msgs = await bia.c.get(`/api/conversations/${gid}/messages`);
  assert.equal(msgs.status, 200);
  assert.ok(msgs.data.messages.some((m) => m.kind === 'system' && m.body.includes('adicionou Bia Atendimento')));
});

test('pedidos: fila, visibilidade, status e mensagens de sistema', async () => {
  const { ana, bia, carla } = users;
  const invalid = await ana.c.post('/api/pedidos', { clienteNome: 'Joao', cpf: '111.111.111-11', tipo: 'Novo cartão' });
  assert.equal(invalid.status, 400);

  const arrived = waitFor(carla.socket, 'pedido:updated');
  const r = await ana.c.post('/api/pedidos', { clienteNome: 'João da Silva', cpf: '529.982.247-25', telefone: '(31) 99999-0000', tipo: 'Novo cartão', observacao: 'Renda R$ 3.000' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const p = r.data.pedido;
  assert.equal(p.cpf, '52998224725');
  assert.equal(p.status, 'aguardando');
  assert.equal(p.unread, 0, 'quem abriu o pedido nao tem a mensagem de sistema como nao lida');
  assert.equal((await arrived).pedido.id, p.id);

  // atendimento ve so os proprios; analise ve todos
  assert.equal((await bia.c.get('/api/pedidos')).data.pedidos.length, 0);
  assert.equal((await bia.c.get(`/api/pedidos/${p.id}`)).status, 404);
  assert.equal((await bia.c.get(`/api/conversations/${p.conversationId}/messages`)).status, 404);
  assert.equal((await carla.c.get('/api/pedidos')).data.pedidos.length, 1);
  assert.equal((await carla.c.get('/api/pedidos?q=52998')).data.pedidos.length, 1);
  assert.equal((await carla.c.get('/api/pedidos?q=maria')).data.pedidos.length, 0);

  // atendimento nao decide
  assert.equal((await ana.c.post(`/api/pedidos/${p.id}/status`, { status: 'aprovado' })).status, 403);

  const sysMsg = waitFor(ana.socket, 'message:new', (d) => d.conversationType === 'pedido' && d.message.body.includes('assumiu'));
  const assume = await carla.c.post(`/api/pedidos/${p.id}/status`, { status: 'em_analise' });
  assert.equal(assume.status, 200);
  assert.equal(assume.data.pedido.analista.name, 'Carla Analise');
  await sysMsg;

  const pend = await carla.c.post(`/api/pedidos/${p.id}/status`, { status: 'pendente', motivo: 'Falta comprovante de renda' });
  assert.equal(pend.data.pedido.status, 'pendente');
  const back = await ana.c.post(`/api/pedidos/${p.id}/status`, { status: 'aguardando' });
  assert.equal(back.status, 200, 'quem abriu devolve de pendente para aguardando');

  const ok = await carla.c.post(`/api/pedidos/${p.id}/status`, { status: 'aprovado', motivo: 'Limite R$ 800' });
  assert.equal(ok.data.pedido.status, 'aprovado');
  assert.ok(ok.data.pedido.decidedAt);

  const ana2 = (await ana.c.get('/api/pedidos')).data.pedidos[0];
  // ana agiu no pedido (reenvio), entao so a aprovacao depois disso fica como nao lida
  assert.equal(ana2.unread, 1);
  const audit = await pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE action='pedido_status'`);
  assert.equal(audit.rows[0].n, 4);
});

test('desativar usuario derruba a sessao e o socket', async () => {
  const { ti, bia } = users;
  const dropped = waitFor(bia.socket, 'disconnect');
  const r = await ti.c.put(`/api/admin/users/${bia.id}`, { active: false });
  assert.equal(r.status, 200);
  await dropped;
  assert.equal((await bia.c.get('/api/conversations')).status, 401);
  assert.equal((await client().post('/api/auth/login', { username: 'bia', password: 'senhaFinal1' })).status, 401);
});

test('pagina principal com CSP e cliente socket.io local', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(`${base}/vendor/socket.io.min.js`)).status, 200);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});
