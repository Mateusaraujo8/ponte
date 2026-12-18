const express = require('express');
const { query, one, tx, audit } = require('../db');
const { HttpError } = require('../auth');
const { canSeeAllPedidos, PEDIDO_DECIDERS, audienceOf } = require('../access');
const { postMessage, broadcastMessage } = require('../messages');
const { emitToUsers } = require('../realtime');

const router = express.Router();

const TIPOS = ['Novo cartão', 'Aumento de limite', 'Desbloqueio', 'Segunda via', 'Outros'];
const STATUS = {
  aguardando: 'Aguardando', em_analise: 'Em análise', pendente: 'Pendente (falta documento)',
  aprovado: 'Aprovado', recusado: 'Recusado',
};

function onlyDigits(v) { return String(v || '').replace(/\D/g, ''); }

function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(cpf[9]) && dv(10) === Number(cpf[10]);
}

const SELECT = `
  SELECT p.*, uc.name AS created_by_name, ua.name AS analista_name, c.last_message_at,
    (SELECT count(*)::int FROM messages mm
      WHERE mm.conversation_id = p.conversation_id AND mm.created_at > COALESCE(r.last_read_at, '-infinity')
        AND (mm.user_id IS NULL OR mm.user_id <> $1)) AS unread
  FROM pedidos p
  JOIN users uc ON uc.id = p.created_by
  LEFT JOIN users ua ON ua.id = p.analista_id
  JOIN conversations c ON c.id = p.conversation_id
  LEFT JOIN conversation_reads r ON r.conversation_id = p.conversation_id AND r.user_id = $1`;

function toDto(p) {
  return {
    id: p.id, conversationId: p.conversation_id, clienteNome: p.cliente_nome, cpf: p.cpf, telefone: p.telefone,
    tipo: p.tipo, observacao: p.observacao, status: p.status, statusLabel: STATUS[p.status],
    createdBy: { id: p.created_by, name: p.created_by_name },
    analista: p.analista_id ? { id: p.analista_id, name: p.analista_name } : null,
    createdAt: p.created_at, updatedAt: p.updated_at, decidedAt: p.decided_at,
    lastMessageAt: p.last_message_at, unread: p.unread,
  };
}

async function loadFor(user, id) {
  const p = await one(`${SELECT} WHERE p.id = $2`, [user.id, Number(id)]);
  if (!p || (!canSeeAllPedidos(user) && p.created_by !== user.id)) throw new HttpError(404, 'Pedido nao encontrado');
  return p;
}

/** Envia o pedido atualizado para cada pessoa da audiencia (unread e calculado por usuario no cliente). */
async function broadcastPedido(pedidoId) {
  const p = await one(`${SELECT} WHERE p.id = $2`, [0, pedidoId]);
  const ids = await audienceOf({ id: p.conversation_id, type: 'pedido' });
  const dto = toDto(p);
  delete dto.unread;
  emitToUsers(ids, 'pedido:updated', { pedido: dto });
}

router.get('/pedidos/meta', (req, res) => {
  res.json({ tipos: TIPOS, status: STATUS, podeDecidir: PEDIDO_DECIDERS.includes(req.user.role) });
});

router.get('/pedidos', async (req, res) => {
  const params = [req.user.id];
  const where = [];
  if (!canSeeAllPedidos(req.user)) { params.push(req.user.id); where.push(`p.created_by = $${params.length}`); }
  if (req.query.status && STATUS[req.query.status]) { params.push(req.query.status); where.push(`p.status = $${params.length}`); }
  if (req.query.abertos === '1') where.push(`p.status IN ('aguardando','em_analise','pendente')`);
  const q = String(req.query.q || '').trim();
  if (q) {
    const digits = onlyDigits(q);
    params.push(`%${q.toLowerCase()}%`);
    let cond = `lower(p.cliente_nome) LIKE $${params.length}`;
    if (digits.length >= 3) { params.push(`%${digits}%`); cond += ` OR p.cpf LIKE $${params.length}`; }
    where.push(`(${cond})`);
  }
  const sql = `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY CASE p.status WHEN 'aguardando' THEN 0 WHEN 'pendente' THEN 1 WHEN 'em_analise' THEN 2 ELSE 3 END,
             c.last_message_at DESC LIMIT 300`;
  const { rows } = await query(sql, params);
  res.json({ pedidos: rows.map(toDto) });
});

