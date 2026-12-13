/* Словарь: поиск по словам курсов HSK 1–4 с подсказками по ходу набора. Без озвучки. */
import { esc, $, $$, modal, plural } from './core.js';
import { ic } from './bao.js';
import { showStrokes } from './hanzi.js';

const SAVED = 'flashy:dict-saved', RECENT = 'flashy:dict-recent', QUERY = 'flashy:dict-q';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* память переполнена */ } };

/** Слова, отложенные из словаря: из них получается набор c-hsk-saved со всеми режимами. */
export const savedWords = () => read(SAVED);

/* Пиньинь ищется без тонов, пробелов и апострофов; ü можно набрать как u или v. */
const plainPy = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/v/g, 'u').replace(/[^a-z]/g, '');
const plainRu = (s) => String(s).toLowerCase().replace(/ё/g, 'е');

let base = null;
function loadBase() {
  base ||= Promise.all([1, 2, 3, 4].map((lv) => fetch(`/course/hsk${lv}.json`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Не удалось загрузить словарь. Проверьте интернет.'))))
    .then((d) => ({ lv, d })))).then((levels) => {
    const words = new Map(), lines = [];
    for (const { lv, d } of levels) {
      for (const lesson of d.lessons) {
        for (const w of lesson.words || []) {
          if (words.has(w.hz)) continue;
          const ru = plainRu(w.ru);
          words.set(w.hz, {
            hz: w.hz, py: w.py, ru: w.ru, lv, lesson: lesson.n,
            kPy: plainPy(w.py), kRu: ru, kSense: ru.split(/[;,()]+/).map((x) => x.trim()).filter(Boolean),
            kWords: ru.split(/[^а-яa-z0-9]+/).filter(Boolean), kEn: String(w.en || '').toLowerCase(),
          });
        }
        for (const t of lesson.texts || []) for (const l of t.lines || []) if (l.zh && l.ru) lines.push(l);
      }
    }
    return { words: [...words.values()], lines };
  }).catch((e) => { base = null; throw e; });
  return base;
}

/** Чем меньше число, тем выше слово в подсказках; -1 значит не подходит. */
function rank(w, q) {
  if (/[㐀-鿿]/.test(q)) return w.hz === q ? 0 : w.hz.startsWith(q) ? 1 : w.hz.includes(q) ? 2 : -1;
  if (/[а-я]/.test(q)) return w.kSense.includes(q) ? 0 : w.kWords.some((x) => x.startsWith(q)) ? 1 : q.length > 2 && w.kRu.includes(q) ? 2 : -1;
  const p = plainPy(q);
  if (!p) return -1;
  if (w.kPy === p) return 0;
  if (w.kPy.startsWith(p)) return 1;
  if (q.length > 2 && new RegExp(`\\b${q.replace(/[^a-z ]/g, '')}`).test(w.kEn)) return 2;
  return p.length > 2 && w.kPy.includes(p) ? 3 : -1;
}
function search(words, text) {
  const q = plainRu(text.trim());
  if (!q) return [];
  return words.map((w) => [rank(w, q), w]).filter(([r]) => r >= 0)
    .sort((a, b) => a[0] - b[0] || a[1].lv - b[1].lv || a[1].hz.length - b[1].hz.length).map(([, w]) => w);
}

const row = (w) => `<button type="button" class="dc-row" data-hz="${esc(w.hz)}"><span class="dc-row-t"><b class="cz-hz">${esc(w.hz)}</b><small>${esc(w.py)}</small><span>${esc(w.ru)}</span></span><i>HSK ${w.lv}</i></button>`;

function openWord(w, lines, onChange) {
  const examples = lines.filter((l) => l.zh.includes(w.hz)).sort((a, b) => a.zh.length - b.zh.length).slice(0, 3);
  const has = () => savedWords().some((x) => x.hz === w.hz);
  const saveLabel = () => (has() ? `${ic('check')} В моих словах` : `${ic('plus')} В мои слова`);
  modal(`<div class="dc-word"><h2 class="cz-hz">${esc(w.hz)}</h2><p class="q-py">${esc(w.py)}</p><p class="dc-ru">${esc(w.ru)}</p>
    <p class="muted">HSK ${w.lv}, урок ${w.lesson}</p>
    <div class="dc-actions"><button type="button" class="btn primary" data-strokes>${ic('pencil')} Как пишется</button>
      <button type="button" class="btn" data-save aria-pressed="${has()}">${saveLabel()}</button></div>
    ${examples.length ? `<h3>Примеры</h3>${examples.map((l) => `<div class="dc-ex"><p class="cz-hz">${esc(l.zh).split(esc(w.hz)).join(`<mark>${esc(w.hz)}</mark>`)}</p><p class="muted">${esc(l.ru)}</p></div>`).join('')}` : ''}</div>`,
  (root, close) => {
    $('[data-strokes]', root).onclick = () => { close(); showStrokes(w.hz, { py: w.py, ru: w.ru, mute: true }); };
    const btn = $('[data-save]', root);
    btn.onclick = () => {
      write(SAVED, has() ? savedWords().filter((x) => x.hz !== w.hz) : [{ hz: w.hz, py: w.py, ru: w.ru }, ...savedWords()]);
      btn.innerHTML = saveLabel();
      btn.setAttribute('aria-pressed', String(has()));
      onChange();
    };
  });
}

export async function renderDict(app) {
  app.innerHTML = `<div class="fc-page dc-page">
    <div class="fc-edit-top"><a class="fc-back" href="#/cards" aria-label="К карточкам">${ic('back')}</a></div>
    <h1 class="fc-title">Словарь</h1>
    <input class="dc-q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Слово по-русски, пиньинем или иероглифами" placeholder="Привет, nihao или 你好">
    <p class="muted dc-count" aria-live="polite">Загрузка…</p>
    <div class="dc-out"></div></div>`;
  const input = $('.dc-q', app), out = $('.dc-out', app), count = $('.dc-count', app);
  let data;
  try { data = await loadBase(); } catch (e) { count.textContent = e.message; return undefined; }
  const byHz = new Map(data.words.map((w) => [w.hz, w]));
  let limit = 30;
  const draw = () => {
    const q = input.value.trim();
    try { sessionStorage.setItem(QUERY, q); } catch { /* ignore */ }
    let html = '';
    if (q) {
      const found = search(data.words, q);
      count.textContent = found.length ? `Найдено: ${found.length}` : 'Ничего не нашлось. Попробуйте другое слово или часть слова.';
      html = found.slice(0, limit).map(row).join('') + (found.length > limit ? '<button type="button" class="btn dc-next">Показать ещё</button>' : '');
    } else {
      count.textContent = `${plural(data.words.length, 'слово', 'слова', 'слов')} из курсов HSK 1–4`;
      const saved = savedWords().length;
      const recent = read(RECENT).map((hz) => byHz.get(hz)).filter(Boolean);
      html = `${saved ? `<a class="cz-btn dc-train" href="#/sets/c-hsk-saved">${ic('cards')} Учить мои слова: ${saved}</a>` : ''}
        ${recent.length ? `<h2 class="fc-h">Недавние</h2>${recent.map(row).join('')}` : ''}`;
    }
    out.innerHTML = html;
    const more = $('.dc-next', out);
    if (more) more.onclick = () => { limit += 30; draw(); };
    $$('[data-hz]', out).forEach((b) => (b.onclick = () => {
      const w = byHz.get(b.dataset.hz);
      write(RECENT, [w.hz, ...read(RECENT).filter((x) => x !== w.hz)].slice(0, 8));
      openWord(w, data.lines, () => { if (!input.value.trim()) draw(); });
    }));
  };
  input.value = sessionStorage.getItem(QUERY) || '';
  input.oninput = () => { limit = 30; draw(); };
  draw();
  return () => { $$('.modal-backdrop').forEach((m) => m.remove()); };
}
