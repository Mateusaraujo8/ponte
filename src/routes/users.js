const express = require('express');
const { query, one, audit } = require('../db');
const { HttpError, ROLES, MANAGERS, hashPassword, validatePassword, requireRole } = require('../auth');
const { isOnline, disconnectUser, emitAll } = require('../realtime');

const router = express.Router();

/** Lista para iniciar conversa e mostrar quem esta online. */
router.get('/users', async (req, res) => {
  const { rows } = await query(
    'SELECT id, name, role, last_seen_at FROM users WHERE active ORDER BY name');
  res.json({ users: rows.map((u) => ({ id: u.id, name: u.name, role: u.role, lastSeenAt: u.last_seen_at, online: isOnline(u.id) })) });
});

// ---------- administracao (TI e supervisora) ----------
const admin = express.Router();
admin.use(requireRole(...MANAGERS));

function adminDto(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, active: u.active,
    mustChangePassword: u.must_change_password, lastSeenAt: u.last_seen_at, createdAt: u.created_at };
}

/** A supervisora nao cria, nao promove e nao altera administradores. */
function guardAdminTarget(actor, targetRole, newRole) {
  if (actor.role === 'admin') return;
  if (targetRole === 'admin' || newRole === 'admin') throw new HttpError(403, 'Somente a TI gerencia administradores');
}

function cleanName(v) {
  const s = String(v || '').trim().replace(/\s+/g, ' ');
  if (s.length < 2 || s.length > 80) throw new HttpError(400, 'Nome invalido');
  return s;
}

admin.get('/users', async (req, res) => {
  const { rows } = await query('SELECT * FROM users ORDER BY active DESC, name');
  res.json({ users: rows.map(adminDto) });
});

admin.post('/users', async (req, res) => {
  const name = cleanName(req.body.name);
  const username = String(req.body.username || '').trim().toLowerCase();
  const role = String(req.body.role || '');
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new HttpError(400, 'Login deve ter 3 a 30 letras minusculas, numeros, ponto, _ ou -');
  if (!ROLES.includes(role)) throw new HttpError(400, 'Perfil invalido');
  guardAdminTarget(req.user, null, role);
  validatePassword(req.body.password);
  if (await one('SELECT 1 FROM users WHERE username=$1', [username])) throw new HttpError(409, 'Esse login ja existe');
  const hash = await hashPassword(req.body.password);
  const u = await one(
    `INSERT INTO users (username, name, role, password_hash, must_change_password)
     VALUES ($1,$2,$3,$4,true) RETURNING *`, [username, name, role, hash]);
  await audit(req.user.id, 'usuario_criado', { id: u.id, username, role }, req.ip);
  emitAll('users:changed', {});
  res.status(201).json({ user: adminDto(u) });
});

admin.put('/users/:id', async (req, res) => {
  const target = await one('SELECT * FROM users WHERE id=$1', [Number(req.params.id)]);
  if (!target) throw new HttpError(404, 'Usuario nao encontrado');
  const name = req.body.name !== undefined ? cleanName(req.body.name) : target.name;
  const role = req.body.role !== undefined ? String(req.body.role) : target.role;
  const active = req.body.active !== undefined ? Boolean(req.body.active) : target.active;
  if (!ROLES.includes(role)) throw new HttpError(400, 'Perfil invalido');
  guardAdminTarget(req.user, target.role, role);
  if (target.id === req.user.id && (!active || role !== target.role)) {
    throw new HttpError(400, 'Voce nao pode desativar nem mudar o proprio perfil');
  }
  const u = await one('UPDATE users SET name=$2, role=$3, active=$4 WHERE id=$1 RETURNING *', [target.id, name, role, active]);
  await audit(req.user.id, 'usuario_alterado', { id: u.id, de: { role: target.role, active: target.active }, para: { role, active } }, req.ip);
  if (!active || role !== target.role) disconnectUser(u.id); // reconecta com o perfil novo (ou fica fora)
  emitAll('users:changed', {});
  res.json({ user: adminDto(u) });
});

admin.post('/users/:id/reset-password', async (req, res) => {
  const target = await one('SELECT * FROM users WHERE id=$1', [Number(req.params.id)]);
  if (!target) throw new HttpError(404, 'Usuario nao encontrado');
  guardAdminTarget(req.user, target.role, target.role);
  validatePassword(req.body.password);
  const hash = await hashPassword(req.body.password);
  await query(`UPDATE users SET password_hash=$2, must_change_password=true, token_version=token_version+1 WHERE id=$1`,
    [target.id, hash]);
  disconnectUser(target.id);
  await audit(req.user.id, 'senha_resetada', { id: target.id }, req.ip);
  res.json({ ok: true });
});

router.use('/admin', admin);

module.exports = router;
