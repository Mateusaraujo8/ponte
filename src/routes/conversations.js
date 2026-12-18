const fs = require('fs');
const express = require('express');
const { query, one, tx, audit } = require('../db');
const { HttpError, MANAGERS, requireRole } = require('../auth');
const { conversationForUser, audienceOf } = require('../access');
const { MAX_BODY, listMessages, postMessage, broadcastMessage } = require('../messages');
const { receiveFile, removeUploaded, storagePath, INLINE_IMAGES } = require('../upload');
const { emitToUsers } = require('../realtime');

const router = express.Router();

async function mustAccess(id, user) {
  const conv = await conversationForUser(id, user);
  if (!conv) throw new HttpError(404, 'Conversa nao encontrada');
  return conv;
}

/** Conversas individuais e grupos do usuario, com ultima mensagem e nao lidas. */
router.get('/conversations', async (req, res) => {
  const { rows } = await query(`
    SELECT c.id, c.type, c.name, c.last_message_at,
      ou.id AS other_id, ou.name AS other_name, ou.role AS other_role, ou.active AS other_active,
      orr.last_read_at AS other_last_read_at,
      lm.body AS last_body, lm.kind AS last_kind, lm.user_id AS last_user_id, lmu.name AS last_user_name,
      (lm.id IS NOT NULL AND EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = lm.id)) AS last_has_file,
      (SELECT count(*)::int FROM messages mm
        WHERE mm.conversation_id = c.id AND mm.created_at > COALESCE(r.last_read_at, '-infinity')
          AND (mm.user_id IS NULL OR mm.user_id <> $1)) AS unread
    FROM conversations c
    JOIN conversation_members m ON m.conversation_id = c.id AND m.user_id = $1
    LEFT JOIN conversation_reads r ON r.conversation_id = c.id AND r.user_id = $1
    LEFT JOIN LATERAL (SELECT u.id, u.name, u.role, u.active FROM conversation_members m2
        JOIN users u ON u.id = m2.user_id
        WHERE c.type = 'direct' AND m2.conversation_id = c.id AND m2.user_id <> $1 LIMIT 1) ou ON true
    LEFT JOIN conversation_reads orr ON orr.conversation_id = c.id AND orr.user_id = ou.id
    LEFT JOIN LATERAL (SELECT id, body, kind, user_id FROM messages
        WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) lm ON true
    LEFT JOIN users lmu ON lmu.id = lm.user_id
    WHERE c.type IN ('direct','group')
    ORDER BY c.last_message_at DESC`, [req.user.id]);

  res.json({
    conversations: rows.map((r) => ({
      id: r.id, type: r.type,
      name: r.type === 'direct' ? r.other_name : r.name,
      other: r.other_id ? { id: r.other_id, name: r.other_name, role: r.other_role, active: r.other_active, lastReadAt: r.other_last_read_at } : null,
      lastMessageAt: r.last_message_at,
      last: r.last_kind ? { body: r.last_body, kind: r.last_kind, userId: r.last_user_id, userName: r.last_user_name, hasFile: r.last_has_file } : null,
      unread: r.unread,
    })),
  });
});

/** Abre (ou cria) a conversa individual com outro usuario. */
router.post('/conversations/direct', async (req, res) => {
  const otherId = Number(req.body.userId);
  if (otherId === req.user.id) throw new HttpError(400, 'Escolha outra pessoa');
  const other = await one('SELECT id FROM users WHERE id=$1 AND active', [otherId]);
  if (!other) throw new HttpError(404, 'Usuario nao encontrado');
  const key = [req.user.id, otherId].sort((a, b) => a - b).join(':');
  const conv = await tx(async (c) => {
    const ins = await c.query(
      `INSERT INTO conversations (type, direct_key, created_by) VALUES ('direct',$1,$2)
       ON CONFLICT (direct_key) DO NOTHING RETURNING id`, [key, req.user.id]);
    if (ins.rows[0]) {
      await c.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2),($1,$3)',
        [ins.rows[0].id, req.user.id, otherId]);
      return { id: ins.rows[0].id, created: true };
    }
    const { rows } = await c.query('SELECT id FROM conversations WHERE direct_key=$1', [key]);
    return { id: rows[0].id, created: false };
  });
  res.status(conv.created ? 201 : 200).json({ conversationId: conv.id });
});

