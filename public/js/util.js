/* Utilitarios compartilhados (sem dependencias). */
(function () {
  'use strict';

  /** Cria elementos com seguranca (texto sempre via textContent). */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  class ApiError extends Error {
    constructor(status, message, code) { super(message); this.status = status; this.code = code; }
  }

  /** fetch com JSON, cabecalho anti-CSRF e erros em portugues. */
  async function api(path, { method = 'GET', body, form } = {}) {
    const headers = { 'x-requested-with': 'chat' };
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    let res;
    try {
      res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' });
    } catch {
      throw new ApiError(0, 'Sem conexão com o servidor. Verifique a rede.');
    }
    let data = null;
    try { data = await res.json(); } catch { /* sem corpo */ }
    if (!res.ok) {
      const err = new ApiError(res.status, (data && data.error) || `Erro ${res.status}`, data && data.code);
      if (res.status === 401 && typeof window.onSessionLost === 'function') window.onSessionLost();
      if (err.code === 'MUST_CHANGE_PASSWORD' && typeof window.onMustChangePassword === 'function') window.onMustChangePassword();
      throw err;
    }
    return data;
  }

  const ROLE_LABEL = { admin: 'TI (admin)', supervisor: 'Supervisão', analise: 'Análise', atendimento: 'Atendimento' };

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] || '')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  const pad = (n) => String(n).padStart(2, '0');
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function fmtTime(d) { d = new Date(d); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function fmtDay(d) {
    d = new Date(d);
    const today = new Date();
    const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
    if (sameDay(d, today)) return 'Hoje';
    if (sameDay(d, yesterday)) return 'Ontem';
    return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  /** Hora se for hoje, "Ontem", ou data curta. */
  function fmtShort(d) {
    d = new Date(d);
    const today = new Date();
    if (sameDay(d, today)) return fmtTime(d);
    const y = new Date(); y.setDate(today.getDate() - 1);
    if (sameDay(d, y)) return 'Ontem';
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  function fmtDateTime(d) { d = new Date(d); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${fmtTime(d)}`; }
  function fmtSize(n) { return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1).replace('.', ',')} MB`; }

  function fmtCpf(v) {
    const d = String(v || '').replace(/\D/g, '').slice(0, 11);
    return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }
  function fmtPhone(v) {
    const d = String(v || '').replace(/\D/g, '').slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }

  /** Texto com links clicaveis, sem innerHTML. */
  function linkify(text) {
    const out = [];
    const re = /\bhttps?:\/\/[^\s<>"]+/gi;
    let last = 0; let m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      out.push(h('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer' }, m[0]));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  let toastTimer;
  function toast(msg, kind) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = `toast${kind === 'error' ? ' error' : ''}`;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'error' ? 5000 : 3000);
  }

  function showFormError(form, msg) {
    const el = form.querySelector('.form-error');
    if (!el) return toast(msg, 'error');
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  /** Bip curto com WebAudio (sem arquivo de som). */
  let audioCtx;
  function beep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.15, audioCtx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.25);
      o.connect(g).connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.26);
    } catch { /* sem audio */ }
  }

  window.U = {
    h, api, ApiError, ROLE_LABEL, initials, fmtTime, fmtDay, fmtShort, fmtDateTime, fmtSize,
    fmtCpf, fmtPhone, linkify, toast, showFormError, beep, sameDay,
  };
})();
