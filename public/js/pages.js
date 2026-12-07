import {
  api, state, esc, rich, $, $$, toast, modal, confirmDialog, promptDialog, go, termsWord, fmtDate, img,
  LANGS, speak, sayTerm, plain, diagramHtml, pinned, parseImportText, plural, copyText, editState, hanziSide, hanziSize,
} from './core.js';
import { ic, bao } from './bao.js';
import { courseSummary } from './course.js';

/* ================================================================ общие */

export function setTile(s, extra = '') {
  return `<a class="tile" href="#/sets/${s.id}">
    <div class="tile-title">${esc(s.title)}</div>
    <div class="tile-meta"><span class="pill">${termsWord(s.termCount)}</span>
      ${s.visibility === 'private' ? '<span class="pill muted">приватный</span>' : ''}
      ${s.visibility === 'unlisted' ? '<span class="pill muted">по ссылке</span>' : ''}</div>
    <div class="tile-author">${esc(s.author || '')}</div>${extra}</a>`;
}

const setGrid = (sets, empty) =>
  sets.length ? `<div class="grid">${sets.map((s) => setTile(s)).join('')}</div>` : `<p class="empty">${empty}</p>`;

function needLogin(app) {
  app.innerHTML = `<div class="center-box"><h2>Нужно войти</h2><p>Эта страница доступна только после входа.</p>
    <a class="btn primary" href="#/login?next=${encodeURIComponent(location.hash)}">Войти</a></div>`;
}

/* ============================================================= главная */

/** Главная: только вход в два режима. Курс крупно, карточки вторым планом. */
export async function renderHome(app) {
  const [sum, home] = await Promise.all([
    courseSummary(false).catch(() => null),
    state.user ? api('/api/home').catch(() => null) : null,
  ]);
  const due = home && home.review ? home.review.due : 0;
  const s = sum || { current: null, doneCount: 0, total: 1, lessonsDone: 0, lessonsTotal: 15, lesson: 0, lessonTitle: '', streak: 0, todayXp: 0, goal: 30, week: '' };
  const started = s.doneCount > 0;
  const pct = Math.round((s.doneCount / s.total) * 100);
  const say = !started ? 'Привет! Я Бао. Научу китайскому с нуля: по пять минут в день.'
    : !s.current ? 'Курс пройден! Повторяем слова, чтобы не забылись.'
      : s.todayXp >= s.goal ? 'Цель дня есть! Можно ещё урок, если хочется.' : 'С возвращением! Продолжим с того места, где остановились.';
  const cta = s.current ? `<a class="cz-btn home-go" href="#/course/play/${s.current.id}">${started ? 'Продолжить урок' : 'Попробовать первый урок'}</a>`
    : '<a class="cz-btn home-go" href="#/course/words">Повторить слова</a>';
  app.innerHTML = `<div class="home">
    <section class="home-course">
      <div class="home-bao">${bao(started ? 'happy' : 'cheer')}<p class="home-say">${esc(say)}</p></div>
      <div class="home-main">
        <span class="home-k">Курс · китайский с нуля</span>
        <h1>${started && s.current ? `Урок ${s.lesson || 0}: ${esc(s.lessonTitle)}` : `Заговори по-китайски<br>до уровня HSK ${s.level || 1}`}</h1>
        ${started ? `<div class="home-meter" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Пройдено курса"><span style="width:${Math.max(pct, 2)}%"></span></div>
          <div class="home-stats"><span>${ic('flame')}<b>${s.streak}</b> ${plural(s.streak, 'день', 'дня', 'дней').replace(/^\d+ /, '')} подряд</span>
            <span>${ic('bolt')}<b>${Math.min(s.todayXp, s.goal)}/${s.goal}</b> XP сегодня</span><span>${ic('book')}<b>${s.lessonsDone}/${s.lessonsTotal}</b> уроков</span></div>`
          : `<ul class="home-points"><li>${ic('tone')}Тоны на слух, с первого дня</li><li>${ic('brush')}Прописи иероглифов</li><li>${ic('mic')}Говорите вслух, Бао проверит</li></ul>`}
        ${cta}
        ${s.due && s.dueCard ? s.dueCard(s.due) : ''}
        ${started && s.week ? `<div class="cz-week home-week">${s.week}</div>` : ''}
      </div>
    </section>
    <a class="home-cards ege" href="#/courses">
      <span class="home-cards-ic">${ic('cap')}</span>
      <span class="home-cards-t"><b>ЕГЭ: история и обществознание</b><span>С нуля до высокого балла: даты, личности, культура, понятия и контрольные по кодификатору ФИПИ</span></span>
      ${ic('next', 'home-arrow')}</a>
    <a class="home-cards" href="#/cards">
      <span class="home-cards-ic">${ic('cards')}</span>
      <span class="home-cards-t"><b>Карточки</b><span>${due ? `К повторению: ${termsWord(due)}` : 'Готовые наборы на 10 600 слов и свои колоды'}</span></span>
      ${ic('next', 'home-arrow')}</a>
    ${state.user ? '' : '<p class="home-login"><a href="#/login">Войдите</a>, чтобы прогресс сохранялся на всех устройствах.</p>'}
  </div>`;
}

/** Режим «Карточки»: повторение, свои наборы, готовые наборы. */
export async function renderCardsHub(app) {
  if (!state.user) {
    app.innerHTML = `<div class="page-head"><h1>Карточки</h1></div>
      <p class="hub-lead">Свои наборы и готовые колоды: заучивание, тест, письмо, подбор и ещё пять режимов.</p>
      ${catalogBanner()}
      <section class="features">
        <div><span class="f-ic">${ic('link')}</span><b>Импорт из Quizlet и Knowt</b><p>Вставьте ссылку на набор, текст экспорта или используйте закладку-букмарклет.</p></div>
        <div><span class="f-ic">${ic('eye')}</span><b>Общий и приватный доступ</b><p>Публикуйте наборы всем, делитесь по ссылке или держите приватно.</p></div>
        <div><span class="f-ic">${ic('cap')}</span><b>Папки и классы</b><p>Группируйте наборы и делитесь ими с учениками по коду приглашения.</p></div>
      </section>
      <div class="row center"><a class="btn primary big" href="#/register">Создать аккаунт</a><a class="btn big" href="#/login">Войти</a></div>`;
    return;
  }
  const d = await api('/api/home');
  const sk = d.streak || { streak: 0, activeToday: false };
  app.innerHTML = `<div class="page-head"><h1>Карточки
      <a class="streak ${sk.activeToday ? 'on' : ''}" href="#/stats" title="${sk.activeToday ? 'Сегодня вы уже занимались' : 'Позанимайтесь сегодня, чтобы продлить серию'}">${ic('flame')} ${plural(sk.streak, 'день', 'дня', 'дней')}</a></h1>
      <div class="row wrap head-actions"><a class="btn primary" href="#/create">+ Создать набор</a><a class="btn" href="#/import">Импорт из Quizlet / Knowt</a></div></div>
    ${reviewBox(d.review)}
    ${catalogBanner()}
    ${d.assignments && d.assignments.length ? `<h2>Задания</h2><div class="assign-list">${d.assignments.map((a) => `<a class="assign compact" href="#/sets/${a.setId}/learn">
      <div><b>${esc(a.setTitle)}</b><div class="muted small-text">${ic('cap')} ${esc(a.className)} · ${dueLabel(a.dueAt)}</div></div>
      <span class="muted small-text">${a.mastered} / ${a.termCount}</span></a>`).join('')}</div>` : ''}
    <h2>Недавние</h2>${setGrid(d.recent, 'Вы ещё ничего не открывали. Создайте или импортируйте первый набор.')}
    <h2>Популярное</h2>${setGrid(d.popular, 'Пока нет публичных наборов.')}`;
}

const COURSE_MARK = { english: ['EN', 'sky'], chinese: ['中', 'hurma'], 'ege-history': ['Ист', 'plum'], 'ege-social': ['Общ', 'jade'] };
/** Значок курса каталога: короткая подпись на цветной плашке вместо эмодзи-флага. */
const courseMark = (c) => { const [t, col] = COURSE_MARK[c.id] || [c.title.slice(0, 2), 'hurma']; return `<span class="course-mark ${col}">${esc(t)}</span>`; };

function catalogBanner() {
  return `<a class="catalog-banner" href="#/catalog">
    <span class="cb-icons">${ic('cards')}</span>
    <span><b>Готовые наборы</b><br><span class="muted">Английский A1–C1, китайский HSK 1–6, ЕГЭ по истории и обществознанию: около 10 600 карточек с примерами и картинками</span></span>
    <span class="btn primary">Открыть</span></a>`;
}

function reviewBox(r) {
  if (!r || (!r.due && !r.tracked)) return '';
  if (!r.due) return '<div class="review-box done"><div><b>' + ic('check') + ' На сегодня всё повторено</b><p class="muted">Следующие карточки подойдут к повторению позже.</p></div></div>';
  return `<div class="review-box"><div><b>${ic('repeat')} Пора повторить: ${termsWord(r.due)}</b>
      <div class="row wrap">${r.sets.slice(0, 6).map((s) => `<a class="pill link" href="#/sets/${s.id}/review">${esc(s.title)} · ${s.due}</a>`).join('')}</div></div>
    <a class="btn primary" href="#/review">Начать повторение</a></div>`;
}

/* =============================================================== вход */

export function renderAuth(app, route, mode) {
  const reg = mode === 'register';
  app.innerHTML = `<div class="auth-box">
    <h1>${reg ? 'Регистрация' : 'Вход'}</h1>
    <form>
      <label class="field"><span>${reg ? 'Имя пользователя' : 'Имя пользователя или e-mail'}</span><input name="username" required autocomplete="username"></label>
      ${reg ? '<label class="field"><span>E-mail (необязательно)</span><input name="email" type="email" autocomplete="email"></label>' : ''}
      <label class="field"><span>Пароль</span><input name="password" type="password" required autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <p class="error" hidden></p>
      <button class="btn primary wide">${reg ? 'Создать аккаунт' : 'Войти'}</button>
    </form>
    <p class="muted">${reg ? 'Уже есть аккаунт? <a href="#/login">Войти</a>' : 'Нет аккаунта? <a href="#/register">Зарегистрироваться</a>'}</p>
  </div>`;
  $('form', app).onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try {
      state.user = await api(`/api/auth/${reg ? 'register' : 'login'}`, { method: 'POST', body });
      document.dispatchEvent(new Event('auth-changed'));
      const next = route.query.get('next');
      go(next && next.startsWith('#/') ? next : sessionStorage.getItem('flashy:draft') ? '#/create?draft=1' : '#/');
    } catch (err) {
      const p = $('.error', app);
      p.textContent = err.message;
      p.hidden = false;
    }
  };
}

/* ========================================================== библиотека */

