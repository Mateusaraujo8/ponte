const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { config } = require('./config');
const { HttpError } = require('./auth');

/** Extensao -> tipos MIME aceitos. Imagens aparecem na conversa; o resto vira download. */
const ALLOWED = {
  '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'], '.png': ['image/png'],
  '.webp': ['image/webp'], '.gif': ['image/gif'],
  '.pdf': ['application/pdf'],
  '.doc': ['application/msword'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xls': ['application/vnd.ms-excel'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.txt': ['text/plain'],
};
const INLINE_IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

fs.mkdirSync(config.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadDir),
  filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex')),
});

function fileFilter(req, file, cb) {
  // multer entrega o nome em latin1; corrige acentos
  file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const ext = path.extname(file.originalname).toLowerCase();
  const mimes = ALLOWED[ext];
  if (!mimes) return cb(new HttpError(400, 'Tipo de arquivo nao permitido. Envie imagem, PDF, Word, Excel ou TXT.'));
  // Alguns navegadores mandam octet-stream para .doc/.xls: usa o tipo da extensao
  if (!mimes.includes(file.mimetype)) file.mimetype = mimes[0];
  cb(null, true);
}

const uploadSingle = multer({
  storage, fileFilter, limits: { fileSize: config.maxUploadBytes, files: 1, fields: 5 },
}).single('file');

/** Middleware que traduz os erros do multer em mensagens claras. */
function receiveFile(req, res, next) {
  uploadSingle(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `Arquivo maior que ${Math.round(config.maxUploadBytes / 1048576)} MB`));
    if (err instanceof multer.MulterError) return next(new HttpError(400, 'Falha no envio do arquivo'));
    next(err);
  });
}

function removeUploaded(file) {
  if (file && file.path) fs.promises.unlink(file.path).catch(() => {});
}

function storagePath(storageName) {
  if (!/^[a-f0-9]{32}$/.test(storageName)) throw new Error('nome de arquivo invalido');
  return path.join(config.uploadDir, storageName);
}

module.exports = { receiveFile, removeUploaded, storagePath, INLINE_IMAGES };