/** Dados para o cabecalho da conversa (membros e leitura dos outros). */
router.get('/conversations/:id', async (req, res) => {
  const conv = await mustAccess(req.params.id, req.user);
  const ids = await audienceOf(conv);
  const { rows } = await query(
    `SELECT u.id, u.name, u.role, r.last_read_at FROM users u
     LEFT JOIN conversation_reads r ON r.user_id = u.id AND r.conversation_id = $1
     WHERE u.id = ANY($2) ORDER BY u.name`, [conv.id, ids]);
  res.json({
    conversation: { id: conv.id, type: conv.type, name: conv.name, pedidoId: conv.pedidoId || null },
    members: rows.map((m) => ({ id: m.id, name: m.name, role: m.role, lastReadAt: m.last_read_at })),
  });
});

router.get('/conversations/:id/messages', async (req, res) => {
  const conv = await mustAccess(req.params.id, req.user);
  const before = req.query.before ? Number(req.query.before) : null;
  res.json({ messages: await listMessages(conv.id, { before, limit: req.query.limit }) });
});

router.post('/conversations/:id/messages', receiveFile, async (req, res) => {
  try {
    const conv = await mustAccess(req.params.id, req.user);
    const body = String(req.body.body || '').trim();
    if (!body && !req.file) throw new HttpError(400, 'Mensagem vazia');
    if (body.length > MAX_BODY) throw new HttpError(400, `Mensagem com mais de ${MAX_BODY} caracteres`);
    const message = await postMessage(conv, { userId: req.user.id, body, file: req.file || null });
    await broadcastMessage(conv, message);
    res.status(201).json({ message });
  } catch (err) {
    removeUploaded(req.file);
    throw err;
  }
});

router.post('/conversations/:id/read', async (req, res) => {
  const conv = await mustAccess(req.params.id, req.user);
  const { rows } = await query(
    `INSERT INTO conversation_reads (conversation_id, user_id, last_read_at) VALUES ($1,$2,now())
     ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_at = now() RETURNING last_read_at`,
    [conv.id, req.user.id]);
  emitToUsers(await audienceOf(conv), 'conversation:read',
    { conversationId: conv.id, userId: req.user.id, lastReadAt: rows[0].last_read_at });
  res.json({ ok: true });
});