export async function renderLibrary(app, route) {
  if (!state.user) return needLogin(app);
  const tab = route.query.get('tab') || 'sets';
  const d = await api('/api/library');
  const tabs = [['sets', `Мои наборы (${d.sets.length})`], ['studied', 'Изученные'], ['folders', `Папки (${d.folders.length})`], ['classes', `Классы (${d.classes.length})`]];
  let body = '';
  if (tab === 'sets') {
    body = `<div class="row"><input class="search-inline" placeholder="Фильтр по названию"><button class="btn small" data-combine>Объединить наборы</button></div>
      <div data-list>${setGrid(d.sets, 'У вас пока нет наборов. <a href="#/create">Создайте</a> или <a href="#/import">импортируйте</a> первый.')}</div>`;
  } else if (tab === 'studied') {
    body = setGrid(d.studied, 'Здесь появятся чужие наборы, которые вы открывали.');
  } else if (tab === 'folders') {
    body = `<button class="btn" data-new-folder>+ Новая папка</button>
      ${d.folders.length ? `<div class="grid">${d.folders.map((f) => `<a class="tile" href="#/folders/${f.id}"><div class="tile-title">${ic('folder')} ${esc(f.name)}</div>
        <div class="tile-meta"><span class="pill">${plural(f.set_count, 'набор', 'набора', 'наборов')}</span></div></a>`).join('')}</div>` : '<p class="empty">Папок пока нет.</p>'}`;
  } else {
    body = `<div class="row"><button class="btn" data-new-class>+ Создать класс</button><button class="btn" data-join-class>Вступить по коду</button></div>
      ${d.classes.length ? `<div class="grid">${d.classes.map((c) => `<a class="tile" href="#/classes/${c.id}"><div class="tile-title">${ic('cap')} ${esc(c.name)}</div>
        <div class="tile-meta"><span class="pill">${plural(c.set_count, 'набор', 'набора', 'наборов')}</span><span class="pill muted">${plural(c.member_count, 'участник', 'участника', 'участников')}</span></div>
        <div class="tile-author">${c.role === 'owner' ? 'владелец' : c.role === 'teacher' ? 'преподаватель' : 'участник'}</div></a>`).join('')}</div>` : '<p class="empty">Вы не состоите ни в одном классе.</p>'}`;
  }
  app.innerHTML = `<div class="page-head"><h1>Библиотека</h1><a class="btn primary" href="#/create">+ Создать набор</a></div>
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/library?tab=${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}</nav>${body}`;

  const filter = $('.search-inline', app);
  if (filter) filter.oninput = () => {
    const q = filter.value.toLowerCase();
    $('[data-list]', app).innerHTML = setGrid(d.sets.filter((s) => s.title.toLowerCase().includes(q)), 'Ничего не найдено.');
  };
  const nf = $('[data-new-folder]', app);
  if (nf) nf.onclick = async () => {
    const v = await promptDialog('Новая папка', [{ name: 'name', label: 'Название' }, { name: 'description', label: 'Описание', textarea: true }], 'Создать');
    if (!v) return;
    try { const r = await api('/api/folders', { method: 'POST', body: v }); go(`#/folders/${r.id}`); } catch (e) { toast(e.message, 'err'); }
  };
  const nc = $('[data-new-class]', app);
  if (nc) nc.onclick = async () => {
    const v = await promptDialog('Новый класс', [{ name: 'name', label: 'Название' }, { name: 'description', label: 'Описание', textarea: true }], 'Создать');
    if (!v) return;
    try { const r = await api('/api/classes', { method: 'POST', body: v }); go(`#/classes/${r.id}`); } catch (e) { toast(e.message, 'err'); }
  };
  const jc = $('[data-join-class]', app);
  if (jc) jc.onclick = async () => {
    const v = await promptDialog('Вступить в класс', [{ name: 'code', label: 'Код приглашения', placeholder: 'например, K7P2QX' }], 'Вступить');
    if (!v) return;
    try { const r = await api('/api/classes/join', { method: 'POST', body: v }); go(`#/classes/${r.id}`); } catch (e) { toast(e.message, 'err'); }
  };
  const cb = $('[data-combine]', app);
  if (cb) cb.onclick = () => combineDialog(d.sets);
}

function combineDialog(sets) {
  modal(`<h2>Объединить наборы</h2><p class="muted">Выберите наборы, и будет создан новый приватный набор со всеми их карточками.</p>
    <label class="field"><span>Название</span><input name="title" value="Объединённый набор"></label>
    <div class="check-list">${sets.map((s) => `<label><input type="checkbox" value="${s.id}"> ${esc(s.title)} <span class="muted">(${s.termCount})</span></label>`).join('')}</div>
    <div class="row end"><button class="btn primary" data-go>Объединить</button></div>`, (root, close) => {
    $('[data-go]', root).onclick = async () => {
      const setIds = $$('input[type=checkbox]:checked', root).map((i) => Number(i.value));
      try {
        const r = await api('/api/sets/combine', { method: 'POST', body: { setIds, title: $('[name=title]', root).value } });
        close();
        go(`#/sets/${r.id}`);
      } catch (e) { toast(e.message, 'err'); }
    };
  });
}

/* ================================================================ поиск */

export async function renderSearch(app, route) {
  const q = route.query.get('q') || '';
  const page = Number(route.query.get('page')) || 0;
  const d = await api(`/api/search?q=${encodeURIComponent(q)}&page=${page}`);
  app.innerHTML = `<div class="page-head"><h1>${q ? `Результаты: «${esc(q)}»` : 'Все публичные наборы'}</h1></div>
    <form class="search-page-form row"><input type="search" class="grow" name="q" value="${esc(q)}" placeholder="Наборы и пользователи"><button class="btn primary">Найти</button></form>
    ${d.users.length ? `<h3>Пользователи</h3><div class="row wrap">${d.users.map((u) => `<a class="pill link" href="#/users/${encodeURIComponent(u.username)}">${ic('user')} ${esc(u.username)} · ${u.set_count}</a>`).join('')}</div>` : ''}
    ${setGrid(d.sets, 'Ничего не найдено.')}
    <div class="row center">${page > 0 ? `<a class="btn" href="#/search?q=${encodeURIComponent(q)}&page=${page - 1}">← Назад</a>` : ''}
    ${d.hasMore ? `<a class="btn" href="#/search?q=${encodeURIComponent(q)}&page=${page + 1}">Дальше →</a>` : ''}</div>`;
  $('.search-page-form', app).onsubmit = (e) => {
    e.preventDefault();
    go('#/search?q=' + encodeURIComponent(e.target.q.value.trim()));
  };
}

export async function renderUser(app, route, name) {
  const d = await api(`/api/users/${encodeURIComponent(name)}`);
  app.innerHTML = `<div class="page-head"><h1>${ic('user')} ${esc(d.user.username)}</h1><span class="muted">с ${fmtDate(d.user.created_at)}</span></div>
    <h2>Наборы</h2>${setGrid(d.sets, 'Нет публичных наборов.')}`;
}

/* ======================================================== страница набора */

const MODES = [
  ['flashcards', ic('cards'), 'Карточки'],
  ['learn', ic('brain'), 'Заучивание'],
  ['review', ic('repeat'), 'Повторение'],
  ['write', ic('pencil'), 'Письмо'],
  ['spell', ic('speaker'), 'Диктант'],
  ['test', ic('note'), 'Тест'],
  ['match', ic('puzzle'), 'Подбор'],
  ['gravity', ic('comet'), 'Гравитация'],
  ['hanzi', ic('brush'), 'Прописи'],
  ['diagram', ic('map'), 'Диаграмма'],
  ['tutor', ic('chat'), 'Репетитор'],
];

export async function renderSet(app, route, id) {
  const set = await api(`/api/sets/${id}`);
  const starred = new Set(set.starred);
  let sort = 'original';
  let starredOnly = false;

  const stats = () => {
    let notStudied = 0, learning = 0, mastered = 0;
    for (const c of set.cards) {
      const p = set.progress[c.id];
      if (!p) notStudied++;
      else if (p.level >= 2) mastered++;
      else learning++;
    }
    return { notStudied, learning, mastered };
  };

  const hardTerms = () => set.cards
    .filter((c) => set.progress[c.id] && set.progress[c.id].incorrect > 0)
    .sort((a, b) => set.progress[b.id].incorrect - set.progress[a.id].incorrect)
    .slice(0, 6);

  function draw() {
    const st = stats();
    const hard = state.user ? hardTerms() : [];
    const q = starredOnly && starred.size ? '?starred=1' : '';
    let cards = [...set.cards];
    if (sort === 'alpha') cards.sort((a, b) => plain(a.term).localeCompare(plain(b.term), 'ru'));
    if (sort === 'progress') cards.sort((a, b) => (set.progress[a.id]?.level ?? -1) - (set.progress[b.id]?.level ?? -1));
    if (starredOnly) cards = cards.filter((c) => starred.has(c.id));
    app.innerHTML = `
      <div class="set-head">
        <h1>${esc(set.title)}</h1>
        ${set.description ? `<p class="set-desc">${rich(set.description)}</p>` : ''}
        <div class="row wrap muted">
          <span>Автор: <a href="#/users/${encodeURIComponent(set.author)}">${esc(set.author)}</a></span>
          <span>· ${termsWord(set.termCount)}</span>
          <span>· ${set.visibility === 'public' ? 'публичный' : set.visibility === 'unlisted' ? 'доступ по ссылке' : 'приватный'}</span>
          ${set.sourceUrl ? `<span>· <a href="${esc(set.sourceUrl)}" target="_blank" rel="noopener noreferrer">источник</a></span>` : ''}
        </div>
      </div>
      <div class="modes">${MODES.filter(([k]) => (k !== 'review' || state.user) && (k !== 'diagram' || (set.diagram && pinned(set.cards).length >= 2)) && (k !== 'tutor' || (state.ai && state.user)) && (k !== 'hanzi' || hanziSide(set.cards))).map(([k, ic, l]) => `<a class="mode" href="#/sets/${set.id}/${k}${k === 'review' || k === 'tutor' ? '' : q}"><span class="mode-ic">${ic}</span>${l}${k === 'review' && set.dueCount ? `<span class="badge">${set.dueCount}</span>` : ''}</a>`).join('')}</div>
      ${state.user ? `<label class="toggle"><input type="checkbox" data-starred-only ${starredOnly ? 'checked' : ''} ${starred.size ? '' : 'disabled'}>
        Учить только избранные (${starred.size})</label>` : '<p class="muted"><a href="#/login">Войдите</a>, чтобы сохранять прогресс и отмечать избранное.</p>'}
      <div class="row wrap">
        ${set.isOwner ? `<a class="btn" href="#/sets/${set.id}/edit">${ic('pencil')} Изменить</a>` : ''}
        ${state.user ? '<button class="btn" data-act="copy">' + ic('file') + ' Копировать к себе</button><button class="btn" data-act="add">' + ic('folder') + ' В папку / класс</button>' : ''}
        ${set.isOwner ? `<label class="field inline vis-select"><span>Доступ:</span><select data-vis>
          <option value="public" ${set.visibility === 'public' ? 'selected' : ''}>Общий</option>
          <option value="unlisted" ${set.visibility === 'unlisted' ? 'selected' : ''}>По ссылке</option>
          <option value="private" ${set.visibility === 'private' ? 'selected' : ''}>Приватный</option>
        </select></label>` : ''}
        <button class="btn" data-act="share">${ic('link')} Поделиться</button>
        <button class="btn" data-act="export">${ic('download')} Экспорт</button>
        <button class="btn" data-act="print">${ic('print')} Печать</button>
        ${set.isOwner ? '<button class="btn danger-ghost" data-act="delete">' + ic('trash') + ' Удалить</button>' : ''}
      </div>
      ${state.user ? `<div class="progress-box">
        <div class="progress-bar">
          <span class="pb-m" style="flex:${st.mastered}"></span><span class="pb-l" style="flex:${st.learning}"></span><span class="pb-n" style="flex:${st.notStudied}"></span>
        </div>
        <div class="row wrap"><span class="dot m"></span>Выучено: ${st.mastered}<span class="dot l"></span>Ещё учу: ${st.learning}<span class="dot n"></span>Не изучено: ${st.notStudied}
          <button class="btn small ghost" data-act="reset">Сбросить прогресс</button></div>
        ${hard.length ? `<div class="hard-terms"><b>Трудные термины:</b> ${hard.map((c) => `<span class="pill muted" title="ошибок: ${set.progress[c.id].incorrect}">${esc(plain(c.term))}</span>`).join(' ')}
          <button class="btn small" data-act="star-hard">★ В избранное</button></div>` : ''}
      </div>` : ''}
      ${set.diagram ? `<h2>Диаграмма</h2>${diagramHtml(set.diagram, set.cards
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c.dx != null)
        .map(({ c, i }) => ({ key: c.id, x: c.dx, y: c.dy, label: i + 1, title: plain(c.term) })), 'view')}` : ''}
      <div class="terms-head row">
        <h2>Термины (${set.cards.length})</h2>
        <select data-sort>
          <option value="original" ${sort === 'original' ? 'selected' : ''}>По порядку</option>
          <option value="alpha" ${sort === 'alpha' ? 'selected' : ''}>По алфавиту</option>
          ${state.user ? `<option value="progress" ${sort === 'progress' ? 'selected' : ''}>По прогрессу</option>` : ''}
        </select>
        ${state.user ? `<button class="btn small ghost" data-act="star-all">${starred.size === set.cards.length ? '☆ Снять все' : '★ Отметить все'}</button>` : ''}
      </div>
      <div class="term-list">${cards.map((c) => {
        const p = set.progress[c.id];
        const lvl = !p ? '' : p.level >= 2 ? '<span class="lvl m" title="Выучено"></span>' : '<span class="lvl l" title="Ещё учу"></span>';
        return `<div class="term-row" data-id="${c.id}">
          <div class="t-term">${lvl}${set.diagram && c.dx != null ? `<span class="pin-num">${set.cards.indexOf(c) + 1}</span>` : ''}<span class="${hanziSize(c.term)}">${rich(c.term)}</span></div>
          <div class="t-def">${rich(c.definition)}${c.example ? `<div class="t-example">${rich(c.example)}</div>` : ''}${img(c.image, 'thumb')}</div>
          <div class="t-actions">
            <button class="icon" data-say="term" title="Озвучить термин">${ic('speaker')}</button>
            ${state.user ? `<button class="icon star ${starred.has(c.id) ? 'on' : ''}" data-star title="Избранное">${starred.has(c.id) ? '★' : '☆'}</button>` : ''}
          </div></div>`;
      }).join('')}</div>`;
    bind();
  }

  function bind() {
    const so = $('[data-starred-only]', app);
    if (so) so.onchange = () => { starredOnly = so.checked; draw(); };
    $('[data-sort]', app).onchange = (e) => { sort = e.target.value; draw(); };
    const vis = $('[data-vis]', app);
    if (vis) vis.onchange = async () => {
      const v = vis.value;
      try {
        await api(`/api/sets/${set.id}/visibility`, { method: 'PUT', body: { visibility: v } });
        set.visibility = v;
        toast(v === 'public' ? 'Набор опубликован и доступен всем'
          : v === 'unlisted' ? 'Доступ только по ссылке'
          : 'Набор приватный: виден только вам и вашим классам');
      } catch (e) { toast(e.message, 'err'); vis.value = set.visibility; }
    };
    $$('[data-say]', app).forEach((b) => (b.onclick = () => {
      const c = set.cards.find((x) => x.id === Number(b.closest('.term-row').dataset.id));
      sayTerm(c, set.termLang);
    }));
    $$('[data-star]', app).forEach((b) => (b.onclick = async () => {
      const cid = Number(b.closest('.term-row').dataset.id);
      const on = !starred.has(cid);
      on ? starred.add(cid) : starred.delete(cid);
      draw();
      try { await api(`/api/cards/${cid}/star`, { method: 'POST', body: { starred: on } }); } catch (e) { toast(e.message, 'err'); }
    }));
    $$('[data-act]', app).forEach((b) => (b.onclick = () => actions[b.dataset.act]()));
  }

  const actions = {
    async 'star-hard'() {
      const ids = hardTerms().map((c) => c.id).filter((cid) => !starred.has(cid));
      try {
        for (const cid of ids) await api(`/api/cards/${cid}/star`, { method: 'POST', body: { starred: true } });
        ids.forEach((cid) => starred.add(cid));
        toast(ids.length ? 'Трудные термины добавлены в избранное' : 'Они уже в избранном');
        draw();
      } catch (e) { toast(e.message, 'err'); }
    },
    async copy() {
      try { const r = await api(`/api/sets/${set.id}/copy`, { method: 'POST' }); toast('Набор скопирован в вашу библиотеку'); go(`#/sets/${r.id}/edit`); }
      catch (e) { toast(e.message, 'err'); }
    },
    async add() {
      const d = await api(`/api/sets/${set.id}/containers`);
      modal(`<h2>Добавить в папку или класс</h2>
        <h3>Папки</h3><div class="check-list">${d.folders.map((f) => `<label><input type="checkbox" data-folder="${f.id}" ${f.has ? 'checked' : ''}> ${ic('folder')} ${esc(f.name)}</label>`).join('') || '<p class="muted">Нет папок</p>'}</div>
        <button class="btn small" data-new>+ Новая папка</button>
        <h3>Классы (где вы преподаватель)</h3><div class="check-list">${d.classes.map((c) => `<label><input type="checkbox" data-class="${c.id}" ${c.has ? 'checked' : ''}> ${ic('cap')} ${esc(c.name)}</label>`).join('') || '<p class="muted">Нет классов</p>'}</div>`,
      (root, close) => {
        $$('[data-folder]', root).forEach((i) => (i.onchange = () =>
          api(`/api/folders/${i.dataset.folder}/sets`, { method: 'POST', body: { setId: set.id, remove: !i.checked } }).then(() => toast(i.checked ? 'Добавлено в папку' : 'Убрано из папки'))));
        $$('[data-class]', root).forEach((i) => (i.onchange = () =>
          api(`/api/classes/${i.dataset.class}/sets`, { method: 'POST', body: { setId: set.id, remove: !i.checked } }).then(() => toast(i.checked ? 'Добавлено в класс' : 'Убрано из класса'))));
        $('[data-new]', root).onclick = async () => {
          close();
          const v = await promptDialog('Новая папка', [{ name: 'name', label: 'Название' }], 'Создать');
          if (!v) return;
          const r = await api('/api/folders', { method: 'POST', body: v });
          await api(`/api/folders/${r.id}/sets`, { method: 'POST', body: { setId: set.id } });
          toast('Папка создана, набор добавлен');
        };
      });
    },
    share() {
      const url = `${location.origin}/#/sets/${set.id}`;
      const hint = set.visibility === 'private'
        ? '<p class="warn">Набор приватный: по ссылке его увидите только вы и участники классов, куда он добавлен. Чтобы открыть набор другим — смените доступ в списке действий выше.</p>'
        : set.visibility === 'unlisted'
          ? '<p class="muted">Набор откроется по ссылке, но не появится в поиске и профилях.</p>'
          : '<p class="muted">Набор публичный: он виден в поиске и в профиле.</p>';
      modal(`<h2>Поделиться набором</h2>${hint}
        <div class="row"><input readonly value="${esc(url)}" class="grow"><button class="btn primary" data-copy>Копировать</button></div>`, (root) => {
        $('[data-copy]', root).onclick = () => copyText(url).then((ok) => toast(ok ? 'Ссылка скопирована' : 'Не удалось скопировать', ok ? '' : 'err'));
      });
    },
    export() { exportDialog(set); },
    print() { printSet(set); },
    async delete() {
      if (!(await confirmDialog(`Удалить набор «${set.title}»? Это действие нельзя отменить.`))) return;
      await api(`/api/sets/${set.id}`, { method: 'DELETE' });
      toast('Набор удалён');
      go('#/library');
    },
    async reset() {
      if (!(await confirmDialog('Сбросить весь прогресс по этому набору?', 'Сбросить'))) return;
      await api(`/api/sets/${set.id}/progress`, { method: 'DELETE' });
      set.progress = {};
      draw();
    },
    async 'star-all'() {
      const on = starred.size !== set.cards.length;
      await api(`/api/sets/${set.id}/stars`, { method: 'POST', body: { starred: on } });
      starred.clear();
      if (on) set.cards.forEach((c) => starred.add(c.id));
      draw();
    },
  };

  draw();
}

