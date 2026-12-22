/* Прописи: общее для курса китайского и режима «Прописи». Отдельно, чтобы урок не ждал все режимы карточек. */

import { esc, $, $$, modal, speak, hanChars } from './core.js';
import { ic } from './bao.js';

/** Библиотека hanzi-writer (public/vendor) грузится только в этом режиме. */
let hwPromise = null;
export function loadHanziWriter() {
  if (window.HanziWriter) return Promise.resolve(window.HanziWriter);
  hwPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/hanzi-writer.min.js';
    s.onload = () => resolve(window.HanziWriter);
    s.onerror = () => { hwPromise = null; s.remove(); reject(new Error('Не удалось загрузить прописи. Проверьте подключение к интернету.')); };
    document.head.append(s);
  });
  return hwPromise;
}

/** Черты иероглифов курса лежат в /course/strokes (работает офлайн); прочие — с jsDelivr. */
export function loadStrokes(ch, onLoad, onError) {
  const get = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
  get(`/course/strokes/${ch.codePointAt(0).toString(16)}.json`)
    .catch(() => get(`https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0/${encodeURIComponent(ch)}.json`))
    .then(onLoad, onError);
}

export const HZ_GRID = `<svg class="hz-grid" viewBox="0 0 100 100" aria-hidden="true" preserveAspectRatio="none">
  <line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/>
  <line x1="50" y1="0" x2="50" y2="100"/><line x1="0" y1="50" x2="100" y2="50"/></svg>`;

export function hzColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const dark = document.documentElement.classList.contains('dark');
  return { ink: v('--ink'), accent: v('--accent-ink'), outline: dark ? '#3B4A55' : '#DEDAD2' };
}

/** Окно «как пишется»: порядок черт и письмо пальцем по чертам, по одному иероглифу. */
export function showStrokes(word, { py = '', ru = '', say, mute = false } = {}) {
  const chars = hanChars(word);
  let writer = null;
  modal(`<div class="hz-pop"><h2><span class="hz-pop-w">${esc(word)}</span>${py ? `<small>${esc(py)}</small>` : ''}</h2>
    ${ru ? `<p class="muted">${esc(ru)}</p>` : ''}
    ${chars.length > 1 ? `<div class="hz-tabs" role="group" aria-label="Иероглиф">${chars.map((c, i) => `<button type="button" data-c="${i}">${esc(c)}</button>`).join('')}</div>` : ''}
    <div class="hz-box">${HZ_GRID}<div class="hz-target"></div></div>
    <p class="muted" data-info aria-live="polite">Загрузка…</p>
    <button type="button" class="btn primary hz-mode" data-mode></button>
    <div class="row center wrap hz-ctrl"><button type="button" class="btn" data-replay></button>
      <button type="button" class="btn" data-blind hidden></button>
      ${mute ? '' : `<button type="button" class="btn" data-say>${ic('speaker')} Послушать</button>`}</div></div>`, async (root) => {
    const info = $('[data-info]', root), target = $('.hz-target', root);
    const modeBtn = $('[data-mode]', root), replayBtn = $('[data-replay]', root), blindBtn = $('[data-blind]', root);
    if (!mute) $('[data-say]', root).onclick = () => (say ? say() : speak(word, 'zh'));
    let HW;
    try { HW = await loadHanziWriter(); } catch (e) { info.textContent = e.message; return; }
    const size = Math.max(200, Math.min(300, window.innerWidth - 96, window.innerHeight - 440));
    const box = $('.hz-box', root);
    box.style.width = box.style.height = `${size}px`;
    const col = hzColors();
    let cur = 0, writing = false, blind = false;
    const quiz = (w, total) => {
      const ask = (n) => { info.textContent = `Напишите черту ${n} из ${total}`; };
      let miss = 0;
      ask(1);
      w.quiz({
        showHintAfterMisses: 2,
        onMistake: () => { miss++; },
        onCorrectStroke: (d) => { if (writer === w && d.strokeNum + 1 < total) ask(d.strokeNum + 2); },
        onComplete: () => { if (writer === w) info.textContent = miss ? `Готово! Ошибок: ${miss}` : 'Отлично, без ошибок!'; },
      });
    };
    const show = (i) => {
      cur = i;
      if (writer) { writer.cancelQuiz(); writer.pauseAnimation(); }
      target.textContent = '';
      $$('[data-c]', root).forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', String(k === i)); });
      modeBtn.innerHTML = writing ? `${ic('play')} Смотреть порядок` : `${ic('pencil')} Написать самому`;
      replayBtn.innerHTML = `${ic('replay')} ${writing ? 'Стереть' : 'Заново'}`;
      blindBtn.hidden = !writing;
      blindBtn.textContent = blind ? 'С контуром' : 'Без контура';
      info.textContent = 'Загрузка…';
      const w = HW.create(target, chars[i], {
        width: size, height: size, padding: 12, strokeColor: col.ink, outlineColor: col.outline,
        drawingColor: col.accent, highlightColor: col.accent, drawingWidth: 22,
        showCharacter: !writing, showOutline: !(writing && blind),
        strokeAnimationSpeed: 1, delayBetweenStrokes: 300, delayBetweenLoops: 1500, charDataLoader: loadStrokes,
        onLoadCharDataSuccess: (d) => {
          if (writer !== w) return;
          if (writing) return quiz(w, d.strokes.length);
          info.textContent = `Черт: ${d.strokes.length}`;
          w.loopCharacterAnimation();
        },
        onLoadCharDataError: () => { if (writer === w) info.textContent = 'Не удалось загрузить порядок черт. Проверьте интернет.'; },
      });
      writer = w;
    };
    $$('[data-c]', root).forEach((b) => (b.onclick = () => show(Number(b.dataset.c))));
    modeBtn.onclick = () => { writing = !writing; show(cur); };
    blindBtn.onclick = () => { blind = !blind; show(cur); };
    replayBtn.onclick = () => (writing ? show(cur) : writer?.loopCharacterAnimation());
    show(0);
  });
}
