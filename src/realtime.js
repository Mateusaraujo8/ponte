const { Server } = require('socket.io');
const { COOKIE, userFromToken } = require('./auth');
const { conversationForUser, audienceOf } = require('./access');
const { query } = require('./db');

let io = null;
/** userId -> numero de abas conectadas */
const online = new Map();

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function attach(httpServer) {
  io = new Server(httpServer, { serveClient: false, maxHttpBufferSize: 1e5 });

  io.use(async (socket, next) => {
    try {
      const token = parseCookies(socket.handshake.headers.cookie)[COOKIE];
      const user = await userFromToken(token);
      if (!user || user.must_change_password) return next(new Error('unauthorized'));
      socket.data.user = user;
      next();
    } catch (err) { next(err); }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`);
    const count = (online.get(user.id) || 0) + 1;
    online.set(user.id, count);
    if (count === 1) io.emit('presence', { userId: user.id, online: true });

    let lastTyping = 0;
    socket.on('typing', async (payload) => {
      const now = Date.now();
      if (now - lastTyping < 1500) return; // limita o volume de eventos
      lastTyping = now;
      try {
        const conv = await conversationForUser(payload && payload.conversationId, user);
        if (!conv) return;
        const ids = (await audienceOf(conv)).filter((id) => id !== user.id);
        emitToUsers(ids, 'typing', { conversationId: conv.id, userId: user.id, name: user.name });
      } catch (err) { console.error('[typing]', err.message); }
    });

    socket.on('disconnect', () => {
      const left = (online.get(user.id) || 1) - 1;
      if (left <= 0) {
        online.delete(user.id);
        io.emit('presence', { userId: user.id, online: false });
        query('UPDATE users SET last_seen_at=now() WHERE id=$1', [user.id]).catch(() => {});
      } else {
        online.set(user.id, left);
      }
    });
  });
  return io;
}

function emitToUsers(userIds, event, payload) {
  if (!io) return;
  const rooms = [...new Set(userIds)].map((id) => `user:${id}`);
  if (rooms.length) io.to(rooms).emit(event, payload);
}

function emitAll(event, payload) { if (io) io.emit(event, payload); }

/** Derruba as abas abertas de um usuario (desativado ou senha resetada). */
function disconnectUser(userId) {
  if (io) io.in(`user:${userId}`).disconnectSockets(true);
}

function isOnline(userId) { return online.has(userId); }

module.exports = { attach, emitToUsers, emitAll, disconnectUser, isOnline };