function exportDialog(set) {
  modal(`<h2>Экспорт</h2>
    <div class="row wrap">
      <label class="field"><span>Между термином и определением</span><select data-t><option value="\\t">Табуляция</option><option value=",">Запятая</option><option value=" - ">Тире</option><option value="custom">Другое…</option></select></label>
      <input data-tc placeholder="свой разделитель" hidden>
      <label class="field"><span>Между карточками</span><select data-r><option value="\\n">Новая строка</option><option value=";">Точка с запятой</option><option value="\\n\\n">Пустая строка</option><option value="custom">Другое…</option></select></label>
      <input data-rc placeholder="свой разделитель" hidden>
    </div>
    <textarea data-out rows="12" readonly></textarea>
    <p class="muted">Формат «термин⇥определение» понимают и Quizlet, и Knowt: скопируйте текст и вставьте его в редактор карточек этих сервисов, чтобы перенести набор.</p>
    <div class="row end"><button class="btn" data-dl>Скачать файл</button><button class="btn primary" data-copy>Копировать текст</button></div>`, (root) => {
    const t = $('[data-t]', root), r = $('[data-r]', root), tc = $('[data-tc]', root), rc = $('[data-rc]', root);
    const val = () => ({
      term: t.value === 'custom' ? tc.value : t.value,
      row: r.value === 'custom' ? rc.value : r.value,
    });
    const refresh = async () => {
      tc.hidden = t.value !== 'custom';
      rc.hidden = r.value !== 'custom';
      const v = val();
      const d = await api(`/api/sets/${set.id}/export?term=${encodeURIComponent(v.term)}&row=${encodeURIComponent(v.row)}`);
      $('[data-out]', root).value = d.text;
    };
    [t, r, tc, rc].forEach((x) => (x.oninput = refresh));
    $('[data-copy]', root).onclick = () => copyText($('[data-out]', root).value).then((ok) => toast(ok ? 'Скопировано' : 'Не удалось скопировать', ok ? '' : 'err'));
    $('[data-dl]', root).onclick = () => {
      const v = val();
      location.href = `/api/sets/${set.id}/export?download=1&term=${encodeURIComponent(v.term)}&row=${encodeURIComponent(v.row)}`;
    };
    refresh();
  }, { wide: true });
}

