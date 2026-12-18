/* Administracao: usuarios e grupos (TI e supervisora). */
(function () {
  'use strict';
  const { h, api, ROLE_LABEL, toast, fmtShort } = window.U;
  const $ = (id) => document.getElementById(id);

  let S = null;
  let users = [];
  let groups = [];

  async function open(state) {
    S = state;
    setTab('users');
    $('dlg-admin').showModal();
    await reload();
  }

  async function reload() {
    try {
      const [u, g] = await Promise.all([api('/admin/users'), api('/groups')]);
      users = u.users; groups = g.groups;
      renderUsers(); renderGroups();
    } catch (err) { toast(err.message, 'error'); }
  }

  function setTab(tab) {
    for (const b of document.querySelectorAll('[data-admin-tab]')) b.setAttribute('aria-selected', String(b.dataset.adminTab === tab));
    $('admin-users').hidden = tab !== 'users';
    $('admin-groups').hidden = tab !== 'groups';
  }

  function roleOptions(selected) {
    const roles = S.me.role === 'admin' ? ['atendimento', 'analise', 'supervisor', 'admin'] : ['atendimento', 'analise', 'supervisor'];
    return roles.map((r) => h('option', { value: r, selected: r === selected }, ROLE_LABEL[r]));
  }

  function tempPassword() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const arr = new Uint32Array(8);
    crypto.getRandomValues(arr);
    return `Cartao-${[...arr].map((n) => chars[n % chars.length]).join('')}`;
  }

  // ---------------- usuarios ----------------
  function renderUsers() {
    const box = $('admin-users');
    const form = h('form', { class: 'admin-new', autocomplete: 'off' },
      h('label', null, 'Nome completo', h('input', { name: 'name', required: true, maxlength: 80 })),
      h('label', null, 'Login', h('input', { name: 'username', required: true, maxlength: 30, pattern: '[a-z0-9._\\-]{3,30}', title: 'Letras minúsculas, números, ponto, _ ou -' })),
      h('label', null, 'Perfil', h('select', { name: 'role' }, roleOptions('atendimento'))),
      h('label', null, 'Senha provisória', h('input', { name: 'password', required: true, minlength: 8, value: tempPassword() })),
      h('button', { class: 'btn primary', type: 'submit' }, 'Criar'));
    form.username.addEventListener('input', (e) => { e.target.value = e.target.value.toLowerCase().replace(/\s/g, '.'); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      try {
        await api('/admin/users', { method: 'POST', body: data });
        toast(`Usuário criado. Passe para ${data.name}: login "${data.username}" e senha "${data.password}".`);
        await reload();
      } catch (err) { toast(err.message, 'error'); }
    });

    const rows = users.map((u) => {
      const editable = S.me.role === 'admin' || u.role !== 'admin';
      const self = u.id === S.me.id;
      const role = h('select', { disabled: !editable || self, 'aria-label': `Perfil de ${u.name}` }, editable ? roleOptions(u.role) : [h('option', null, ROLE_LABEL[u.role])]);
      role.addEventListener('change', () => update(u, { role: role.value }));
      return h('tr', { class: u.active ? '' : 'inactive' },
        h('td', null, h('strong', null, u.name), u.mustChangePassword ? h('div', { class: 'role-tag' }, 'senha provisória') : null),
        h('td', null, u.username),
        h('td', null, role),
        h('td', null, u.active ? (u.lastSeenAt ? fmtShort(u.lastSeenAt) : '—') : 'Desativado'),
        h('td', null, editable ? h('span', { class: 'pedido-actions' },
          h('button', { class: 'btn small', type: 'button', onclick: () => rename(u) }, 'Renomear'),
          h('button', { class: 'btn small', type: 'button', onclick: () => resetPassword(u) }, 'Resetar senha'),
          self ? null : h('button', { class: `btn small ${u.active ? 'warn' : ''}`, type: 'button', onclick: () => update(u, { active: !u.active }) }, u.active ? 'Desativar' : 'Reativar')) : null));
    });

    box.replaceChildren(form, h('div', { class: 'admin-scroll' }, h('table', { class: 'admin-table' },
      h('thead', null, h('tr', null, h('th', null, 'Nome'), h('th', null, 'Login'), h('th', null, 'Perfil'), h('th', null, 'Último acesso'), h('th', null, ''))),
      h('tbody', null, rows))));
  }

  async function update(u, changes) {
    if (changes.active === false && !confirm(`Desativar ${u.name}? A pessoa perde o acesso na hora.`)) return;
    try {
      await api(`/admin/users/${u.id}`, { method: 'PUT', body: changes });
      toast('Usuário atualizado');
      await reload();
      window.ChatApp.loadUsers().catch(() => {});
    } catch (err) { toast(err.message, 'error'); await reload(); }
  }

  async function rename(u) {
    const name = prompt('Nome completo', u.name);
    if (name && name.trim() !== u.name) await update(u, { name });
  }

  async function resetPassword(u) {
    const pw = tempPassword();
    if (!confirm(`Resetar a senha de ${u.name}?\n\nA nova senha provisória será: ${pw}\n\nA pessoa vai precisar trocar no próximo acesso.`)) return;
    try {
      await api(`/admin/users/${u.id}/reset-password`, { method: 'POST', body: { password: pw } });
      toast(`Senha de ${u.name} resetada para: ${pw}`);
      await reload();
    } catch (err) { toast(err.message, 'error'); }
  }

  // ---------------- grupos ----------------
  function memberChecks(selected) {
    const active = users.filter((u) => u.active);
    return h('div', { class: 'member-grid' }, active.map((u) => h('label', null,
      h('input', { type: 'checkbox', value: u.id, checked: selected.includes(u.id) }),
      u.name, h('span', { class: 'role-tag' }, ROLE_LABEL[u.role]))));
  }

  function checked(card) { return [...card.querySelectorAll('input[type=checkbox]:checked')].map((i) => Number(i.value)); }

  function renderGroups() {
    const box = $('admin-groups');
    const newCard = h('form', { class: 'group-card' },
      h('strong', null, 'Novo grupo'),
      h('div', { class: 'grp-row' }, h('input', { name: 'name', placeholder: 'Nome do grupo (ex.: Cartão – Geral)', required: true, maxlength: 60 }),
        h('button', { class: 'btn small', type: 'button', onclick: () => { for (const i of newCard.querySelectorAll('input[type=checkbox]')) i.checked = true; } }, 'Marcar todos')),
      memberChecks([]),
      h('div', null, h('button', { class: 'btn primary', type: 'submit' }, 'Criar grupo')));
    newCard.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/groups', { method: 'POST', body: { name: newCard.name.value, memberIds: checked(newCard) } });
        toast('Grupo criado');
        await reload();
      } catch (err) { toast(err.message, 'error'); }
    });

    const cards = groups.map((g) => {
      const card = h('form', { class: 'group-card' },
        h('div', { class: 'grp-row' }, h('input', { name: 'name', value: g.name, required: true, maxlength: 60, 'aria-label': 'Nome do grupo' }),
          h('button', { class: 'btn primary small', type: 'submit' }, 'Salvar')),
        memberChecks(g.memberIds));
      card.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api(`/groups/${g.id}`, { method: 'PUT', body: { name: card.name.value, memberIds: checked(card) } });
          toast('Grupo salvo');
          await reload();
        } catch (err) { toast(err.message, 'error'); }
      });
      return card;
    });
    box.replaceChildren(h('div', { class: 'admin-scroll' }, newCard, ...cards));
  }

  document.addEventListener('DOMContentLoaded', () => {
    for (const b of document.querySelectorAll('[data-admin-tab]')) b.addEventListener('click', () => setTab(b.dataset.adminTab));
  });

  window.Admin = { open };
})();
