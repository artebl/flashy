import {
  api, state, esc, rich, $, $$, toast, modal, confirmDialog, go, shuffle, sample, termsWord, fmtTime, img,
  checkAnswer, diffHtml, speak, sayTerm, plain, diagramHtml, pinned, ttsSupported, loadStudySet, sides, saveProgress, prefs, setPrefs, plural,
  hanChars, hanziSide, hanziSize, canSpeak, local,
} from './core.js';
import { deckModes } from './cards.js';
import { swipeable, toss, slant, still } from './swipe.js';
import { ic } from './bao.js';
import { loadHanziWriter, loadStrokes, HZ_GRID, hzColors } from './hanzi.js';

/** Пример употребления на обороте карточки (в проверке ответов не участвует). */
const exampleHtml = (c) => (c.example ? `<div class="fc-example">${rich(c.example)}</div>` : '');

/* ============================================================== общее */

function header(set, title, { starredOnly, right = '' } = {}) {
  return `<div class="study-head">
    <a class="btn ghost sh-back" href="#/sets/${set.id}">${ic('back')}<span>${esc(set.title)}</span></a>
    <div class="study-title">${title}${starredOnly ? ' <span class="pill">избранные</span>' : ''}</div>
    <div class="row">${right}</div></div>`;
}

/** Пиньинь рядом с китайским текстом; у остальных слов пусто. */
const pyHtml = (c, text) => (c.py && hanChars(text).length ? `<span class="q-py">${esc(c.py)}</span>` : '');

