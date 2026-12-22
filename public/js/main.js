import { api, state, esc, $, currentRoute, go, toast, editState, setOffline, flushOutbox, setPrefs } from './core.js';
import { ic } from './bao.js';
import * as TB from './topbar.js';
import { initNewYear } from './newyear.js';
import { initAcc } from './acc.js';
import { initSwipe, takeSlide, drawBar, keepPage, forgetPages, cover } from './nav.js';

/* Страницы грузятся по требованию: китайскому уроку не нужен код ЕГЭ, а списку карточек код урока. */
const lazy = (load) => new Proxy({}, { get: (_, name) => async (...args) => (await load())[name](...args) });
const P = lazy(() => import('./pages.js'));
const S = lazy(() => import('./study.js'));
const K = lazy(() => import('./course.js'));
const E = lazy(() => import('./ege.js'));
const EN = lazy(() => import('./en.js'));
const D = lazy(() => import('./decks.js'));
const PL = lazy(() => import('./placement.js'));

const app = $('#app');
const logoMark = $('.logo-mark');
if (logoMark) logoMark.innerHTML = '<img src="/icon-96.png" width="34" height="34" alt="">';
document.querySelectorAll('[data-ic]').forEach((el) => (el.innerHTML = ic(el.dataset.ic)));
/** Режим по адресу: курс, карточки или нейтральные страницы (главная, вход, настройки). */
const modeOf = (path) => (path.startsWith('/course') || path.startsWith('/ege') || path === '/en' || path.startsWith('/en/') || path.startsWith('/level') || (/^\/cards(\/|$)/.test(path) && TB.currentCourse()) ? 'course'
  : path === '/' || /^\/(login|register|settings)/.test(path) ? '' : 'cards');
let cleanup = null;
initSwipe();
initNewYear();
initAcc();