function printSet(set) {
  const w = window.open('', '_blank');
  if (!w) return toast('Разрешите всплывающие окна для печати', 'err');
  w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(set.title)}</title>
    <style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}td{border:1px solid #ccc;padding:8px;vertical-align:top;width:50%}img{max-height:80px}</style>
    <h1>${esc(set.title)}</h1><table>${set.cards.map((c) => `<tr><td>${rich(c.term)}</td><td>${rich(c.definition)}${img(c.image, '')}</td></tr>`).join('')}</table>
    <script>onload=()=>print()<\/script>`);
  w.document.close();
}

/* ============================================================ редактор */

export async function renderEditor(app, route, id) {
  if (!state.user) return needLogin(app);
  let data;
  if (id) {
    const s = await api(`/api/sets/${id}`);
    if (!s.isOwner) { app.innerHTML = '<p class="empty">Редактировать может только автор.</p>'; return; }
    data = { title: s.title, description: s.description, visibility: s.visibility, termLang: s.termLang, defLang: s.defLang, sourceUrl: s.sourceUrl,
      diagram: s.diagram || '', cards: s.cards.map((c) => ({ ...c })) };
  } else {
    data = { title: '', description: '', visibility: 'public', termLang: '', defLang: '', sourceUrl: '', diagram: '', cards: [] };
    if (route.query.get('draft')) {
      try {
        const d = JSON.parse(sessionStorage.getItem('flashy:draft') || 'null');
        if (d) Object.assign(data, d, { cards: (d.cards || []).map((c) => ({ term: c.term || '', definition: c.definition || '', image: c.image || '' })) });
      } catch { /* ignore */ }
      sessionStorage.removeItem('flashy:draft');
    }
    if (!data.cards.length) data.cards = Array.from({ length: 5 }, () => ({ term: '', definition: '', image: '' }));
  }
  const folderId = route.query.get('folder');
  let dirty = false;
  const langOpts = (v) => LANGS.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');

  app.innerHTML = `<div class="page-head sticky-head"><h1>${id ? 'Редактирование набора' : 'Новый набор'}</h1>
      <div class="row">${id ? `<a class="btn ghost" href="#/sets/${id}">Отмена</a>` : ''}<button class="btn primary" data-save>${id ? 'Сохранить' : 'Создать'}</button></div></div>
    <div class="editor-meta">
      <input class="title-input" name="title" placeholder="Название, например «Биология, глава 3»" value="${esc(data.title)}">
      <textarea name="description" rows="2" placeholder="Описание (необязательно)">${esc(data.description)}</textarea>
      <div class="row wrap">
        <label class="field inline"><span>Доступ</span><select name="visibility">
          <option value="public" ${data.visibility === 'public' ? 'selected' : ''}>Всем</option>
          <option value="unlisted" ${data.visibility === 'unlisted' ? 'selected' : ''}>По ссылке</option>
          <option value="private" ${data.visibility === 'private' ? 'selected' : ''}>Только мне (и моим классам)</option></select></label>
        <label class="field inline"><span>Язык терминов</span><select name="termLang">${langOpts(data.termLang)}</select></label>
        <label class="field inline"><span>Язык определений</span><select name="defLang">${langOpts(data.defLang)}</select></label>
      </div>
      <div class="row wrap">
        <button class="btn" data-import>⤓ Импорт (текст / Quizlet)</button>
        <button class="btn" data-swap>⇄ Поменять термины и определения</button>
        <button class="btn ghost" data-clean>Удалить пустые</button>
        ${state.ai ? '<button class="btn" data-ai>' + ic('sparkle') + ' Карточки из конспекта</button>' : ''}
        <button class="btn" data-diagram>${ic('map')} ${data.diagram ? 'Заменить диаграмму' : 'Добавить диаграмму'}</button>
      </div>
      <div class="diagram-edit"></div>
    </div>
    <div class="fmt-bar" role="toolbar" aria-label="Оформление текста">
      <button type="button" class="fmt" data-fmt="**" title="Жирный (Ctrl+B)"><b>Ж</b></button>
      <button type="button" class="fmt" data-fmt="*" title="Курсив (Ctrl+I)"><i>К</i></button>
      <button type="button" class="fmt" data-fmt="__" title="Подчёркнутый (Ctrl+U)"><u>П</u></button>
      <button type="button" class="fmt" data-fmt="==" title="Выделение (Ctrl+Shift+H)"><mark>В</mark></button>
      <span class="muted small-text">Выделите текст в карточке и нажмите кнопку</span>
    </div>
    <div class="card-editor"></div>
    <button class="add-card" data-add>+ Добавить карточку</button>
    <div class="row end"><button class="btn primary big" data-save>${id ? 'Сохранить' : 'Создать'}</button></div>`;

  const list = $('.card-editor', app);
  const drawCards = () => {
    list.innerHTML = data.cards.map((c, i) => `<div class="edit-card" data-i="${i}">
      <div class="edit-card-head"><span class="num">${i + 1}</span>
        <div class="row">${data.diagram ? (c.dx != null
          ? `<button class="icon on" data-pin-card title="Переставить точку на диаграмме">${ic('pin')}</button><button class="icon" data-unpin title="Убрать точку">✕</button>`
          : `<button class="icon ${pinning === i ? 'on' : ''}" data-pin-card title="Отметить на диаграмме">${ic('pin')}</button>`) : ''}
        ${c.audio
          ? '<button class="icon" data-play title="Прослушать запись">' + ic('play') + '</button><button class="icon" data-rmaudio title="Удалить запись">' + ic('mute') + '</button>'
          : '<button class="icon" data-audio title="Записать произношение термина">' + ic('mic') + '</button>'}
        <button class="icon" data-up title="Вверх">↑</button><button class="icon" data-down title="Вниз">↓</button>
        <button class="icon" data-del title="Удалить">${ic('trash')}</button></div></div>
      <div class="edit-card-body">
        <label><textarea rows="1" data-f="term" placeholder="Термин">${esc(c.term)}</textarea><small>ТЕРМИН</small></label>
        <label><textarea rows="1" data-f="definition" placeholder="Определение">${esc(c.definition)}</textarea><small>ОПРЕДЕЛЕНИЕ</small></label>
        <label class="ex-field"><textarea rows="1" data-f="example" placeholder="Пример употребления (необязательно)">${esc(c.example || '')}</textarea><small>ПРИМЕР</small></label>
        <div class="img-slot">${c.image ? `<img src="${esc(c.image)}" referrerpolicy="no-referrer" alt=""><button class="icon" data-rmimg title="Убрать картинку">×</button>`
          : '<button class="icon" data-img title="Добавить изображение">' + ic('image') + '</button>'}</div>
      </div></div>`).join('');
    $$('textarea', list).forEach(autosize);
    drawDiagram();
  };

  // Диаграмма: картинка набора, на которой отмечаются карточки.
  let pinning = null;
  const dEdit = $('.diagram-edit', app);
  function drawDiagram() {
    const btn = $('[data-diagram]', app);
    if (btn) btn.innerHTML = `${ic('map')} ${data.diagram ? 'Заменить диаграмму' : 'Добавить диаграмму'}`;
    if (!data.diagram) { dEdit.innerHTML = ''; return; }
    const pins = data.cards.map((c, i) => ({ c, i })).filter(({ c }) => c.dx != null)
      .map(({ c, i }) => ({ key: i, x: c.dx, y: c.dy, label: i + 1, title: plain(c.term), cls: pinning === i ? 'active' : '' }));
    const target = pinning != null && data.cards[pinning];
    dEdit.innerHTML = `<div class="row wrap diagram-hint">${target
        ? `<b>Нажмите на картинку, чтобы отметить карточку ${pinning + 1}${target.term.trim() ? ` «${esc(plain(target.term))}»` : ''}</b><button class="btn small ghost" data-pin-cancel>Отмена</button>`
        : '<span class="muted">Нажмите ' + ic('pin') + ' у карточки, затем место на картинке. Точки нумеруются как карточки.</span>'}
        <button class="btn small danger-ghost" data-diagram-rm>Убрать диаграмму</button></div>
      ${diagramHtml(data.diagram, pins, target ? 'placing' : '')}`;
    const fig = $('.diagram', dEdit);
    fig.onclick = (e) => {
      const pin = e.target.closest('[data-pin]');
      if (pinning == null) {
        if (pin) { pinning = Number(pin.dataset.pin); drawCards(); }
        return;
      }
      const r = $('img', fig).getBoundingClientRect();
      const c = data.cards[pinning];
      c.dx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      c.dy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      pinning = null;
      dirty = true;
      editState.dirty = true;
      drawCards();
    };
    const cancel = $('[data-pin-cancel]', dEdit);
    if (cancel) cancel.onclick = () => { pinning = null; drawCards(); };
    $('[data-diagram-rm]', dEdit).onclick = async () => {
      if (!(await confirmDialog('Убрать диаграмму и все точки на ней?', 'Убрать'))) return;
      data.diagram = '';
      data.cards.forEach((c) => { c.dx = c.dy = null; });
      pinning = null;
      dirty = true;
      editState.dirty = true;
      drawCards();
    };
  }
  const aiBtn = $('[data-ai]', app);
  if (aiBtn) aiBtn.onclick = () => aiCardsDialog((res) => {
    data.cards = data.cards.filter((c) => c.term.trim() || c.definition.trim() || c.image || c.audio).concat(res.cards.map((c) => ({ ...c, image: '', audio: '' })));
    if (!data.title.trim() && res.title) { data.title = res.title; meta('title').value = res.title; }
    dirty = true;
    editState.dirty = true;
    drawCards();
    toast(`Добавлено ${termsWord(res.cards.length)}. Проверьте их перед сохранением.`);
  });
  $('[data-diagram]', app).onclick = () => imageDialog((url) => { data.diagram = url; dirty = true; editState.dirty = true; drawCards(); dEdit.scrollIntoView({ behavior: 'smooth' }); });
  drawCards();

  const meta = (n) => $(`[name=${n}]`, app);
  ['title', 'description', 'visibility', 'termLang', 'defLang'].forEach((n) => (meta(n).oninput = () => { data[n] = meta(n).value; dirty = true; editState.dirty = true; }));

  list.addEventListener('input', (e) => {
    const ta = e.target.closest('textarea[data-f]');
    if (!ta) return;
    data.cards[Number(ta.closest('.edit-card').dataset.i)][ta.dataset.f] = ta.value;
    autosize(ta);
    dirty = true;
    editState.dirty = true;
  });
  list.addEventListener('keydown', (e) => {
    // Tab в последнем определении — новая карточка, как в оригинале.
    const ta = e.target.closest('textarea[data-f="definition"]');
    if (e.key === 'Tab' && !e.shiftKey && ta && Number(ta.closest('.edit-card').dataset.i) === data.cards.length - 1) {
      e.preventDefault();
      addCard();
    }
  });
  list.addEventListener('click', async (e) => {
    const card = e.target.closest('.edit-card');
    if (!card) return;
    const i = Number(card.dataset.i);
    if (e.target.closest('[data-del]')) { data.cards.splice(i, 1); dirty = true; editState.dirty = true; drawCards(); }
    else if (e.target.closest('[data-up]') && i > 0) { [data.cards[i - 1], data.cards[i]] = [data.cards[i], data.cards[i - 1]]; dirty = true; editState.dirty = true; drawCards(); }
    else if (e.target.closest('[data-down]') && i < data.cards.length - 1) { [data.cards[i + 1], data.cards[i]] = [data.cards[i], data.cards[i + 1]]; dirty = true; editState.dirty = true; drawCards(); }
    else if (e.target.closest('[data-rmimg]')) { data.cards[i].image = ''; dirty = true; editState.dirty = true; drawCards(); }
    else if (e.target.closest('[data-img]')) imageDialog((url) => { data.cards[i].image = url; dirty = true; editState.dirty = true; drawCards(); });
    else if (e.target.closest('[data-audio]')) audioDialog((url) => { data.cards[i].audio = url; dirty = true; editState.dirty = true; drawCards(); });
    else if (e.target.closest('[data-play]')) new Audio(data.cards[i].audio).play().catch((err) => toast(err.message, 'err'));
    else if (e.target.closest('[data-rmaudio]')) { data.cards[i].audio = ''; dirty = true; editState.dirty = true; drawCards(); }
    else if (e.target.closest('[data-pin-card]')) { pinning = pinning === i ? null : i; drawCards(); dEdit.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (e.target.closest('[data-unpin]')) { data.cards[i].dx = data.cards[i].dy = null; dirty = true; editState.dirty = true; drawCards(); }
  });

  // Оформление: последнее поле карточки, где стоял курсор.
  let lastField = null;
  list.addEventListener('focusin', (e) => { if (e.target.matches('textarea[data-f]')) lastField = e.target; });
  const applyFmt = (ta, mark) => {
    if (!ta || !ta.isConnected) return toast('Сначала выделите текст в карточке', 'err');
    toggleMark(ta, mark);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  $$('[data-fmt]', app).forEach((b) => {
    b.onmousedown = (e) => e.preventDefault(); // не забираем фокус у поля
    b.onclick = () => applyFmt(lastField, b.dataset.fmt);
  });
  list.addEventListener('keydown', (e) => {
    const ta = e.target.closest('textarea[data-f]');
    if (!ta || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    const mark = k === 'b' || k === 'и' ? '**' : k === 'i' || k === 'ш' ? '*' : k === 'u' || k === 'г' ? '__' : e.shiftKey && (k === 'h' || k === 'р') ? '==' : null;
    if (!mark) return;
    e.preventDefault();
    applyFmt(ta, mark);
  });

  function addCard() {
    data.cards.push({ term: '', definition: '', image: '', audio: '' });
    drawCards();
    const last = $$('.edit-card', list).pop();
    $('textarea', last).focus();
  }
  $('[data-add]', app).onclick = addCard;
  $('[data-swap]', app).onclick = () => {
    data.cards.forEach((c) => ([c.term, c.definition] = [c.definition, c.term]));
    [data.termLang, data.defLang] = [data.defLang, data.termLang];
    meta('termLang').value = data.termLang;
    meta('defLang').value = data.defLang;
    dirty = true;
    editState.dirty = true;
    drawCards();
  };
  $('[data-clean]', app).onclick = () => { data.cards = data.cards.filter((c) => c.term.trim() || c.definition.trim() || c.image || c.audio); dirty = true; editState.dirty = true; drawCards(); };
  $('[data-import]', app).onclick = () =>
    modal('<h2>Импорт карточек</h2><div data-panel></div>', (root, close) => {
      importPanel($('[data-panel]', root), (res) => {
        data.cards = data.cards.filter((c) => c.term.trim() || c.definition.trim() || c.image).concat(res.cards);
        if (!data.title && res.title) { data.title = res.title; meta('title').value = res.title; }
        if (!data.description && res.description) { data.description = res.description; meta('description').value = res.description; }
        if (res.sourceUrl) data.sourceUrl = res.sourceUrl;
        if (res.termLang && !data.termLang) { data.termLang = res.termLang.slice(0, 2); meta('termLang').value = data.termLang; }
        if (res.defLang && !data.defLang) { data.defLang = res.defLang.slice(0, 2); meta('defLang').value = data.defLang; }
        dirty = true;
        drawCards();
        close();
        toast(`Добавлено: ${termsWord(res.cards.length)}`);
      }, 'Добавить в набор');
    }, { wide: true });

  $$('[data-save]', app).forEach((b) => (b.onclick = async () => {
    const body = { ...data, cards: data.cards.filter((c) => c.term.trim() || c.definition.trim() || c.image), folderId };
    if (!LANGS.some(([k]) => k === body.termLang)) body.termLang = '';
    if (!LANGS.some(([k]) => k === body.defLang)) body.defLang = '';
    try {
      const r = await api(id ? `/api/sets/${id}` : '/api/sets', { method: id ? 'PUT' : 'POST', body });
      dirty = false;
      editState.dirty = false;
      toast(id ? 'Сохранено' : 'Набор создан');
      go(`#/sets/${r.id}`);
    } catch (e) { toast(e.message, 'err'); }
  }));

  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  return () => { window.removeEventListener('beforeunload', beforeUnload); editState.dirty = false; };
}

