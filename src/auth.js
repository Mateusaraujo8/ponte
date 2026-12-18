const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { config } = require('./config');
const { one } = require('./db');

const COOKIE = 'chat_session';
const ROLES = ['admin', 'supervisor', 'analise', 'atendimento'];
const MANAGERS = ['admin', 'supervisor'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function hashPassword(pw) { return bcrypt.hash(pw, 10); }
function checkPassword(pw, hash) { return bcrypt.compare(pw, hash); }

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'A senha precisa ter pelo menos 8 caracteres');
  if (pw.length > 200) throw new HttpError(400, 'Senha longa demais');
}

function signSession(user) {
  return jwt.sign({ uid: user.id, tv: user.token_version }, config.jwtSecret, { expiresIn: `${config.sessionHours}h` });
}

function setSessionCookie(res, user) {
  res.cookie(COOKIE, signSession(user), {
    httpOnly: true, sameSite: 'strict', secure: config.cookieSecure,
    maxAge: config.sessionHours * 3600 * 1000, path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

/** Valida o token e devolve o usuario ativo, ou null. */
async function userFromToken(token) {
  if (!token) return null;
  let payload;
  try { payload = jwt.verify(token, config.jwtSecret); } catch { return null; }
  const user = await one(
    'SELECT id, username, name, role, active, must_change_password, token_version FROM users WHERE id=$1', [payload.uid]);
  if (!user || !user.active || user.token_version !== payload.tv) return null;
  return user;
}

function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, mustChangePassword: u.must_change_password };
}

async function requireAuth(req, res, next) {
  const user = await userFromToken(req.cookies[COOKIE]);
  if (!user) { clearSessionCookie(res); return res.status(401).json({ error: 'Sessao expirada. Entre novamente.' }); }
  req.user = user;
  // Enquanto nao trocar a senha provisoria, so libera o necessario para troca-la
  if (user.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
    return res.status(403).json({ error: 'Troque sua senha provisoria para continuar', code: 'MUST_CHANGE_PASSWORD' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Sem permissao para esta acao' });
    next();
  };
}

/** Protecao CSRF simples: alteracoes exigem um cabecalho que formularios de outros sites nao conseguem enviar. */
function requireCsrfHeader(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'chat') return res.status(403).json({ error: 'Requisicao bloqueada (CSRF)' });
  next();
}

module.exports = {
  COOKIE, ROLES, MANAGERS, HttpError,
  hashPassword, checkPassword, validatePassword,
  setSessionCookie, clearSessionCookie, userFromToken, publicUser,
  requireAuth, requireRole, requireCsrfHeader,
};
