/*
 * Карточки курса: общий экран для китайского и английского.
 * Лицо — слово, оборот — перевод. Нажали на карточку — она перевернулась. Кнопки «Ещё учу» и «Знаю»
 * всегда внизу, карточку можно и смахнуть: влево «Ещё учу», вправо «Знаю». Каждое слово показывается один раз за проход и уходит в одну из двух стопок,
 * стопка «Ещё учу» идёт следующим проходом.
 */
import { esc, $, $$, shuffle, plural, go } from './core.js';
import { ic, dragon, confetti } from './bao.js';
import { haptic, fillBar } from './fx.js';
import { swipeable, toss, slant, still } from './swipe.js';

/**
 * o.words        слова набора, у каждого поле key
 * o.front, o.back, o.rest   разметка лица, оборота и плитки в списке «осталось выучить»
 * o.say(w, btn)  произнести, o.hush() замолчать
 * o.known(w)     слово уже в стопке «Знаю»
 * o.mark(w, ok)  запомнить ответ, o.sync(n) отправить n ответов на сервер
 * o.finish()     всё выучено: начислить опыт и вернуть экраны серии и цели (функции с разметкой)
 * o.modes(done)  разметка плиток с другими режимами (deckModes), o.noun — формы слова «слово»
 * o.home, o.again   куда выйти и как пройти ещё раз, o.beep(kind) звуки
 */