function autosize(ta) {
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

/** ИИ: карточки из конспекта — с предпросмотром, ничего не сохраняется до «Добавить». */
function aiCardsDialog(onAdd) {
  modal(`<h2>${ic('sparkle')} Карточки из конспекта</h2>
    <p class="muted small-text">Вставьте конспект, параграф учебника или список слов. ИИ выделит термины и определения, а вы проверите их перед добавлением.</p>
    <textarea data-text rows="10" placeholder="Например: Фотосинтез: процесс, при котором растения…"></textarea>
    <div class="row wrap">
      <label class="field inline"><span>Сколько карточек</span><select data-count><option value="0">Сколько найдётся</option>${[5, 10, 15, 20, 30, 50].map((n) => `<option value="${n}">${n}</option>`).join('')}</select></label>
      <label class="field inline grow"><span>Пожелание (необязательно)</span><input data-hint placeholder="Например: термины на английском, определения на русском"></label>
    </div>
    <div class="row end"><span class="muted small-text" data-st></span><button class="btn primary" data-go>Сгенерировать</button></div>
    <div data-preview></div>`, (root, close) => {
    const go = $('[data-go]', root), st = $('[data-st]', root), pv = $('[data-preview]', root);
    go.onclick = async () => {
      const text = $('[data-text]', root).value;
      if (text.trim().length < 20) return toast('Вставьте конспект: хотя бы пару предложений', 'err');
      go.disabled = true;
      st.textContent = 'ИИ читает конспект… обычно это 10–40 секунд';
      pv.innerHTML = '';
      try {
        const res = await api('/api/ai/cards', { method: 'POST', body: { text, count: Number($('[data-count]', root).value), hint: $('[data-hint]', root).value } });
        st.textContent = '';
        if (!res.cards.length) { pv.innerHTML = '<p class="empty">ИИ не нашёл в тексте терминов. Попробуйте другой фрагмент.</p>'; return; }
        pv.innerHTML = `<h3>${res.title ? esc(res.title) + ' · ' : ''}${termsWord(res.cards.length)}</h3>
          <div class="term-list compact left">${res.cards.map((c) => `<div class="term-row"><div class="t-term">${rich(c.term)}</div><div class="t-def">${rich(c.definition)}</div></div>`).join('')}</div>
          <div class="row end"><button class="btn primary" data-ai-add>Добавить в набор</button></div>`;
        $('[data-ai-add]', pv).onclick = () => { onAdd(res); close(); };
      } catch (e) {
        st.textContent = '';
        toast(e.message, 'err');
      } finally {
        go.disabled = false;
      }
    };
  }, { wide: true });
}

/** Оборачивает выделение в разметку оформления или снимает её, если она уже есть. */
function toggleMark(ta, mark) {
  const v = ta.value;
  let s = ta.selectionStart, e = ta.selectionEnd;
  // Без выделения берём слово под курсором.
  if (s === e) {
    while (s > 0 && /\S/.test(v[s - 1])) s--;
    while (e < v.length && /\S/.test(v[e])) e++;
  }
  const n = mark.length;
  const inner = v.slice(s, e);
  if (v.slice(s - n, s) === mark && v.slice(e, e + n) === mark) {
    ta.value = v.slice(0, s - n) + inner + v.slice(e + n);
    ta.setSelectionRange(s - n, e - n);
  } else if (inner.length > 2 * n && inner.startsWith(mark) && inner.endsWith(mark)) {
    ta.value = v.slice(0, s) + inner.slice(n, -n) + v.slice(e);
    ta.setSelectionRange(s, e - 2 * n);
  } else {
    ta.value = v.slice(0, s) + mark + inner + mark + v.slice(e);
    ta.setSelectionRange(s + n, e + n);
  }
  ta.focus();
}

/** Запись произношения с микрофона или загрузка аудиофайла. */
function audioDialog(onUrl) {
  const canRecord = !!(navigator.mediaDevices && window.MediaRecorder);
  let rec = null, stream = null, blob = null;
  modal(`<h2>Произношение термина</h2>
    ${canRecord ? `<div class="row"><button class="btn" data-rec>● Записать</button><span class="muted" data-st></span></div>` : '<p class="muted">Запись в этом браузере недоступна.</p>'}
    <audio controls hidden data-prev></audio>
    <p class="muted">или загрузите файл (MP3, M4A, OGG, WEBM, WAV, до 5 МБ)</p>
    <input type="file" accept="audio/*" data-file>
    <div class="row end"><button class="btn primary" data-ok disabled>Сохранить</button></div>`, (root, close) => {
    const prev = $('[data-prev]', root), ok = $('[data-ok]', root), st = $('[data-st]', root);
    const setBlob = (b) => {
      blob = b;
      prev.src = URL.createObjectURL(b);
      prev.hidden = false;
      ok.disabled = false;
    };
    const stopStream = () => stream && stream.getTracks().forEach((t) => t.stop());
    new MutationObserver((_, obs) => { if (!root.isConnected) { obs.disconnect(); if (rec && rec.state === 'recording') rec.stop(); stopStream(); } })
      .observe(document.body, { childList: true });
    const btn = $('[data-rec]', root);
    if (btn) btn.onclick = async () => {
      if (rec && rec.state === 'recording') { rec.stop(); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch { return toast('Нет доступа к микрофону', 'err'); }
      const chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stopStream();
        btn.textContent = '● Записать заново';
        st.textContent = '';
        setBlob(new Blob(chunks, { type: (rec.mimeType || 'audio/webm').split(';')[0] }));
      };
      rec.start();
      btn.textContent = '■ Остановить';
      st.textContent = 'Идёт запись…';
      setTimeout(() => rec && rec.state === 'recording' && rec.stop(), 15000);
    };
    $('[data-file]', root).onchange = (e) => e.target.files[0] && setBlob(e.target.files[0]);
    ok.onclick = async () => {
      if (!blob) return;
      ok.disabled = true;
      try { const r = await api('/api/upload', { method: 'POST', body: blob }); onUrl(r.url); close(); }
      catch (err) { toast(err.message, 'err'); ok.disabled = false; }
    };
  });
}

function imageDialog(onUrl) {
  modal(`<h2>Изображение</h2>
    <label class="field"><span>Ссылка на картинку</span><input data-url placeholder="https://…"></label>
    <p class="muted">или</p><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" data-file>
    <div class="row end"><button class="btn primary" data-ok>Готово</button></div>`, (root, close) => {
    $('[data-ok]', root).onclick = () => {
      const u = $('[data-url]', root).value.trim();
      if (/^https?:\/\//i.test(u)) { onUrl(u); close(); } else toast('Введите ссылку, начинающуюся с http(s)://', 'err');
    };
    $('[data-file]', root).onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { const r = await api('/api/upload', { method: 'POST', body: f }); onUrl(r.url); close(); } catch (err) { toast(err.message, 'err'); }
    };
  });
}

/* ============================================================== импорт */

/**
 * Панель импорта (используется на странице импорта и в редакторе).
 * onResult({title, description, cards, sourceUrl, termLang, defLang})
 * initialUrl — ссылка, подставляемая в поле «По ссылке» (например, от букмарклета Knowt).
 */
export function importPanel(root, onResult, actionLabel = 'Создать набор', initialUrl = '') {
  const bookmarklet = buildBookmarklet();
  const knowtBookmarklet = buildKnowtBookmarklet();
  root.innerHTML = `<nav class="tabs small">
      <a href="#" data-tab="link" class="active">${ic('link')} По ссылке</a><a href="#" data-tab="text">${ic('clipboard')} Вставить текст</a>
      <a href="#" data-tab="bm">${ic('bookmark')} Букмарклет</a><a href="#" data-tab="html">${ic('file')} HTML-файл</a></nav>
    <section data-pane="link">
      <p class="muted">Вставьте ссылку на набор Quizlet (<code>https://quizlet.com/ru/123456789/…</code>)
      или Knowt (<code>https://knowt.com/flashcards/…</code>).
      Набор не сохраняется сразу: сначала вы увидите карточки и сможете их отредактировать.</p>
      <div class="row"><input class="grow" data-url placeholder="https://quizlet.com/… или https://knowt.com/flashcards/…"><button class="btn primary" data-fetch>Загрузить</button></div>
      <p class="error" data-err hidden></p>
    </section>
    <section data-pane="text" hidden>
      <p class="muted">В Quizlet откройте набор → «…» → <b>Экспорт</b> → «Копировать текст» и вставьте сюда.
      Подходит и текст из Word, Excel или Google Таблиц.</p>
      <textarea data-text rows="9" placeholder="Слово 1&#9;Определение 1&#10;Слово 2&#9;Определение 2"></textarea>
      <div class="row wrap">
        <label class="field inline"><span>Между термином и определением</span><select data-ts>
          <option value="auto">Автоопределение</option><option value="tab">Табуляция</option><option value="comma">Запятая</option><option value="dash">Тире ( - )</option><option value="custom">Другое…</option></select></label>
        <input data-tsc placeholder="разделитель" hidden size="6">
        <label class="field inline"><span>Между карточками</span><select data-rs>
          <option value="newline">Новая строка</option><option value="semicolon">Точка с запятой</option><option value="blank">Пустая строка</option><option value="custom">Другое…</option></select></label>
        <input data-rsc placeholder="разделитель" hidden size="6">
      </div>
    </section>
    <section data-pane="bm" hidden>
      <p>Самый надёжный способ: закладка выполняется в вашем браузере, поэтому защита сервисов от ботов ей не мешает.</p>
      <h3>Quizlet: карточки собираются прямо в браузере</h3>
      <ol><li>Перетащите кнопку на панель закладок: <a class="btn bm" href="${esc(bookmarklet)}" onclick="event.preventDefault();alert('Перетащите эту кнопку на панель закладок браузера')">⤓ В Flashy (Quizlet)</a></li>
        <li>Откройте нужный набор на quizlet.com.</li>
        <li>Нажмите закладку, и откроется новая вкладка с готовыми карточками.</li></ol>
      <details><summary>Не получается перетащить (например, на телефоне)?</summary>
        <p class="muted">Создайте любую закладку и замените её адрес этим кодом:</p>
        <textarea readonly rows="4" data-bmcode>${esc(bookmarklet)}</textarea>
        <button class="btn small" data-bmcopy>Копировать код</button></details>
      <h3>Knowt: закладка передаёт ссылку набора</h3>
      <ol><li>Перетащите кнопку на панель закладок: <a class="btn bm" href="${esc(knowtBookmarklet)}" onclick="event.preventDefault();alert('Перетащите эту кнопку на панель закладок браузера')">⤓ В Flashy (Knowt)</a></li>
        <li>Откройте набор на knowt.com и нажмите закладку.</li></ol>
      <details><summary>Код закладки Knowt</summary>
        <textarea readonly rows="3" data-kbmcode>${esc(knowtBookmarklet)}</textarea>
        <button class="btn small" data-kbmcopy>Копировать код</button></details>
    </section>
    <section data-pane="html" hidden>
      <p class="muted">Если сервис не отдаёт страницу серверу: откройте набор в браузере, нажмите <b>Ctrl+S</b>
        («Сохранить страницу как…») и загрузите полученный .html-файл. Подходит сохранённая страница Quizlet или Knowt.</p>
      <input type="file" accept=".html,.htm,text/html" data-htmlfile>
      <p class="error" data-err2 hidden></p>
    </section>
    <div data-preview></div>`;

  let result = null;
  const tabs = $$('[data-tab]', root);
  tabs.forEach((t) => (t.onclick = (e) => {
    e.preventDefault();
    tabs.forEach((x) => x.classList.toggle('active', x === t));
    $$('[data-pane]', root).forEach((p) => (p.hidden = p.dataset.pane !== t.dataset.tab));
    showPreview(t.dataset.tab === 'text' ? textResult() : null);
  }));

  function showPreview(res) {
    result = res;
    const pv = $('[data-preview]', root);
    if (!res || !res.cards.length) { pv.innerHTML = ''; return; }
    pv.innerHTML = `<div class="preview">
      <div class="row"><b>${res.title ? esc(res.title) + ' · ' : ''}${termsWord(res.cards.length)}</b>
        <button class="btn primary" data-use>${esc(actionLabel)}</button></div>
      <div class="term-list compact">${res.cards.slice(0, 50).map((c) => `<div class="term-row"><div class="t-term">${rich(c.term)}</div><div class="t-def">${rich(c.definition)}${img(c.image, 'thumb')}</div></div>`).join('')}</div>
      ${res.cards.length > 50 ? `<p class="muted">…и ещё ${res.cards.length - 50}</p>` : ''}</div>`;
    $('[data-use]', pv).onclick = () => onResult(result);
  }

  // --- по ссылке (Quizlet и Knowt — сервис определяется по домену)
  const fetchBtn = $('[data-fetch]', root);
  const urlInput = $('[data-url]', root);
  const doFetch = async () => {
    const err = $('[data-err]', root);
    err.hidden = true;
    fetchBtn.disabled = true;
    fetchBtn.textContent = 'Загрузка…';
    try {
      const endpoint = /knowt\.com/i.test(urlInput.value) ? '/api/import/knowt' : '/api/import/quizlet';
      const r = await api(endpoint, { method: 'POST', body: { url: urlInput.value } });
      showPreview(r);
    } catch (e) {
      showPreview(null);
      err.innerHTML = esc(e.message) + (e.code === 'BLOCKED' || e.code === 'NETWORK' || e.code === 'NOT_FOUND'
        ? '<br>Попробуйте <a href="#" data-goto="bm">букмарклет</a>, <a href="#" data-goto="text">вставку текста</a> или <a href="#" data-goto="html">HTML-файл</a>.' : '');
      err.hidden = false;
      $$('[data-goto]', err).forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); tabs.find((t) => t.dataset.tab === a.dataset.goto).click(); }));
    } finally {
      fetchBtn.disabled = false;
      fetchBtn.textContent = 'Загрузить';
    }
  };
  fetchBtn.onclick = doFetch;
  urlInput.onkeydown = (e) => e.key === 'Enter' && doFetch();
  if (initialUrl) {
    urlInput.value = initialUrl;
    doFetch();
  }

  // --- текст
  const ts = $('[data-ts]', root), rs = $('[data-rs]', root), tsc = $('[data-tsc]', root), rsc = $('[data-rsc]', root);
  function textResult() {
    tsc.hidden = ts.value !== 'custom';
    rsc.hidden = rs.value !== 'custom';
    const cards = parseImportText($('[data-text]', root).value, ts.value === 'custom' ? tsc.value : ts.value, rs.value === 'custom' ? rsc.value : rs.value);
    return { title: '', description: '', cards: cards.map((c) => ({ ...c, image: '' })) };
  }
  [$('[data-text]', root), ts, rs, tsc, rsc].forEach((el) => (el.oninput = () => showPreview(textResult())));

  // --- букмарклет
  $('[data-bmcopy]', root).onclick = () => copyText(bookmarklet).then(() => toast('Код скопирован'));
  $('[data-kbmcopy]', root).onclick = () => copyText(knowtBookmarklet).then(() => toast('Код скопирован'));

  // --- HTML (Quizlet и Knowt — определяется по содержимому файла)
  $('[data-htmlfile]', root).onchange = async (e) => {
    const f = e.target.files[0];
    const err = $('[data-err2]', root);
    err.hidden = true;
    if (!f) return;
    try {
      const html = await f.text();
      const isKnowt = /knowt\.com|serverFlashcardSet/i.test(html);
      showPreview(await api(isKnowt ? '/api/import/knowt-html' : '/api/import/quizlet-html', { method: 'POST', body: { html } }));
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  };
}

