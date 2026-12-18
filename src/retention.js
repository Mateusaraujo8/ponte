const fs = require('fs');
const { query, audit } = require('./db');
const { config } = require('./config');
const { storagePath } = require('./upload');

/** Apaga do disco os anexos mais velhos que RETENTION_DAYS e marca como removidos (LGPD). */
async function purgeOldAttachments({ log = console.log } = {}) {
  const { rows } = await query(
    `SELECT id, storage_name FROM attachments
     WHERE deleted_at IS NULL AND created_at < now() - make_interval(days => $1)
     ORDER BY id LIMIT 5000`, [config.retentionDays]);
  let removed = 0;
  for (const a of rows) {
    try {
      await fs.promises.unlink(storagePath(a.storage_name));
    } catch (err) {
      if (err.code !== 'ENOENT') { log(`[retencao] nao apagou ${a.storage_name}: ${err.message}`); continue; }
    }
    await query('UPDATE attachments SET deleted_at=now() WHERE id=$1', [a.id]);
    removed++;
  }
  if (removed) {
    log(`[retencao] ${removed} anexo(s) com mais de ${config.retentionDays} dias removido(s)`);
    await audit(null, 'retencao_anexos', { removidos: removed, dias: config.retentionDays });
  }
  return removed;
}

function scheduleRetention() {
  const run = () => purgeOldAttachments().catch((err) => console.error('[retencao]', err.message));
  setTimeout(run, 10 * 1000);
  return setInterval(run, 6 * 3600 * 1000);
}

module.exports = { purgeOldAttachments, scheduleRetention };
