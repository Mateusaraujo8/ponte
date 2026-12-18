const http = require('http');
const { config, assertConfig } = require('./config');

/** Sobe o servidor (usado pelo npm start e pelos testes). */
async function startServer({ port = config.port, retention = true, log = console.log } = {}) {
  assertConfig();
  const { migrate } = require('./migrate');
  await migrate({ log });
  const { createApp } = require('./app');
  const realtime = require('./realtime');
  const { scheduleRetention } = require('./retention');

  const server = http.createServer(createApp());
  const io = realtime.attach(server);
  const timer = retention ? scheduleRetention() : null;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, resolve);
  });
  log(`[ponte] Ponte rodando em http://localhost:${server.address().port}`);

  const close = async () => {
    if (timer) clearInterval(timer);
    io.close();
    await new Promise((r) => server.close(r));
  };
  return { server, port: server.address().port, close };
}

if (require.main === module) {
  startServer().catch((err) => {
    if (err.code === 'EADDRINUSE') console.error(`[ponte] A porta ${config.port} ja esta em uso. Pare o outro processo ou mude PORT no .env.`);
    else console.error('[ponte] nao iniciou:', err.message);
    process.exit(1);
  });
}

module.exports = { startServer };