const ROUTES = [
  [/^\/$/, () => { location.replace(TB.homeTarget()); }],
  [/^\/level\/(en|hsk|hist|soc)$/, (g, r, m) => PL.renderLevel(g, r, m[1])],
  [/^\/level\/(en|hsk)\/test$/, (g, r, m) => PL.renderTest(g, r, m[1])],
  [/^\/cards$/, (g, r) => P.renderCardsHub(g, r)],
  [/^\/dict$/, (g) => import('./dict.js').then((m) => m.renderDict(g))],
  [/^\/cards\/(en|hsk|hist|soc)$/, (g, r, m) => D.renderReady(g, r, m[1])],
  [/^\/login$/, (g, r) => P.renderAuth(g, r, 'login')],
  [/^\/register$/, (g, r) => P.renderAuth(g, r, 'register')],
  [/^\/library$/, (g, r) => P.renderLibrary(g, r)],
  [/^\/search$/, (g, r) => P.renderSearch(g, r)],
  [/^\/create$/, (g, r) => P.renderEditor(g, r, null)],
  [/^\/import$/, (g, r) => P.renderImport(g, r)],
  [/^\/settings$/, (g, r) => P.renderSettings(g, r)],
  [/^\/stats$/, (g, r) => P.renderStats(g, r)],
  [/^\/users\/([^/]+)$/, (g, r, m) => P.renderUser(g, r, decodeURIComponent(m[1]))],
  [/^\/folders\/(\d+)$/, (g, r, m) => P.renderFolder(g, r, m[1])],
  [/^\/classes\/(\d+)$/, (g, r, m) => P.renderClass(g, r, m[1])],
  [/^\/join\/([A-Za-z0-9]+)$/, (g, r, m) => P.renderJoin(g, r, m[1])],
  [/^\/sets\/(c-[a-z0-9-]+)$/, (g, r, m) => D.renderDeck(g, r, m[1])],
  [/^\/sets\/(c-[a-z0-9-]+)\/flashcards$/, (g, r, m) => D.openCards(m[1])],
  [/^\/sets\/(\d+)$/, (g, r, m) => P.renderSet(g, r, m[1])],
  [/^\/sets\/(\d+)\/edit$/, (g, r, m) => P.renderEditor(g, r, m[1])],
  [/^\/sets\/(\d+)\/flashcards$/, (g, r, m) => S.flashcards(g, r, m[1])],
  [/^\/sets\/(\d+|c-[a-z0-9-]+)\/learn$/, (g, r, m) => S.learn(g, r, m[1])],
  [/^\/sets\/(\d+|c-[a-z0-9-]+)\/write$/, (g, r, m) => S.write(g, r, m[1])],
  [/^\/sets\/(\d+|c-[a-z0-9-]+)\/spell$/, (g, r, m) => S.spell(g, r, m[1])],
  [/^\/sets\/(\d+|c-[a-z0-9-]+)\/test$/, (g, r, m) => S.test(g, r, m[1])],
  [/^\/sets\/(\d+|c-[a-z0-9-]+)\/match$/, (g, r, m) => S.match(g, r, m[1])],
  [/^\/sets\/(\d+|c-[a-z0-9-]+)\/gravity$/, (g, r, m) => S.gravity(g, r, m[1])],
  [/^\/sets\/(\d+)\/review$/, (g, r, m) => S.review(g, r, m[1])],
  [/^\/sets\/(\d+|c-[a-z0-9-]+)\/hanzi$/, (g, r, m) => S.hanzi(g, r, m[1])],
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
  [/^\/course\/cards\/([ls]\d+|again|all|saved)$/, (g, r, m) => K.renderCards(g, r, m[1])],
  [/^\/en$/, (g, r) => EN.renderPath(g, r)],
  [/^\/en\/words$/, (g, r) => EN.renderWords(g, r)],
  [/^\/en\/cards\/([a-z0-9]+)$/, (g, r, m) => EN.renderCards(g, r, m[1])],
  [/^\/en\/gym$/, (g) => EN.renderGym(g)],
  [/^\/en\/guide\/([a-z0-9]+)$/, (g, r, m) => EN.renderGuide(g, r, m[1])],
  [/^\/en\/play\/([a-z0-9]+)$/, (g, r, m) => EN.renderPlay(g, r, m[1])],
  [/^\/en\/train\/([a-z]+)$/, (g, r, m) => EN.renderTrain(g, r, m[1])],
  [/^\/courses$/, (g) => E.renderCourses(g)],
  [/^\/ege$/, (g) => E.renderCourses(g)],
  [/^\/ege\/(hist|soc)$/, (g, r, m) => E.renderPath(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/ref$/, (g, r, m) => E.renderRef(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/exam$/, (g, r, m) => E.renderExamPage(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/exam\/p2\/([a-z0-9-]+)$/, (g, r, m) => E.renderExamPage(g, r, m[1], 'p2', m[2])],
  [/^\/ege\/(hist|soc)\/exam\/(v\d+|custom|build)$/, (g, r, m) => E.renderExamPage(g, r, m[1], m[2])],
  [/^\/ege\/(hist|soc)\/atlas$/, (g, r, m) => E.renderAtlasPage(g, r, m[1])],
  [/^\/ege\/(hist|soc)\/atlas\/([a-z0-9-]+)$/, (g, r, m) => E.renderAtlasPage(g, r, m[1], m[2])],
  [/^\/ege\/(hist|soc)\/cards\/([a-z0-9-]+)$/, (g, r, m) => E.renderCards(g, r, m[1], m[2])],
  [/^\/ege\/(hist|soc)\/play\/([a-z0-9-]+)$/, (g, r, m) => E.renderPlay(g, r, m[1], m[2])],
  [/^\/ege\/(hist|soc)\/train\/([a-z0-9-]+)$/, (g, r, m) => E.renderTrain(g, r, m[1], m[2])],
];

/**
 * Защита от гонки роутера: если во время медленной загрузки страницы пользователь
 * ушёл на другую, отставший рендер не должен трогать DOM. Каждому рендеру выдаётся
 * свой номер; запись innerHTML в устаревшую обёртку прерывает рендер исключением.
 */
let renderGen = 0;
let shown = ''; // адрес страницы, которая сейчас на экране
let updateReady = false;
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
  // Вышла новая версия: между страницами её можно взять, ничего не потеряв.
  if (updateReady && !editState.dirty) { location.reload(); return; }
  const gen = ++renderGen;
  if (typeof cleanup === 'function') {
    try { cleanup(); } catch { /* ignore */ }
  }
  cleanup = null;
  editState.dirty = false;
  document.body.classList.remove('cz-playing');
  document.querySelectorAll('.modal-backdrop').forEach((m) => m.remove());
  const r = currentRoute();
  { const lc = /^\/course(\/|$)/.test(r.path) && r.path !== '/course/league' ? 'hsk' : /^\/en(\/|$)/.test(r.path) ? 'en' : (r.path.match(/^\/ege\/(hist|soc)/) || [])[1]; if (lc) { try { localStorage.setItem('flashy-last-course', lc); } catch { /* ignore */ } TB.addCourse(lc); } }
  const found = ROUTES.find(([re]) => re.test(r.path));
  TB.setLook();
  TB.onRoute(modeOf(r.path));
  drawBar(r.path);
  document.body.classList.toggle('study-mode', /^\/sets\/(?:\d+|c-[a-z0-9-]+)\/(flashcards|learn|write|spell|test|match|gravity|review|diagram|tutor|hanzi)$/.test(r.path) || r.path === '/review');
  // «Загрузка…» только если страница правда грузится, иначе старая сразу сменяется новой с мягким появлением
  // Первая страница: заготовка из index.html стоит до готовности, без пустого экрана и без въезда.
  const boot = !!$('[data-boot]', app);
  app.classList.remove('page-in', 'page-in-up', 'page-in-next', 'page-in-prev');
  const slide = takeSlide();
  const slow = setTimeout(() => { if (gen === renderGen && !app.firstElementChild?.matches('.cz-page, .cz-play, .cz-skel')) app.innerHTML = '<div class="loading">Загрузка…</div>'; }, 180);
  keepPage(shown);
  shown = r.path;
  if (!boot) app.innerHTML = '';
  window.scrollTo(0, 0);
  const covered = cover(r.path, slide);
  const g = guardedApp();
  try {
    if (!found) { g.innerHTML = '<div class="center-box"><h2>Страница не найдена</h2><a class="btn" href="#/">На главную</a></div>'; return; }
    if (/^\/(create|sets\/\d+\/edit)/.test(r.path)) await aiReady;
    if (/^\/sets\/c-/.test(r.path)) await import('./decks.js'); // слова курсов отвечают вместо сервера
    const lesson = /^\/course\/(play|review|cards|tones|practice)/.test(r.path) || /^\/ege\/\w+\/(play|train|cards)\//.test(r.path) || /^\/en\/(play|train|cards)\//.test(r.path);
    document.body.classList.toggle('cz-opening', lesson);
    if (!boot && !covered) app.classList.add(lesson ? 'page-in-up' : slide ? `page-in-${slide}` : 'page-in');
    setTimeout(() => { if (gen === renderGen) app.classList.remove('page-in', 'page-in-up', 'page-in-next', 'page-in-prev'); }, 700);
    cleanup = await found[1](g, r, r.path.match(found[0]));
    if (typeof cleanup !== 'function') cleanup = null;
  } catch (e) {
    if (e && (e.message === 'stale-render' || gen !== renderGen)) return; // страница уже сменилась
    if (e.status === 401) return go('#/login?next=' + encodeURIComponent(location.hash));
    app.innerHTML = `<div class="center-box"><h2>Ошибка</h2><p>${esc(e.message)}</p><a class="btn" href="#/">На главную</a></div>`;
  } finally {
    clearTimeout(slow);
    if (gen === renderGen) { document.body.classList.remove('cz-opening'); document.documentElement.classList.remove('boot-full', 'boot-path'); }
  }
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

const drawNav = () => TB.draw();

document.addEventListener('auth-changed', () => { forgetPages(); remember(); drawNav(); });
// Высота шапки меняется на телефоне (две строки): липкие заголовки страниц встают сразу под ней.
const navEl = $('.nav');
const syncNavH = () => document.documentElement.style.setProperty('--nav-h', navEl.offsetHeight + 'px');
// border-box: в приложении отступ под «чёлку» приходит позже первого кадра, и это поле шапки, а не её содержимое.
if ('ResizeObserver' in window) new ResizeObserver(syncNavH).observe(navEl, { box: 'border-box' });
for (const ev of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(ev, syncNavH);
syncNavH();
window.addEventListener('hashchange', onHashChange);
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason && e.reason.message && e.reason.message !== 'stale-render') toast(e.reason.message, 'err');
});

window.addEventListener('online', () => { setOffline(false); flushOutbox(); });
window.addEventListener('offline', () => setOffline(true));

// Офлайн-режим и установка как приложения.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const updating = !!navigator.serviceWorker.controller;
  let reg = null, checked = Date.now();
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').then((r) => { reg = r; }).catch(() => {}));
  // Приложение с экрана «Домой» живёт в памяти днями: вернулись к нему, проверяем, не вышла ли новая версия.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !reg || Date.now() - checked < 20 * 60e3) return;
    checked = Date.now();
    reg.update().catch(() => {});
  });
  // При первой установке воркера сохраняем вход и текущую страницу, чтобы они открывались без сети.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) {
      updateReady = true;
      // Только что открыли: сразу показываем новую версию. Уже занимаются: обновится при переходе на другую страницу.
      const calm = !document.body.matches('.cz-playing, .study-mode') && !document.querySelector('.modal-backdrop, .tb-pick') && !/INPUT|TEXTAREA/.test((document.activeElement || {}).tagName);
      if (performance.now() < 10000 && calm && !editState.dirty) location.reload();
      return;
    }
    fetch('/api/auth/me', { credentials: 'same-origin' }).catch(() => {});
    // Курс и картинки этой страницы загрузились раньше воркера: берём их ещё раз, уже через него (из кэша браузера).
    for (const r of performance.getEntriesByType('resource')) { const u = new URL(r.name); if (u.origin === location.origin && /^\/(art\/|course\/[\w-]+\.json)/.test(u.pathname)) fetch(u.pathname).catch(() => {}); }
    const m = location.hash.match(/^#\/sets\/(\d+)/);
    if (m) fetch(`/api/sets/${m[1]}`, { credentials: 'same-origin' }).catch(() => {});
  });
}

