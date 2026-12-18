/* Ponte - cliente */
(function () {
  'use strict';
  const { h, api, ROLE_LABEL, initials, fmtTime, fmtDay, fmtShort, fmtDateTime, fmtSize, fmtCpf, fmtPhone, linkify, toast, showFormError, beep, sameDay } = window.U;
  const $ = (id) => document.getElementById(id);
  const MANAGERS = ['admin', 'supervisor'];
  const DECIDERS = ['admin', 'supervisor', 'analise'];

  const S = {
    me: null,
    users: new Map(),          // id -> {id,name,role,online,lastSeenAt}
    conversations: [],
    pedidos: [],
    meta: { tipos: [], status: {} },
    tab: 'conversas',
    pedidoFilter: 'abertos',
    current: null,             // {id,type,name,pedidoId,members,messages,hasMore,other}
    typing: new Map(),         // conversationId -> {name, until}
    pendingFile: null,
    socket: null,
    lit: new Map(),            // pedidoId -> 'NOVO' | 'MUDOU' (aceso ate abrir)
  };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
  window.ChatState = S;

  // ================= views =================
  function showView(name) {
    for (const v of ['login', 'password', 'app']) $(`view-${v}`).hidden = v !== name;
  }

  window.onSessionLost = () => {
    if (S.socket) { S.socket.disconnect(); S.socket = null; }
    S.me = null;
    showView('login');
  };
  window.onMustChangePassword = () => showView('password');

  async function boot() {
    try {
      const { user } = await api('/auth/me');
      S.me = user;
      if (user.mustChangePassword) return showView('password');
      await startApp();
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
      showView('login');
    }
  }

  async function startApp() {
    showView('app');
    $('me-name').textContent = S.me.name;
    $('me-role').textContent = ROLE_LABEL[S.me.role];
    $('me-avatar').textContent = initials(S.me.name);
    $('me-label').textContent = `${S.me.name.split(' ')[0]} · ${ROLE_LABEL[S.me.role]}`;
    $('menu-admin').hidden = !MANAGERS.includes(S.me.role);
    updateNotifyBanner();
    const meta = await api('/pedidos/meta');
    S.meta = meta;
    renderPedidoFilters();
    if (S.me.role === 'analise') setTab('pedidos'); // analise comeca pela fila; atendimento pelas conversas
    await Promise.all([loadUsers(), loadConversations(), loadPedidos()]);
    connectSocket();
  }

  // ================= dados =================
  async function loadUsers() {
    const { users } = await api('/users');
    const online = new Set([...S.users.values()].filter((u) => u.online).map((u) => u.id));
    S.users = new Map(users.map((u) => [u.id, { ...u, online: u.online || online.has(u.id) }]));
    renderConversations();
  }

  async function loadConversations() {
    const { conversations } = await api('/conversations');
    S.conversations = conversations;
    renderConversations();
    updateBadges();
  }

  async function loadPedidos() {
    const { pedidos } = await api('/pedidos');
    S.pedidos = pedidos;
    renderPedidos();
    updateBadges();
  }

  // ================= socket =================
  function connectSocket() {
    if (S.socket) S.socket.disconnect();
    const socket = window.io({ transports: ['websocket', 'polling'] });
    S.socket = socket;
    let firstConnect = true;

    socket.on('connect', () => {
      if (!firstConnect) resync();
      firstConnect = false;
    });
    socket.on('connect_error', async (err) => {
      if (err && err.message === 'unauthorized') {
        try { await api('/auth/me'); } catch { /* onSessionLost ja trata */ }
      }
    });
    socket.on('disconnect', async (reason) => {
      if (reason === 'io server disconnect') {
        // servidor derrubou: perfil mudou, senha resetada ou usuario desativado
        try { await api('/auth/me'); socket.connect(); } catch { /* volta ao login */ }
      }
    });

    socket.on('presence', ({ userId, online }) => {
      const u = S.users.get(userId);
      if (u) { u.online = online; if (!online) u.lastSeenAt = new Date().toISOString(); }
      renderConversations();
      renderChatHeader();
    });
    socket.on('users:changed', () => loadUsers().catch(() => {}));
    socket.on('conversations:changed', () => {
      loadConversations().catch(() => {});
      if (S.current && S.current.type === 'group') refreshCurrentMeta().catch(() => closeChat());
    });
    socket.on('message:new', onMessage);
    socket.on('conversation:read', onRead);
    socket.on('typing', onTyping);
    socket.on('pedido:updated', ({ pedido }) => {
      const i = S.pedidos.findIndex((p) => p.id === pedido.id);
      const unread = i >= 0 ? S.pedidos[i].unread : 0;
      const open = S.current && S.current.pedidoId === pedido.id;
      if (!open) {
        if (i < 0 && pedido.createdBy.id !== S.me.id) S.lit.set(pedido.id, 'NOVO');
        else if (i >= 0 && S.pedidos[i].status !== pedido.status && !S.lit.has(pedido.id)) S.lit.set(pedido.id, 'MUDOU');
      }
      if (i >= 0) S.pedidos[i] = { ...pedido, unread }; else S.pedidos.unshift({ ...pedido, unread: 0 });
      renderPedidos();
      if (S.current && S.current.pedidoId === pedido.id) renderPedidoCard();
    });
  }

  async function resync() {
    await Promise.all([loadUsers(), loadConversations(), loadPedidos()]).catch(() => {});
    if (S.current) {
      const id = S.current.id;
      openConversation(id, { keepScroll: false }).catch(() => closeChat());
    }
  }

  function onMessage({ conversationType, message }) {
    const mine = message.userId === S.me.id || message.actorId === S.me.id;
    const isOpen = S.current && S.current.id === message.conversationId;
    const visible = isOpen && !document.hidden;

    if (isOpen) {
      if (!S.current.messages.some((m) => m.id === message.id)) {
        S.current.messages.push(message);
        appendMessage(message);
      }
      S.typing.delete(message.conversationId);
      renderTyping();
      if (!mine && visible) markRead();
    }

    if (conversationType === 'pedido') {
      const p = S.pedidos.find((x) => x.conversationId === message.conversationId);
      if (p) {
        p.lastMessageAt = message.createdAt;
        if (!mine && !visible) p.unread = (p.unread || 0) + 1;
        renderPedidos();
      }
    } else {
      const c = S.conversations.find((x) => x.id === message.conversationId);
      if (!c) { loadConversations().catch(() => {}); } else {
        c.lastMessageAt = message.createdAt;
        c.last = { body: message.body, kind: message.kind, userId: message.userId, userName: message.userName, hasFile: message.attachments.length > 0 };
        if (!mine && !visible) c.unread = (c.unread || 0) + 1;
        S.conversations.sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));
        renderConversations();
      }
    }
    updateBadges();
    if (!mine && !visible) notify(conversationType, message);
  }

  function onRead({ conversationId, userId, lastReadAt }) {
    if (userId === S.me.id) {
      // lido em outra aba: zera aqui tambem
      const c = S.conversations.find((x) => x.id === conversationId);
      if (c) c.unread = 0;
      const p = S.pedidos.find((x) => x.conversationId === conversationId);
      if (p) p.unread = 0;
      renderConversations(); renderPedidos(); updateBadges();
      return;
    }
    const c = S.conversations.find((x) => x.id === conversationId);
    if (c && c.other && c.other.id === userId) c.other.lastReadAt = lastReadAt;
    if (S.current && S.current.id === conversationId) {
      const m = S.current.members.find((x) => x.id === userId);
      if (m) m.lastReadAt = lastReadAt;
      updateReceipts();
    }
  }

  function onTyping({ conversationId, name }) {
    S.typing.set(conversationId, { name, until: Date.now() + 3500 });
    renderTyping();
    setTimeout(renderTyping, 3600);
  }

  // ================= notificacoes =================
  // Chrome/Edge so liberam notificacao em https ou em site marcado como seguro pela TI (politica)
  const NOTIFY_INSECURE_KEY = 'ponte.notify.insecure.ok';
  const INSECURE_MSG = 'Os avisos na área de trabalho estão desligados neste computador: peça à TI para liberar. '
    + 'O som e o contador de mensagens continuam funcionando.';

  function updateNotifyBanner() {
    const banner = $('notify-banner');
    if (!window.isSecureContext) {
      banner.hidden = localStorage.getItem(NOTIFY_INSECURE_KEY) === '1';
      $('notify-text').textContent = INSECURE_MSG;
      $('notify-btn').textContent = 'Entendi';
      $('notify-btn').dataset.action = 'notify-dismiss';
      return;
    }
    const supported = 'Notification' in window;
    banner.hidden = !supported || Notification.permission !== 'default';
  }

  async function askNotify() {
    if (!window.isSecureContext) return toast(INSECURE_MSG, 'error');
    if (!('Notification' in window)) return toast('Este navegador não suporta notificações');
    if (Notification.permission === 'denied') return toast('Notificações bloqueadas. Libere no cadeado da barra de endereço.', 'error');
    await Notification.requestPermission();
    updateNotifyBanner();
    if (Notification.permission === 'granted') toast('Notificações ativadas');
  }

  function dismissInsecureNotify() {
    localStorage.setItem(NOTIFY_INSECURE_KEY, '1');
    updateNotifyBanner();
  }

  function notify(type, message) {
    beep();
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    let title = message.userName || 'Ponte';
    if (type === 'pedido') {
      const p = S.pedidos.find((x) => x.conversationId === message.conversationId);
      title = p ? `Pedido #${p.id} – ${p.clienteNome}` : 'Pedido';
    } else {
      const c = S.conversations.find((x) => x.id === message.conversationId);
      if (c && c.type === 'group') title = `${message.userName || ''} em ${c.name}`;
    }
    const body = message.body || (message.attachments.length ? 'Arquivo anexado' : '');
    try {
      const n = new Notification(title, { body: body.slice(0, 140), icon: '/img/icon.svg', tag: `conv-${message.conversationId}` });
      n.onclick = () => {
        window.focus();
        if (type === 'pedido') { const p = S.pedidos.find((x) => x.conversationId === message.conversationId); if (p) openPedido(p.id); } else openConversation(message.conversationId);
        n.close();
      };
    } catch { /* alguns navegadores exigem service worker */ }
  }

  function updateBadges() {
    const c = S.conversations.reduce((s, x) => s + (x.unread || 0), 0);
    const p = S.pedidos.reduce((s, x) => s + (x.unread || 0), 0);
    setBadge($('badge-conversas'), c);
    setBadge($('badge-pedidos'), p);
    const total = c + p;
    document.title = total ? `(${total}) Ponte` : 'Ponte';
  }
  function setBadge(el, n) { el.textContent = n > 99 ? '99+' : String(n); el.hidden = !n; }

  // ================= lista de conversas =================
  function avatarFor(conv) {
    if (conv.type === 'group') return h('span', { class: 'avatar group', 'aria-hidden': 'true' }, initials(conv.name));
    const u = conv.other && S.users.get(conv.other.id);
    return h('span', { class: `avatar${u && u.online ? ' online' : ''}`, 'aria-hidden': 'true' }, initials(conv.name));
  }

  function previewText(last) {
    if (!last) return 'Sem mensagens';
    if (last.kind === 'system') return last.body;
    const who = last.userId === S.me.id ? 'Você: ' : '';
    return who + (last.body || (last.hasFile ? 'Arquivo anexado' : ''));
  }

  // FLIP: guarda onde cada linha estava antes de redesenhar e desliza para o lugar novo
  function snapshot(ul) {
    const m = new Map();
    for (const li of ul.querySelectorAll(':scope > [data-key]')) {
      const st = li.querySelector('.status');
      m.set(li.dataset.key, { top: li.getBoundingClientRect().top, status: li.dataset.status, color: st ? getComputedStyle(st).color : null });
    }
    return m;
  }
  function playFlip(ul, before) {
    if (reduceMotion.matches || !before.size || !ul.offsetParent) return;
    for (const li of ul.querySelectorAll(':scope > [data-key]')) {
      const b = before.get(li.dataset.key);
      if (!b) { li.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.16,1,.3,1)' }); continue; }
      const dy = b.top - li.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)' });
      if (b.status && b.status !== li.dataset.status) {
        const st = li.querySelector('.status');
        if (st && b.color) st.animate([{ color: b.color }, { color: getComputedStyle(st).color }], { duration: 900, easing: 'ease-out' });
      }
    }
  }

  function renderConversations() {
    const ul = $('conv-list');
    if (!ul || !S.me) return;
    const q = $('conv-search').value.trim().toLowerCase();
    const items = S.conversations.filter((c) => !q || (c.name || '').toLowerCase().includes(q));
    const before = snapshot(ul);
    ul.replaceChildren();
    for (const c of items) {
      const current = S.current && S.current.id === c.id;
      ul.append(h('li', { dataset: { key: `c${c.id}` } }, h('button', {
        class: `row conv${c.unread ? ' unread lit' : ''}`, type: 'button', 'aria-current': current ? 'true' : null,
        onclick: () => openConversation(c.id),
      },
      avatarFor(c),
      h('span', { class: 'who' }, h('b', null, c.name || 'Conversa'), h('small', null, previewText(c.last))),
      h('span', { class: 'end' },
        h('span', { class: 'when' }, c.last ? fmtShort(c.lastMessageAt) : ''),
        c.unread ? h('span', { class: 'badge', 'aria-label': `${c.unread} não lidas` }, String(c.unread)) : null))));
    }
    // pessoas sem conversa ainda aparecem na busca
    if (q) {
      const withConv = new Set(S.conversations.filter((c) => c.other).map((c) => c.other.id));
      for (const u of S.users.values()) {
        if (u.id === S.me.id || withConv.has(u.id) || !u.name.toLowerCase().includes(q)) continue;
        ul.append(h('li', null, h('button', { class: 'row conv', type: 'button', onclick: () => startDirect(u.id) },
          h('span', { class: `avatar${u.online ? ' online' : ''}`, 'aria-hidden': 'true' }, initials(u.name)),
          h('span', { class: 'who' }, h('b', null, u.name), h('small', null, `${ROLE_LABEL[u.role]} · iniciar conversa`)))));
      }
    }
    if (!ul.children.length) {
      ul.append(h('li', { class: 'empty-list' }, q ? 'Nada encontrado.' : 'Nenhuma conversa ainda. Use "Nova conversa" para começar.'));
    }
    playFlip(ul, before);
    const unread = S.conversations.filter((c) => c.unread).length;
    $('sum-conversas').textContent = unread ? `${unread} com mensagem nova` : 'Tudo lido';
  }

  // ================= lista de pedidos =================
  const FILTERS = [['abertos', 'Abertos'], ['aguardando', 'Aguardando'], ['em_analise', 'Em análise'], ['pendente', 'Pendente'], ['aprovado', 'Aprovados'], ['recusado', 'Recusados'], ['todos', 'Todos']];
  const OPEN = ['aguardando', 'em_analise', 'pendente'];
  function renderPedidoFilters() {
    const box = $('pedido-filters');
    box.replaceChildren(...FILTERS.map(([k, label]) => h('button', {
      type: 'button', 'aria-pressed': String(S.pedidoFilter === k), dataset: { f: k },
      onclick: () => { S.pedidoFilter = k; for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.f === k)); renderPedidos(); },
    }, label, h('span', { class: 'n' }))));
  }
  function updateFilterCounts() {
    const count = (k) => (k === 'abertos' ? S.pedidos.filter((p) => OPEN.includes(p.status)).length
      : OPEN.includes(k) ? S.pedidos.filter((p) => p.status === k).length : null);
    for (const b of $('pedido-filters').children) {
      const n = count(b.dataset.f);
      b.querySelector('.n').textContent = n ? String(n) : '';
    }
  }

  function waitText(ms) {
    const min = Math.max(0, Math.round(ms / 60000));
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
  }
  function renderPedidoSummary() {
    if (!S.me) return;
    const open = S.pedidos.filter((p) => OPEN.includes(p.status));
    const waiting = S.pedidos.filter((p) => p.status === 'aguardando');
    let txt = open.length ? `${open.length} ${open.length === 1 ? 'aberto' : 'abertos'}` : 'Nenhum pedido aberto';
    if (waiting.length) {
      const oldest = Math.min(...waiting.map((p) => new Date(p.createdAt).getTime()));
      txt += ` · espera mais longa ${waitText(Date.now() - oldest)}`;
    }
    $('sum-pedidos').textContent = txt;
  }
  setInterval(renderPedidoSummary, 60000);

  function pedidoWho(p) {
    if (p.analista) return p.analista.id === S.me.id ? 'com você' : `com ${p.analista.name}`;
    return p.createdBy.id === S.me.id ? 'aberto por você' : `aberto por ${p.createdBy.name}`;
  }

  function renderPedidos() {
    const ul = $('pedido-list');
    if (!ul || !S.me) return;
    const q = $('pedido-search').value.trim().toLowerCase();
    const qd = q.replace(/\D/g, '');
    const f = S.pedidoFilter;
    const items = S.pedidos.filter((p) => {
      if (f === 'abertos' && !OPEN.includes(p.status)) return false;
      if (!['abertos', 'todos'].includes(f) && p.status !== f) return false;
      if (q && !p.clienteNome.toLowerCase().includes(q) && !(qd.length >= 3 && p.cpf.includes(qd)) && String(p.id) !== q.replace('#', '')) return false;
      return true;
    });
    const order = { aguardando: 0, pendente: 1, em_analise: 2, aprovado: 3, recusado: 3 };
    items.sort((a, b) => (order[a.status] - order[b.status]) || (new Date(b.lastMessageAt) - new Date(a.lastMessageAt)));
    const before = snapshot(ul);
    ul.replaceChildren();
    for (const p of items) {
      const current = S.current && S.current.pedidoId === p.id;
      const mark = p.unread ? `MSG ${p.unread}` : S.lit.get(p.id);
      const done = !OPEN.includes(p.status);
      ul.append(h('li', { dataset: { key: `p${p.id}`, status: p.status } }, h('button', {
        class: `row${mark ? ' lit' : ''}${done && !mark ? ' done' : ''}`, type: 'button', 'aria-current': current ? 'true' : null, onclick: () => openPedido(p.id),
      },
      h('span', { class: 'when' }, fmtShort(p.lastMessageAt)),
      h('span', { class: 'who' }, h('b', null, p.clienteNome), h('small', null, `#${p.id} · ${pedidoWho(p)}`)),
      h('span', { class: 'tipo' }, p.tipo),
      h('span', { class: 'stcell' }, h('span', { class: `status ${p.status}` }, shortStatus(p.status)), mark ? h('span', { class: 'tag' }, mark) : null))));
    }
    if (!items.length) ul.append(h('li', { class: 'empty-list' }, S.pedidos.length ? 'Nenhum pedido neste filtro.' : 'Nenhum pedido ainda. Use "Novo pedido" para abrir o primeiro.'));
    playFlip(ul, before);
    updateFilterCounts();
    renderPedidoSummary();
  }
  function shortStatus(s) { return { aguardando: 'Aguardando', em_analise: 'Em análise', pendente: 'Pendente', aprovado: 'Aprovado', recusado: 'Recusado' }[s] || s; }

  // ================= abrir conversa =================
  async function startDirect(userId) {
    try {
      const { conversationId } = await api('/conversations/direct', { method: 'POST', body: { userId } });
      $('dlg-new-conversation').close();
      $('conv-search').value = '';
      await loadConversations();
      await openConversation(conversationId);
    } catch (err) { toast(err.message, 'error'); }
  }

  async function openPedido(pedidoId) {
    const p = S.pedidos.find((x) => x.id === pedidoId);
    if (!p) return;
    if (S.tab !== 'pedidos') setTab('pedidos');
    await openConversation(p.conversationId);
  }

  let openSeq = 0;
  async function openConversation(conversationId) {
    const seq = ++openSeq;
    const [{ conversation, members }, { messages }] = await Promise.all([
      api(`/conversations/${conversationId}`),
      api(`/conversations/${conversationId}/messages?limit=50`),
    ]);
    if (seq !== openSeq) return; // outra conversa foi aberta no meio
    const listed = S.conversations.find((c) => c.id === conversationId);
    S.current = {
      id: conversation.id, type: conversation.type, pedidoId: conversation.pedidoId,
      name: conversation.type === 'direct' ? (listed ? listed.name : (members.find((m) => m.id !== S.me.id) || {}).name) : conversation.name,
      members, messages, hasMore: messages.length >= 50,
    };
    if (conversation.type === 'pedido') S.lit.delete(conversation.pedidoId);
    if (conversation.type === 'pedido' && S.tab !== 'pedidos') setTab('pedidos');
    if (conversation.type !== 'pedido' && S.tab !== 'conversas') setTab('conversas');
    clearPendingFile();
    $('empty-main').hidden = true;
    $('chat').hidden = false;
    $('view-app').classList.add('in-chat');
    renderChatHeader();
    renderPedidoCard();
    renderMessages();
    renderTyping();
    renderConversations();
    renderPedidos();
    markRead();
    if (window.matchMedia('(min-width: 761px)').matches) $('msg-input').focus();
  }

  async function refreshCurrentMeta() {
    if (!S.current) return;
    const { conversation, members } = await api(`/conversations/${S.current.id}`);
    S.current.members = members;
    if (conversation.type === 'group') S.current.name = conversation.name;
    renderChatHeader();
  }

  let closeTimer;
  function closeChat() {
    S.current = null;
    $('view-app').classList.remove('in-chat');
    clearTimeout(closeTimer);
    const hide = () => { if (!S.current) { $('chat').hidden = true; $('empty-main').hidden = false; } };
    if (isPhone() && !reduceMotion.matches) closeTimer = setTimeout(hide, 340); else hide();
    renderConversations(); renderPedidos();
  }

  let readTimer;
  function markRead() {
    if (!S.current || document.hidden) return;
    const id = S.current.id;
    const c = S.conversations.find((x) => x.id === id);
    if (c) c.unread = 0;
    const p = S.pedidos.find((x) => x.conversationId === id);
    if (p) p.unread = 0;
    renderConversations(); renderPedidos(); updateBadges();
    clearTimeout(readTimer);
    readTimer = setTimeout(() => api(`/conversations/${id}/read`, { method: 'POST', body: {} }).catch(() => {}), 300);
  }

  // ================= cabecalho =================
  function renderChatHeader() {
    const c = S.current;
    if (!c) return;
    $('chat-name').textContent = c.type === 'pedido' ? `Pedido #${c.pedidoId}` : c.name;
    let sub = '';
    if (c.type === 'direct') {
      const other = c.members.find((m) => m.id !== S.me.id);
      const u = other && S.users.get(other.id);
      if (!u) sub = 'Usuário desativado';
      else if (u.online) sub = `${ROLE_LABEL[u.role]} · online`;
      else sub = `${ROLE_LABEL[u.role]}${u.lastSeenAt ? ` · visto por último ${fmtShort(u.lastSeenAt)}` : ''}`;
    } else if (c.type === 'group') {
      const on = c.members.filter((m) => S.users.get(m.id) && S.users.get(m.id).online).length;
      sub = `${c.members.length} participantes · ${on} online`;
    } else {
      sub = ''; // o cartao do pedido logo abaixo ja mostra cliente e tipo
    }
    $('chat-sub').textContent = sub;
  }

  function renderPedidoCard() {
    const card = $('pedido-card'); card.classList.toggle('open', !!S.passOpen);
    const c = S.current;
    if (!c || c.type !== 'pedido') { card.hidden = true; delete card.dataset.key; return; }
    const p = S.pedidos.find((x) => x.id === c.pedidoId);
    if (!p) { card.hidden = true; return; }
    card.hidden = false;
    renderChatHeader();
    const seg = (label, value, cls) => h('div', { class: 'seg' }, h('div', { class: 'k' }, label), h('div', { class: `v ${value ? cls || '' : 'none'}` }, value || '—'));
    const actions = [];
    const decider = DECIDERS.includes(S.me.role);
    const act = (label, status, cls, ask) => h('button', { class: `btn small ${cls || ''}`, type: 'button', onclick: () => changeStatus(p, status, ask) }, label);
    if (decider) {
      if (p.status === 'aguardando') actions.push(act('Assumir análise', 'em_analise', 'primary'));
      if (p.status === 'pendente') actions.push(act('Retomar análise', 'em_analise', 'primary'));
      if (OPEN.includes(p.status)) {
        if (p.status !== 'pendente') actions.push(act('Pedir documento', 'pendente', 'warn', { title: 'O que está faltando?', label: 'Descreva o documento ou informação', required: true }));
        actions.push(act('Aprovar', 'aprovado', 'ok', { title: `Aprovar o pedido #${p.id}?`, label: 'Observação (opcional): limite liberado, etc.' }));
        actions.push(act('Recusar', 'recusado', 'bad', { title: `Recusar o pedido #${p.id}?`, label: 'Motivo da recusa', required: true }));
      }
      if (['aprovado', 'recusado'].includes(p.status)) actions.push(act('Reabrir', 'em_analise', '', { title: `Reabrir o pedido #${p.id}?`, label: 'Motivo (opcional)' }));
    } else if (p.createdBy.id === S.me.id && p.status === 'pendente') {
      actions.push(act('Já enviei o que faltava', 'aguardando', 'primary'));
    }
    const trail = [h('span', null, 'Aberto por ', h('b', null, p.createdBy.id === S.me.id ? 'você' : p.createdBy.name), ' ', h('span', { class: 'num' }, fmtDateTime(p.createdAt)))];
    trail.push(p.analista ? h('span', null, 'Analista ', h('b', null, p.analista.id === S.me.id ? 'você' : p.analista.name)) : h('span', null, 'Ninguém assumiu ainda'));
    if (p.status === 'aguardando') trail.push(h('span', null, 'Na fila há ', h('b', null, waitText(Date.now() - new Date(p.createdAt).getTime()))));
    const prev = card.dataset.key === String(p.id) ? card.dataset.status : null;
    card.dataset.key = String(p.id);
    card.dataset.status = p.status;
    card.replaceChildren(...[
      h('div', { class: 'pass' },
        seg('Cliente', p.clienteNome, 'big'),
        seg('Tipo', p.tipo),
        seg('CPF', fmtCpf(p.cpf), 'num'),
        seg('Telefone', p.telefone ? fmtPhone(p.telefone) : '', 'num'),
        h('div', { class: 'seg gate' }, h('div', { class: 'k' }, 'Status'), h('span', { class: `status ${p.status}` }, p.statusLabel))),
      p.observacao ? h('p', { class: 'pass-obs' }, h('b', null, 'Obs.'), p.observacao) : null,
      h('div', { class: 'trail' }, ...trail, h('div', { class: 'acts' },
        h('button', { type: 'button', class: 'btn pass-more', 'aria-expanded': String(!!S.passOpen), onclick: () => {
          S.passOpen = !S.passOpen; card.classList.toggle('open', S.passOpen);
          const b = card.querySelector('.pass-more'); b.textContent = S.passOpen ? 'Ocultar' : 'Detalhes'; b.setAttribute('aria-expanded', String(S.passOpen));
        } }, S.passOpen ? 'Ocultar' : 'Detalhes'), ...actions)),
    ].filter(Boolean));
    // status mudou com o pedido aberto: o segmento da direita "carimba"
    if (prev && prev !== p.status && !reduceMotion.matches) {
      const gate = card.querySelector('.seg.gate'); const base = getComputedStyle(gate).backgroundColor;
      gate.animate([{ backgroundColor: 'color-mix(in srgb, ' + base + ', #fff 22%)' }, { backgroundColor: base }], { duration: 900, easing: 'ease-out' });
      card.querySelector('.seg.gate .status').animate([{ transform: 'scale(1.12)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  }

  function changeStatus(p, status, ask) {
    if (!ask) return sendStatus(p, status, '');
    const dlg = $('dlg-reason');
    const form = $('reason-form');
    $('reason-title').textContent = ask.title;
    $('reason-label').textContent = ask.label;
    form.motivo.value = '';
    form.motivo.required = Boolean(ask.required);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (await sendStatus(p, status, form.motivo.value.trim())) dlg.close();
    };
    dlg.showModal();
  }

  async function sendStatus(p, status, motivo) {
    try {
      const { pedido } = await api(`/pedidos/${p.id}/status`, { method: 'POST', body: { status, motivo } });
      const i = S.pedidos.findIndex((x) => x.id === pedido.id);
      if (i >= 0) S.pedidos[i] = { ...pedido, unread: 0 };
      renderPedidos(); renderPedidoCard();
      return true;
    } catch (err) { toast(err.message, 'error'); return false; }
  }

  // ================= mensagens =================
  function lastReadByOthers() {
    // para recibos: menor leitura entre os outros (conversa individual = a outra pessoa)
    const c = S.current;
    if (!c || c.type !== 'direct') return null;
    const other = c.members.find((m) => m.id !== S.me.id);
    return other && other.lastReadAt ? new Date(other.lastReadAt) : null;
  }

  function renderMessages() {
    const box = $('messages');
    box.replaceChildren();
    if (S.current.hasMore) box.append(h('button', { class: 'btn small load-more', type: 'button', onclick: loadOlder }, 'Carregar mensagens anteriores'));
    if (!S.current.messages.length) box.append(h('p', { class: 'sys' }, 'Nenhuma mensagem ainda. Diga olá!'));
    let prev = null;
    for (const m of S.current.messages) { box.append(...messageNodes(m, prev)); prev = m; }
    updateReceipts();
    box.scrollTop = box.scrollHeight;
  }

  function appendMessage(m) {
    const box = $('messages');
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 160 || m.userId === S.me.id;
    const msgs = S.current.messages;
    const prev = msgs.length > 1 ? msgs[msgs.length - 2] : null;
    const empty = box.querySelector('.sys:only-child, p.sys');
    if (empty && msgs.length === 1) empty.remove();
    const nodes = messageNodes(m, prev);
    for (const n of nodes) if (n.classList.contains('msg') || n.classList.contains('sys')) n.classList.add('enter');
    box.append(...nodes);
    updateReceipts();
    if (nearBottom) box.scrollTop = box.scrollHeight;
  }

  async function loadOlder() {
    const c = S.current;
    if (!c || !c.messages.length) return;
    const box = $('messages');
    const before = c.messages[0].id;
    const prevHeight = box.scrollHeight;
    const { messages } = await api(`/conversations/${c.id}/messages?before=${before}&limit=50`);
    if (S.current !== c) return;
    c.messages = [...messages, ...c.messages];
    c.hasMore = messages.length >= 50;
    renderMessages();
    box.scrollTop = box.scrollHeight - prevHeight;
  }

  function messageNodes(m, prev) {
    const nodes = [];
    const d = new Date(m.createdAt);
    if (!prev || !sameDay(new Date(prev.createdAt), d)) nodes.push(h('div', { class: 'day' }, fmtDay(d)));
    if (m.kind === 'system') { nodes.push(h('div', { class: 'sys' }, m.body, ' · ', h('span', { class: 'num' }, fmtTime(d)))); return nodes; }
    const mine = m.userId === S.me.id;
    const first = !prev || prev.kind === 'system' || prev.userId !== m.userId || (d - new Date(prev.createdAt)) > 5 * 60 * 1000 || !sameDay(new Date(prev.createdAt), d);
    const showAuthor = first && !mine && S.current.type !== 'direct';
    const attachments = m.attachments.map(attachmentNode);
    nodes.push(h('div', { class: `msg${mine ? ' mine' : ''}${first ? ' first' : ''}`, dataset: { id: m.id, at: m.createdAt } },
      showAuthor ? h('div', { class: 'msg-author' }, m.userName) : null,
      h('div', { class: 'bubble' },
        ...attachments,
        m.body ? h('div', { class: 'msg-text' }, ...linkify(m.body)) : null,
        h('div', { class: 'msg-meta' }, fmtTime(d), mine && S.current.type === 'direct' ? h('span', { class: 'tick' }, '✓') : null))));
    return nodes;
  }

  function attachmentNode(a) {
    if (a.deleted) return h('div', { class: 'msg-file gone' }, `${a.name} — removido após 90 dias (LGPD)`);
    const url = `/api/files/${a.id}`;
    if (a.mime.startsWith('image/')) {
      return h('img', { class: 'msg-img', src: url, alt: a.name, loading: 'lazy', onclick: () => openImage(url, a.name) });
    }
    const ext = (a.name.split('.').pop() || 'arq').slice(0, 4).toUpperCase();
    return h('a', { class: 'msg-file', href: `${url}?download=1`, download: a.name },
      h('span', { class: 'ext' }, ext), h('span', null, a.name, h('small', null, fmtSize(a.size))));
  }

  function openImage(url, name) {
    const box = $('dlg-image-box');
    box.replaceChildren(h('img', { src: url, alt: name }));
    $('dlg-image').showModal();
  }

  function updateReceipts() {
    const readAt = lastReadByOthers();
    for (const el of $('messages').querySelectorAll('.msg.mine .tick')) {
      const at = new Date(el.closest('.msg').dataset.at);
      const read = readAt && readAt >= at;
      el.textContent = read ? '✓✓' : '✓';
      el.classList.toggle('read', Boolean(read));
      el.title = read ? 'Lida' : 'Enviada';
    }
  }

  function renderTyping() {
    const el = $('typing');
    const t = S.current && S.typing.get(S.current.id);
    el.textContent = t && t.until > Date.now() ? `${t.name} está digitando…` : '';
  }

  // ================= envio =================
  function setPendingFile(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast('Arquivo maior que 10 MB', 'error');
    S.pendingFile = file;
    const box = $('attach-preview');
    const isImg = file.type.startsWith('image/');
    const preview = isImg ? h('img', { alt: '', src: URL.createObjectURL(file) }) : null;
    const ext = ((file.name || '').split('.').pop() || 'arq').slice(0, 4).toUpperCase();
    box.replaceChildren(preview || h('span', { class: 'ext' }, ext), h('span', null, `${file.name || 'imagem colada'} · ${fmtSize(file.size)}`),
      h('button', { class: 'btn ghost small', type: 'button', onclick: clearPendingFile }, 'Remover'));
    box.hidden = false;
    $('msg-input').focus();
  }

  function clearPendingFile() {
    S.pendingFile = null;
    const box = $('attach-preview');
    for (const img of box.querySelectorAll('img')) URL.revokeObjectURL(img.src);
    box.replaceChildren();
    box.hidden = true;
    $('file-input').value = '';
  }

  let sending = false;
  async function sendMessage() {
    if (!S.current || sending) return;
    const input = $('msg-input');
    const body = input.value.trim();
    const file = S.pendingFile;
    if (!body && !file) return;
    const form = new FormData();
    form.append('body', body);
    if (file) {
      let name = file.name || 'imagem.png';
      if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += `.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
      form.append('file', file, name);
    }
    sending = true;
    const btn = document.querySelector('#composer .send');
    btn.disabled = true;
    try {
      const { message } = await api(`/conversations/${S.current.id}/messages`, { method: 'POST', form });
      input.value = '';
      autoGrow();
      clearPendingFile();
      onMessage({ conversationType: S.current.type, message });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      sending = false;
      btn.disabled = false;
      input.focus();
    }
  }

  function autoGrow() {
    const t = $('msg-input');
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
  }

  let lastTypingSent = 0;
  function sendTyping() {
    if (!S.socket || !S.current) return;
    const now = Date.now();
    if (now - lastTypingSent < 2000) return;
    lastTypingSent = now;
    S.socket.emit('typing', { conversationId: S.current.id });
  }

  // ================= abas =================
  function setTab(tab) {
    S.tab = tab;
    for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    $('panel-conversas').hidden = tab !== 'conversas';
    $('panel-pedidos').hidden = tab !== 'pedidos';
  }

  // ================= dialogos =================
  function openNewConversation() {
    const dlg = $('dlg-new-conversation');
    $('people-search').value = '';
    renderPeople();
    dlg.showModal();
    $('people-search').focus();
  }

  function renderPeople() {
    const q = $('people-search').value.trim().toLowerCase();
    const ul = $('people-list');
    const people = [...S.users.values()].filter((u) => u.id !== S.me.id && (!q || u.name.toLowerCase().includes(q)))
      .sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
    ul.replaceChildren(...people.map((u) => h('li', null, h('button', { class: 'row conv', type: 'button', onclick: () => startDirect(u.id) },
      h('span', { class: `avatar${u.online ? ' online' : ''}`, 'aria-hidden': 'true' }, initials(u.name)),
      h('span', { class: 'who' }, h('b', null, u.name), h('small', null, `${ROLE_LABEL[u.role]}${u.online ? ' · online' : ''}`))))));
    if (!people.length) ul.append(h('li', { class: 'empty-list' }, 'Ninguém encontrado.'));
  }

  function openNewPedido() {
    const form = $('pedido-form');
    form.reset();
    showFormError(form, '');
    $('pedido-tipo').replaceChildren(h('option', { value: '' }, 'Escolha…'), ...S.meta.tipos.map((t) => h('option', { value: t }, t)));
    $('dlg-new-pedido').showModal();
    form.clienteNome.focus();
  }

  async function submitPedido(e) {
    e.preventDefault();
    const form = e.target;
    const data = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const { pedido } = await api('/pedidos', { method: 'POST', body: data });
      if (!S.pedidos.some((p) => p.id === pedido.id)) S.pedidos.unshift(pedido);
      $('dlg-new-pedido').close();
      S.pedidoFilter = 'abertos'; renderPedidoFilters();
      await openPedido(pedido.id);
      toast(`Pedido #${pedido.id} aberto. Anexe os documentos aqui na conversa.`);
    } catch (err) {
      showFormError(form, err.message);
    } finally { btn.disabled = false; }
  }

  async function submitPassword(e, forced) {
    e.preventDefault();
    const form = e.target;
    const d = Object.fromEntries(new FormData(form));
    if (d.newPassword !== d.confirm) return showFormError(form, 'As senhas novas não são iguais');
    try {
      const { user } = await api('/auth/change-password', { method: 'POST', body: { currentPassword: d.currentPassword, newPassword: d.newPassword } });
      S.me = user;
      form.reset();
      showFormError(form, '');
      if (forced) await startApp();
      else { $('dlg-password').close(); toast('Senha alterada'); connectSocket(); }
    } catch (err) { showFormError(form, err.message); }
  }

  async function logout() {
    try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* ignora */ }
    window.onSessionLost();
    location.reload();
  }

  // ================= eventos =================
  function bind() {
    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        const { user } = await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
        S.me = user;
        form.reset();
        showFormError(form, '');
        if (user.mustChangePassword) showView('password'); else await startApp();
      } catch (err) { showFormError(form, err.message); } finally { btn.disabled = false; }
    });
    $('force-password-form').addEventListener('submit', (e) => submitPassword(e, true));
    $('password-form').addEventListener('submit', (e) => submitPassword(e, false));
    $('pedido-form').addEventListener('submit', submitPedido);
    $('pedido-form').cpf.addEventListener('input', (e) => { e.target.value = fmtCpf(e.target.value); });
    $('pedido-form').telefone.addEventListener('input', (e) => { e.target.value = fmtPhone(e.target.value); });

    // acoes por data-action
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      const menu = $('me-menu');
      if (!e.target.closest('#me-menu') && !e.target.closest('#me-btn')) { menu.hidden = true; $('me-btn').setAttribute('aria-expanded', 'false'); }
      if (!btn) return;
      const a = btn.dataset.action;
      if (btn.closest('#me-menu')) menu.hidden = true;
      if (a === 'logout') logout();
      else if (a === 'notify') askNotify();
      else if (a === 'notify-dismiss') dismissInsecureNotify();
      else if (a === 'change-password') { const f = $('password-form'); f.reset(); showFormError(f, ''); $('dlg-password').showModal(); }
      else if (a === 'admin') window.Admin.open(S);
      else if (a === 'new-conversation') openNewConversation();
      else if (a === 'new-pedido') openNewPedido();
      else if (a === 'back') closeChat();
    });
    $('me-btn').addEventListener('click', () => {
      const menu = $('me-menu');
      menu.hidden = !menu.hidden;
      $('me-btn').setAttribute('aria-expanded', String(!menu.hidden));
    });
    for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => setTab(b.dataset.tab));
    for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close());

    $('conv-search').addEventListener('input', renderConversations);
    $('pedido-search').addEventListener('input', renderPedidos);
    $('people-search').addEventListener('input', renderPeople);
    const themeSel = $('theme-select');
    themeSel.value = window.PonteTheme.current();
    themeSel.addEventListener('change', () => { themeSel.value = window.PonteTheme.set(themeSel.value); });

    // composer
    const input = $('msg-input');
    $('composer').addEventListener('submit', (e) => { e.preventDefault(); sendMessage(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); }
    });
    input.addEventListener('input', () => { autoGrow(); sendTyping(); });
    input.addEventListener('paste', (e) => {
      const file = [...(e.clipboardData ? e.clipboardData.files : [])][0];
      if (file) { e.preventDefault(); setPendingFile(file); }
    });
    $('file-input').addEventListener('change', (e) => setPendingFile(e.target.files[0]));

    // arrastar e soltar
    const chat = $('chat');
    let dragDepth = 0;
    chat.addEventListener('dragenter', (e) => { if ([...e.dataTransfer.types].includes('Files')) { dragDepth++; $('drop-overlay').hidden = false; } });
    chat.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('drop-overlay').hidden = true; });
    chat.addEventListener('dragover', (e) => e.preventDefault());
    chat.addEventListener('drop', (e) => {
      e.preventDefault(); dragDepth = 0; $('drop-overlay').hidden = true;
      const file = e.dataTransfer.files[0];
      if (file) setPendingFile(file);
    });

    $('messages').addEventListener('scroll', () => {
      const box = $('messages');
      if (box.scrollTop < 40 && S.current && S.current.hasMore && !box.dataset.loading) {
        box.dataset.loading = '1';
        loadOlder().catch(() => {}).finally(() => { delete box.dataset.loading; });
      }
    });

    document.addEventListener('visibilitychange', () => { if (!document.hidden) markRead(); });
    window.addEventListener('focus', () => markRead());
  }

  // Exposto para o admin.js recarregar listas
  window.ChatApp = { loadUsers, loadConversations };

  bind();
  boot();
})();