/** Закладка для Knowt: передаёт адрес набора — дальше сервер загружает карточки сам. */
export function buildKnowtBookmarklet() {
  const origin = location.origin;
  const code = `(async()=>{\nvar u=location.href;\nif(!/knowt\\.com$/.test(location.hostname)||!/flashcards\\//.test(u)){alert('Откройте страницу набора на knowt.com');return;}\nwindow.open(${JSON.stringify(origin)}+'/#/import?url='+encodeURIComponent(u),'_blank');\n})();`;
  return 'javascript:' + encodeURIComponent(code);
}

/** Код закладки: собирает карточки на странице Quizlet и открывает их в нашем приложении. */
export function buildBookmarklet() {
  const origin = location.origin;
  const code = `(async()=>{
var W=window.open('about:blank','_blank');
try{
var m=location.href.match(/\\/(\\d{3,})(?=[\\/?#-]|$)/);
if(!/quizlet\\.com$/.test(location.hostname)||!m){alert('Откройте страницу набора на quizlet.com');W&&W.close();return;}
var id=m[1],cards=[],tok='',tl='',dl='';
function side(s){var t='',im='',l='';(s&&s.media||[]).forEach(function(x){if(x.type===1&&!t){t=x.plainText||'';l=x.languageCode||'';}if(x.type===2&&!im&&x.url){im=x.url;}});return{t:t,im:im,l:l};}
for(var p=1;p<=40;p++){
var u='/webapi/3.4/studiable-item-documents?filters%5BstudiableContainerId%5D='+id+'&filters%5BstudiableContainerType%5D=1&perPage=500&page='+p+(tok?'&pagingToken='+encodeURIComponent(tok):'');
var r=await fetch(u,{credentials:'include'});if(!r.ok)break;
var j=await r.json();var rs=j.responses&&j.responses[0];var it=(rs&&rs.models&&rs.models.studiableItem)||[];
if(!it.length)break;
it.forEach(function(x){var sd=x.cardSides||[];var w=side(sd.find(function(s){return s.label==='word'})||sd[0]);var d=side(sd.find(function(s){return s.label==='definition'})||sd[1]);tl=tl||w.l;dl=dl||d.l;cards.push({term:w.t,definition:d.t,image:d.im||w.im});});
tok=rs.paging&&rs.paging.token;if(it.length<500||!tok)break;}
if(!cards.length){var el=document.querySelectorAll('.TermText');for(var i=0;i+1<el.length;i+=2)cards.push({term:el[i].innerText,definition:el[i+1].innerText,image:''});}
if(!cards.length){alert('Не удалось найти карточки на этой странице');W&&W.close();return;}
var h=document.querySelector('h1');
var data={title:((h&&h.innerText)||document.title).replace(/\\s*[|\\-]\\s*Quizlet.*$/i,'').trim(),sourceUrl:'https://quizlet.com/'+id+'/',termLang:tl,defLang:dl,cards:cards};
var url=${JSON.stringify(origin)}+'/#/import?data='+encodeURIComponent(JSON.stringify(data));
if(W)W.location.href=url;else location.href=url;
}catch(e){alert('Ошибка импорта: '+e.message);}
})();`;
  return 'javascript:' + encodeURIComponent(code.replace(/\n/g, ''));
}

export function renderImport(app, route) {
  // Данные от букмарклета приходят в адресе: #/import?data=...
  const raw = route.query.get('data');
  if (raw) {
    try {
      const d = JSON.parse(raw);
      sessionStorage.setItem('flashy:draft', JSON.stringify({
        title: d.title || '', description: d.description || '', sourceUrl: d.sourceUrl || '',
        termLang: (d.termLang || '').slice(0, 2), defLang: (d.defLang || '').slice(0, 2),
        cards: (d.cards || []).map((c) => ({ term: String(c.term || ''), definition: String(c.definition || ''), image: String(c.image || '') })),
      }));
      history.replaceState(null, '', '#/import');
      toast(`Получено из Quizlet: ${termsWord((d.cards || []).length)}`);
      go(state.user ? '#/create?draft=1' : '#/login?next=' + encodeURIComponent('#/create?draft=1'));
      return;
    } catch {
      toast('Не удалось прочитать данные импорта', 'err');
    }
  }
  if (!state.user) return needLogin(app);
  app.innerHTML = `<div class="page-head"><h1>Импорт из Quizlet и Knowt</h1></div><div class="import-box"></div>`;
  importPanel($('.import-box', app), (res) => {
    sessionStorage.setItem('flashy:draft', JSON.stringify({
      title: res.title || '', description: res.description || '', sourceUrl: res.sourceUrl || '',
      termLang: (res.termLang || '').slice(0, 2), defLang: (res.defLang || '').slice(0, 2), cards: res.cards,
    }));
    go('#/create?draft=1');
  }, 'Открыть в редакторе →', route.query.get('url') || '');
}

/* ================================================================ папки */

export async function renderFolder(app, route, id) {
  if (!state.user) return needLogin(app);
  const f = await api(`/api/folders/${id}`);
  app.innerHTML = `<div class="page-head"><div><h1>${ic('folder')} ${esc(f.name)}</h1>${f.description ? `<p class="muted">${rich(f.description)}</p>` : ''}</div>
    <div class="row wrap"><a class="btn primary" href="#/create?folder=${f.id}">+ Новый набор</a><button class="btn" data-add>Добавить наборы</button>
    ${f.sets.length > 1 ? '<button class="btn" data-study>Учить всё вместе</button>' : ''}
    <button class="btn ghost" data-edit>Изменить</button><button class="btn danger-ghost" data-del>Удалить</button></div></div>
    <div class="grid">${f.sets.map((s) => setTile(s, `<button class="icon rm" data-rm="${s.id}" title="Убрать из папки">×</button>`)).join('') || '<p class="empty">В папке пока нет наборов.</p>'}</div>`;

  $$('[data-rm]', app).forEach((b) => (b.onclick = async (e) => {
    e.preventDefault();
    await api(`/api/folders/${f.id}/sets`, { method: 'POST', body: { setId: Number(b.dataset.rm), remove: true } });
    renderFolder(app, route, id);
  }));
  $('[data-add]', app).onclick = async () => {
    const lib = await api('/api/library');
    const have = new Set(f.sets.map((s) => s.id));
    const all = [...lib.sets, ...lib.studied];
    modal(`<h2>Добавить наборы в папку</h2><div class="check-list">${all.map((s) => `<label><input type="checkbox" value="${s.id}" ${have.has(s.id) ? 'checked' : ''}> ${esc(s.title)} <span class="muted">· ${esc(s.author)}</span></label>`).join('') || '<p class="muted">Нет наборов</p>'}</div>
      <div class="row end"><button class="btn primary" data-ok>Готово</button></div>`, (root, close) => {
      $('[data-ok]', root).onclick = async () => {
        for (const i of $$('input[type=checkbox]', root)) {
          const sid = Number(i.value);
          if (i.checked !== have.has(sid)) await api(`/api/folders/${f.id}/sets`, { method: 'POST', body: { setId: sid, remove: !i.checked } });
        }
        close();
        renderFolder(app, route, id);
      };
    });
  };
  const st = $('[data-study]', app);
  if (st) st.onclick = async () => {
    const r = await api('/api/sets/combine', { method: 'POST', body: { setIds: f.sets.map((s) => s.id), title: `${f.name}: все наборы` } });
    toast('Создан объединённый набор для изучения');
    go(`#/sets/${r.id}`);
  };
  $('[data-edit]', app).onclick = async () => {
    const v = await promptDialog('Папка', [{ name: 'name', label: 'Название', value: f.name }, { name: 'description', label: 'Описание', value: f.description, textarea: true }]);
    if (!v) return;
    await api(`/api/folders/${f.id}`, { method: 'PUT', body: v });
    renderFolder(app, route, id);
  };
  $('[data-del]', app).onclick = async () => {
    if (!(await confirmDialog(`Удалить папку «${f.name}»? Наборы останутся в библиотеке.`))) return;
    await api(`/api/folders/${f.id}`, { method: 'DELETE' });
    go('#/library?tab=folders');
  };
}

/* ================================================================ классы */

/* ------------------------------------------------------------ задания */