// Подсказка «На экран „Домой“» для iPhone/iPad в Safari: там нет кнопки установки, только меню «Поделиться».
{
  // Показывает её скрипт в index.html, ещё до первой отрисовки.
  const hint = document.getElementById('install-hint');
  const x = document.getElementById('install-hint-close');
  if (x) x.addEventListener('click', () => { hint.hidden = true; setPrefs('installHintHidden', true); });
}

/*
 * Кто вошёл. Сервер после перерыва просыпается несколько секунд, поэтому открываемся с последним известным ответом,
 * а сервер уточняет его следом. Здесь только имя для шапки: доступ к данным каждый раз проверяет сервер.
 */
const ME = 'flashy-me';
function remember() { try { localStorage.setItem(ME, JSON.stringify({ u: state.user ? { id: state.user.id, username: state.user.username } : null })); } catch { /* приватный режим */ } }
function remembered() { try { return JSON.parse(localStorage.getItem(ME)); } catch { return null; } }
/** Ответ сервера: пользователь, null (гость) или undefined (узнать не вышло). */
async function whoami() {
  const res = await (window.__me || fetch('/api/auth/me', { credentials: 'same-origin' }).catch(() => null));
  if (!res) { setOffline(true); return undefined; }
  setOffline(res.headers.get('X-Flashy-Offline') === '1');
  if (!res.ok) return undefined;
  return (await res.json().catch(() => ({}))).user;
}
const aiReady = api('/api/ai/status').then((r) => { state.ai = r.enabled; }, () => {});
(async () => {
  const known = remembered(), answer = whoami();
  if (known) state.user = known.u;
  drawNav();
  if (!known) {
    state.user = (await answer) || null;
    remember();
    drawNav();
  }
  router();
  flushOutbox();
  if (!known) return;
  const user = await answer;
  if (user === undefined) return;
  const same = (user && user.id) === (known.u && known.u.id);
  state.user = user;
  remember();
  drawNav();
  // Вошли или вышли в другом окне: страницу перерисуем, но идущий урок не тронем.
  if (!same && !document.body.matches('.cz-playing, .study-mode')) router();
})();
