const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { requireAuth, requireCsrfHeader } = require('./auth');
const { pool } = require('./db');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'connect-src': ["'self'"],
        'media-src': ["'self'", 'data:'],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        // rede interna em HTTP: nao forcar https
        'upgrade-insecure-requests': null,
      },
    },
    strictTransportSecurity: false,
    crossOriginEmbedderPolicy: false,
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', async (req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
  });

  const api = express.Router();
  api.use(requireCsrfHeader);
  api.use('/auth', require('./routes/auth'));
  api.use(requireAuth);
  api.use(require('./routes/users'));
  api.use(require('./routes/conversations'));
  api.use(require('./routes/pedidos'));
  api.use((req, res) => res.status(404).json({ error: 'Rota nao encontrada' }));
  app.use('/api', api);

  // socket.io client servido pelo node_modules (sem CDN: o servidor fica sem internet)
  const socketClient = path.join(path.dirname(require.resolve('socket.io')), '..', 'client-dist', 'socket.io.min.js');
  app.get('/vendor/socket.io.min.js', (req, res) => res.sendFile(socketClient, { maxAge: '1d' }));

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: 0 /* sempre revalida (ETag): versao nova aparece sem Ctrl+F5 */ }));

  // erros
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('[erro]', req.method, req.originalUrl, err);
    if (res.headersSent) return;
    res.status(status).json({ error: status >= 500 ? 'Erro interno. Tente de novo.' : err.message });
  });

  return app;
}

module.exports = { createApp };
