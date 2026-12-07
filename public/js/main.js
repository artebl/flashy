import { api, state, esc, $, currentRoute, go, toast, editState, setOffline, flushOutbox, prefs, setPrefs } from './core.js';
import * as P from './pages.js';
import * as S from './study.js';
import * as K from './course.js';
import * as E from './ege.js';
import * as EN from './en.js';
import { bao, ic } from './bao.js';

const app = $('#app');
const logoMark = $('.logo-mark');
if (logoMark) logoMark.innerHTML = bao('happy');
document.querySelectorAll('[data-ic]').forEach((el) => (el.innerHTML = ic(el.dataset.ic)));
/** Режим по адресу: курс, карточки или нейтральные страницы (главная, вход, настройки). */
const modeOf = (path) => (path.startsWith('/course') || path.startsWith('/ege') || path === '/en' || path.startsWith('/en/') ? 'course'
  : path === '/' || /^\/(login|register|settings)/.test(path) ? '' : 'cards');
let cleanup = null;

const ROUTES = [
  [/^\/$/, (g, r) => P.renderHome(g, r)],
  [/^\/cards$/, (g, r) => P.renderCardsHub(g, r)],
  [/^\/login$/, (g, r) => P.renderAuth(g, r, 'login')],
  [/^\/register$/, (g, r) => P.renderAuth(g, r, 'register')],
  [/^\/library$/, (g, r) => P.renderLibrary(g, r)],
  [/^\/search$/, (g, r) => P.renderSearch(g, r)],
  [/^\/catalog$/, (g, r) => P.renderCatalog(g, r)],
  [/^\/catalog\/credits$/, (g) => P.renderCatalogCredits(g)],
  [/^\/create$/, (g, r) => P.renderEditor(g, r, null)],
  [/^\/import$/, (g, r) => P.renderImport(g, r)],
  [/^\/settings$/, (g, r) => P.renderSettings(g, r)],
  [/^\/stats$/, (g, r) => P.renderStats(g, r)],
  [/^\/users\/([^/]+)$/, (g, r, m) => P.renderUser(g, r, decodeURIComponent(m[1]))],
  [/^\/folders\/(\d+)$/, (g, r, m) => P.renderFolder(g, r, m[1])],
  [/^\/classes\/(\d+)$/, (g, r, m) => P.renderClass(g, r, m[1])],
  [/^\/join\/([A-Za-z0-9]+)$/, (g, r, m) => P.renderJoin(g, r, m[1])],
  [/^\/sets\/(\d+)$/, (g, r, m) => P.renderSet(g, r, m[1])],
  [/^\/sets\/(\d+)\/edit$/, (g, r, m) => P.renderEditor(g, r, m[1])],
  [/^\/sets\/(\d+)\/flashcards$/, (g, r, m) => S.flashcards(g, r, m[1])],
  [/^\/sets\/(\d+)\/learn$/, (g, r, m) => S.learn(g, r, m[1])],
  [/^\/sets\/(\d+)\/write$/, (g, r, m) => S.write(g, r, m[1])],
  [/^\/sets\/(\d+)\/spell$/, (g, r, m) => S.spell(g, r, m[1])],
  [/^\/sets\/(\d+)\/test$/, (g, r, m) => S.test(g, r, m[1])],
  [/^\/sets\/(\d+)\/match$/, (g, r, m) => S.match(g, r, m[1])],
  [/^\/sets\/(\d+)\/gravity$/, (g, r, m) => S.gravity(g, r, m[1])],
  [/^\/sets\/(\d+)\/review$/, (g, r, m) => S.review(g, r, m[1])],
  [/^\/sets\/(\d+)\/hanzi$/, (g, r, m) => S.hanzi(g, r, m[1])],
  [/^\/sets\/(\d+)\/diagram$/, (g, r, m) => S.diagram(g, r, m[1])],
  [/^\/sets\/(\d+)\/tutor$/, (g, r, m) => S.tutor(g, r, m[1])],
  [/^\/review$/, (g, r) => S.review(g, r, null)],
  [/^\/course$/, (g, r) => K.renderPath(g, r)],
  [/^\/course\/play\/([a-z0-9]+)$/, (g, r, m) => K.renderPlay(g, r, m[1])],
  [/^\/course\/practice$/, (g) => K.renderPractice(g)],
  [/^\/course\/guide\/(\d+)$/, (g, r, m) => K.renderGuide(g, r, m[1])],
  [/^\/course\/words$/, (g) => K.renderWords(g)],
  [/^\/course\/tones$/, (g) => K.renderTones(g)],
  [/^\/course\/review$/, (g) => K.renderReview(g)],
  [/^\/course\/mock$/, (g) => K.renderMock(g)],
  [/^\/course\/league$/, (g) => K.renderLeague(g)],
  [/^\/course\/cards\/([ls]\d+)$/, (g, r, m) => K.renderCards(g, r, m[1])],
  [/^\/en$/, (g, r) => EN.renderPath(g, r)],
  [/^\/en\/words$/, (g, r) => EN.renderWords(g, r)],
  [/^\/en\/gym$/, (g) => EN.renderGym(g)],
  [/^\/en\/play\/([a-z0-9]+)$/, (g, r, m) => EN.renderPlay(g, r, m[1])],
  [/^\/en\/train\/([a-z]+)$/, (g, r, m) => EN.renderTrain(g, r, m[1])],
  [/^\/courses$/, (g) => E.renderCourses(g)],
  [/^\/ege$/, (g) => E.renderCourses(g)],
  [/^\/ege\/(hist|soc)$/, (g, r, m) => E.renderPath(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/ref$/, (g, r, m) => E.renderRef(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/exam$/, (g, r, m) => E.renderExamPage(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/exam\/p2\/([a-z0-9-]+)$/, (g, r, m) => E.renderExamPage(g, r, m[1], 'p2', m[2])],
  [/^\/ege\/(hist|soc)\/exam\/(v\d+)$/, (g, r, m) => E.renderExamPage(g, r, m[1], m[2])],
  [/^\/ege\/(hist|soc)\/atlas$/, (g, r, m) => E.renderAtlasPage(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/atlas\/([a-z0-9-]+)$/, (g, r, m) => E.renderAtlasPage(g, r, m[1], m[2])],
  [/^\/ege\/(hist|soc)\/play\/([a-z0-9-]+)$/, (g, r, m) => E.renderPlay(g, r, m[1], m[2])],
  [/^\/ege\/(hist|soc)\/train\/([a-z0-9-]+)$/, (g, r, m) => E.renderTrain(g, r, m[1], m[2])],
];

/**
 * Защита от гонки роутера: если во время медленной загрузки страницы пользователь
 * ушёл на другую, отставший рендер не должен трогать DOM. Каждому рендеру выдаётся
 * свой номер; запись innerHTML в устаревшую обёртку прерывает рендер исключением.
 */
let renderGen = 0;
function guardedApp() {
  const gen = renderGen;
  return new Proxy(app, {
    set(target, prop, value) {
      if (prop === 'innerHTML' && gen !== renderGen) throw new Error('stale-render');
      target[prop] = value;
      return true;
    },
    get(target, prop) {
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

async function router() {
  const gen = ++renderGen;
  if (typeof cleanup === 'function') {
    try { cleanup(); } catch { /* ignore */ }
  }
  cleanup = null;
  editState.dirty = false;
  document.body.classList.remove('cz-playing');
  document.querySelectorAll('.modal-backdrop').forEach((m) => m.remove());
  const r = currentRoute();
  { const lc = /^\/course(\/|$)/.test(r.path) && r.path !== '/course/league' ? 'hsk' : /^\/en(\/|$)/.test(r.path) ? 'en' : (r.path.match(/^\/ege\/(hist|soc)/) || [])[1]; if (lc) try { localStorage.setItem('flashy-last-course', lc); } catch { /* ignore */ } }
  const found = ROUTES.find(([re]) => re.test(r.path));
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', r.path === a.dataset.nav || r.path.startsWith(a.dataset.nav + '/')));
  const mode = modeOf(r.path);
  document.querySelectorAll('[data-mode]').forEach((a) => { a.classList.toggle('on', a.dataset.mode === mode); if (a.dataset.mode === mode) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('#subnav').hidden = mode !== 'cards' || /^\/sets\/\d+\/\w+$/.test(r.path) || r.path === '/review';
  document.body.classList.toggle('study-mode', /^\/sets\/\d+\/(flashcards|learn|write|spell|test|match|gravity|review|diagram|tutor|hanzi)$/.test(r.path) || r.path === '/review');
  // «Загрузка…» только если страница правда грузится, иначе старая сразу сменяется новой с мягким появлением
  app.classList.remove('page-in', 'page-in-up');
  const slow = setTimeout(() => { if (gen === renderGen && !app.firstElementChild?.matches('.cz-page, .cz-play, .cz-skel')) app.innerHTML = '<div class="loading">Загрузка…</div>'; }, 180);
  app.innerHTML = '';
  window.scrollTo(0, 0);
  const g = guardedApp();
  try {
    if (!found) { g.innerHTML = '<div class="center-box"><h2>Страница не найдена</h2><a class="btn" href="#/">На главную</a></div>'; return; }
    const lesson = /^\/course\/(play|review|cards|tones|practice)/.test(r.path) || /^\/ege\/\w+\/(play|train)\//.test(r.path) || /^\/en\/(play|train)\//.test(r.path);
    app.classList.add(lesson ? 'page-in-up' : 'page-in');
    setTimeout(() => { if (gen === renderGen) app.classList.remove('page-in', 'page-in-up'); }, 700);
    cleanup = await found[1](g, r, r.path.match(found[0]));
    if (typeof cleanup !== 'function') cleanup = null;
  } catch (e) {
    if (e && (e.message === 'stale-render' || gen !== renderGen)) return; // страница уже сменилась
    if (e.status === 401) return go('#/login?next=' + encodeURIComponent(location.hash));
    app.innerHTML = `<div class="center-box"><h2>Ошибка</h2><p>${esc(e.message)}</p><a class="btn" href="#/">На главную</a></div>`;
  } finally { clearTimeout(slow); }
}

/* Несохранённые изменения редактора: не даём молча потерять черновик при переходе. */
let activeHash = location.hash || '#/';
let reverting = false;
async function onHashChange() {
  if (reverting) { reverting = false; return; }
  if (editState.dirty && location.hash !== activeHash) {
    const ok = window.confirm('На странице есть несохранённые изменения. Уйти без сохранения?');
    if (!ok) {
      reverting = true;
      location.hash = activeHash;
      return;
    }
  }
  activeHash = location.hash;
  await router();
}

function drawNav() {
  const u = state.user;
  const dark = document.documentElement.classList.contains('dark');
  $('#nav-right').innerHTML = `<button class="theme-btn" type="button" data-theme-toggle title="${dark ? 'Светлая тема' : 'Тёмная тема'}" aria-label="${dark ? 'Включить светлую тему' : 'Включить тёмную тему'}">${ic(dark ? 'sun' : 'moon')}</button>` + (u
    ? `<a class="nav-user" href="#/settings" title="Настройки"><span class="nav-ava">${esc(u.username.slice(0, 1).toUpperCase())}</span><span class="nav-name">${esc(u.username)}</span></a>`
    : '<a class="btn small" href="#/login">Войти</a>');
  $('[data-theme-toggle]').onclick = () => {
    const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
    try { localStorage.setItem('flashy-theme', next); } catch { /* приватный режим */ }
    document.documentElement.classList.add('theme-anim');
    window.__applyTheme();
    setTimeout(() => document.documentElement.classList.remove('theme-anim'), 400);
    drawNav();
  };
  document.querySelectorAll('#subnav [data-auth]').forEach((a) => (a.hidden = !u));
}

document.addEventListener('auth-changed', drawNav);
// Высота шапки меняется на телефоне (две строки): липкие заголовки страниц встают сразу под ней.
const navEl = $('.nav');
const syncNavH = () => document.documentElement.style.setProperty('--nav-h', navEl.offsetHeight + 'px');
if ('ResizeObserver' in window) new ResizeObserver(syncNavH).observe(navEl);
syncNavH();
window.addEventListener('hashchange', onHashChange);
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason && e.reason.message && e.reason.message !== 'stale-render') toast(e.reason.message, 'err');
});

window.addEventListener('online', () => { setOffline(false); flushOutbox(); });
window.addEventListener('offline', () => setOffline(true));

// Офлайн-режим и установка как приложения.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  // При первой установке воркера сохраняем вход и текущую страницу, чтобы они открывались без сети.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    fetch('/api/auth/me', { credentials: 'same-origin' }).catch(() => {});
    const m = location.hash.match(/^#\/sets\/(\d+)/);
    if (m) fetch(`/api/sets/${m[1]}`, { credentials: 'same-origin' }).catch(() => {});
  });
}

// Подсказка «На экран „Домой“» для iPhone/iPad в Safari: там нет кнопки установки, только меню «Поделиться».
{
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser/.test(ua);
  // FlashyApp — приложение для iPhone из папки ios-app (Capacitor): оно уже установлено.
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || /FlashyApp/.test(ua);
  const hint = document.getElementById('install-hint');
  if (hint && isIOS && isSafari && !installed && !prefs('installHintHidden', false)) {
    hint.hidden = false;
    document.getElementById('install-hint-close').addEventListener('click', () => {
      hint.hidden = true;
      setPrefs('installHintHidden', true);
    });
  }
}

(async () => {
  try { state.user = (await api('/api/auth/me')).user; } catch { state.user = null; }
  try { state.ai = (await api('/api/ai/status')).enabled; } catch { state.ai = false; }
  drawNav();
  router();
  flushOutbox();
})();