const DAY_MS = 86400000;
function dueLabel(dueAt, done = false) {
  if (!dueAt) return '<span class="muted">без срока</span>';
  const d = new Date(dueAt);
  const text = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  if (done) return `<span class="muted">срок: ${text}</span>`;
  const left = dueAt - Date.now();
  if (left < 0) return `<span class="due over">просрочено · ${text}</span>`;
  if (left < 2 * DAY_MS) return `<span class="due soon">срок: ${text}</span>`;
  return `<span class="muted">срок: ${text}</span>`;
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const miniBar = (mastered, studied, total) => `<div class="progress-bar mini">
  <span class="pb-m" style="flex:${mastered}"></span><span class="pb-l" style="flex:${Math.max(0, studied - mastered)}"></span><span class="pb-n" style="flex:${Math.max(0, total - studied)}"></span></div>`;

function assignmentsHtml(c) {
  if (!c.assignments.length && !c.canManage) return '';
  const items = c.assignments.map((a) => {
    const students = a.students || [];
    const doneCount = students.filter((s) => s.done).length;
    return `<div class="assign ${!c.canManage && a.my.done ? 'done' : ''}">
      <div class="assign-head">
        <div><a class="assign-title" href="#/sets/${a.setId}">${esc(a.setTitle)}</a>
          <div class="muted small-text">${termsWord(a.termCount)} · ${dueLabel(a.dueAt, !c.canManage && a.my.done)}</div></div>
        <div class="row">${c.canManage
          ? `<span class="pill">${doneCount} / ${students.length} выполнили</span><button class="icon" data-del-assign="${a.id}" title="Удалить задание">×</button>`
          : a.my.done ? '<span class="pill">✓ выполнено</span>' : `<a class="btn small primary" href="#/sets/${a.setId}/learn">Учить</a>`}</div>
      </div>
      ${a.note ? `<p class="assign-note">${rich(a.note)}</p>` : ''}
      ${c.canManage
        ? (students.length
          ? `<details><summary>Прогресс учеников</summary><table class="assign-table"><tbody>${students
            .sort((x, y) => y.mastered - x.mastered)
            .map((s) => `<tr><td>${esc(s.username)}</td><td class="bar-cell">${miniBar(s.mastered, s.studied, a.termCount)}</td>
              <td class="num">${s.done ? '✓' : pct(s.mastered, a.termCount) + '%'}</td>
              <td class="muted small-text">${s.lastSeen ? fmtDate(s.lastSeen) : 'не начинал(а)'}</td></tr>`).join('')}</tbody></table></details>`
          : '<p class="muted small-text">В классе пока нет учеников.</p>')
        : `<div class="row">${miniBar(a.my.mastered, a.my.studied, a.termCount)}<span class="muted small-text">выучено ${a.my.mastered} из ${a.termCount}</span></div>`}
    </div>`;
  }).join('');
  return `<div class="row"><h2 class="grow">Задания</h2>${c.canManage ? '<button class="btn small primary" data-new-assign>+ Задание</button>' : ''}</div>
    ${items || '<p class="empty">Заданий пока нет. Задание: это набор, который ученики должны выучить к сроку.</p>'}`;
}

async function assignmentDialog(c, done) {
  const lib = await api('/api/library');
  const seen = new Set();
  const options = [...c.sets, ...lib.sets, ...lib.studied].filter((s) => !seen.has(s.id) && seen.add(s.id));
  if (!options.length) return toast('Сначала создайте или откройте набор', 'err');
  const tomorrow = new Date(Date.now() + 7 * DAY_MS);
  const def = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  modal(`<h2>Новое задание</h2><form>
    <label class="field"><span>Набор</span><select name="setId">${options.map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select></label>
    <label class="field"><span>Срок</span><input type="date" name="due" value="${def}"></label>
    <label class="toggle"><input type="checkbox" name="nodue"> Без срока</label>
    <label class="field"><span>Комментарий (необязательно)</span><textarea name="note" rows="2" placeholder="Например: выучить к контрольной"></textarea></label>
    <p class="muted small-text">Задание выполнено, когда ученик выучит все термины набора (в «Заучивании», «Повторении» или других режимах).</p>
    <div class="row end"><button class="btn primary">Создать</button></div></form>`, (root, close) => {
    $('form', root).onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      // Срок — конец выбранного дня по местному времени.
      const dueAt = f.get('nodue') || !f.get('due') ? null : new Date(f.get('due') + 'T23:59:59').getTime();
      try {
        await api(`/api/classes/${c.id}/assignments`, { method: 'POST', body: { setId: Number(f.get('setId')), dueAt, note: f.get('note') } });
        close();
        toast('Задание создано');
        done();
      } catch (err) { toast(err.message, 'err'); }
    };
  });
}

export async function renderClass(app, route, id) {
  if (!state.user) return needLogin(app);
  const c = await api(`/api/classes/${id}`);
  const roleName = { owner: 'владелец', teacher: 'преподаватель', member: 'ученик' };
  app.innerHTML = `<div class="page-head"><div><h1>${ic('cap')} ${esc(c.name)}</h1>${c.description ? `<p class="muted">${rich(c.description)}</p>` : ''}</div>
    <div class="row wrap">${c.canManage ? '<button class="btn" data-add>Добавить наборы</button><button class="btn ghost" data-edit>Изменить</button>' : ''}
    ${c.role === 'owner' ? '<button class="btn danger-ghost" data-del>Удалить класс</button>' : '<button class="btn ghost" data-leave>Покинуть класс</button>'}</div></div>
    ${c.canManage ? `<div class="invite">Код приглашения: <b class="code">${esc(c.join_code)}</b>
      <button class="btn small" data-copy>Копировать ссылку-приглашение</button></div>` : ''}
    <div class="two-col">
      <div>${assignmentsHtml(c)}<h2>Наборы</h2><div class="grid">${c.sets.map((s) => setTile(s, c.canManage ? `<button class="icon rm" data-rm="${s.id}" title="Убрать из класса">×</button>` : '')).join('') || '<p class="empty">Наборов пока нет.</p>'}</div></div>
      <aside><h2>Участники (${c.members.length})</h2><ul class="members">${c.members.map((m) => `<li><span>${esc(m.username)}</span><span class="muted">${roleName[m.role]}</span>
        ${c.role === 'owner' && m.role !== 'owner' ? `<select data-role="${m.id}"><option value="member" ${m.role === 'member' ? 'selected' : ''}>ученик</option><option value="teacher" ${m.role === 'teacher' ? 'selected' : ''}>преподаватель</option></select>
        <button class="icon" data-kick="${m.id}" title="Исключить">×</button>` : ''}</li>`).join('')}</ul></aside>
    </div>`;

  const reload = () => renderClass(app, route, id);
  const na = $('[data-new-assign]', app);
  if (na) na.onclick = () => assignmentDialog(c, reload);
  $$('[data-del-assign]', app).forEach((b) => (b.onclick = async () => {
    if (!(await confirmDialog('Удалить задание? Набор останется в классе.', 'Удалить'))) return;
    await api(`/api/classes/${c.id}/assignments/${b.dataset.delAssign}`, { method: 'DELETE' });
    reload();
  }));
  const cp = $('[data-copy]', app);
  if (cp) cp.onclick = () => copyText(`${location.origin}/#/join/${c.join_code}`).then((ok) => toast(ok ? 'Ссылка скопирована' : 'Не удалось скопировать', ok ? '' : 'err'));
  $$('[data-rm]', app).forEach((b) => (b.onclick = async (e) => {
    e.preventDefault();
    await api(`/api/classes/${c.id}/sets`, { method: 'POST', body: { setId: Number(b.dataset.rm), remove: true } });
    reload();
  }));
  $$('[data-role]', app).forEach((s) => (s.onchange = () => api(`/api/classes/${c.id}/members/${s.dataset.role}`, { method: 'POST', body: { role: s.value } }).then(() => toast('Роль изменена'))));
  $$('[data-kick]', app).forEach((b) => (b.onclick = async () => {
    if (!(await confirmDialog('Исключить участника из класса?', 'Исключить'))) return;
    await api(`/api/classes/${c.id}/members/${b.dataset.kick}`, { method: 'POST', body: { remove: true } });
    reload();
  }));
  const add = $('[data-add]', app);
  if (add) add.onclick = async () => {
    const lib = await api('/api/library');
    const have = new Set(c.sets.map((s) => s.id));
    modal(`<h2>Наборы класса</h2><div class="check-list">${[...lib.sets, ...lib.studied].map((s) => `<label><input type="checkbox" value="${s.id}" ${have.has(s.id) ? 'checked' : ''}> ${esc(s.title)}</label>`).join('')}</div>
      <div class="row end"><button class="btn primary" data-ok>Готово</button></div>`, (root, close) => {
      $('[data-ok]', root).onclick = async () => {
        for (const i of $$('input[type=checkbox]', root)) {
          const sid = Number(i.value);
          if (i.checked !== have.has(sid)) await api(`/api/classes/${c.id}/sets`, { method: 'POST', body: { setId: sid, remove: !i.checked } });
        }
        close();
        reload();
      };
    });
  };
  const ed = $('[data-edit]', app);
  if (ed) ed.onclick = async () => {
    const v = await promptDialog('Класс', [{ name: 'name', label: 'Название', value: c.name }, { name: 'description', label: 'Описание', value: c.description, textarea: true }]);
    if (!v) return;
    await api(`/api/classes/${c.id}`, { method: 'PUT', body: v });
    reload();
  };
  const del = $('[data-del]', app);
  if (del) del.onclick = async () => {
    if (!(await confirmDialog(`Удалить класс «${c.name}»?`))) return;
    await api(`/api/classes/${c.id}`, { method: 'DELETE' });
    go('#/library?tab=classes');
  };
  const lv = $('[data-leave]', app);
  if (lv) lv.onclick = async () => {
    if (!(await confirmDialog('Покинуть класс?', 'Покинуть'))) return;
    await api(`/api/classes/${c.id}/leave`, { method: 'POST' });
    go('#/library?tab=classes');
  };
}

export async function renderJoin(app, route, code) {
  if (!state.user) return needLogin(app);
  try {
    const r = await api('/api/classes/join', { method: 'POST', body: { code } });
    toast('Вы вступили в класс');
    go(`#/classes/${r.id}`);
  } catch (e) {
    app.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
  }
}

/* ============================================================ настройки */

/* Событие установки приложения (Chrome, Edge, Android) приходит один раз — запоминаем его. */
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });

export function renderSettings(app) {
  if (!state.user) return needLogin(app);
  app.innerHTML = `<div class="auth-box"><h1>Настройки</h1><p>Вы вошли как <b>${esc(state.user.username)}</b></p>
    <h3>Смена пароля</h3><form>
      <label class="field"><span>Текущий пароль</span><input type="password" name="oldPassword" required></label>
      <label class="field"><span>Новый пароль</span><input type="password" name="newPassword" required minlength="6"></label>
      <button class="btn primary">Сменить пароль</button></form>
    <h3>Приложение</h3>
    <p class="muted small-text">Flashy можно установить на телефон или компьютер как приложение. Открытые наборы доступны и без интернета.</p>
    <button class="btn" data-install ${installPrompt ? '' : 'hidden'}>${ic('phone')} Установить приложение</button>
    <p class="muted small-text" data-install-hint ${installPrompt ? 'hidden' : ''}>На iPhone: «Поделиться» → «На экран „Домой“». В Chrome и Edge: значок установки в адресной строке.</p>
    <hr><button class="btn danger-ghost" data-logout>Выйти из аккаунта</button></div>`;
  const inst = $('[data-install]', app);
  if (inst) inst.onclick = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    installPrompt = null;
    inst.hidden = true;
  };
  $('form', app).onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/auth/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Пароль изменён'); e.target.reset(); }
    catch (err) { toast(err.message, 'err'); }
  };
  $('[data-logout]', app).onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    // Сохранённые для офлайна данные принадлежат этому аккаунту.
    if (window.caches) await caches.delete('flashy-api').catch(() => {});
    try { localStorage.removeItem('flashy:outbox'); } catch { /* ignore */ }
    state.user = null;
    document.dispatchEvent(new Event('auth-changed'));
    go('#/');
  };
}

/* ========================================================== статистика */

const WEEKDAYS = ['Пн', '', 'Ср', '', 'Пт', '', ''];

function heatLevel(n) {
  if (!n) return 0;
  if (n < 10) return 1;
  if (n < 30) return 2;
  if (n < 60) return 3;
  return 4;
}

/** Календарь активности за последние недели: столбцы — недели, строки — дни недели (Пн…Вс). */
function heatmap(days, today, weeks = 26) {
  const map = new Map(days.map((d) => [d.day, d.answers]));
  const t = new Date(today + 'T00:00:00Z');
  const dow = (t.getUTCDay() + 6) % 7; // 0 = понедельник
  const start = new Date(t.getTime() - (dow + (weeks - 1) * 7) * 86400000);
  let cells = '';
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getTime() + (w * 7 + d) * 86400000);
      const key = day.toISOString().slice(0, 10);
      if (key > today) { cells += '<span class="hm-cell hm-future"></span>'; continue; }
      const n = map.get(key) || 0;
      const label = `${day.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}: ${n ? plural(n, 'ответ', 'ответа', 'ответов') : 'нет занятий'}`;
      cells += `<span class="hm-cell hm-${heatLevel(n)}" title="${label}" style="grid-column:${w + 2};grid-row:${d + 1}"></span>`;
    }
  }
  const labels = WEEKDAYS.map((l, i) => `<span class="hm-day" style="grid-row:${i + 1}">${l}</span>`).join('');
  return `<div class="heatmap" style="grid-template-columns: 24px repeat(${weeks}, 1fr)">${labels}${cells}</div>
    <div class="hm-legend muted">Меньше <span class="hm-cell hm-0"></span><span class="hm-cell hm-1"></span><span class="hm-cell hm-2"></span><span class="hm-cell hm-3"></span><span class="hm-cell hm-4"></span> Больше</div>`;
}

