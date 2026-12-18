const path = require('path');
require('dotenv').config({ path: process.env.DOTENV_CONFIG_PATH || path.join(__dirname, '..', '.env') });

const config = {
  port: Number(process.env.PORT || 4100),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET || '',
  uploadDir: path.resolve(path.join(__dirname, '..'), process.env.UPLOAD_DIR || 'uploads'),
  retentionDays: Number(process.env.RETENTION_DAYS || 90),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 10) * 1024 * 1024,
  cookieSecure: String(process.env.COOKIE_SECURE || 'false') === 'true',
  sessionHours: 12,
};

function assertConfig() {
  if (!config.databaseUrl) throw new Error('DATABASE_URL nao definido no .env');
  if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET precisa ter pelo menos 32 caracteres');
}

module.exports = { config, assertConfig };
