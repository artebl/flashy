/*
 * Карточки курса: общий экран для китайского и английского.
 * Лицо — слово, оборот — перевод. Нажали на карточку — она перевернулась. Кнопки «Ещё учу» и «Знаю»
 * всегда внизу, карточку можно и смахнуть: влево «Ещё учу», вправо «Знаю». Каждое слово показывается один раз за проход и уходит в одну из двух стопок,
 * стопка «Ещё учу» идёт следующим проходом.
 */
import { esc, $, $$, shuffle, plural, go } from './core.js';
import { ic, bao, confetti } from './bao.js';
import { haptic, fillBar } from './fx.js';

/**
 * o.words        слова набора, у каждого поле key
 * o.front, o.back, o.rest   разметка лица, оборота и плитки в списке «осталось выучить»
 * o.say(w, btn)  произнести, o.hush() замолчать
 * o.known(w)     слово уже в стопке «Знаю»
 * o.mark(w, ok)  запомнить ответ, o.sync(n) отправить n ответов на сервер
 * o.finish()     всё выучено: начислить опыт и вернуть экраны серии и цели (функции с разметкой)
 * o.home, o.again   куда выйти и как пройти ещё раз, o.beep(kind) звуки
 */
export function playDeck(app, o) {
  const words = o.words, total = words.length;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let deck = [], learning = [], size = 0, known = 0, flipped = false, busy = false, cur = null, unsent = 0, dragged = 0;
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
      <p class="cz-label center-text">${esc(o.title)}</p>
      <div class="cz-piles"><span class="cz-pile again" data-pile="again">${ic('replay')} Ещё учу <b>0</b></span><span class="cz-pile know" data-pile="know">Знаю <b>0</b> ${ic('check')}</span></div>
      <div class="cz-fc-wrap" data-wrap></div>
      <div class="cz-fc-btns"><button class="cz-btn bad" data-again>${ic('replay')} Ещё учу</button><button class="cz-btn ok" data-know>${ic('check')} Знаю</button></div></div>`;
    $('[data-quit]', app).onclick = () => go(o.home);
    $('[data-again]', app).onclick = () => answer(false);
    $('[data-know]', app).onclick = () => answer(true);
    show();
  }
  function counters() {
    const seen = size - deck.length;
    fillBar($('.cz-bar', app), (seen / size) * 100);
    $('[data-count]', app).textContent = `${seen}/${size}`;
    $('[data-pile="again"] b', app).textContent = learning.length;
    $('[data-pile="know"] b', app).textContent = known;
  }
  function show() {
    counters();
    if (!deck.length) return learning.length ? between() : end();
    const wrap = $('[data-wrap]', app);
    cur = deck[0];
    flipped = false;
    const w = cur, voice = !o.hasVoice || o.hasVoice(w);
    wrap.innerHTML = `<button class="cz-fc" data-card aria-label="Перевернуть карточку"><span class="cz-fc-in">
      <span class="cz-fc-face front">${o.front(w)}<span class="cz-fc-hint">Нажмите, чтобы перевернуть, или смахните</span></span>
      <span class="cz-fc-face back">${o.back(w)}</span></span></button>
      ${voice ? `<button class="cz-say big" data-say aria-label="Послушать">${ic('speaker')}</button>` : ''}`;
    const card = $('[data-card]', wrap);
    card.onclick = () => { if (performance.now() > dragged) flip(); };
    bindDrag(card);
    if (card.animate && !reduce && deck.length < size) card.animate([{ opacity: 0, transform: 'translateY(10px) scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 170, easing: 'cubic-bezier(.16,1,.3,1)' });
    if (voice) { $('[data-say]', wrap).onclick = (ev) => o.say(w, ev.currentTarget); o.say(w, null); }
  }
  function flip() {
    if (busy) return;
    flipped = !flipped;
    $('[data-card]', app).classList.toggle('flipped', flipped);
  }
  /** Карточка идёт за пальцем или мышью. Отпустили далеко или быстро: уходит в стопку с этой стороны. */
  function bindDrag(card) {
    let id = null, x0 = 0, y0 = 0, dx = 0, lock = false, lastX = 0, lastT = 0, v = 0;
    const far = () => Math.min(110, card.offsetWidth * 0.26);
    const side = (d) => { for (const k of ['again', 'know']) $(`[data-pile="${k}"]`, app).classList.toggle('hot', d === (k === 'know' ? 1 : -1)); };
    const reset = () => {
      id = null; lock = false; side(0);
      card.style.transition = reduce ? 'none' : 'transform .24s cubic-bezier(.2, 1.4, .4, 1)';
      card.style.transform = '';
    };
    card.addEventListener('pointerdown', (e) => {
      if (busy || id !== null || !e.isPrimary || e.button > 0) return;
      id = e.pointerId; x0 = lastX = e.clientX; y0 = e.clientY; lastT = e.timeStamp; dx = 0; v = 0; lock = false;
    });
    card.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id || busy) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!lock) {
        if (Math.abs(my) > 14 && Math.abs(my) > Math.abs(mx) * 1.3) { id = null; return; }
        if (Math.abs(mx) < 9) return;
        lock = true;
        x0 = e.clientX;
        try { card.setPointerCapture(id); } catch { /* палец уже поднят */ }
        card.style.transition = 'none';
      }
      const dt = e.timeStamp - lastT;
      if (dt > 0) { v = 0.6 * ((e.clientX - lastX) / dt) + 0.4 * v; lastX = e.clientX; lastT = e.timeStamp; }
      dx = e.clientX - x0;
      card.style.transform = `translate(${dx}px, ${Math.abs(dx) * 0.06}px) rotate(${Math.max(-13, Math.min(13, dx / 15))}deg)`;
      side(Math.abs(dx) > far() ? Math.sign(dx) : 0);
    });
    card.addEventListener('pointerup', (e) => {
      if (e.pointerId !== id) return;
      if (!lock) { id = null; return; }
      dragged = performance.now() + 350; // этот палец уже не переворачивает карточку
      const flick = Math.abs(v) > 0.45 && Math.sign(v) === Math.sign(dx) && Math.abs(dx) > 28 && e.timeStamp - lastT < 80;
      if (busy || !(flick || Math.abs(dx) > far())) { reset(); return; }
      id = null;
      side(0);
      answer(dx > 0);
    });
    card.addEventListener('pointercancel', (e) => { if (e.pointerId === id) reset(); });
  }
  function answer(ok) {
    if (busy || !deck.length) return;
    const w = deck.shift();
    o.mark(w, ok);
    unsent++;
    if (ok) { known++; o.beep(true); } else { learning.push(w); haptic('tap'); }
    toPile(ok, show);
  }
  /** Карточка сжимается и по дуге улетает в свою стопку, стопка подпрыгивает. */
  function toPile(ok, done) {
    const card = $('[data-card]', app), pile = $(`[data-pile="${ok ? 'know' : 'again'}"]`, app);
    if (!card.animate || reduce) { done(); return; }
    busy = true;
    // Смахнули: летит с того места, где отпустили. Нажали кнопку: сначала маленький замах.
    const held = card.style.transform;
    card.style.transition = 'none';
    card.style.transform = '';
    const a = card.getBoundingClientRect(), b = pile.getBoundingClientRect(), d = ok ? 1 : -1;
    const x = b.left + b.width / 2 - (a.left + a.width / 2), y = b.top + b.height / 2 - (a.top + a.height / 2);
    const fly = card.animate([
      ...(held ? [{ transform: held, opacity: 1, easing: 'cubic-bezier(.4,0,.8,.6)' }] : [
        { transform: 'none', opacity: 1, easing: 'ease-out' },
        { transform: `translate(${-d * 8}px, 8px) scale(1.02, .96)`, opacity: 1, offset: 0.22, easing: 'cubic-bezier(.5,0,.8,.6)' }]),
      { transform: `translate(${x * 0.75}px, ${y * 0.35}px) scale(.5) rotate(${d * 9}deg)`, opacity: 1, offset: 0.7 },
      { transform: `translate(${x}px, ${y}px) scale(.12) rotate(${d * 14}deg)`, opacity: 0.2 },
    ], { duration: held ? 240 : 280, fill: 'forwards' });
    const land = () => {
      if (!busy) return;
      busy = false;
      if (!card.isConnected) return;
      done();
      if (pile.isConnected) pile.animate([{ transform: 'none' }, { transform: 'scale(1.14, .9)', offset: 0.3 }, { transform: 'scale(.97, 1.05)', offset: 0.65 }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    };
    fly.onfinish = land; fly.oncancel = land;
    setTimeout(land, 400); // вкладка в фоне может придержать анимацию
  }
  /** Проход закончен, но что-то ещё не выучено: показываем обе стопки. */
  function between() {
    sync();
    o.hush();
    document.body.classList.remove('cz-playing');
    const rest = learning;
    app.innerHTML = `<div class="cz-end cards"><div class="cz-end-hero">${bao('happy', 'md')}</div><h1>${known ? 'Карточки разложены' : 'Начало положено'}</h1>
      <div class="cz-piles big"><span class="cz-pile again">${ic('replay')} Ещё учу <b>${rest.length}</b></span><span class="cz-pile know">Знаю <b>${known}</b> ${ic('check')}</span></div>
      <div class="cz-end-btns"><button class="cz-btn" data-go>Повторить ${plural(rest.length, 'слово', 'слова', 'слов')}</button><a class="cz-btn ghost" href="${o.home}">Закончить</a></div>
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
      app.innerHTML = `<div class="cz-end"><div class="cz-end-hero">${bao('cheer', 'xl')}</div><h1>Все карточки пройдены!</h1>
        <p class="muted">${esc(o.title)}: ${plural(total, 'слово', 'слова', 'слов')} выучено, +5 XP.</p>
        <div class="cz-end-btns"><a class="cz-btn ghost" href="${o.again}">${ic('replay')} Ещё раз</a><a class="cz-btn" href="${o.home}">Готово</a></div></div>`;
      o.beep('win');
      confetti();
    };
    step();
  }
  const onKey = (ev) => {
    if (!$('[data-card]', app)) return;
    // Пробел и Enter на кнопке нажимают саму кнопку, в остальных случаях переворачивают карточку.
    if (ev.key === ' ' || ev.key === 'Enter') { if (ev.target.closest('button') && !ev.target.closest('[data-card]')) return; ev.preventDefault(); flip(); }
    else if (ev.key === '1') answer(false);
    else if (ev.key === '2') answer(true);
  };
  document.addEventListener('keydown', onKey);
  // Вернулись в набор: выученные слова остаются в стопке «Знаю». Когда выучено всё, начинаем с полного набора.
  const rest = words.filter((w) => !o.known(w));
  round(rest.length ? rest : words);
  return () => { document.removeEventListener('keydown', onKey); o.hush(); sync(); document.body.classList.remove('cz-playing'); };
}

/** Строка набора слов курса на странице «Карточки»: { href, badge, color, title, sub, done, total }. */
export function deckRow(d) {
  return `<a class="cz-wrow" href="${d.href}"><span class="cz-wrow-n ${d.color}">${d.badge}</span>
    <span class="cz-wrow-t"><b>${esc(d.title)}</b><small>${d.sub}</small></span>
    ${d.total ? `<span class="cz-wrow-m"><span class="cz-meter sm"><span style="width:${(d.done / d.total) * 100}%"></span></span><small>${d.done}/${d.total}</small></span>` : ''}<span class="cz-wrow-go">${ic('next')}</span></a>`;
}