export function playDeck(app, o) {
  const words = o.words, total = words.length;
  let deck = [], learning = [], size = 0, known = 0, flipped = false, card = null, next = null, unsent = 0, hand = null;
  const noun = o.noun || ['слово', 'слова', 'слов'];
  const sync = () => { if (unsent) { o.sync(unsent); unsent = 0; } };

  /** Новый проход по списку слов. */
  function round(list) {
    deck = shuffle(list);
    size = deck.length;
    known = total - size;
    learning = [];
    document.body.classList.add('cz-playing');
    app.innerHTML = `<div class="cz-play cards">
      <div class="cz-top"><button class="cz-x" data-quit title="Выйти" aria-label="Выйти">${ic('close')}</button>
        <div class="cz-bar"><span></span></div><span class="cz-count" data-count></span></div>
      <div class="cz-fc-head"><p class="cz-label">${esc(o.title)}</p>${o.modes ? `<a class="cz-fc-modes" href="${o.home}">${ic('layers')} Режимы</a>` : ''}</div>
      <div class="cz-piles"><span class="cz-pile again" data-pile="again">${ic('replay')} Ещё учу <b>0</b></span><span class="cz-pile know" data-pile="know">Знаю <b>0</b> ${ic('check')}</span></div>
      <div class="cz-stage" data-stage data-noswipe></div>
      <div class="cz-fc-say"><button class="cz-say big" data-say aria-label="Послушать">${ic('speaker')}</button></div>
      <div class="cz-fc-btns"><button class="cz-btn bad" data-again>${ic('replay')} Ещё учу</button><button class="cz-btn ok" data-know>${ic('check')} Знаю</button></div></div>`;
    $('[data-quit]', app).onclick = () => go(o.home);
    $('[data-again]', app).onclick = () => answer(false);
    $('[data-know]', app).onclick = () => answer(true);
    $('[data-say]', app).onclick = (ev) => { if (deck.length) o.say(deck[0], ev.currentTarget); };
    piles = { again: $('[data-pile="again"]', app), know: $('[data-pile="know"]', app) };
    bindSwipe($('[data-stage]', app), $('.cz-play', app));
    card = null;
    next = null;
    show();
  }
  function counters() {
    const seen = size - deck.length;
    fillBar($('.cz-bar', app), (seen / size) * 100);
    $('[data-count]', app).textContent = `${seen}/${size}`;
    $('[data-pile="again"] b', app).textContent = learning.length;
    $('[data-pile="know"] b', app).textContent = known;
  }
  function make(w) {
    const el = document.createElement('div');
    el.className = 'cz-fc';
    el.innerHTML = `<span class="cz-fc-in">
      <span class="cz-fc-face front">${o.front(w)}<span class="cz-fc-hint">Нажмите, чтобы перевернуть, или смахните</span></span>
      <span class="cz-fc-face back">${o.back(w)}</span></span>
      <span class="cz-fc-stamp know" aria-hidden="true">${ic('check')} Знаю</span><span class="cz-fc-stamp again" aria-hidden="true">${ic('replay')} Ещё учу</span>`;
    return el;
  }
  /** Сверху текущая карточка, под ней уже лежит следующая: смахнули одну, и вторая сразу готова. */
  function show() {
    counters();
    const stage = $('[data-stage]', app), w = deck[0];
    card = next || make(w);
    card.className = 'cz-fc';
    card.style.transform = '';
    card.removeAttribute('aria-hidden');
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', 'Перевернуть карточку');
    if (!card.isConnected) stage.append(card);
    flipped = false;
    next = deck[1] ? make(deck[1]) : null;
    if (next) { next.classList.add('under'); next.setAttribute('aria-hidden', 'true'); stage.prepend(next); }
    const voice = !o.hasVoice || o.hasVoice(w);
    $('[data-say]', app).hidden = !voice;
    if (voice) o.say(w, null); else o.hush();
  }
  function flip() {
    if (!card) return;
    flipped = !flipped;
    card.classList.toggle('flipped', flipped);
  }
  /** Насколько далеко увели карточку: подпись на ней, стопка и следующая карточка отвечают сразу. */
  let piles = null, reach = 96;
  function tint(dx) {
    const k = Math.min(1, Math.abs(dx) / reach), on = k >= 1;
    if (card) {
      card.stamps ||= { know: $('.cz-fc-stamp.know', card), again: $('.cz-fc-stamp.again', card) };
      card.stamps.know.style.opacity = dx > 0 ? k : 0;
      card.stamps.again.style.opacity = dx < 0 ? k : 0;
    }
    piles.know.classList.toggle('hot', on && dx > 0);
    piles.again.classList.toggle('hot', on && dx < 0);
    if (next) next.style.transform = `translateY(${14 - 14 * k}px) scale(${0.95 + 0.05 * k})`;
  }
  /** Карточка идёт за пальцем в любую сторону, страница под ней не едет: начать можно в любом месте поля. */
  function bindSwipe(stage, play) {
    play.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    hand = swipeable(stage, {
      ready: () => !!card && deck.length > 0,
      far: () => (reach = Math.min(96, card.offsetWidth * 0.24)),
      start() { card.style.transition = 'none'; if (next) next.style.transition = 'none'; },
      paint(x, y) { if (!card) return; card.style.transform = x || y ? `translate3d(${x}px, ${y}px, 0) rotate(${slant(x)}deg)` : ''; tint(x); },
      rest() { if (card) card.style.transition = ''; if (next) { next.style.transition = ''; next.style.transform = ''; } },
      swipe: (dir, from) => answer(dir > 0, from),
      tap: flip,
    });
  }
  /** Ответ: карточка улетает вбок, следующая сразу на её месте и готова к ответу. */
  function answer(ok, from) {
    if (!deck.length || !card) return;
    const w = deck.shift(), gone = card;
    const at = hand.drop();
    card = null;
    o.mark(w, ok);
    unsent++;
    if (ok) { known++; o.beep(true); } else { learning.push(w); haptic('tap'); }
    gone.classList.add('gone');
    gone.removeAttribute('tabindex');
    $(`.cz-fc-stamp.${ok ? 'know' : 'again'}`, gone).style.opacity = 1;
    $(`.cz-fc-stamp.${ok ? 'again' : 'know'}`, gone).style.opacity = 0;
    const t = toss(gone, ok ? 1 : -1, from || at);
    const pile = piles[ok ? 'know' : 'again'];
    for (const k of ['again', 'know']) piles[k].classList.remove('hot');
    if (pile.animate && !still()) pile.animate([{ transform: 'none' }, { transform: 'scale(1.14, .9)', offset: 0.3 }, { transform: 'scale(.97, 1.05)', offset: 0.65 }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    if (deck.length) { if (next) next.style.transition = ''; show(); return; }
    counters();
    next = null;
    const here = app.firstElementChild;
    setTimeout(() => { if (here && here.isConnected) (learning.length ? between : end)(); }, t);
  }
  /** Проход закончен, но что-то ещё не выучено: показываем обе стопки. */
  function between() {
    sync();
    o.hush();
    document.body.classList.remove('cz-playing');
    const rest = learning;
    app.innerHTML = `<div class="cz-end cards"><div class="cz-end-hero">${dragon('happy', 'md')}</div><h1>${known ? 'Карточки разложены' : 'Начало положено'}</h1>
      <div class="cz-piles big"><span class="cz-pile again">${ic('replay')} Ещё учу <b>${rest.length}</b></span><span class="cz-pile know">Знаю <b>${known}</b> ${ic('check')}</span></div>
      <div class="cz-end-btns"><button class="cz-btn" data-go>Повторить ${plural(rest.length, ...noun)}</button><a class="cz-btn ghost" href="${o.home}">Закончить</a></div>
      ${o.modes ? `<h2 class="cz-more-h">Или закрепите по-другому</h2>${o.modes(false)}` : ''}
      <p class="muted">Осталось выучить:</p>
      <div class="cz-rest">${rest.map((w, i) => `<button type="button" class="cz-voc" data-i="${i}">${o.rest(w)}</button>`).join('')}</div></div>`;
    $$('[data-i]', app).forEach((b) => (b.onclick = () => o.say(rest[b.dataset.i], null)));
    $('[data-go]', app).onclick = () => round(rest);
    $('[data-go]', app).focus({ preventScroll: true });
    window.scrollTo(0, 0);
    o.beep('win');
  }
  function end() {
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('cz-playing');
    const screens = o.finish();
    o.sync(unsent || 1);
    unsent = 0;
    const step = () => {
      const sc = screens.shift();
      if (!sc) return summary();
      app.innerHTML = sc();
      $('[data-go]', app).onclick = step;
      $('[data-go]', app).focus({ preventScroll: true });
    };
    const summary = () => {
      app.innerHTML = `<div class="cz-end"><div class="cz-end-hero">${dragon('cheer', 'xl')}</div><h1>Все карточки пройдены!</h1>
        <p class="muted">${esc(o.title)}: ${plural(total, ...noun)}, +5 XP.</p>
        <div class="cz-end-btns"><a class="cz-btn ghost" href="${o.again}">${ic('replay')} Ещё раз</a><a class="cz-btn" href="${o.home}">Готово</a></div>
        ${o.modes ? `<h2 class="cz-more-h">Закрепите в другом режиме</h2>${o.modes(true)}` : ''}</div>`;
      o.beep('win');
      confetti();
    };
    step();
  }
  const onKey = (ev) => {
    if (!$('[data-stage]', app)) return;
    // Пробел и Enter на кнопке нажимают саму кнопку, в остальных случаях переворачивают карточку.
    if (ev.key === ' ' || ev.key === 'Enter') { if (ev.target.closest('button, a')) return; ev.preventDefault(); flip(); }
    else if (ev.key === '1') answer(false);
    else if (ev.key === '2') answer(true);
  };
  document.addEventListener('keydown', onKey);
  // Вернулись в набор: выученные слова остаются в стопке «Знаю». Когда выучено всё, начинаем с полного набора.
  const rest = words.filter((w) => !o.known(w));
  round(rest.length ? rest : words);
  return () => { document.removeEventListener('keydown', onKey); o.hush(); sync(); document.body.classList.remove('cz-playing'); };
}

/** Режимы набора плитками. id — набор, skip — какие не показывать, voice — есть озвучка, hanzi — есть иероглифы. */
const MODES = [
  ['flashcards', 'cards', 'Карточки', 'Знаю или ещё учу'],
  ['learn', 'brain', 'Заучивание', 'Раундами, пока не запомните'],
  ['test', 'clipboard', 'Тест', 'Проверить себя'],
  ['write', 'pencil', 'Письмо', 'Ответ своими руками'],
  ['match', 'puzzle', 'Подбор', 'Найти пары на время'],
  ['spell', 'speaker', 'Диктант', 'Услышать и написать'],
  ['gravity', 'comet', 'Гравитация', 'Игра на скорость'],
  ['hanzi', 'brush', 'Прописи', 'Иероглифы по чертам'],
];
export function deckModes(id, { skip = [], voice = true, hanzi = false, n = 99 } = {}) {
  const list = MODES.filter(([k]) => !skip.includes(k) && (k !== 'spell' || voice) && (k !== 'hanzi' || hanzi) && (n > 1 || !['learn', 'test', 'match'].includes(k)));
  return `<div class="dk-modes">${list.map(([k, icon, name, sub]) => `<a class="dk-mode" href="#/sets/${id}/${k}"><span class="dk-mode-ic">${ic(icon)}</span><span><b>${name}</b><small>${sub}</small></span></a>`).join('')}</div>`;
}

/** Строка набора слов курса на странице «Карточки»: { href, badge, color, title, sub, done, total }. */
export function deckRow(d) {
  return `<a class="cz-wrow" href="${d.href}"><span class="cz-wrow-n ${d.color}">${d.badge}</span>
    <span class="cz-wrow-t"><b>${esc(d.title)}</b><small>${d.sub}</small></span>
    ${d.total ? `<span class="cz-wrow-m"><span class="cz-meter sm"><span style="width:${(d.done / d.total) * 100}%"></span></span><small>${d.done}/${d.total}</small></span>` : ''}<span class="cz-wrow-go">${ic('next')}</span></a>`;
}
