/* Ponte - aplica o tema salvo neste computador antes de desenhar a tela. */
(function () {
  'use strict';
  var THEMES = ['claro', 'escuro', 'pastas', 'carimbo', 'linha', 'mapa', 'painel', 'elenco'];
  var KEY = 'ponte.theme';
  function apply(name) {
    if (THEMES.indexOf(name) < 0) name = 'claro';
    var root = document.documentElement;
    if (name === 'claro') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', name === 'escuro' ? 'dark' : name);
    return name;
  }
  var saved = 'claro';
  try { saved = localStorage.getItem(KEY) || 'claro'; } catch (e) { /* sem localStorage */ }
  apply(saved);
  window.PonteTheme = {
    list: THEMES,
    current: function () { try { return localStorage.getItem(KEY) || 'claro'; } catch (e) { return 'claro'; } },
    set: function (name) {
      var root = document.documentElement;
      var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!calm) { root.classList.add('theme-anim'); setTimeout(function () { root.classList.remove('theme-anim'); }, 450); }
      name = apply(name);
      try { localStorage.setItem(KEY, name); } catch (e) { /* ignora */ }
      return name;
    },
  };
})();