export async function renderStats(app) {
  if (!state.user) return needLogin(app);
  const d = await api('/api/stats');
  const total = d.correct + d.incorrect;
  const acc = total ? Math.round((d.correct / total) * 100) : 0;
  app.innerHTML = `<div class="page-head"><h1>${ic('chart')} Статистика</h1></div>
    <div class="stat-tiles">
      <div class="stat"><b>${d.streak}</b><span>${ic('flame')} ${plural(d.streak, 'день', 'дня', 'дней').replace(/^\d+ /, '')} подряд</span></div>
      <div class="stat"><b>${d.bestStreak}</b><span>лучшая серия</span></div>
      <div class="stat"><b>${d.activeDays}</b><span>дней с занятиями</span></div>
      <div class="stat"><b>${d.mastered}</b><span>терминов выучено</span></div>
      <div class="stat"><b>${d.learning}</b><span>ещё учу</span></div>
      <div class="stat"><b>${total ? acc + '%' : '—'}</b><span>верных ответов</span></div>
    </div>
    ${d.activeToday ? '<p class="k-text">✓ Сегодня вы уже занимались.</p>' : d.streak ? '<p class="l-text">Позанимайтесь сегодня, чтобы не прервать серию.</p>' : ''}
    <h2>Активность</h2>
    <div class="card-box">${heatmap(d.days, d.today)}</div>
    <h2>Трудные термины</h2>
    ${d.hardest.length ? `<div class="term-list">${d.hardest.map((c) => `<div class="term-row">
        <div class="t-term">${rich(c.term)}</div>
        <div class="t-def">${rich(c.definition)}<div class="muted small-text"><a href="#/sets/${c.setId}">${esc(c.setTitle)}</a> · ошибок: ${c.incorrect}, верно: ${c.correct}</div></div>
        <div></div></div>`).join('')}</div>`
      : '<p class="empty">Ошибок пока нет. Здесь появятся термины, на которых вы чаще ошибаетесь.</p>'}`;
}

/* ===================================================== готовые наборы */

const catalogTitle = (course, s) => s.title.split(' · ').pop();
/** Название набора без префикса курса: для результатов поиска, где наборы из разных уровней вперемешку. */
const catalogLongTitle = (s) => s.title.split(' · ').slice(1).join(' · ') || s.title;
/** Тема набора: название без «(1/3)», чтобы части одной темы собирались в одну кнопку. */
const topicOf = (s) => catalogTitle(null, s).replace(/\s*\(\d+\/\d+\)\s*$/, '');

/** Делит наборы уровня на темы, если это сокращает список (английский: «Дом и вещи (1/3)…» → «Дом и вещи»). */
function catalogTopics(group) {
  const map = new Map();
  for (const s of group.sets) {
    const t = topicOf(s);
    if (!map.has(t)) map.set(t, []);
    map.get(t).push(s);
  }
  const topics = [...map].map(([title, sets]) => ({ title, sets }));
  if (group.sets.length > 8 && topics.length < group.sets.length) return topics;
  // Длинный уровень без тем (HSK 5–6: «часть 1…50») делим на блоки по 10 частей.
  if (group.sets.length > 12) {
    const blocks = [];
    let word = 0;
    for (let i = 0; i < group.sets.length; i += 10) {
      const sets = group.sets.slice(i, i + 10);
      const n = sets.reduce((a, s) => a + s.count, 0);
      blocks.push({ title: `Слова ${word + 1}–${word + n}`, sets, plain: true });
      word += n;
    }
    return blocks;
  }
  return null;
}

const catHref = (course, level, topic) =>
  '#/catalog' + (course ? `?course=${encodeURIComponent(course.id)}` : '') +
  (level != null ? `&level=${level}` : '') + (topic != null ? `&topic=${encodeURIComponent(topic)}` : '');

/** Каталог готовых наборов по шагам: курс → уровень → тема → наборы. Набор создаётся в базе при первом открытии. */
export async function renderCatalog(app, route) {
  const d = await api('/api/catalog');
  if (!d.courses.length) { app.innerHTML = '<p class="empty">Каталог пока пуст.</p>'; return; }
  const course = d.courses.find((c) => c.id === route.query.get('course')) || null;
  const levelIdx = course ? Number(route.query.get('level')) : NaN;
  const group = course && Number.isInteger(levelIdx) && route.query.get('level') !== null ? course.groups[levelIdx] || null : null;
  const topics = group ? catalogTopics(group) : null;
  const topicName = group && topics ? route.query.get('topic') : null;
  const topic = topicName != null ? topics.find((t) => t.title === topicName) || null : null;
  let q = '';

  const progressOf = (sets) => {
    let total = 0, done = 0;
    for (const s of sets) {
      total += s.count;
      const id = d.opened[s.slug];
      if (id && d.mastered[id]) done += Math.min(d.mastered[id].mastered, s.count);
    }
    return total ? Math.round((100 * done) / total) : 0;
  };
  const bar = (pct) => (pct ? `<div class="cat-progress"><span style="width:${pct}%"></span></div>` : '');
  const allSets = (c) => c.groups.flatMap((g) => g.sets);

  function tile(s, title) {
    const id = d.opened[s.slug];
    const m = id && d.mastered[id];
    const pct = m ? Math.round((100 * m.mastered) / s.count) : 0;
    return `<button class="tile cat-tile" data-slug="${esc(s.slug)}">
      ${s.image ? `<img class="cat-img" src="${esc(s.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div class="tile-title">${esc(title || catalogTitle(course, s))}</div>
      <div class="cat-sample muted">${esc(s.sample.map(plain).join(' · '))}</div>
      <div class="tile-meta"><span class="pill">${termsWord(s.count)}</span>
        ${m ? `<span class="pill ${pct >= 100 ? 'ok' : ''}">${pct >= 100 ? '✓ выучено' : `выучено ${pct}%`}</span>` : ''}</div>
      ${m ? `<div class="cat-progress"><span style="width:${pct}%"></span></div>` : ''}</button>`;
  }

  /** Большая кнопка-переход на следующий шаг каталога. */
  function stepButton(href, icon, title, meta, desc, pct) {
    return `<a class="cat-step" href="${href}">
      ${icon ? `<span class="cat-step-ic">${icon}</span>` : ''}
      <span class="cat-step-body"><b>${esc(title)}</b>${desc ? `<span class="muted cat-step-desc">${esc(desc)}</span>` : ''}
        <span class="muted small-text">${esc(meta)}</span>${bar(pct)}</span>
      <span class="cat-step-arrow" aria-hidden="true">›</span></a>`;
  }

  const crumbs = [`<a href="#/catalog">Все курсы</a>`];
  if (course) crumbs.push(group ? `<a href="${catHref(course)}">${esc(course.title)}</a>` : `<span>${esc(course.title)}</span>`);
  if (group) crumbs.push(topic ? `<a href="${catHref(course, levelIdx)}">${esc(group.title)}</a>` : `<span>${esc(group.title)}</span>`);
  if (topic) crumbs.push(`<span>${esc(topic.title)}</span>`);
  const crumbsHtml = course ? `<nav class="crumbs">${crumbs.join('<span class="crumb-sep">›</span>')}</nav>` : '';

  let heading, intro = '', body, searchable = null;
  if (!course) {
    heading = 'Готовые наборы';
    intro = '<p class="muted">Выберите курс, затем уровень и тему. Наборы собраны из открытых источников: учите, копируйте к себе и меняйте как угодно.</p>';
    body = `<div class="cat-steps courses">${d.courses.map((c) => stepButton(catHref(c), courseMark(c), c.title,
      `${plural(c.groups.length, 'раздел', 'раздела', 'разделов')} · ${termsWord(c.cardCount)}`, '', progressOf(allSets(c)))).join('')}</div>
      <p class="center-text"><a class="btn ghost small" href="#/catalog/credits">Источники и лицензии</a></p>`;
  } else if (!group) {
    heading = course.title;
    intro = `<p class="muted">${esc(course.description)}</p>`;
    searchable = allSets(course);
    body = `<div class="cat-steps">${course.groups.map((g, i) => stepButton(catHref(course, i), '', g.title,
      `${plural(g.sets.length, 'набор', 'набора', 'наборов')} · ${termsWord(g.sets.reduce((a, s) => a + s.count, 0))}`, g.description, progressOf(g.sets))).join('')}</div>
      <details class="cat-sources"><summary>Откуда эти карточки</summary><ul>${course.sources.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details>`;
  } else if (topics && !topic) {
    heading = group.title;
    intro = group.description ? `<p class="muted">${esc(group.description)}</p>` : '';
    searchable = group.sets;
    body = `<div class="cat-steps">${topics.map((t) => stepButton(catHref(course, levelIdx, t.title),
      !t.plain && t.sets[0].image ? `<img src="${esc(t.sets[0].image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '', t.title,
      `${t.sets.length > 1 ? plural(t.sets.length, 'часть', 'части', 'частей') + ' · ' : ''}${termsWord(t.sets.reduce((a, s) => a + s.count, 0))}`,
      t.sets.flatMap((s) => s.sample).slice(0, 6).map(plain).join(' · '), progressOf(t.sets))).join('')}</div>`;
  } else {
    const sets = topic ? topic.sets : group.sets;
    heading = topic ? topic.title : group.title;
    intro = !topic && group.description ? `<p class="muted">${esc(group.description)}</p>` : '';
    searchable = sets.length > 8 ? sets : null;
    body = `<div class="grid">${sets.map((s) => tile(s)).join('')}</div>`;
  }

  function searchHtml() {
    const ql = q.toLowerCase();
    const found = searchable.filter((s) => s.title.toLowerCase().includes(ql) || s.sample.some((t) => plain(t).toLowerCase().includes(ql)));
    return found.length ? `<div class="grid">${found.map((s) => tile(s, catalogLongTitle(s))).join('')}</div>` : '<p class="empty">Ничего не найдено.</p>';
  }

  app.innerHTML = `${crumbsHtml}<div class="page-head"><h1>${esc(heading)}</h1></div>${intro}
    ${searchable ? '<input class="search-inline cat-search" type="search" placeholder="Найти набор или слово">' : ''}
    <div data-groups>${body}</div>`;

  if (searchable) {
    $('.cat-search', app).oninput = (e) => {
      q = e.target.value.trim();
      $('[data-groups]', app).innerHTML = q ? searchHtml() : body;
    };
  }
  $('[data-groups]', app).onclick = async (e) => {
    const t = e.target.closest('[data-slug]');
    if (!t || t.disabled) return;
    t.disabled = true;
    try {
      const { id } = await api(`/api/catalog/${t.dataset.slug}/open`, { method: 'POST' });
      go(`#/sets/${id}`);
    } catch (err) {
      toast(err.message, 'error');
      t.disabled = false;
    }
  };
}

/** Авторы и лицензии картинок и текстов каталога. */
export async function renderCatalogCredits(app) {
  const [index, credits] = await Promise.all([
    fetch('/library/index.json').then((r) => r.json()),
    fetch('/library/credits.json').then((r) => r.json()),
  ]);
  const bySet = new Map();
  for (const c of credits) {
    if (!bySet.has(c.set)) bySet.set(c.set, []);
    bySet.get(c.set).push(c);
  }
  app.innerHTML = `<div class="page-head"><h1>Источники и лицензии</h1><a class="btn ghost" href="#/catalog">← К наборам</a></div>
    ${index.courses.map((c) => `<h2>${esc(c.title)}</h2><ul>${c.sources.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`).join('')}
    <p>${esc(index.openmoji)}.</p>
    <h2>Изображения из Wikimedia Commons</h2>
    <p class="muted">Портреты, картины и фотографии в наборах по истории. Нажмите на название файла, чтобы открыть его страницу с полным описанием.</p>
    ${[...bySet].map(([set, list]) => `<details class="credits"><summary>${esc(set)} (${list.length})</summary><ul>
      ${list.map((c) => `<li><a href="${esc(c.page)}" target="_blank" rel="noopener noreferrer">${esc(c.file.replace(/_/g, ' '))}</a>
        · ${esc(c.author || 'автор не указан')}, ${esc(c.license)}</li>`).join('')}</ul></details>`).join('')}`;
}
