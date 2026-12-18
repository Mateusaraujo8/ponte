const express = require('express');
const rateLimit = require('express-rate-limit');
const { one, query, audit } = require('../db');
const {
  HttpError, checkPassword, hashPassword, validatePassword,
  setSessionCookie, clearSessionCookie, publicUser, requireAuth,
} = require('../auth');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Muitas tentativas. Aguarde 15 minutos e tente de novo.' },
});

router.post('/login', loginLimiter, async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = username && await one('SELECT * FROM users WHERE username=$1', [username]);
  const ok = user && user.active && await checkPassword(password, user.password_hash);
  if (!ok) {
    await audit(user ? user.id : null, 'login_falhou', { username }, req.ip);
    throw new HttpError(401, 'Usuario ou senha incorretos');
  }
  setSessionCookie(res, user);
  await audit(user.id, 'login', null, req.ip);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  validatePassword(newPassword);
  const row = await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await checkPassword(String(currentPassword || ''), row.password_hash))) {
    throw new HttpError(400, 'Senha atual incorreta');
  }
  if (currentPassword === newPassword) throw new HttpError(400, 'A nova senha precisa ser diferente da atual');
  const hash = await hashPassword(newPassword);
  const { rows } = await query(
    `UPDATE users SET password_hash=$2, must_change_password=false, token_version=token_version+1
     WHERE id=$1 RETURNING *`, [req.user.id, hash]);
  setSessionCookie(res, rows[0]); // sessao nova; as outras abas precisam entrar de novo
  await audit(req.user.id, 'senha_trocada', null, req.ip);
  res.json({ user: publicUser(rows[0]) });
});

module.exports = router;