router.get('/pedidos/:id', async (req, res) => {
  res.json({ pedido: toDto(await loadFor(req.user, req.params.id)) });
});

router.post('/pedidos', async (req, res) => {
  const clienteNome = String(req.body.clienteNome || '').trim().replace(/\s+/g, ' ');
  const cpf = onlyDigits(req.body.cpf);
  const telefone = onlyDigits(req.body.telefone).slice(0, 11) || null;
  const tipo = String(req.body.tipo || '');
  const observacao = String(req.body.observacao || '').trim().slice(0, 2000) || null;
  if (clienteNome.length < 3 || clienteNome.length > 120) throw new HttpError(400, 'Informe o nome do cliente');
  if (!cpfValido(cpf)) throw new HttpError(400, 'CPF invalido');
  if (!TIPOS.includes(tipo)) throw new HttpError(400, 'Tipo de pedido invalido');

  const { pedidoId, conv, msg } = await tx(async (c) => {
    const cv = (await c.query(
      `INSERT INTO conversations (type, name, created_by) VALUES ('pedido',$1,$2) RETURNING id, type, name`,
      [`${tipo} – ${clienteNome}`, req.user.id])).rows[0];
    const p = (await c.query(
      `INSERT INTO pedidos (conversation_id, cliente_nome, cpf, telefone, tipo, observacao, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [cv.id, clienteNome, cpf, telefone, tipo, observacao, req.user.id])).rows[0];
    const m = await postMessage(cv, { kind: 'system', body: `${req.user.name} abriu o pedido #${p.id} (${tipo})`, client: c, readBy: req.user.id });
    return { pedidoId: p.id, conv: cv, msg: m };
  });
  await audit(req.user.id, 'pedido_criado', { id: pedidoId, tipo }, req.ip);
  await broadcastPedido(pedidoId);
  await broadcastMessage(conv, msg);
  res.status(201).json({ pedido: toDto(await loadFor(req.user, pedidoId)) });
});

/**
 * Muda o status.
 * - analise/supervisor/admin: qualquer status; "em_analise" assume o pedido para si.
 * - quem abriu: so devolve de "pendente" para "aguardando" (documento enviado).
 */
router.post('/pedidos/:id/status', async (req, res) => {
  const p = await loadFor(req.user, req.params.id);
  const novo = String(req.body.status || '');
  if (!STATUS[novo]) throw new HttpError(400, 'Status invalido');
  if (novo === p.status) throw new HttpError(400, 'O pedido ja esta com esse status');
  const decider = PEDIDO_DECIDERS.includes(req.user.role);
  const reenvio = p.created_by === req.user.id && p.status === 'pendente' && novo === 'aguardando';
  if (!decider && !reenvio) throw new HttpError(403, 'Somente a analise muda o status do pedido');
  const motivo = String(req.body.motivo || '').trim().slice(0, 500);

  const analistaId = novo === 'em_analise' ? req.user.id : p.analista_id;
  const decidido = ['aprovado', 'recusado'].includes(novo);
  let texto = `${req.user.name} mudou o status para ${STATUS[novo]}`;
  if (novo === 'em_analise' && p.status === 'aguardando') texto = `${req.user.name} assumiu o pedido (Em análise)`;
  if (reenvio) texto = `${req.user.name} informou que enviou o que faltava (Aguardando análise)`;
  if (motivo) texto += ` — ${motivo}`;

  const conv = { id: p.conversation_id, type: 'pedido' };
  const msg = await tx(async (c) => {
    await c.query(
      `UPDATE pedidos SET status=$2, analista_id=$3, updated_at=now(),
         decided_at = CASE WHEN $4 THEN now() ELSE NULL END WHERE id=$1`,
      [p.id, novo, analistaId, decidido]);
    return postMessage(conv, { kind: 'system', body: texto, client: c, readBy: req.user.id });
  });
  await audit(req.user.id, 'pedido_status', { id: p.id, de: p.status, para: novo, motivo: motivo || undefined }, req.ip);
  await broadcastPedido(p.id);
  await broadcastMessage(conv, msg);
  res.json({ pedido: toDto(await loadFor(req.user, p.id)) });
});

module.exports = router;
module.exports.cpfValido = cpfValido;
