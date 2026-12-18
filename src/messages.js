const { query, tx } = require('./db');
const { audienceOf } = require('./access');
const { emitToUsers } = require('./realtime');

const MAX_BODY = 4000;

const SELECT_MESSAGES = `
  SELECT m.id, m.conversation_id, m.user_id, u.name AS user_name, m.kind, m.body, m.created_at,
    COALESCE((SELECT json_agg(json_build_object(
        'id', a.id, 'name', a.original_name, 'mime', a.mime, 'size', a.size,
        'deleted', a.deleted_at IS NOT NULL) ORDER BY a.id)
      FROM attachments a WHERE a.message_id = m.id), '[]'::json) AS attachments
  FROM messages m LEFT JOIN users u ON u.id = m.user_id`;

function toDto(r) {
  return {
    id: Number(r.id), conversationId: r.conversation_id, userId: r.user_id, userName: r.user_name,
    kind: r.kind, body: r.body, createdAt: r.created_at, attachments: r.attachments || [],
  };
}

async function listMessages(conversationId, { before, limit = 50 } = {}) {
  const params = [conversationId];
  let where = 'WHERE m.conversation_id=$1';
  if (before) { params.push(before); where += ` AND m.id < $${params.length}`; }
  params.push(Math.min(Math.max(Number(limit) || 50, 1), 100));
  const { rows } = await query(`${SELECT_MESSAGES} ${where} ORDER BY m.id DESC LIMIT $${params.length}`, params);
  return rows.reverse().map(toDto);
}

async function getMessage(id, client) {
  const runner = client || { query };
  const { rows } = await runner.query(`${SELECT_MESSAGES} WHERE m.id=$1`, [id]);
  return rows[0] ? toDto(rows[0]) : null;
}

/**
 * Grava a mensagem (e o anexo) e avisa todos que veem a conversa.
 * file: { originalname, mimetype, size, filename } vindo do multer, ou null.
 */
async function postMessage(conv, { userId = null, kind = 'text', body = '', file = null, client = null, readBy = null }) {
  const reader = userId || readBy; // quem gerou a mensagem (inclusive as de sistema) ja leu
  const run = async (c) => {
    const { rows } = await c.query(
      'INSERT INTO messages (conversation_id, user_id, kind, body) VALUES ($1,$2,$3,$4) RETURNING id, created_at',
      [conv.id, userId, kind, body]);
    const msg = rows[0];
    if (file) {
      await c.query(
        'INSERT INTO attachments (message_id, original_name, mime, size, storage_name) VALUES ($1,$2,$3,$4,$5)',
        [msg.id, file.originalname.slice(0, 200), file.mimetype, file.size, file.filename]);
    }
    // timestamps copiados dentro do SQL: o Date do JS perderia os microssegundos
    await c.query('UPDATE conversations SET last_message_at=(SELECT created_at FROM messages WHERE id=$2) WHERE id=$1', [conv.id, msg.id]);
    if (reader) {
      await c.query(`INSERT INTO conversation_reads (conversation_id, user_id, last_read_at)
        SELECT $1, $2, created_at FROM messages WHERE id=$3
        ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_at=GREATEST(conversation_reads.last_read_at, EXCLUDED.last_read_at)`,
      [conv.id, reader, msg.id]);
    }
    return getMessage(msg.id, c);
  };
  const message = client ? await run(client) : await tx(run);
  // quem provocou a mensagem (o cliente nao notifica nem conta como nao lida para essa pessoa)
  if (message) message.actorId = reader;
  return message;
}

/** Envia o evento depois do COMMIT, para ninguem receber mensagem que nao foi gravada. */
async function broadcastMessage(conv, message) {
  const ids = await audienceOf(conv);
  emitToUsers(ids, 'message:new', { conversationType: conv.type, message });
}

module.exports = { MAX_BODY, listMessages, getMessage, postMessage, broadcastMessage };
