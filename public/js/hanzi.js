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

export const HZ_GRID = `<svg class="hz-grid" viewBox="0 0 100 100" aria-hidden="true" preserveAspectRatio="none">
  <line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/>
  <line x1="50" y1="0" x2="50" y2="100"/><line x1="0" y1="50" x2="100" y2="50"/></svg>`;

export function hzColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const dark = document.documentElement.classList.contains('dark');
  return { ink: v('--ink'), accent: v('--accent-ink'), outline: dark ? '#3B4A55' : '#DEDAD2' };
}

/** Окно «как пишется»: порядок черт по одному иероглифу, между иероглифами слова можно переключаться. */
export function showStrokes(word, { py = '', ru = '', say } = {}) {
  const chars = hanChars(word);
  let writer = null;
  modal(`<div class="hz-pop"><h2><span class="hz-pop-w">${esc(word)}</span>${py ? `<small>${esc(py)}</small>` : ''}</h2>
    ${ru ? `<p class="muted">${esc(ru)}</p>` : ''}
    ${chars.length > 1 ? `<div class="hz-tabs" role="group" aria-label="Иероглиф">${chars.map((c, i) => `<button type="button" data-c="${i}">${esc(c)}</button>`).join('')}</div>` : ''}
    <div class="hz-box">${HZ_GRID}<div class="hz-target"></div></div>
    <p class="muted" data-info aria-live="polite">Загрузка…</p>
    <div class="row center wrap"><button type="button" class="btn" data-replay>${ic('replay')} Показать заново</button>
      <button type="button" class="btn" data-say>${ic('speaker')} Послушать</button></div></div>`, async (root) => {
    const info = $('[data-info]', root), target = $('.hz-target', root);
    $('[data-say]', root).onclick = () => (say ? say() : speak(word, 'zh'));
    let HW;
    try { HW = await loadHanziWriter(); } catch (e) { info.textContent = e.message; return; }
    const size = Math.max(200, Math.min(300, window.innerWidth - 96, window.innerHeight - 380));
    const box = $('.hz-box', root);
    box.style.width = box.style.height = `${size}px`;
    const col = hzColors();
    const show = (i) => {
      writer?.pauseAnimation();
      target.textContent = '';
      $$('[data-c]', root).forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', String(k === i)); });
      info.textContent = 'Загрузка…';
      const w = HW.create(target, chars[i], {
        width: size, height: size, padding: 12, strokeColor: col.ink, outlineColor: col.outline,
        strokeAnimationSpeed: 1, delayBetweenStrokes: 300, delayBetweenLoops: 1500,
        onLoadCharDataSuccess: (d) => { if (writer !== w) return; info.textContent = `Черт: ${d.strokes.length}`; w.loopCharacterAnimation(); },
        onLoadCharDataError: () => { if (writer === w) info.textContent = 'Не удалось загрузить порядок черт. Проверьте интернет.'; },
      });
      writer = w;
    };
    $$('[data-c]', root).forEach((b) => (b.onclick = () => show(Number(b.dataset.c))));
    $('[data-replay]', root).onclick = () => writer?.loopCharacterAnimation();
    show(0);
  });
}