function optionsDialog(title, fields, values, onSave) {
  const html = fields.map((f) => {
    if (f.type === 'select') return `<label class="field"><span>${f.label}</span><select name="${f.name}">${f.options.map(([v, l]) => `<option value="${v}" ${String(values[f.name]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    if (f.type === 'check') return `<label class="toggle"><input type="checkbox" name="${f.name}" ${values[f.name] ? 'checked' : ''}> ${f.label}</label>`;
    if (f.type === 'number') return `<label class="field"><span>${f.label}</span><input type="number" name="${f.name}" min="${f.min}" max="${f.max}" value="${values[f.name]}"></label>`;
    return '';
  }).join('');
  modal(`<h2>${title}</h2><form>${html}<div class="row end"><button class="btn primary">Применить</button></div></form>`, (root, close) => {
    $('form', root).onsubmit = (e) => {
      e.preventDefault();
      const out = { ...values };
      for (const f of fields) {
        const el = $(`[name=${f.name}]`, root);
        out[f.name] = f.type === 'check' ? el.checked : f.type === 'number' ? Number(el.value) : el.value;
      }
      close();
      onSave(out);
    };
  });
}

/** Режимам с ответом нужны обе стороны: на карточку без перевода правильно ответить нельзя. */
const twoSided = (cards) => cards.filter((c) => c.term.trim() && c.definition.trim());

const ANSWER_WITH = [['definition', 'Определением'], ['term', 'Термином']];

function notEnough(app, set, n, need) {
  app.innerHTML = `${header(set, '')}<div class="center-box"><p>Для этого режима нужно минимум ${termsWord(need)} (сейчас ${n}).</p>
    <div class="row center wrap">${set.isOwner ? `<a class="btn primary" href="#/sets/${set.id}/edit">Добавить карточки</a>` : ''}<a class="btn${set.isOwner ? ' ghost' : ' primary'}" href="#/sets/${set.id}">Назад к набору</a></div></div>`;
}

/** Поле ввода ответа с кнопками-спецсимволами для языков с диакритикой. */
function charBar(lang) {
  const map = {
    de: 'äöüß', fr: 'éèêëàâçîïôûùœ', es: 'áéíóúñü¿¡', it: 'àèéìòù', pt: 'ãõáâéêíóôúç', pl: 'ąćęłńóśźż',
    tr: 'çğıöşü', cs: 'áčďéěíňóřšťúůýž', sv: 'åäö', fi: 'äö', uk: 'ґєії',
  };
  const chars = map[(lang || '').slice(0, 2)];
  return chars ? `<div class="charbar">${[...chars].map((c) => `<button type="button" class="chip" data-ch="${c}">${c}</button>`).join('')}</div>` : '';
}
function bindCharBar(root, input) {
  $$('[data-ch]', root).forEach((b) => (b.onmousedown = (e) => {
    e.preventDefault();
    const s = input.selectionStart, en = input.selectionEnd;
    input.value = input.value.slice(0, s) + b.dataset.ch + input.value.slice(en);
    input.selectionStart = input.selectionEnd = s + 1;
    input.focus();
  }));
}

/* =========================================================== Карточки */

export async function flashcards(app, route, id) {
  const { set, cards, starredOnly } = await loadStudySet(id, route.query);
  if (!cards.length) return notEnough(app, set, 0, 1);
  const starred = new Set(set.starred);
  const opt = { front: 'term', shuffle: false, track: true, ...prefs('fc', {}) };
  let deck, idx, flipped, known, learning, autoTimer = null, history, entering = false, hand = null, sideOf = new Map();

  function reset(list = cards) {
    deck = opt.shuffle ? shuffle(list) : [...list];
    idx = 0;
    flipped = false;
    known = [];
    learning = [];
    history = [];
    sideOf = new Map();
  }
  reset();

  function face(card, side) {
    const text = side === 'term' ? card.term : card.definition;
    const im = side === 'definition' ? img(card.image, 'fc-img') : '';
    return `${im}<div class="fc-text ${String(text).length > 120 ? 'long' : hanziSize(text)}">${rich(text)}</div>${side === 'definition' ? exampleHtml(card) : ''}`;
  }

  function draw() {
    if (idx >= deck.length) return drawEnd();
    const c = deck[idx];
    // Случайную сторону выбираем один раз на карточку: перерисовка (звёздочка, автопрокрутка) не должна её менять.
    if (opt.front === 'both' && !sideOf.has(c)) sideOf.set(c, Math.random() < 0.5 ? 'term' : 'definition');
    const front = opt.front === 'both' ? sideOf.get(c) : opt.front;
    const back = front === 'term' ? 'definition' : 'term';
    app.innerHTML = `${header(set, 'Карточки', { starredOnly, right: '<button class="btn ghost" data-opt aria-label="Параметры">' + ic('gear') + ' Параметры</button>' })}
      ${opt.track ? `<div class="fc-counters"><span class="cnt l" title="Ещё учу">${learning.length}</span><span class="muted">ещё учу · знаю</span><span class="cnt k" title="Знаю">${known.length}</span></div>` : ''}
      <div class="fc-wrap"><div class="fc-swipe ${entering ? 'fc-enter' : ''}">
        ${opt.track ? '<div class="fc-stamp know" aria-hidden="true">Знаю</div><div class="fc-stamp learn" aria-hidden="true">Ещё учу</div>' : ''}
        <div class="flashcard ${flipped ? 'flipped' : ''}" tabindex="0">
        <div class="fc-face fc-front">${face(c, front)}</div>
        <div class="fc-face fc-rear">${face(c, back)}</div>
        <div class="fcard-tools">
          <button class="icon" data-say title="Озвучить">${ic('speaker')}</button>
          ${state.user ? `<button class="icon star ${starred.has(c.id) ? 'on' : ''}" data-star title="Избранное">${ic('star')}</button>` : ''}
        </div></div></div></div>
      <div class="fc-controls">
        ${opt.track
          ? '<div class="fc-btn"><button class="btn round l" data-no title="Ещё учу (←)" aria-label="Ещё учу">' + ic('replay') + '</button><span>Ещё учу</span></div>'
          : '<button class="btn round" data-prev title="Назад (←)" aria-label="Назад">' + ic('back') + '</button>'}
        <span class="fc-pos">${idx + 1} / ${deck.length}</span>
        ${opt.track
          ? '<div class="fc-btn"><button class="btn round k" data-yes title="Знаю (→)" aria-label="Знаю">' + ic('check') + '</button><span>Знаю</span></div>'
          : '<button class="btn round" data-next title="Вперёд (→)" aria-label="Вперёд">' + ic('next') + '</button>'}
      </div>
      <div class="row center wrap">
        ${opt.track && history.length ? '<button class="btn small ghost" data-undo>' + ic('replay') + ' Отменить</button>' : ''}
        <button class="btn small ${opt.shuffle ? 'on' : 'ghost'}" data-shuffle>${ic('shuffle')} Перемешать</button>
        <button class="btn small ${autoTimer ? 'on' : 'ghost'}" data-auto>${ic('play')} Автовоспроизведение</button>
        <button class="btn small ghost" data-restart>${ic('replay')} Сначала</button>
      </div>
      <p class="hint">${opt.track ? 'Смахните карточку: влево «ещё учу», вправо «знаю». Нажмите, чтобы перевернуть.' : 'Смахните карточку, чтобы листать. Нажмите, чтобы перевернуть.'}</p>
      <p class="hint kbd-hint">Пробел: перевернуть · ← →: ${opt.track ? 'ещё учу / знаю' : 'листать'} · S — избранное</p>`;
    entering = false;
    bindSwipe($('.fc-swipe', app));
    const on = (sel, fn) => { const el = $(sel, app); if (el) el.onclick = fn; };
    on('[data-say]', (e) => { e.stopPropagation(); const side = flipped ? back : front; side === 'term' ? sayTerm(c, set.termLang) : speak(c.definition, set.defLang); });
    on('[data-star]', (e) => { e.stopPropagation(); toggleStar(c); });
    on('[data-prev]', prev);
    on('[data-next]', next);
    on('[data-yes]', () => fling(1));
    on('[data-no]', () => fling(-1));
    on('[data-undo]', undo);
    on('[data-shuffle]', () => { opt.shuffle = !opt.shuffle; setPrefs('fc', opt); reset(deck); draw(); });
    on('[data-auto]', toggleAuto);
    on('[data-restart]', () => { reset(); draw(); });
    on('[data-opt]', () => optionsDialog('Параметры карточек', [
      { type: 'select', name: 'front', label: 'Лицевая сторона', options: [['term', 'Термин'], ['definition', 'Определение'], ['both', 'Случайно']] },
      { type: 'check', name: 'track', label: 'Отслеживать прогресс (ещё учу / знаю)' },
      { type: 'check', name: 'shuffle', label: 'Перемешивать' },
    ], opt, (v) => { Object.assign(opt, v); setPrefs('fc', opt); reset(); draw(); }));
  }

  function drawEnd() {
    stopAuto();
    if (!opt.track || !(known.length + learning.length)) {
      app.innerHTML = `${header(set, 'Карточки', { starredOnly })}<div class="center-box"><h2>Вы просмотрели все карточки!</h2>
        <button class="btn primary" data-again>Начать сначала</button></div>`;
      $('[data-again]', app).onclick = () => { reset(); draw(); };
      return;
    }
    const pct = Math.round((known.length / deck.length) * 100);
    app.innerHTML = `${header(set, 'Карточки', { starredOnly })}<div class="center-box">
      <h2>${learning.length ? 'Хорошая работа! Продолжайте повторять.' : 'Вы знаете все карточки!'}</h2>
      <div class="ring" style="--p:${pct}"><span>${pct}%</span></div>
      <p><b class="k-text">Знаю: ${known.length}</b> · <b class="l-text">Ещё учу: ${learning.length}</b></p>
      <div class="row center wrap">
        ${learning.length ? `<button class="btn primary" data-learning>Повторить ${termsWord(learning.length)}</button>` : ''}
        <button class="btn" data-again>Начать сначала</button>
        </div></div>
      <h2 class="cz-more-h">Закрепите в другом режиме</h2>${deckModes(set.id, { skip: ['flashcards'], hanzi: !!hanziSide(cards), n: cards.length })}`;
    const l = $('[data-learning]', app);
    if (l) l.onclick = () => { const rest = learning; reset(rest); draw(); };
    $('[data-again]', app).onclick = () => { reset(); draw(); };
  }

  /* ---- свайпы: карточка идёт за пальцем; влево «Ещё учу», вправо «Знаю», как в карточках курсов */
  /** Действие для направления: -1 — влево, 1 — вправо. */
  function act(dir) {
    if (opt.track) mark(dir > 0);
    else if (dir < 0) next();
    else prev();
  }

  /** Карточка улетает (кнопкой, клавишей или после свайпа), а под ней сразу готова следующая: ждать не нужно. */
  function fling(dir, from) {
    if (idx >= deck.length) return;
    if (!opt.track && dir > 0 && idx === 0) return;
    const el = $('.fc-swipe', app);
    const at = hand && hand.drop();
    if (el && !still()) {
      const r = el.parentNode.getBoundingClientRect(), gone = el.cloneNode(true);
      gone.setAttribute('aria-hidden', 'true');
      gone.classList.remove('fc-enter');
      gone.classList.add('fc-gone');
      Object.assign(gone.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` });
      setStamps(gone, dir);
      document.body.append(gone);
      toss(gone, dir, from || at);
    }
    entering = true;
    act(dir);
  }

  function setStamps(el, p) {
    const know = $('.fc-stamp.know', el), learn = $('.fc-stamp.learn', el);
    if (know) know.style.opacity = String(Math.max(0, Math.min(1, p)));
    if (learn) learn.style.opacity = String(Math.max(0, Math.min(1, -p)));
  }

  function bindSwipe(el) {
    if (!el) return;
    let face = null, far = 96;
    hand = swipeable(el, {
      ready: (e) => { face = e.target.closest('.fc-face'); return !e.target.closest('.fcard-tools'); },
      far: () => (far = Math.min(96, Math.max(64, el.offsetWidth * 0.24))),
      start() { el.classList.add('dragging'); stopAuto(); },
      paint(x) { el.style.transform = x ? `translate3d(${x}px, 0, 0) rotate(${slant(x)}deg)` : ''; setStamps(el, opt.track ? x / far : 0); },
      rest() { el.classList.remove('dragging'); },
      can: (dir) => opt.track || !(dir > 0 && idx === 0),
      swipe: fling,
      tap: flip,
      // Прокрутку над карточкой ведём сами: иначе Safari забирает палец себе посреди смахивания.
      scroll(dy) { if (face && face.scrollHeight > face.clientHeight + 1) face.scrollTop += dy; else window.scrollBy(0, dy); },
    });
  }

  function flip() { flipped = !flipped; $('.flashcard', app)?.classList.toggle('flipped', flipped); }
  function next() { if (idx < deck.length) { idx++; flipped = false; draw(); } }
  function prev() { if (idx > 0) { idx--; flipped = false; draw(); } }
  function mark(ok) {
    const c = deck[idx];
    (ok ? known : learning).push(c);
    history.push(ok);
    saveProgress([{ cardId: c.id, correct: ok }]);
    next();
  }
  function undo() {
    if (!history.length) return;
    const ok = history.pop();
    if (ok !== null) (ok ? known : learning).pop();
    idx--;
    flipped = false;
    draw();
  }
  async function toggleStar(c) {
    const on = !starred.has(c.id);
    on ? starred.add(c.id) : starred.delete(c.id);
    draw();
    await api(`/api/cards/${c.id}/star`, { method: 'POST', body: { starred: on } }).catch((e) => toast(e.message, 'err'));
  }
  function stopAuto() { clearInterval(autoTimer); autoTimer = null; }
  function toggleAuto() {
    if (autoTimer) { stopAuto(); draw(); return; }
    autoTimer = setInterval(() => {
      if (!flipped) flip();
      // Автопрокрутка только показывает: оценку «Знаю» ставит человек.
      else if (opt.track) { history.push(null); next(); }
      else if (idx < deck.length - 1) next();
      else { stopAuto(); draw(); }
    }, 2500);
    draw();
  }
  const onKey = (e) => {
    if (e.target.closest('input, textarea, select, .modal')) return;
    if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); flip(); }
    else if (e.key === 'ArrowRight') opt.track ? fling(1) : next();
    else if (e.key === 'ArrowLeft') opt.track ? fling(-1) : prev();
    else if (e.key.toLowerCase() === 's' && idx < deck.length && state.user) toggleStar(deck[idx]);
  };
  document.addEventListener('keydown', onKey);
  draw();
  return () => { document.removeEventListener('keydown', onKey); stopAuto(); };
}

/* ========================================================== Заучивание */

export async function learn(app, route, id) {
  const { set, cards: all, starredOnly } = await loadStudySet(id, route.query);
  const cards = twoSided(all);
  if (cards.length < 2) return notEnough(app, set, cards.length, 2);
  const opt = { answerWith: 'definition', mc: true, written: true, roundSize: 7, ...set.ask, ...prefs('learn' + (set.pk || ''), {}) };
  const lvl = {};
  for (const c of cards) lvl[c.id] = set.progress[c.id]?.level ?? 0;
  let round = [], queue = [], results = [], roundNo = 0;
  let locked = false;

  const mastered = () => cards.filter((c) => lvl[c.id] >= 2).length;
  const familiar = () => cards.filter((c) => lvl[c.id] === 1).length;

  function qType(c) {
    if (!opt.written) return 'mc';
    if (!opt.mc) return 'written';
    return lvl[c.id] === 0 ? 'mc' : 'written';
  }

  function startRound() {
    const remaining = cards.filter((c) => lvl[c.id] < 2);
    if (!remaining.length) return drawDone();
    roundNo++;
    // Сначала знакомые (их нужно закрепить), затем новые — перемешанно.
    const pool = [...shuffle(remaining.filter((c) => lvl[c.id] === 1)), ...shuffle(remaining.filter((c) => lvl[c.id] === 0))];
    round = pool.slice(0, opt.roundSize);
    queue = shuffle(round);
    results = [];
    ask();
  }

  function progressBar() {
    const t = cards.length;
    return `<div class="learn-progress"><div class="lp-bar"><span class="pb-m" style="width:${(mastered() / t) * 100}%"></span><span class="pb-l" style="width:${(familiar() / t) * 100}%"></span></div>
      <div class="muted small-text">Выучено ${mastered()} из ${t} · раунд ${roundNo}</div></div>`;
  }

  function ask() {
    if (!queue.length) return drawRoundEnd();
    locked = false;
    const c = queue[0];
    const s = sides(c, opt.answerWith, set);
    const type = qType(c);
    let body;
    if (type === 'mc') {
      const others = shuffle(cards.filter((x) => x.id !== c.id).map((x) => sides(x, opt.answerWith, set).answer))
        .filter((a, i, arr) => a.trim() && a !== s.answer && arr.indexOf(a) === i).slice(0, 3);
      const options = shuffle([s.answer, ...others]);
      body = `<p class="q-label">Выберите правильный ответ</p><div class="mc-grid">${options.map((o, i) => `<button class="mc-opt" data-o="${i}"><span class="key">${i + 1}</span>${rich(o)}${pyHtml(cards.find((x) => sides(x, opt.answerWith, set).answer === o) || {}, o)}</button>`).join('')}</div>
        <div class="row center"><button class="btn small ghost" data-dunno>Не знаю</button></div>`;
      app.innerHTML = `${header(set, 'Заучивание', { starredOnly, right: '<button class="btn ghost" data-opt aria-label="Параметры">' + ic('gear') + ' Параметры</button>' })}${progressBar()}
        <div class="q-card"><div class="q-prompt">${s.image && opt.answerWith === 'term' ? img(s.image, 'q-img') : ''}<div class="q-word"><div class="${hanziSize(s.prompt)}">${rich(s.prompt)}</div>${pyHtml(c, s.prompt)}</div>
          ${canSpeak(s.prompt) ? `<button class="icon" data-say aria-label="Послушать">${ic('speaker')}</button>` : ''}</div>${body}<div data-fb></div></div>`;
      $$('.mc-opt', app).forEach((b) => (b.onclick = () => answer(options[Number(b.dataset.o)] === s.answer, b, options.indexOf(s.answer))));
      $('[data-dunno]', app).onclick = () => answer(false, null, options.indexOf(s.answer));
    } else {
      body = `<p class="q-label">Напишите ${opt.answerWith === 'definition' ? (local.active() ? 'перевод' : 'определение') : (local.active() && !set.pk ? 'слово' : 'термин')}</p>
        <form class="write-form"><input class="answer-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Ваш ответ">
        <button class="btn primary">Ответить</button></form>${charBar(s.answerLang)}
        <div class="row center"><button class="btn small ghost" data-dunno>Не знаю</button></div>`;
      app.innerHTML = `${header(set, 'Заучивание', { starredOnly, right: '<button class="btn ghost" data-opt aria-label="Параметры">' + ic('gear') + ' Параметры</button>' })}${progressBar()}
        <div class="q-card"><div class="q-prompt">${s.image && opt.answerWith === 'term' ? img(s.image, 'q-img') : ''}<div class="q-word"><div class="${hanziSize(s.prompt)}">${rich(s.prompt)}</div>${pyHtml(c, s.prompt)}</div>
          ${canSpeak(s.prompt) ? `<button class="icon" data-say aria-label="Послушать">${ic('speaker')}</button>` : ''}</div>${body}<div data-fb></div></div>`;
      const input = $('.answer-input', app);
      bindCharBar(app, input);
      input.focus();
      $('.write-form', app).onsubmit = (e) => {
        e.preventDefault();
        if (locked) return;
        const r = checkAnswer(input.value, s.answer);
        answerWritten(r, input.value);
      };
      $('[data-dunno]', app).onclick = () => answerWritten({ correct: false }, '');
    }
    $('[data-say]', app)?.addEventListener('click', () => speak(s.prompt, s.promptLang));
    $('[data-opt]', app).onclick = openOptions;

    function answer(ok, btn, correctIdx) {
      if (locked) return;
      locked = true;
      $$('.mc-opt', app).forEach((b, i) => {
        b.disabled = true;
        if (i === correctIdx) b.classList.add('right');
      });
      if (btn && !ok) btn.classList.add('wrong');
      finish(ok);
    }
    function answerWritten(r, given) {
      if (locked) return;
      locked = true;
      $('.answer-input', app).disabled = true;
      finish(r.correct, { given, almost: r.almost, written: true });
    }

    function finish(ok, extra = {}) {
      const fb = $('[data-fb]', app);
      const prevLvl = lvl[c.id];
      if (ok) {
        lvl[c.id] = Math.min(2, prevLvl + 1);
      } else {
        lvl[c.id] = Math.min(prevLvl, 1);
      }
      saveProgress([{ cardId: c.id, correct: ok, level: lvl[c.id] }]);
      results.push({ card: c, ok });
      queue.shift();
      if (!ok) queue.push(c); // повторить в конце раунда
      if (ok) {
        fb.innerHTML = `<div class="fb ok">${extra.almost ? `Почти! Засчитано с опечаткой. Правильно: <b>${rich(s.answer)}</b> ${pyHtml(c, s.answer)}` : pick(['Отлично!', 'Верно!', 'Так держать!', 'Правильно!'])}</div>`;
        const t = setTimeout(ask, extra.almost ? 1800 : 800);
        fb.onclick = () => { clearTimeout(t); ask(); };
      } else {
        fb.innerHTML = `<div class="fb bad">${extra.written ? `Ваш ответ: <s>${esc(extra.given || '—')}</s><br>` : ''}Правильный ответ: <b>${rich(s.answer)}</b> ${pyHtml(c, s.answer)}</div>
          <div class="row center">${extra.written ? '<button class="btn ghost" data-override>Я был прав</button>' : ''}<button class="btn primary" data-cont>Продолжить</button></div>`;
        const cont = $('[data-cont]', fb);
        cont.focus();
        cont.onclick = ask;
        const ov = $('[data-override]', fb);
        if (ov) ov.onclick = () => {
          queue.pop();
          results[results.length - 1].ok = true;
          lvl[c.id] = Math.min(2, prevLvl + 1);
          saveProgress([{ cardId: c.id, correct: true, level: lvl[c.id] }]);
          ask();
        };
      }
    }
  }

  function drawRoundEnd() {
    const uniq = [...new Map(round.map((c) => [c.id, c])).values()];
    app.innerHTML = `${header(set, 'Заучивание', { starredOnly })}${progressBar()}<div class="center-box">
      <h2>Раунд ${roundNo} завершён</h2><p>Выучено ${mastered()} из ${cards.length}</p>
      <div class="term-list compact left">${uniq.map((c) => `<div class="term-row"><div class="t-term"><span class="lvl ${lvl[c.id] >= 2 ? 'm' : 'l'}"></span>${rich(c.term)} ${pyHtml(c, c.term)}</div><div class="t-def">${rich(c.definition)}</div></div>`).join('')}</div>
      <button class="btn primary big" data-next>Продолжить</button></div>`;
    $('[data-next]', app).onclick = startRound;
    $('[data-next]', app).focus();
  }

  function drawDone() {
    app.innerHTML = `${header(set, 'Заучивание', { starredOnly })}<div class="center-box">
      <h2>Все термины выучены!</h2><p>Вы освоили ${termsWord(cards.length)}.</p>
      <div class="row center wrap"><button class="btn primary" data-again>Учить заново</button>
      <a class="btn" href="#/sets/${set.id}/test${starredOnly ? '?starred=1' : ''}">Пройти тест</a>
      <a class="btn" href="#/sets/${set.id}/match">Сыграть в подбор</a></div></div>`;
    $('[data-again]', app).onclick = async () => {
      if (state.user || local.active()) await api(`/api/sets/${set.id}/progress`, { method: 'DELETE' }).catch(() => {});
      cards.forEach((c) => (lvl[c.id] = 0));
      roundNo = 0;
      startRound();
    };
  }

  function openOptions() {
    optionsDialog('Параметры заучивания', [
      { type: 'select', name: 'answerWith', label: 'Отвечать', options: ANSWER_WITH },
      { type: 'check', name: 'mc', label: 'Вопросы с выбором ответа' },
      { type: 'check', name: 'written', label: 'Письменные вопросы' },
      { type: 'number', name: 'roundSize', label: 'Терминов в раунде', min: 3, max: 20 },
    ], opt, (v) => {
      if (!v.mc && !v.written) v.mc = true;
      v.roundSize = Math.max(3, Math.min(20, v.roundSize || 7));
      Object.assign(opt, v);
      setPrefs('learn' + (set.pk || ''), opt);
      roundNo = Math.max(0, roundNo - 1);
      startRound();
    });
  }

  const onKey = (e) => {
    if (e.target.closest('.modal')) return;
    if (/^[1-4]$/.test(e.key) && !e.target.closest('input')) {
      const b = $$('.mc-opt', app)[Number(e.key) - 1];
      if (b && !b.disabled) b.click();
    } else if (e.key === 'Enter' && !e.target.closest('input, button')) {
      const c = $('[data-cont]', app) || $('[data-next]', app);
      if (c) { e.preventDefault(); c.click(); }
    }
  };
  document.addEventListener('keydown', onKey);
  startRound();
  return () => document.removeEventListener('keydown', onKey);
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/* ============================================================== Письмо */

export async function write(app, route, id) {
  const { set, cards: all, starredOnly } = await loadStudySet(id, route.query);
  const cards = twoSided(all);
  if (!cards.length) return notEnough(app, set, 0, 1);
  const opt = { answerWith: 'definition', shuffle: true, ...set.ask, ...prefs('write' + (set.pk || ''), {}) };
  let queue, wrong, roundNo, roundTotal, correctTotal;

  function start(list = cards) {
    queue = opt.shuffle ? shuffle(list) : [...list];
    wrong = [];
    roundNo = (roundNo || 0) + 1;
    roundTotal = queue.length;
    correctTotal = 0;
    ask();
  }

  function bar() {
    const done = roundTotal - queue.length;
    return `<div class="write-stats"><div><b>${queue.length}</b><span>осталось</span></div><div><b class="l-text">${wrong.length}</b><span>неверно</span></div>
      <div><b class="k-text">${correctTotal}</b><span>верно</span></div><div class="muted">раунд ${roundNo}</div></div>
      <div class="lp-bar"><span class="pb-m" style="width:${(done / roundTotal) * 100}%"></span></div>`;
  }

  function ask() {
    if (!queue.length) return roundEnd();
    const c = queue[0];
    const s = sides(c, opt.answerWith, set);
    app.innerHTML = `${header(set, 'Письмо', { starredOnly, right: '<button class="btn ghost" data-opt aria-label="Параметры">' + ic('gear') + ' Параметры</button>' })}${bar()}
      <div class="q-card"><div class="q-prompt">${opt.answerWith === 'term' ? img(s.image, 'q-img') : ''}<div class="q-word"><div class="${hanziSize(s.prompt)}">${rich(s.prompt)}</div>${pyHtml(c, s.prompt)}</div>${canSpeak(s.prompt) ? `<button class="icon" data-say aria-label="Послушать">${ic('speaker')}</button>` : ''}</div>
      <form class="write-form"><input class="answer-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Введите ${opt.answerWith === 'definition' ? (local.active() ? 'перевод' : 'определение') : (local.active() && !set.pk ? 'слово' : 'термин')}">
        <button class="btn primary">Ответить</button></form>${charBar(s.answerLang)}
      <div class="row center"><button class="btn small ghost" data-dunno>Не знаю</button></div><div data-fb></div></div>`;
    const input = $('.answer-input', app);
    bindCharBar(app, input);
    input.focus();
    $('[data-say]', app)?.addEventListener('click', () => speak(s.prompt, s.promptLang));
    $('[data-opt]', app).onclick = () => optionsDialog('Параметры письма', [
      { type: 'select', name: 'answerWith', label: 'Отвечать', options: ANSWER_WITH },
      { type: 'check', name: 'shuffle', label: 'Перемешивать' },
    ], opt, (v) => { Object.assign(opt, v); setPrefs('write' + (set.pk || ''), opt); roundNo = 0; start(); });
    let sent = false; // второе нажатие, пока показан ответ, не должно засчитать слово ещё раз
    const submit = (given) => {
      if (sent) return;
      sent = true;
      const r = checkAnswer(given, s.answer);
      input.disabled = true;
      $('[data-dunno]', app).disabled = true;
      if (r.correct) {
        correctTotal++;
        saveProgress([{ cardId: c.id, correct: true }]);
        queue.shift();
        $('[data-fb]', app).innerHTML = `<div class="fb ok">${r.almost ? `Засчитано с опечаткой. Правильно: <b>${rich(s.answer)}</b>` : 'Верно!'}</div>`;
        setTimeout(ask, r.almost ? 1600 : 600);
      } else {
        showWrong(c, s, given);
      }
    };
    $('.write-form', app).onsubmit = (e) => { e.preventDefault(); submit(input.value); };
    $('[data-dunno]', app).onclick = () => submit('');
  }

  function showWrong(c, s, given) {
    const fb = $('[data-fb]', app);
    fb.innerHTML = `<div class="fb bad">${given ? `Ваш ответ: <s>${esc(given)}</s><br>` : ''}Правильно: <b>${rich(s.answer)}</b> ${pyHtml(c, s.answer)}</div>
      <p class="q-label">Перепишите правильный ответ, чтобы продолжить</p>
      <form class="copy-form"><input class="answer-input" autocomplete="off" spellcheck="false"><button class="btn">OK</button></form>
      <div class="row center"><button class="btn ghost small" data-override>Я был прав</button></div>`;
    const ci = $('.copy-form input', fb);
    ci.focus();
    $('.copy-form', fb).onsubmit = (e) => {
      e.preventDefault();
      if (checkAnswer(ci.value, s.answer).correct) {
        wrong.push(c);
        saveProgress([{ cardId: c.id, correct: false }]);
        queue.shift();
        ask();
      } else {
        ci.classList.add('shake');
        setTimeout(() => ci.classList.remove('shake'), 400);
      }
    };
    $('[data-override]', fb).onclick = () => {
      correctTotal++;
      saveProgress([{ cardId: c.id, correct: true }]);
      queue.shift();
      ask();
    };
  }

  function roundEnd() {
    const pct = Math.round((correctTotal / roundTotal) * 100);
    app.innerHTML = `${header(set, 'Письмо', { starredOnly })}<div class="center-box">
      <h2>Раунд ${roundNo}: ${correctTotal} из ${roundTotal}</h2><div class="ring" style="--p:${pct}"><span>${pct}%</span></div>
      ${wrong.length ? `<p>Ошибки:</p><div class="term-list compact left">${wrong.map((c) => `<div class="term-row"><div class="t-term">${rich(c.term)}</div><div class="t-def">${rich(c.definition)}</div></div>`).join('')}</div>
        <button class="btn primary big" data-next>Раунд ${roundNo + 1}: ${termsWord(wrong.length)}</button>`
        : '<p>Без ошибок!</p>'}
      <button class="btn" data-restart>Начать заново</button></div>`;
    const n = $('[data-next]', app);
    if (n) { n.onclick = () => start(wrong); n.focus(); }
    $('[data-restart]', app).onclick = () => { roundNo = 0; start(); };
  }

  start();
}

/* ============================================================= Диктант */

export async function spell(app, route, id) {
  const { set, cards: all, starredOnly } = await loadStudySet(id, route.query);
  const cards = local.active() ? all.filter((c) => canSpeak(c.term)) : all.filter((c) => c.term.trim() && (c.definition.trim() || c.image));
  if (!cards.length) return notEnough(app, set, 0, 1);
  const opt = { answerWith: 'term', rate: 1, ...prefs('spell', {}) };
  let queue = shuffle(cards), done = 0, total = cards.length, mistakes = 0;
  // Сравниваем без разметки оформления (**жирный** и т. п.), регистра и лишних пробелов.
  const flat = (t) => plain(t).trim().toLowerCase().replace(/\s+/g, ' ');
  const same = (a, b) => flat(a) === flat(b);

  function ask() {
    if (!queue.length) return end();
    const c = queue[0];
    const s = sides(c, c.definition.trim() ? opt.answerWith : 'term', set);
    app.innerHTML = `${header(set, 'Диктант', { starredOnly, right: '<button class="btn ghost" data-opt aria-label="Параметры">' + ic('gear') + ' Параметры</button>' })}
      ${ttsSupported ? '' : '<p class="warn">Ваш браузер не поддерживает синтез речи, поэтому в диктанте будет показана подсказка вместо звука.</p>'}
      <div class="lp-bar"><span class="pb-m" style="width:${(done / total) * 100}%"></span></div><p class="muted center-text">${done} из ${total}</p>
      <div class="q-card"><div class="row center"><button class="btn round big-round" data-play title="Прослушать (Ctrl+Enter)">${ic('speaker')}</button>
        <button class="btn small ghost" data-slow>${ic('slow')} Медленно</button></div>
        <div class="q-prompt small">${opt.answerWith === 'term' ? img(s.image, 'q-img') : ''}<div class="${hanziSize(s.prompt)}">${rich(s.prompt)}</div></div>
        ${ttsSupported ? '' : `<p class="muted center-text">Подсказка: ${plain(s.answer).length} символов, начинается на «${esc(plain(s.answer)[0] || '')}»</p>`}
        <form class="write-form"><input class="answer-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Напишите, что услышали">
        <button class="btn primary">Проверить</button></form>${charBar(s.answerLang)}<div data-fb></div></div>`;
    const input = $('.answer-input', app);
    bindCharBar(app, input);
    input.focus();
    const play = (rate = opt.rate) => speak(s.answer, s.answerLang, rate);
    setTimeout(() => play(), 250);
    $('[data-play]', app).onclick = () => { play(); input.focus(); };
    $('[data-slow]', app).onclick = () => { play(0.55); input.focus(); };
    input.onkeydown = (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); play(); } };
    $('[data-opt]', app).onclick = () => optionsDialog('Параметры диктанта', [
      { type: 'select', name: 'answerWith', label: 'Писать', options: [['term', 'Термин'], ['definition', 'Определение']] },
      { type: 'select', name: 'rate', label: 'Скорость речи', options: [['0.7', 'Медленно'], ['1', 'Обычно'], ['1.3', 'Быстро']] },
    ], { ...opt, rate: String(opt.rate) }, (v) => { opt.answerWith = v.answerWith; opt.rate = Number(v.rate); setPrefs('spell', opt); ask(); });
    $('.write-form', app).onsubmit = (e) => {
      e.preventDefault();
      if (input.disabled) return;
      const given = input.value.trim();
      const exact = same(given, s.answer);
      input.disabled = true;
      const fb = $('[data-fb]', app);
      if (exact) {
        done++;
        queue.shift();
        saveProgress([{ cardId: c.id, correct: true }]);
        fb.innerHTML = '<div class="fb ok">Верно!</div>';
        setTimeout(ask, 700);
      } else {
        mistakes++;
        saveProgress([{ cardId: c.id, correct: false }]);
        queue.push(queue.shift());
        fb.innerHTML = `<div class="fb bad"><div class="diff">${diffHtml(given, s.answer)}</div><div>Правильно: <b>${rich(s.answer)}</b></div>
          <small class="muted"><span class="d-miss">пропущено</span> · <span class="d-extra">лишнее</span></small></div>
          <form class="copy-form"><input class="answer-input" placeholder="Напишите правильно, чтобы продолжить" autocomplete="off" spellcheck="false"><button class="btn">OK</button></form>`;
        speak(s.answer, s.answerLang, 0.8);
        const ci = $('.copy-form input', fb);
        ci.focus();
        $('.copy-form', fb).onsubmit = (ev) => {
          ev.preventDefault();
          if (same(ci.value, s.answer)) ask();
          else { ci.classList.add('shake'); setTimeout(() => ci.classList.remove('shake'), 400); }
        };
      }
    };
  }

  function end() {
    app.innerHTML = `${header(set, 'Диктант', { starredOnly })}<div class="center-box"><h2>Диктант завершён</h2>
      <p>${termsWord(total)}, ${plural(mistakes, 'ошибка', 'ошибки', 'ошибок')}.</p><button class="btn primary" data-again>Ещё раз</button></div>`;
    $('[data-again]', app).onclick = () => { queue = shuffle(cards); done = 0; mistakes = 0; ask(); };
  }
  ask();
  return () => ttsSupported && speechSynthesis.cancel();
}

/* ================================================================ Тест */

/** Буква варианта в сопоставлении; когда буквы кончились, номер. */
const letter = (j) => 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ'[j] || String(Number(j) + 1);

export async function test(app, route, id) {
  const { set, cards: all, starredOnly } = await loadStudySet(id, route.query);
  const cards = twoSided(all);
  if (cards.length < 2) return notEnough(app, set, cards.length, 2);
  const opt = { count: Math.min(20, cards.length), written: true, mc: true, tf: true, matching: true, answerWith: 'definition', ...set.ask, ...prefs('test' + (set.pk || ''), {}) };
  opt.count = Math.min(opt.count, cards.length);

  function configure() {
    app.innerHTML = `${header(set, 'Тест', { starredOnly })}<div class="center-box narrow"><h2>Настройка теста</h2><form class="test-config">
      <label class="field"><span>Количество вопросов (макс. ${cards.length})</span><input type="number" name="count" min="1" max="${cards.length}" value="${opt.count}"></label>
      <label class="field"><span>Отвечать</span><select name="answerWith"><option value="definition">Определением</option><option value="term">Термином</option><option value="both">И тем, и другим</option></select></label>
      <fieldset><legend>Типы вопросов</legend>
        <label class="toggle"><input type="checkbox" name="written" ${opt.written ? 'checked' : ''}> Письменный ответ</label>
        <label class="toggle"><input type="checkbox" name="mc" ${opt.mc ? 'checked' : ''}> Выбор ответа</label>
        <label class="toggle"><input type="checkbox" name="tf" ${opt.tf ? 'checked' : ''}> Верно / неверно</label>
        <label class="toggle"><input type="checkbox" name="matching" ${opt.matching ? 'checked' : ''}> Сопоставление</label></fieldset>
      <button class="btn primary big wide">Начать тест</button></form></div>`;
    $('[name=answerWith]', app).value = opt.answerWith;
    $('form', app).onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      Object.assign(opt, {
        count: Math.max(1, Math.min(cards.length, Number(f.count.value) || 1)), answerWith: f.answerWith.value,
        written: f.written.checked, mc: f.mc.checked, tf: f.tf.checked, matching: f.matching.checked,
      });
      if (!opt.written && !opt.mc && !opt.tf && !opt.matching) opt.mc = true;
      setPrefs('test' + (set.pk || ''), opt);
      run(build());
    };
  }

  function build() {
    const picked = sample(cards, opt.count);
    const types = ['written', 'mc', 'tf', 'matching'].filter((t) => opt[t]);
    // Сопоставлению нужно минимум 2 вопроса — иначе отдаём их другим типам.
    const per = {};
    let rest = picked.length;
    types.forEach((t, i) => {
      const n = i === types.length - 1 ? rest : Math.round(picked.length / types.length);
      per[t] = Math.min(n, rest);
      rest -= per[t];
    });
    if (per.matching === 1) { per.matching = 0; const alt = types.find((t) => t !== 'matching'); if (alt) per[alt]++; else per.mc = 1; }
    const questions = [];
    let k = 0;
    const dir = () => (opt.answerWith === 'both' ? (Math.random() < 0.5 ? 'term' : 'definition') : opt.answerWith);
    for (const t of ['written', 'mc', 'tf']) {
      for (let i = 0; i < (per[t] || 0); i++) {
        const c = picked[k++];
        const s = sides(c, dir(), set);
        const q = { type: t, card: c, ...s };
        if (t === 'mc') {
          const others = shuffle(cards.filter((x) => x.id !== c.id).map((x) => sides(x, q.answer === c.term ? 'term' : 'definition', set).answer))
            .filter((a, j, arr) => a.trim() && a !== s.answer && arr.indexOf(a) === j).slice(0, 3);
          q.options = shuffle([s.answer, ...others]);
        }
        if (t === 'tf') {
          q.truth = Math.random() < 0.5;
          const otherAns = cards.filter((x) => x.id !== c.id).map((x) => sides(x, q.answer === c.term ? 'term' : 'definition', set).answer).filter((a) => a !== s.answer);
          if (!otherAns.length) q.truth = true;
          q.shown = q.truth ? s.answer : pick(otherAns);
        }
        questions.push(q);
      }
    }
    const matchCards = picked.slice(k, k + (per.matching || 0));
    const matchDir = dir();
    const matching = matchCards.length ? {
      items: matchCards.map((c) => ({ card: c, ...sides(c, matchDir, set) })),
    } : null;
    if (matching) matching.choices = shuffle(matching.items.map((it, i) => ({ text: it.answer, i })));
    return { questions, matching, started: Date.now() };
  }

  function run(t) {
    let n = 0;
    const qHtml = t.questions.map((q, qi) => {
      n++;
      const head = `<div class="tq-head"><span class="muted">${n} / ${t.questions.length + (t.matching ? t.matching.items.length : 0)}</span>
        <span class="pill muted">${{ written: 'Письменный', mc: 'Выбор ответа', tf: 'Верно/неверно' }[q.type]}</span></div>`;
      const prompt = `<div class="tq-prompt">${q.answer === q.card.term ? img(q.image, 'q-img') : ''}${rich(q.prompt)}</div>`;
      if (q.type === 'written') return `<div class="tq" data-q="${qi}">${head}${prompt}<input class="answer-input" data-in placeholder="Ваш ответ" autocomplete="off" spellcheck="false"></div>`;
      if (q.type === 'mc') return `<div class="tq" data-q="${qi}">${head}${prompt}<div class="mc-grid">${q.options.map((o, i) => `<label class="mc-opt"><input type="radio" name="q${qi}" value="${i}">${rich(o)}</label>`).join('')}</div></div>`;
      return `<div class="tq" data-q="${qi}">${head}<div class="tf-pair">${prompt}<div class="tf-eq">=</div><div class="tq-prompt">${rich(q.shown)}</div></div>
        <div class="row center"><label class="mc-opt tf"><input type="radio" name="q${qi}" value="1">Верно</label><label class="mc-opt tf"><input type="radio" name="q${qi}" value="0">Неверно</label></div></div>`;
    }).join('');
    const mHtml = t.matching ? `<div class="tq matching"><div class="tq-head"><span class="pill muted">Сопоставление</span><span class="muted">Выберите букву подходящего ответа</span></div>
      <div class="match-cols"><div>${t.matching.items.map((it, i) => `<div class="match-row"><select data-m="${i}"><option value="">—</option>${t.matching.choices.map((_, j) => `<option value="${j}">${letter(j)}</option>`).join('')}</select><span>${rich(it.prompt)}</span></div>`).join('')}</div>
      <div>${t.matching.choices.map((ch, j) => `<div class="match-choice"><b>${letter(j)}.</b> ${rich(ch.text)}</div>`).join('')}</div></div></div>` : '';
    app.innerHTML = `${header(set, 'Тест', { starredOnly, right: '<button class="btn ghost" data-new>Новый тест</button>' })}
      <div class="test">${qHtml}${mHtml}<div class="row center"><button class="btn primary big" data-submit>Отправить ответы</button></div></div>`;
    $('[data-new]', app).onclick = configure;
    $('[data-submit]', app).onclick = async () => {
      const answers = t.questions.map((q, qi) => {
        const el = $(`[data-q="${qi}"]`, app);
        if (q.type === 'written') return $('[data-in]', el).value;
        const r = $(`input[name=q${qi}]:checked`, el);
        return r ? r.value : null;
      });
      const mAns = t.matching ? t.matching.items.map((_, i) => $(`[data-m="${i}"]`, app).value) : [];
      const blank = answers.filter((a) => a == null || a === '').length + mAns.filter((a) => a === '').length;
      if (blank && !(await confirmDialog(`Без ответа: ${blank}. Всё равно отправить?`, 'Отправить'))) return;
      grade(t, answers, mAns);
    };
  }

  function grade(t, answers, mAns) {
    let correct = 0;
    const progress = [];
    const rows = t.questions.map((q, qi) => {
      const a = answers[qi];
      let ok, given;
      if (q.type === 'written') { const r = checkAnswer(a, q.answer); ok = r.correct; given = a || '—'; }
      else if (q.type === 'mc') { ok = a != null && q.options[Number(a)] === q.answer; given = a != null ? q.options[Number(a)] : '—'; }
      else { ok = a != null && (a === '1') === q.truth; given = a == null ? '—' : a === '1' ? 'Верно' : 'Неверно'; }
      if (ok) correct++;
      progress.push({ cardId: q.card.id, correct: ok });
      return `<div class="tq ${ok ? 'ok' : 'bad'}"><div class="tq-prompt">${rich(q.prompt)}${q.type === 'tf' ? ` = ${rich(q.shown)}` : ''}</div>
        <div>Ваш ответ: <b class="${ok ? 'k-text' : 'l-text'}">${rich(given)}</b></div>
        ${ok ? '' : `<div>Правильно: <b>${q.type === 'tf' ? (q.truth ? 'Верно' : `Неверно, ${rich(q.answer)}`) : rich(q.answer)}</b></div>`}</div>`;
    });
    if (t.matching) {
      t.matching.items.forEach((it, i) => {
        const j = mAns[i];
        const ok = j !== '' && t.matching.choices[Number(j)].i === i;
        if (ok) correct++;
        progress.push({ cardId: it.card.id, correct: ok });
        rows.push(`<div class="tq ${ok ? 'ok' : 'bad'}"><div class="tq-prompt">${rich(it.prompt)}</div>
          <div>Ваш ответ: <b class="${ok ? 'k-text' : 'l-text'}">${j === '' ? '—' : `${letter(j)}. ${rich(t.matching.choices[Number(j)].text)}`}</b></div>
          ${ok ? '' : `<div>Правильно: <b>${rich(it.answer)}</b></div>`}</div>`);
      });
    }
    saveProgress(progress);
    const total = progress.length;
    const pct = Math.round((correct / total) * 100);
    const secs = Math.round((Date.now() - t.started) / 1000);
    app.innerHTML = `${header(set, 'Тест: результаты', { starredOnly })}<div class="center-box">
      <div class="ring ${pct >= 80 ? 'good' : pct >= 50 ? '' : 'poor'}" style="--p:${pct}"><span>${pct}%</span></div>
      <h2>${pct === 100 ? 'Идеально!' : pct >= 80 ? 'Отличный результат!' : pct >= 50 ? 'Неплохо, но есть что повторить.' : 'Стоит ещё позаниматься.'}</h2>
      <p>Верно ${correct} из ${total} · время ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</p>
      <div class="row center wrap"><button class="btn primary" data-new>Новый тест</button>
      <a class="btn" href="#/sets/${set.id}/learn${starredOnly ? '?starred=1' : ''}">Повторить в заучивании</a></div></div>
      <div class="test results">${rows.join('')}</div>`;
    $('[data-new]', app).onclick = configure;
    window.scrollTo(0, 0);
  }

  configure();
}

/* =============================================================== Подбор */

export async function match(app, route, id) {
  const { set, cards, starredOnly } = await loadStudySet(id, route.query);
  const seenT = new Set(), seenD = new Set(); // одинаковые плитки в игре не отличить: такие слова берём по одному
  const usable = cards.filter((c) => c.term.trim() && (c.definition.trim() || c.image))
    .filter((c) => { const d = c.definition.trim(); if (seenT.has(c.term) || (d && seenD.has(d))) return false; seenT.add(c.term); if (d) seenD.add(d); return true; });
  if (usable.length < 2) return notEnough(app, set, usable.length, 2);
  let timer = null;

  async function intro(lastResult) {
    clearInterval(timer);
    let board = { top: [], best: null };
    try { board = await api(`/api/sets/${set.id}/match`); } catch { /* ignore */ }
    app.innerHTML = `${header(set, 'Подбор', { starredOnly })}<div class="center-box">
      ${lastResult ? `<h2>${fmtTime(lastResult.ms)}</h2>${lastResult.pb ? '<p class="k-text">' + ic('trophy') + ' Новый личный рекорд!</p>' : lastResult.prev ? `<p class="muted">Ваш рекорд: ${fmtTime(lastResult.prev)}</p>` : ''}`
        : `<h2>Готовы играть?</h2><p>Соедините все термины с определениями как можно быстрее. За ошибку +1 секунда.</p>`}
      <button class="btn primary big" data-start>${lastResult ? 'Играть снова' : 'Начать игру'}</button>
      ${board.top.length ? `<h3>Лучшие результаты</h3><ol class="leader">${board.top.map((r) => `<li><span>${esc(r.username)}</span><b>${fmtTime(r.ms)}</b></li>`).join('')}</ol>` : ''}
      ${!state.user && !local.active() ? '<p class="muted">Войдите, чтобы сохранять рекорды.</p>' : ''}</div>`;
    $('[data-start]', app).onclick = play;
  }

  function play() {
    const pairs = sample(usable, Math.min(6, usable.length));
    const tiles = shuffle(pairs.flatMap((c) => [
      { pid: c.id, html: rich(c.term) },
      { pid: c.id, html: c.definition.trim() ? rich(c.definition) : img(c.image, 'tile-img') },
    ]));
    let selected = null, left = pairs.length, penalty = 0;
    const start = performance.now();
    app.innerHTML = `${header(set, 'Подбор', { starredOnly, right: '<span class="match-timer">0.0 с</span>' })}
      <div class="match-grid">${tiles.map((t, i) => `<button class="match-tile" data-i="${i}">${t.html}</button>`).join('')}</div>`;
    const tEl = $('.match-timer', app);
    timer = setInterval(() => (tEl.textContent = fmtTime(performance.now() - start + penalty)), 100);
    $$('.match-tile', app).forEach((b) => (b.onclick = () => {
      const i = Number(b.dataset.i);
      if (b.classList.contains('gone')) return;
      if (selected === null) { selected = i; b.classList.add('sel'); return; }
      if (selected === i) { selected = null; b.classList.remove('sel'); return; }
      const a = $(`.match-tile[data-i="${selected}"]`, app);
      if (tiles[selected].pid === tiles[i].pid) {
        a.classList.remove('sel');
        a.classList.add('ok', 'gone');
        b.classList.add('ok', 'gone');
        left--;
        if (!left) finish(performance.now() - start + penalty);
      } else {
        penalty += 1000;
        [a, b].forEach((x) => { x.classList.remove('sel'); x.classList.add('bad'); setTimeout(() => x.classList.remove('bad'), 450); });
      }
      selected = null;
    }));
  }

  async function finish(ms) {
    clearInterval(timer);
    let res = {};
    if (state.user || local.active()) {
      try { res = await api(`/api/sets/${set.id}/match`, { method: 'POST', body: { ms } }); } catch { /* ignore */ }
    }
    setTimeout(() => intro({ ms, pb: res.personalBest && res.previousBest != null, prev: res.previousBest }), 350);
  }

  intro();
  return () => clearInterval(timer);
}

/* ============================================================ Гравитация */

export async function gravity(app, route, id) {
  const { set, cards: all, starredOnly } = await loadStudySet(id, route.query);
  const cards = twoSided(all);
  if (!cards.length) return notEnough(app, set, 0, 1);
  const opt = { answerWith: 'term', difficulty: 'medium', ...prefs('gravity', {}) };
  const hsKey = `gravity-hs-${set.id}`;
  let raf = null, left = false;

  function intro(result) {
    if (left) return;
    cancelAnimationFrame(raf);
    const hs = prefs(hsKey, 0);
    app.innerHTML = `${header(set, 'Гравитация', { starredOnly })}<div class="center-box narrow">
      ${result ? `<h2>Игра окончена</h2><p class="big-num">${result.score}</p><p>Уровень ${result.level} · ${result.score > hs ? ic('trophy') + ' новый рекорд!' : `рекорд: ${hs}`}</p>`
        : '<h2>' + ic('comet') + ' Гравитация</h2><p>Защитите планету: вводите ответ, пока астероид не упал. Ошиблись? Перепишите правильный ответ. Три промаха, и игра окончена.</p>'}
      <form><label class="field"><span>Сложность</span><select name="difficulty"><option value="easy">Лёгкая</option><option value="medium">Средняя</option><option value="hard">Сложная</option></select></label>
      <label class="field"><span>Отвечать</span><select name="answerWith"><option value="term">Термином</option><option value="definition">Определением</option></select></label>
      <button class="btn primary big wide">${result ? 'Играть снова' : 'Старт'}</button></form>
      ${!result && hs ? `<p class="muted">Ваш рекорд: ${hs}</p>` : ''}</div>`;
    if (result && result.score > hs) setPrefs(hsKey, result.score);
    $('[name=difficulty]', app).value = opt.difficulty;
    $('[name=answerWith]', app).value = opt.answerWith;
    $('form', app).onsubmit = (e) => {
      e.preventDefault();
      opt.difficulty = e.target.difficulty.value;
      opt.answerWith = e.target.answerWith.value;
      setPrefs('gravity', opt);
      play();
    };
  }

  function play() {
    const base = { easy: 22000, medium: 15000, hard: 10000 }[opt.difficulty];
    let score = 0, level = 1, lives = 3, streak = 0, pool = [], current = null, fallStart = 0, paused = false, retry = [];
    app.innerHTML = `${header(set, 'Гравитация', { starredOnly, right: '<span class="g-hud"></span>' })}
      <div class="gravity"><div class="g-sky"><div class="asteroid"><div class="a-text"></div></div><div class="g-overlay" hidden></div></div><div class="g-ground"></div></div>
      <form class="write-form g-form"><input class="answer-input" autocomplete="off" spellcheck="false" placeholder="Введите ответ"><button class="btn primary">Ответить</button></form>`;
    const sky = $('.g-sky', app), ast = $('.asteroid', app), input = $('.answer-input', app), hud = $('.g-hud', app), overlay = $('.g-overlay', app);
    const drawHud = () => (hud.innerHTML = `Счёт <b>${score}</b> · Ур. <b>${level}</b> · ${ic('heart', 'on').repeat(lives)}${ic('heart', 'off').repeat(3 - lives)}`);
    drawHud();
    input.focus();

    function nextCard() {
      if (retry.length && Math.random() < 0.5) return retry.shift();
      if (!pool.length) pool = shuffle(cards);
      return pool.shift();
    }
    function spawn() {
      if (left) return; // вышли из игры, пока взрывался астероид
      current = nextCard();
      const s = sides(current, opt.answerWith === 'term' ? 'term' : 'definition', set);
      current.s = s;
      $('.a-text', ast).innerHTML = rich(s.prompt);
      ast.style.left = `${10 + Math.random() * 55}%`;
      ast.className = 'asteroid';
      fallStart = performance.now();
      paused = false;
      input.value = '';
      input.focus();
      raf = requestAnimationFrame(tick);
    }
    function duration() { return Math.max(4000, base * Math.pow(0.88, level - 1)); }
    function tick(t) {
      if (paused) return;
      const p = (t - fallStart) / duration();
      ast.style.top = `${p * (sky.clientHeight - ast.offsetHeight)}px`;
      if (p >= 1) return miss('');
      raf = requestAnimationFrame(tick);
    }
    function miss(given) {
      paused = true;
      cancelAnimationFrame(raf);
      lives--;
      streak = 0;
      retry.push(current);
      saveProgress([{ cardId: current.id, correct: false }]);
      drawHud();
      ast.classList.add('crash');
      const s = current.s;
      overlay.hidden = false;
      overlay.innerHTML = `<div class="fb bad">${given ? `Ваш ответ: <s>${esc(given)}</s><br>` : 'Астероид упал!<br>'}
        ${rich(s.prompt)} → <b>${rich(s.answer)}</b></div>
        ${lives > 0 ? '<p>Перепишите правильный ответ, чтобы продолжить</p>' : ''}`;
      input.value = '';
      input.focus();
      input.dataset.mode = lives > 0 ? 'copy' : 'over';
      if (lives <= 0) setTimeout(() => intro({ score, level }), 1800);
    }
    $('.g-form', app).onsubmit = (e) => {
      e.preventDefault();
      if (input.dataset.mode === 'over') return;
      const s = current.s;
      if (input.dataset.mode === 'copy') {
        if (checkAnswer(input.value, s.answer).correct) {
          input.dataset.mode = '';
          overlay.hidden = true;
          spawn();
        } else {
          input.classList.add('shake');
          setTimeout(() => input.classList.remove('shake'), 400);
        }
        return;
      }
      if (paused || !input.value.trim()) return;
      if (checkAnswer(input.value, s.answer).correct) {
        paused = true;
        cancelAnimationFrame(raf);
        saveProgress([{ cardId: current.id, correct: true }]);
        score += 10 * level;
        streak++;
        if (streak % 8 === 0) { level++; toast(`Уровень ${level}!`); }
        drawHud();
        ast.classList.add('boom');
        setTimeout(spawn, 350);
      } else {
        miss(input.value);
      }
    };
    spawn();
  }

  intro();
  return () => { left = true; cancelAnimationFrame(raf); };
}

/* ======================================================== Повторение */

/** Человекочитаемый интервал: «10 мин», «5 ч», «3 дн.», «2 мес.». */
export function fmtInterval(ms) {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${Math.max(1, min)} мин`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ч`;
  const d = Math.round(h / 24);
  if (d < 31) return `${d} дн.`;
  const mo = Math.round(d / 30);
  if (mo < 12) return `${mo} мес.`;
  return `${Math.round(d / 365)} г.`;
}

const GRADES = [
  [1, 'Снова', 'again'],
  [2, 'Трудно', 'hard'],
  [3, 'Хорошо', 'good'],
  [4, 'Легко', 'easy'],
];

/**
 * Интервальное повторение: карточки, срок повтора которых наступил, плюс новые карточки набора.
 * id — номер набора или null (повторение по всем наборам).
 */
export async function review(app, route, id) {
  if (!state.user) {
    app.innerHTML = `<div class="center-box"><h2>Нужно войти</h2><p>Расписание повторений хранится в аккаунте.</p>
      <a class="btn primary" href="#/login?next=${encodeURIComponent(location.hash)}">Войти</a></div>`;
    return;
  }
  const opt = { front: 'term', newPerDay: 20, ...prefs('review', {}) };
  const load = () => api(`/api/review?${id ? `set=${id}&` : ''}new=${opt.newPerDay}`);
  let data = await load();
  let queue, idx, flipped, done, stats;

  const back = id ? `#/sets/${id}` : '#/cards';
  const head = (title) => `<div class="study-head">
    <a class="btn ghost sh-back" href="${back}">${ic('back')}<span>${data.set ? esc(data.set.title) : 'К карточкам'}</span></a>
    <div class="study-title">${title}</div>
    <div class="row">${id ? '<button class="btn ghost" data-opt aria-label="Параметры">' + ic('gear') + ' Параметры</button>' : ''}</div></div>`;

  function reset() {
    // Сначала карточки, срок которых наступил, затем новые (перемешанные).
    queue = [...data.cards.filter((c) => !c.isNew), ...shuffle(data.cards.filter((c) => c.isNew))];
    idx = 0;
    flipped = false;
    done = 0;
    stats = { 1: 0, 2: 0, 3: 0, 4: 0 };
  }
  reset();

  function face(c, side) {
    const text = side === 'term' ? c.term : c.definition;
    const im = side === 'definition' ? img(c.image, 'fc-img') : '';
    return `${im}<div class="fc-text ${String(text).length > 120 ? 'long' : hanziSize(text)}">${rich(text)}</div>${side === 'definition' ? exampleHtml(c) : ''}`;
  }

  function bindOpt() {
    const b = $('[data-opt]', app);
    if (b) b.onclick = () => optionsDialog('Параметры повторения', [
      { type: 'select', name: 'front', label: 'Лицевая сторона', options: [['term', 'Термин'], ['definition', 'Определение']] },
      { type: 'number', name: 'newPerDay', label: 'Новых карточек за сессию', min: 0, max: 100 },
    ], opt, async (v) => { Object.assign(opt, v); setPrefs('review', opt); data = await load(); reset(); draw(); });
  }

  function draw() {
    if (idx >= queue.length) return drawEnd();
    const c = queue[idx];
    const front = opt.front;
    const backSide = front === 'term' ? 'definition' : 'term';
    const left = queue.length - idx;
    app.innerHTML = `${head('Повторение')}
      <div class="fc-counters"><span class="muted">Осталось: <b>${left}</b>${c.isNew ? ' · <span class="pill">новая</span>' : ''}${!id ? ` · ${esc(c.setTitle)}` : ''}</span></div>
      <div class="fc-wrap"><div class="flashcard ${flipped ? 'flipped' : ''}" tabindex="0">
        <div class="fc-face fc-front">${face(c, front)}</div>
        <div class="fc-face fc-rear">${face(c, backSide)}</div>
        <div class="fcard-tools"><button class="icon" data-say title="Озвучить">${ic('speaker')}</button></div>
      </div></div>
      ${flipped
        ? `<div class="grades">${GRADES.map(([g, label, cls]) => `<button class="btn grade ${cls}" data-grade="${g}">
            <b>${label}</b><span>${fmtInterval(c.preview[g - 1])}</span></button>`).join('')}</div>`
        : '<div class="row center"><button class="btn primary big" data-show>Показать ответ</button></div>'}
      <p class="hint kbd-hint">Пробел: перевернуть · 1–4: оценка снова, трудно, хорошо, легко</p>`;
    $('.flashcard', app).onclick = (e) => { if (!e.target.closest('.fcard-tools')) flip(); };
    $('[data-say]', app).onclick = (e) => {
      e.stopPropagation();
      const side = flipped ? backSide : front;
      if (side === 'term') sayTerm(c, c.termLang); else speak(c.definition, c.defLang);
    };
    const show = $('[data-show]', app);
    if (show) show.onclick = flip;
    $$('[data-grade]', app).forEach((b) => (b.onclick = () => grade(Number(b.dataset.grade))));
    bindOpt();
  }

  function flip() {
    flipped = !flipped;
    draw();
  }

  /** Ответ засчитан сразу, на сервер уходит следом и по порядку. Не дошёл: термин вернётся в конце. */
  let sending = Promise.resolve();
  function grade(g) {
    if (!flipped || idx >= queue.length) return;
    const c = queue[idx];
    stats[g]++;
    done++;
    // «Снова» — карточка вернётся в конце этой же сессии.
    const again = g === 1 ? { ...c, isNew: false } : null;
    if (again) queue.push(again);
    sending = sending.then(() => api('/api/review', { method: 'POST', body: { cardId: c.id, grade: g } })).then((r) => {
      if (again) again.preview = r.preview;
    }, (e) => {
      toast(e.message, 'err');
      stats[g]--;
      done--;
      const over = idx >= queue.length;
      if (!again) queue.push(c);
      if (over && app.isConnected) draw();
    });
    idx++;
    flipped = false;
    draw();
  }

  async function drawEnd() {
    if (!data.cards.length) {
      app.innerHTML = `${head('Повторение')}<div class="center-box">
        <h2>${ic('check')} На сегодня всё повторено</h2>
        <p>${data.dueNext24h ? `В ближайшие сутки подойдёт время повторить ещё ${termsWord(data.dueNext24h)}.` : 'Новых повторений пока нет.'}</p>
        ${id ? `<p class="muted">Термины попадают в расписание, когда вы учите их здесь или выучиваете в режиме «Заучивание».</p>
          <div class="row center wrap"><a class="btn primary" href="#/sets/${id}/learn">Заучивание</a><a class="btn" href="#/sets/${id}">К набору</a></div>`
          : '<a class="btn primary" href="#/library">Мои наборы</a>'}
      </div>`;
      bindOpt();
      return;
    }
    await sending;
    if (idx < queue.length) return; // ответ не дошёл, термин вернулся
    const fresh = await load().catch(() => null);
    const next = fresh ? fresh.dueNext24h : 0;
    app.innerHTML = `${head('Повторение')}<div class="center-box">
      <h2>Сессия завершена</h2>
      <p>Оценок: <b>${done}</b> · снова ${stats[1]} · трудно ${stats[2]} · хорошо ${stats[3]} · легко ${stats[4]}</p>
      <p class="muted">${next ? `В ближайшие сутки ещё ${termsWord(next)}.` : 'Следующие повторы будут в ближайшие дни, они появятся в карточках.'}</p>
      <div class="row center wrap">
        ${fresh && fresh.cards.length ? `<button class="btn primary" data-more>Продолжить (${fresh.cards.length})</button>` : ''}
        <a class="btn" href="${back}">${id ? 'К набору' : 'К карточкам'}</a></div></div>`;
    const more = $('[data-more]', app);
    if (more) more.onclick = () => { data = fresh; reset(); draw(); };
    bindOpt();
  }

  const onKey = (e) => {
    if (e.target.closest('input, textarea, select, .modal')) return;
    if (idx >= queue.length) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!flipped) flip(); else grade(3); }
    else if (/^[1-4]$/.test(e.key) && flipped) grade(Number(e.key));
  };
  document.addEventListener('keydown', onKey);
  draw();
  return () => document.removeEventListener('keydown', onKey);
}

/* ========================================================= Диаграмма */

/**
 * Режим «Диаграмма»: точки на картинке набора.
 * Чередуются два вида вопросов: «найдите на картинке» (щелчок по точке) и «что это за точка» (выбор термина).
 */
export async function diagram(app, route, id) {
  const { set, starredOnly } = await loadStudySet(id, route.query);
  const all = pinned(set.cards);
  if (!set.diagram || all.length < 2) {
    app.innerHTML = `${header(set, 'Диаграмма')}<div class="center-box"><p>Для этого режима у набора должна быть диаграмма с минимум двумя отмеченными терминами.</p>
      ${set.isOwner ? `<a class="btn primary" href="#/sets/${set.id}/edit">Отметить в редакторе</a>` : `<a class="btn primary" href="#/sets/${set.id}">Назад к набору</a>`}</div>`;
    return;
  }
  const starred = new Set(set.starred);
  const studyCards = starredOnly && all.some((c) => starred.has(c.id)) ? all.filter((c) => starred.has(c.id)) : all;
  let queue, done, wrong, retried, locked, n;

  function reset() {
    queue = shuffle(studyCards).map((c, i) => ({ c, type: i % 2 ? 'name' : 'locate' }));
    done = 0;
    wrong = [];
    retried = new Set();
    n = 0;
  }
  reset();

  const allPins = (extra = {}) => all.map((c) => ({ key: c.id, x: c.dx, y: c.dy, label: '', cls: extra[c.id] || '' }));

  function ask() {
    locked = false;
    if (!queue.length) return drawEnd();
    const { c, type } = queue[0];
    n++;
    const total = studyCards.length;
    let side;
    if (type === 'locate') {
      side = `<p class="q-label">Найдите на картинке</p><div class="q-prompt"><div class="${hanziSize(c.term)}">${rich(c.term)}</div>${canSpeak(c.term) ? `<button class="icon" data-say aria-label="Послушать">${ic('speaker')}</button>` : ''}</div>
        <p class="muted small-text">Нажмите на нужную точку</p>`;
    } else {
      const others = shuffle(all.filter((x) => x.id !== c.id && plain(x.term) !== plain(c.term))).slice(0, 3);
      const opts = shuffle([c, ...others]);
      side = `<p class="q-label">Что отмечено оранжевой точкой?</p><div class="opts">${opts.map((o, i) => `<button class="mc-opt" data-o="${o.id}"><span class="key">${i + 1}</span>${rich(o.term)}</button>`).join('')}</div>`;
    }
    app.innerHTML = `${header(set, 'Диаграмма', { starredOnly })}
      <div class="fc-counters"><span class="muted">Вопрос ${Math.min(done + 1, total)} из ${total}${wrong.length ? ` · ошибок: ${wrong.length}` : ''}</span></div>
      <div class="diagram-study">${diagramHtml(set.diagram, allPins(type === 'name' ? { [c.id]: 'active' } : {}))}
        <div class="diagram-q">${side}<div data-fb></div></div></div>`;
    const say = $('[data-say]', app);
    if (say) say.onclick = () => sayTerm(c, set.termLang);
    if (type === 'locate') {
      $$('.pin', app).forEach((p) => (p.onclick = () => answer(Number(p.dataset.pin) === c.id, Number(p.dataset.pin))));
    } else {
      $$('.pin', app).forEach((p) => (p.disabled = true));
      $$('[data-o]', app).forEach((b) => (b.onclick = () => answer(Number(b.dataset.o) === c.id, Number(b.dataset.o))));
    }
  }

  function answer(ok, pickedId) {
    if (locked) return;
    locked = true;
    const { c, type } = queue.shift();
    // Точки: верная — зелёная, ошибочный выбор — красная.
    $$('.pin', app).forEach((p) => {
      const pid = Number(p.dataset.pin);
      p.disabled = true;
      if (pid === c.id) { p.classList.remove('active'); p.classList.add('ok'); p.textContent = '✓'; }
      else if (type === 'locate' && pid === pickedId && !ok) { p.classList.add('bad'); p.title = plain(all.find((x) => x.id === pid)?.term || ''); }
      else p.classList.add('dim');
    });
    $$('[data-o]', app).forEach((b) => {
      b.disabled = true;
      if (Number(b.dataset.o) === c.id) b.classList.add('right');
      else if (Number(b.dataset.o) === pickedId) b.classList.add('wrong');
    });
    if (!retried.has(c.id)) saveProgress([{ cardId: c.id, correct: ok }]);
    const fb = $('[data-fb]', app);
    if (ok) {
      done++;
      fb.innerHTML = `<div class="fb ok">${pick(['Верно!', 'Точно!', 'Отлично!'])}</div>`;
      const t = setTimeout(ask, 800);
      fb.onclick = () => { clearTimeout(t); ask(); };
    } else {
      if (!retried.has(c.id)) wrong.push(c);
      retried.add(c.id);
      // Ошибка: вопрос вернётся в конце, другим видом.
      queue.push({ c, type: type === 'locate' ? 'name' : 'locate' });
      const picked = all.find((x) => x.id === pickedId);
      fb.innerHTML = `<div class="fb bad">${type === 'locate' && picked ? `Вы выбрали: ${rich(picked.term)}<br>` : ''}Правильно: <b>${rich(c.term)}</b> (зелёная точка)</div>
        <div class="row center"><button class="btn primary" data-cont>Продолжить</button></div>`;
      const cont = $('[data-cont]', fb);
      cont.focus();
      cont.onclick = ask;
    }
  }

  function drawEnd() {
    const total = studyCards.length;
    const right = total - wrong.length;
    const pct = Math.round((right / total) * 100);
    app.innerHTML = `${header(set, 'Диаграмма', { starredOnly })}<div class="center-box">
      <h2>${wrong.length ? 'Хорошая работа!' : 'Без единой ошибки!'}</h2>
      <div class="ring" style="--p:${pct}"><span>${pct}%</span></div>
      <p>С первой попытки: <b>${right} из ${total}</b></p>
      ${wrong.length ? `<div class="term-list compact left">${wrong.map((c) => `<div class="term-row"><div class="t-term">${rich(c.term)}</div><div class="t-def">${rich(c.definition)}</div></div>`).join('')}</div>` : ''}
      <div class="row center wrap"><button class="btn primary" data-again>Ещё раз</button><a class="btn" href="#/sets/${set.id}">К набору</a></div></div>`;
    $('[data-again]', app).onclick = () => { reset(); ask(); };
  }

  const onKey = (e) => {
    if (e.target.closest('input, textarea, select, .modal') || locked) return;
    if (/^[1-4]$/.test(e.key)) { const b = $$('[data-o]', app)[Number(e.key) - 1]; if (b) b.click(); }
  };
  document.addEventListener('keydown', onKey);
  ask();
  return () => document.removeEventListener('keydown', onKey);
}

/* ======================================================== Репетитор (ИИ) */

const TUTOR_PROMPTS = [
  [ic('target') + ' Проверь меня', 'Проверь меня по этому набору: задавай по одному вопросу и жди мой ответ.'],
  [ic('bulb') + ' Объясни трудное', 'Какие термины из набора обычно путают? Объясни разницу простыми словами.'],
  [ic('brain') + ' Придумай мнемоники', 'Придумай короткие мнемоники или ассоциации для нескольких терминов из набора.'],
  [ic('note') + ' Примеры', 'Приведи примеры использования нескольких терминов из набора в предложениях.'],
];

/** Чат с ИИ-репетитором по карточкам набора. История хранится только на этой странице. */
export async function tutor(app, route, id) {
  const set = await api(`/api/sets/${id}`);
  if (!state.user) {
    app.innerHTML = `${header(set, 'Репетитор')}<div class="center-box"><p>Войдите, чтобы заниматься с репетитором.</p>
      <a class="btn primary" href="#/login?next=${encodeURIComponent(location.hash)}">Войти</a></div>`;
    return;
  }
  const status = await api('/api/ai/status').catch(() => ({ enabled: false }));
  if (!status.enabled) {
    app.innerHTML = `${header(set, 'Репетитор')}<div class="center-box"><p>ИИ-функции не настроены на этом сервере.</p>
      <p class="muted">Владельцу сайта нужно добавить переменную окружения <code>ANTHROPIC_API_KEY</code>.</p></div>`;
    return;
  }
  const messages = [];
  let busy = false;

  app.innerHTML = `${header(set, 'Репетитор')}
    <div class="chat">
      <div class="chat-log" aria-live="polite"></div>
      <div class="chat-prompts row wrap">${TUTOR_PROMPTS.map(([l], i) => `<button class="chip" data-p="${i}">${l}</button>`).join('')}</div>
      <form class="chat-form"><textarea rows="1" placeholder="Спросите о терминах набора или ответьте репетитору…"></textarea>
        <button class="btn primary">Отправить</button></form>
      <p class="muted small-text">Ответы пишет ИИ и могут содержать ошибки. ${status.left != null ? `Осталось запросов сегодня: <span data-left>${status.left}</span>.` : ''}</p>
    </div>`;
  const log = $('.chat-log', app);
  const ta = $('textarea', app);

  function draw() {
    log.innerHTML = messages.length
      ? messages.map((m) => `<div class="msg ${m.role}">${rich(m.content)}</div>`).join('') + (busy ? '<div class="msg assistant typing">…</div>' : '')
      : `<div class="chat-empty"><b>${ic('chat')} Репетитор по набору «${esc(set.title)}»</b><p class="muted">Он знает все ${termsWord(set.cards.length)} набора: проверит вас, объяснит непонятное и подскажет, как запомнить.</p></div>`;
    log.scrollTop = log.scrollHeight;
  }

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    messages.push({ role: 'user', content: text });
    busy = true;
    draw();
    try {
      const r = await api(`/api/sets/${set.id}/tutor`, { method: 'POST', body: { messages } });
      messages.push({ role: 'assistant', content: r.reply });
      const left = $('[data-left]', app);
      if (left) left.textContent = Math.max(0, Number(left.textContent) - 1);
    } catch (e) {
      messages.pop();
      ta.value = text;
      toast(e.message, 'err');
    } finally {
      busy = false;
      draw();
      ta.focus();
    }
  }

  $('.chat-form', app).onsubmit = (e) => { e.preventDefault(); const t = ta.value; ta.value = ''; send(t); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('.chat-form', app).requestSubmit(); } };
  $$('[data-p]', app).forEach((b) => (b.onclick = () => send(TUTOR_PROMPTS[Number(b.dataset.p)][1])));
  draw();
  ta.focus();
}

/* ============================================================ Прописи */

const HZ_STAGES = { all: ['watch', 'trace', 'free'], practice: ['trace', 'free'], free: ['free'] };
const HZ_LABEL = { watch: 'Смотрим', trace: 'Трафарет', free: 'Сами' };
const HZ_REPS = [1, 3, 5, 10];
/**
 * Прописи: как писать иероглиф. Для каждого иероглифа термина три этапа:
 * анимация порядка черт → обводка по трафарету → письмо по памяти с проверкой черт.
 * Термин засчитывается, если все его иероглифы написаны по памяти почти без ошибок;
 * иначе он возвращается через пару карточек (уже без анимации).
 */
export async function hanzi(app, route, id) {
  const { set, cards: all, starredOnly } = await loadStudySet(id, route.query);
  const side = hanziSide(all);
  const cards = side ? all.filter((c) => hanChars(c[side]).length) : [];
  if (!cards.length) {
    app.innerHTML = `${header(set, 'Прописи')}<div class="center-box"><p>В этом наборе нет китайских иероглифов.</p>
      <a class="btn primary" href="#/sets/${set.id}">Назад к набору</a></div>`;
    return;
  }
  const other = side === 'term' ? 'definition' : 'term';
  const lang = (side === 'term' ? set.termLang : set.defLang) || 'zh';
  const opt = { stages: 'all', hints: 3, shuffle: true, reps: 1, ...prefs('hanzi', {}) };
  const HW = await loadHanziWriter();

  let queue, done, failedCards, total, writer = null, timer = null, onEnter = null;

  function reset() {
    const list = opt.shuffle ? shuffle(cards) : [...cards];
    queue = list.map((c) => ({ c, chars: hanChars(c[side]), stages: HZ_STAGES[opt.stages] || HZ_STAGES.all, ci: 0, si: 0, ok: true }));
    total = queue.length;
    done = 0;
    failedCards = new Set();
  }

  function stopWriter() {
    clearTimeout(timer);
    onEnter = null;
    if (writer) {
      try { writer.cancelQuiz(); writer.pauseAnimation(); } catch { /* ignore */ }
      writer = null;
    }
  }

  /** Слово с отмеченным текущим иероглифом; при письме по памяти текущий и следующие скрыты. */
  function wordHtml(it, hide) {
    return [...plain(it.c[side])].map((ch) => {
      const i = it.chars.indexOf(ch);
      if (i < 0) return esc(ch);
      if (i === it.ci) return `<span class="hz-cur">${hide ? '?' : esc(ch)}</span>`;
      if (i > it.ci && hide) return '<span class="hz-hidden">□</span>';
      return `<span class="${i < it.ci ? 'hz-done' : ''}">${esc(ch)}</span>`;
    }).join('');
  }

  function advance() {
    const it = queue[0];
    it.n = 0; // счётчик удачных написаний свой у каждого иероглифа
    if (it.si < it.stages.length - 1) it.si++;
    else if (it.ci < it.chars.length - 1) { it.ci++; it.si = 0; }
    else return finishCard();
    draw();
  }

  function finishCard() {
    const it = queue.shift();
    saveProgress([{ cardId: it.c.id, correct: it.ok }]);
    if (it.ok) done++;
    else if (opt.reps > 1) { failedCards.add(it.c.id); done++; } // уже написан нужное число раз, в очередь не возвращаем
    else {
      failedCards.add(it.c.id);
      // Повтор — через пару карточек, уже без анимации.
      const stages = it.stages.length > 1 ? it.stages.filter((s) => s !== 'watch') : it.stages;
      queue.splice(Math.min(2, queue.length), 0, { ...it, stages, ci: 0, si: 0, ok: true });
    }
    draw();
  }

  function draw() {
    stopWriter();
    if (!queue.length) return drawEnd();
    const it = queue[0];
    const ch = it.chars[it.ci];
    const stage = it.stages[it.si];
    // Поле целиком помещается на экране телефона вместе с кнопками.
    const size = Math.max(200, Math.min(400, window.innerWidth - 88, window.innerHeight - 480));
    const ctrl = {
      watch: `<button class="btn" data-replay title="Сначала">${ic('replay')} Заново</button><button class="btn" data-pause>${ic('pause')} Пауза</button>
        <button class="btn" data-step>По черте ${ic('next')}</button><button class="btn primary" data-next>Дальше</button>`,
      trace: '<button class="btn" data-hint>' + ic('bulb') + ' Подсказка</button><button class="btn" data-restart>' + ic('replay') + ' Заново</button><button class="btn ghost" data-watch>' + ic('play') + ' Показать</button>',
      free: '<button class="btn" data-hint>' + ic('bulb') + ' Подсказка</button><button class="btn" data-giveup>' + ic('shrug') + ' Не помню</button>',
    }[stage];
    app.innerHTML = `${header(set, 'Прописи', { starredOnly, right: '<button class="btn ghost" data-opt aria-label="Параметры">' + ic('gear') + ' Параметры</button>' })}
      <div class="lp-bar"><span class="pb-m" style="width:${(done / total) * 100}%"></span></div>
      <p class="muted center-text">${done} из ${total}${it.chars.length > 1 ? ` · иероглиф ${it.ci + 1} из ${it.chars.length}` : ''}</p>
      <div class="q-card hz-card">
        <div class="hz-steps">${it.stages.map((s, i) => `<span class="hz-step${i === it.si ? ' active' : i < it.si ? ' done' : ''}">${it.stages.length > 1 ? `${i + 1}. ` : ''}${HZ_LABEL[s]}</span>`).join('')}</div>
        <div class="hz-reps" role="group" aria-label="Сколько раз написать правильно"><span>Написать правильно</span>${HZ_REPS.map((n) => `<button type="button" data-reps="${n}" class="${n === opt.reps ? 'on' : ''}" aria-pressed="${n === opt.reps}">${n}×</button>`).join('')}</div>
        <div class="hz-word"><span>${wordHtml(it, stage === 'free')}</span>${pyHtml(it.c, it.c[side])}<button class="icon" data-say title="Произнести">${ic('speaker')}</button></div>
        <div class="hz-meaning">${rich(it.c[other].trim().replace(/\s*\n+\s*/g, ' · '))}</div>
        <p class="hz-info muted" data-info>Загрузка…</p>
        <div class="hz-box" style="width:${size}px;height:${size}px">${HZ_GRID}<div class="hz-target"></div></div>
        <div class="row center wrap hz-ctrl">${ctrl}</div>
        <div data-fb></div>
      </div>`;
    const info = (t) => { const el = $('[data-info]', app); if (el) el.textContent = t; };
    const fb = $('[data-fb]', app);
    $('[data-say]', app).onclick = () => speak(plain(it.c[side]), lang);
    $('[data-opt]', app).onclick = openOptions;
    $$('[data-reps]', app).forEach((b) => (b.onclick = () => { opt.reps = Number(b.dataset.reps); setPrefs('hanzi', opt); draw(); }));
    const count = () => (stage === 'free' && opt.reps > 1 ? ` Получилось ${Math.min(it.n || 0, opt.reps)} из ${opt.reps}.` : '');

    let strokes = 0;
    const col = hzColors();
    const w = HW.create($('.hz-target', app), ch, {
      width: size, height: size, padding: 12, renderer: 'svg',
      showCharacter: stage === 'watch', showOutline: stage !== 'free',
      strokeColor: col.ink, outlineColor: col.outline, highlightColor: col.accent, drawingColor: col.accent, drawingWidth: 6,
      strokeAnimationSpeed: 1, delayBetweenStrokes: 300, delayBetweenLoops: 1500,
      showHintAfterMisses: stage === 'trace' ? 1 : Number(opt.hints) || false,
      highlightOnComplete: true, charDataLoader: loadStrokes,
      onLoadCharDataSuccess: (d) => {
        strokes = d.strokes.length;
        info({ watch: `${plural(strokes, 'черта', 'черты', 'черт')}: смотрите порядок`, trace: `${plural(strokes, 'черта', 'черты', 'черт')}: обведите по трафарету`, free: `${plural(strokes, 'черта', 'черты', 'черт')}: напишите по памяти` }[stage] + (count() && '.' + count()));
      },
      onLoadCharDataError: () => {
        if (writer !== w) return;
        info('');
        fb.innerHTML = `<div class="fb bad">Для «${esc(ch)}» не удалось загрузить порядок черт (нет данных или нет сети).</div>
          <div class="row center"><button class="btn primary" data-skip>Пропустить</button></div>`;
        $('[data-skip]', fb).onclick = () => { it.si = it.stages.length - 1; advance(); };
      },
    });
    writer = w;
    const alive = () => writer === w;

    if (stage === 'watch') {
      let paused = false, step = -1;
      const pauseBtn = $('[data-pause]', app);
      const setPaused = (p) => { paused = p; pauseBtn.innerHTML = p ? ic('play') + ' Продолжить' : ic('pause') + ' Пауза'; };
      const loop = () => { step = -1; setPaused(false); w.loopCharacterAnimation(); };
      loop();
      $('[data-replay]', app).onclick = loop;
      pauseBtn.onclick = () => {
        if (step >= 0) return loop();
        if (paused) w.resumeAnimation(); else w.pauseAnimation();
        setPaused(!paused);
      };
      $('[data-step]', app).onclick = async () => {
        if (!strokes) return;
        setPaused(true);
        if (step < 0 || step >= strokes) { step = 0; await w.hideCharacter({ duration: 0 }); }
        if (!alive()) return;
        info(`Черта ${step + 1} из ${strokes}`);
        w.animateStroke(step++);
      };
      onEnter = advance;
      $('[data-next]', app).onclick = advance;
      return;
    }

    // Обводка и письмо по памяти: hanzi-writer сам сверяет каждую черту с эталоном.
    let miss = 0, hints = 0, cur = 0;
    const quiz = () => {
      cur = 0;
      w.quiz({
        onMistake: () => { miss++; },
        onCorrectStroke: (d) => { cur = d.strokeNum + 1; },
        onComplete: () => alive() && complete(),
      });
    };
    quiz();
    $('[data-hint]', app).onclick = () => { if (strokes && cur < strokes) { hints++; w.highlightStroke(cur); } };
    const restart = $('[data-restart]', app);
    if (restart) restart.onclick = () => { w.hideCharacter({ duration: 0 }); quiz(); };
    const watchBtn = $('[data-watch]', app);
    if (watchBtn) watchBtn.onclick = () => w.animateCharacter({ onComplete: () => alive() && (w.hideCharacter(), quiz()) });
    const giveUp = $('[data-giveup]', app);
    if (giveUp) giveUp.onclick = () => {
      it.ok = false;
      $$('.hz-ctrl button', app).forEach((b) => (b.disabled = true));
      w.cancelQuiz();
      w.animateCharacter({ onComplete: () => alive() && result(false, opt.reps > 1 ? 'Вот как он пишется. Попробуйте ещё раз.' : 'Вот как он пишется. Термин вернётся ещё раз.') });
    };

    function complete() {
      $$('.hz-ctrl button', app).forEach((b) => (b.disabled = true));
      if (stage === 'trace') {
        fb.innerHTML = `<div class="fb ok">Хорошо!${miss ? ` Ошибок: ${miss}.` : ''} Теперь без трафарета.</div>`;
        timer = setTimeout(advance, 900);
        return;
      }
      const errors = miss + hints;
      const limit = Math.max(1, Math.floor(strokes / 4));
      const ok = errors <= limit;
      if (!ok) it.ok = false;
      if (ok) it.n = (it.n || 0) + 1;
      result(ok, ok ? `Верно!${errors ? ` Ошибок: ${errors}.` : ''}${count()}` : `Ошибок: ${errors}. ${opt.reps > 1 ? `Не засчитано.${count()}` : 'Термин вернётся ещё раз.'}`);
    }

    function result(ok, text) {
      fb.innerHTML = `<div class="fb ${ok ? 'ok' : 'bad'}">${text}</div>
        <div class="row center">${ok ? '' : '<button class="btn" data-again>' + ic('play') + ' Посмотреть ещё раз</button>'}<button class="btn primary" data-go>${opt.reps > 1 && (it.n || 0) < opt.reps ? 'Ещё раз' : 'Дальше'}</button></div>`;
      // Пока не набрано нужное число удачных раз, остаёмся на том же иероглифе.
      const next = () => (opt.reps > 1 && (it.n || 0) < opt.reps ? draw() : advance());
      const again = $('[data-again]', fb);
      if (again) again.onclick = () => w.animateCharacter();
      $('[data-go]', fb).onclick = next;
      onEnter = next;
      if (ok) timer = setTimeout(next, 1200);
    }
  }

  function drawEnd() {
    app.innerHTML = `${header(set, 'Прописи', { starredOnly })}<div class="center-box"><h2>Прописи пройдены</h2>
      <p>${termsWord(total)}${failedCards.size ? `, с повтором: ${failedCards.size}` : ', всё с первого раза'}.</p>
      <div class="row center"><button class="btn primary" data-again>Ещё раз</button><a class="btn" href="#/sets/${set.id}">К набору</a></div></div>`;
    $('[data-again]', app).onclick = () => { reset(); draw(); };
  }

  function openOptions() {
    optionsDialog('Параметры прописей', [
      { type: 'select', name: 'stages', label: 'Этапы', options: [['all', 'Анимация → по трафарету → по памяти'], ['practice', 'По трафарету → по памяти'], ['free', 'Только по памяти']] },
      { type: 'select', name: 'hints', label: 'Подсказка при письме по памяти', options: [['1', 'После 1 ошибки в черте'], ['3', 'После 3 ошибок в черте'], ['0', 'Не показывать']] },
      { type: 'check', name: 'shuffle', label: 'Перемешать термины' },
    ], { ...opt, hints: String(opt.hints) }, (v) => {
      Object.assign(opt, v, { hints: Number(v.hints) });
      setPrefs('hanzi', opt);
      reset();
      draw();
    });
  }

  const onKey = (e) => {
    if (e.key === 'Enter' && onEnter && !document.querySelector('.modal-backdrop')) { e.preventDefault(); const f = onEnter; onEnter = null; f(); }
  };
  document.addEventListener('keydown', onKey);
  reset();
  draw();
  return () => { stopWriter(); document.removeEventListener('keydown', onKey); };
}