// ---------- arquivos ----------
router.get('/files/:id', async (req, res) => {
  const a = await one(
    `SELECT a.*, m.conversation_id FROM attachments a JOIN messages m ON m.id = a.message_id WHERE a.id=$1`,
    [Number(req.params.id)]);
  if (!a || !(await conversationForUser(a.conversation_id, req.user))) throw new HttpError(404, 'Arquivo nao encontrado');
  if (a.deleted_at) throw new HttpError(410, 'Arquivo removido pelo prazo de guarda (LGPD)');
  const file = storagePath(a.storage_name);
  if (!fs.existsSync(file)) throw new HttpError(404, 'Arquivo nao encontrado no servidor');
  const inline = INLINE_IMAGES.includes(a.mime) && req.query.download !== '1';
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.original_name)}`);
  res.sendFile(file);
});

// ---------- grupos (TI e supervisora) ----------
async function validMemberIds(raw) {
  const ids = [...new Set((Array.isArray(raw) ? raw : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return [];
  const { rows } = await query('SELECT id FROM users WHERE id = ANY($1) AND active', [ids]);
  return rows.map((r) => r.id);
}

function groupName(v) {
  const s = String(v || '').trim().replace(/\s+/g, ' ');
  if (s.length < 2 || s.length > 60) throw new HttpError(400, 'Nome do grupo deve ter de 2 a 60 caracteres');
  return s;
}

router.get('/groups', requireRole(...MANAGERS), async (req, res) => {
  const { rows } = await query(`
    SELECT c.id, c.name, COALESCE(array_agg(m.user_id ORDER BY m.user_id) FILTER (WHERE m.user_id IS NOT NULL), '{}') AS member_ids
    FROM conversations c LEFT JOIN conversation_members m ON m.conversation_id = c.id
    WHERE c.type = 'group' GROUP BY c.id ORDER BY c.name`);
  res.json({ groups: rows.map((g) => ({ id: g.id, name: g.name, memberIds: g.member_ids })) });
});

router.post('/groups', requireRole(...MANAGERS), async (req, res) => {
  const name = groupName(req.body.name);
  const memberIds = await validMemberIds([...(req.body.memberIds || []), req.user.id]);
  const conv = await tx(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO conversations (type, name, created_by) VALUES ('group',$1,$2) RETURNING id, type, name`, [name, req.user.id]);
    for (const uid of memberIds) {
      await c.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2)', [rows[0].id, uid]);
    }
    const msg = await postMessage(rows[0], { kind: 'system', body: `${req.user.name} criou o grupo "${name}"`, client: c, readBy: req.user.id });
    return { conv: rows[0], msg };
  });
  await audit(req.user.id, 'grupo_criado', { id: conv.conv.id, name, memberIds }, req.ip);
  emitToUsers(memberIds, 'conversations:changed', {});
  await broadcastMessage(conv.conv, conv.msg);
  res.status(201).json({ group: { id: conv.conv.id, name, memberIds } });
});

router.put('/groups/:id', requireRole(...MANAGERS), async (req, res) => {
  const conv = await one(`SELECT id, type, name FROM conversations WHERE id=$1 AND type='group'`, [Number(req.params.id)]);
  if (!conv) throw new HttpError(404, 'Grupo nao encontrado');
  const name = req.body.name !== undefined ? groupName(req.body.name) : conv.name;
  const before = await audienceOf(conv);
  const memberIds = req.body.memberIds !== undefined ? await validMemberIds(req.body.memberIds) : before;
  if (!memberIds.length) throw new HttpError(400, 'O grupo precisa de pelo menos um membro');
  const added = memberIds.filter((id) => !before.includes(id));
  const removed = before.filter((id) => !memberIds.includes(id));
  const msgs = await tx(async (c) => {
    await c.query('UPDATE conversations SET name=$2 WHERE id=$1', [conv.id, name]);
    await c.query('DELETE FROM conversation_members WHERE conversation_id=$1 AND NOT (user_id = ANY($2))', [conv.id, memberIds]);
    for (const uid of added) {
      await c.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [conv.id, uid]);
    }
    const out = [];
    const names = async (ids) => (await c.query('SELECT name FROM users WHERE id = ANY($1) ORDER BY name', [ids])).rows.map((r) => r.name).join(', ');
    if (name !== conv.name) out.push(await postMessage(conv, { kind: 'system', body: `${req.user.name} renomeou o grupo para "${name}"`, client: c, readBy: req.user.id }));
    if (added.length) out.push(await postMessage(conv, { kind: 'system', body: `${req.user.name} adicionou ${await names(added)}`, client: c, readBy: req.user.id }));
    if (removed.length) out.push(await postMessage(conv, { kind: 'system', body: `${req.user.name} removeu ${await names(removed)}`, client: c, readBy: req.user.id }));
    return out;
  });
  await audit(req.user.id, 'grupo_alterado', { id: conv.id, name, added, removed }, req.ip);
  emitToUsers([...before, ...memberIds], 'conversations:changed', {});
  for (const m of msgs) await broadcastMessage(conv, m);
  res.json({ group: { id: conv.id, name, memberIds } });
});

module.exports = router;
