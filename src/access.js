const { one, query } = require('./db');

/** Perfis que enxergam todos os pedidos (o atendimento ve so os que abriu). */
const PEDIDO_VIEWERS = ['admin', 'supervisor', 'analise'];
/** Perfis que mudam o status de um pedido. */
const PEDIDO_DECIDERS = ['admin', 'supervisor', 'analise'];

function canSeeAllPedidos(user) { return PEDIDO_VIEWERS.includes(user.role); }

/** Devolve a conversa se o usuario tem acesso, senao null. */
async function conversationForUser(conversationId, user) {
  const id = Number(conversationId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const conv = await one('SELECT id, type, name, created_by FROM conversations WHERE id=$1', [id]);
  if (!conv) return null;
  if (conv.type === 'pedido') {
    const p = await one('SELECT id, created_by FROM pedidos WHERE conversation_id=$1', [id]);
    if (!p) return null;
    if (p.created_by === user.id || canSeeAllPedidos(user)) return { ...conv, pedidoId: p.id };
    return null;
  }
  const member = await one('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2', [id, user.id]);
  return member ? conv : null;
}

/** Ids dos usuarios que devem receber os eventos de uma conversa. */
async function audienceOf(conv) {
  if (conv.type === 'pedido') {
    const { rows } = await query(
      `SELECT id FROM users WHERE active AND role = ANY($1)
       UNION SELECT created_by FROM pedidos WHERE conversation_id=$2`, [PEDIDO_VIEWERS, conv.id]);
    return rows.map((r) => r.id);
  }
  const { rows } = await query('SELECT user_id FROM conversation_members WHERE conversation_id=$1', [conv.id]);
  return rows.map((r) => r.user_id);
}

module.exports = { PEDIDO_VIEWERS, PEDIDO_DECIDERS, canSeeAllPedidos, conversationForUser, audienceOf };
