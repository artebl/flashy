import { api, state, esc, $, currentRoute, go, toast } from './core.js';
import * as P from './pages.js';
import * as S from './study.js';

const app = $('#app');
let cleanup = null;

const ROUTES = [
  [/^\/$/, (r) => P.renderHome(app, r)],
  [/^\/login$/, (r) => P.renderAuth(app, r, 'login')],
  [/^\/register$/, (r) => P.renderAuth(app, r, 'register')],
  [/^\/library$/, (r) => P.renderLibrary(app, r)],
  [/^\/search$/, (r) => P.renderSearch(app, r)],
  [/^\/create$/, (r) => P.renderEditor(app, r, null)],
  [/^\/import$/, (r) => P.renderImport(app, r)],
  [/^\/settings$/, (r) => P.renderSettings(app, r)],
  [/^\/users\/([^/]+)$/, (r, m) => P.renderUser(app, r, decodeURIComponent(m[1]))],
  [/^\/folders\/(\d+)$/, (r, m) => P.renderFolder(app, r, m[1])],
  [/^\/classes\/(\d+)$/, (r, m) => P.renderClass(app, r, m[1])],
  [/^\/join\/([A-Za-z0-9]+)$/, (r, m) => P.renderJoin(app, r, m[1])],
  [/^\/sets\/(\d+)$/, (r, m) => P.renderSet(app, r, m[1])],
  [/^\/sets\/(\d+)\/edit$/, (r, m) => P.renderEditor(app, r, m[1])],
  [/^\/sets\/(\d+)\/flashcards$/, (r, m) => S.flashcards(app, r, m[1])],
  [/^\/sets\/(\d+)\/learn$/, (r, m) => S.learn(app, r, m[1])],
  [/^\/sets\/(\d+)\/write$/, (r, m) => S.write(app, r, m[1])],
  [/^\/sets\/(\d+)\/spell$/, (r, m) => S.spell(app, r, m[1])],
  [/^\/sets\/(\d+)\/test$/, (r, m) => S.test(app, r, m[1])],
  [/^\/sets\/(\d+)\/match$/, (r, m) => S.match(app, r, m[1])],
  [/^\/sets\/(\d+)\/gravity$/, (r, m) => S.gravity(app, r, m[1])],
];

async function router() {
  if (typeof cleanup === 'function') {
    try { cleanup(); } catch { /* ignore */ }
  }
  cleanup = null;
  document.querySelectorAll('.modal-backdrop').forEach((m) => m.remove());
  const r = currentRoute();
  const found = ROUTES.find(([re]) => re.test(r.path));
  document.body.classList.toggle('study-mode', /^\/sets\/\d+\/(flashcards|learn|write|spell|test|match|gravity)$/.test(r.path));
  app.innerHTML = '<div class="loading">Загрузка…</div>';
  window.scrollTo(0, 0);
  try {
    if (!found) { app.innerHTML = '<div class="center-box"><h2>Страница не найдена</h2><a class="btn" href="#/">На главную</a></div>'; return; }
    cleanup = await found[1](r, r.path.match(found[0]));
  } catch (e) {
    if (e.status === 401) return go('#/login?next=' + encodeURIComponent(location.hash));
    app.innerHTML = `<div class="center-box"><h2>Ошибка</h2><p>${esc(e.message)}</p><a class="btn" href="#/">На главную</a></div>`;
  }
}

function drawNav() {
  const u = state.user;
  $('#nav-right').innerHTML = u
    ? `<a class="btn primary small" href="#/create">+ Создать</a><a class="btn small" href="#/import">Импорт</a>
       <a class="nav-user" href="#/settings" title="Настройки">${esc(u.username)}</a>`
    : '<a class="btn small ghost" href="#/login">Войти</a><a class="btn small primary" href="#/register">Регистрация</a>';
  $('#nav-lib').hidden = !u;
}

$('#search-form').onsubmit = (e) => {
  e.preventDefault();
  go('#/search?q=' + encodeURIComponent($('#search-input').value.trim()));
};

document.addEventListener('auth-changed', drawNav);
window.addEventListener('hashchange', router);
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason && e.reason.message) toast(e.reason.message, 'err');
});

(async () => {
  try { state.user = (await api('/api/auth/me')).user; } catch { state.user = null; }
  drawNav();
  router();
})();
