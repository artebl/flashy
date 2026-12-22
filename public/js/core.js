// Общие утилиты: API, роутер, экранирование, модальные окна, проверка ответов, озвучка.

export const state = { user: null, ai: false };
/** Флаг «на странице есть несохранённые изменения» — ставит редактор набора. */
export const editState = { dirty: false };

/**
 * Наборы из слов курсов (адрес набора начинается с «c-») живут на устройстве, а не на сервере: их даёт decks.js.
 * api(path, opts) — ответ вместо сервера, progress(items) — ответы по словам, say(text, slow) и can(text) — озвучка курса.
 */
export const local = { api: null, progress: null, active: () => false, say: null, can: null };

/* ----------------------------------------------------------------- API */
const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
export async function api(path, opts = {}) {
  const own = local.api && local.api(path, opts);
  if (own) return own;
  const init = { method: opts.method || 'GET', headers: { 'X-Requested-With': 'flashy', 'X-Tz': TZ }, credentials: 'same-origin' };
  if (opts.body !== undefined) {
    if (opts.body instanceof Blob) {
      init.body = opts.body;
      init.headers['Content-Type'] = opts.body.type;
    } else {
      init.body = JSON.stringify(opts.body);
      init.headers['Content-Type'] = 'application/json';
    }
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch (e) {
    setOffline(true);
    const err = new Error('Нет подключения к интернету');
    err.offline = true;
    throw err;
  }
  setOffline(res.headers.get('X-Flashy-Offline') === '1');
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error((data && data.error) || `Ошибка ${res.status}`);
    err.status = res.status;
    err.offline = res.headers.get('X-Flashy-Offline') === '1';
    err.code = data && data.code;
    throw err;
  }
  return data;
}

/* ------------------------------------------------------------- офлайн */
/** Показывает полосу «нет сети», пока данные берутся из кэша. */
export function setOffline(on) {
  const bar = document.getElementById('offline-bar');
  if (bar) bar.hidden = !on;
}

/* ------------------------------------------------------------- helpers */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
/*
 * Оформление текста карточек: **жирный**, *курсив*, __подчёркнутый__, ==выделение==.
 * Разметка хранится в тексте как есть, поэтому импорт и экспорт остаются обычным текстом.
 */
const MARKS = [
  [/\*\*(?=\S)([^\n]*?\S)\*\*/g, 'b'],
  [/__(?=\S)([^\n]*?\S)__/g, 'u'],
  [/==(?=\S)([^\n]*?\S)==/g, 'mark'],
  [/(^|[^*\w])\*(?=[^\s*])([^\n*]*?[^\s*])\*(?![*\w])/g, 'i'],
];
/** Текст карточки с оформлением и переносами строк (HTML). */
export function rich(s) {
  let h = esc(s);
  for (const [re, tag] of MARKS) {
    h = h.replace(re, tag === 'i' ? (m, pre, x) => `${pre}<i>${x}</i>` : (m, x) => `<${tag}>${x}</${tag}>`);
  }
  return h.replace(/\n/g, '<br>');
}
/** Текст без разметки оформления: для проверки ответов, озвучки и сортировки. */
export function plain(s) {
  let t = String(s ?? '');
  for (const [re, tag] of MARKS) t = t.replace(re, tag === 'i' ? (m, pre, x) => pre + x : (m, x) => x);
  return t;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const sample = (arr, n) => shuffle(arr).slice(0, n);

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return `${n} ${few}`;
  return `${n} ${many}`;
}
export const termsWord = (n) => plural(n, 'термин', 'термина', 'терминов');

export function fmtTime(ms) {
  return (ms / 1000).toFixed(1) + ' с';
}
export function fmtDate(ts) {
  return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function img(url, cls = 'card-img') {
  return url ? `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
}

/**
 * Картинка-диаграмма с точками. pins: [{ key, x, y, label, cls, title }] — x, y в долях (0…1).
 * Точки — кнопки с data-pin="key".
 */
export function diagramHtml(url, pins, cls = '') {
  return `<div class="diagram ${cls}"><img src="${esc(url)}" alt="" referrerpolicy="no-referrer" draggable="false">${pins
    .map((p) => `<button type="button" class="pin ${p.cls || ''}" data-pin="${esc(p.key)}" style="left:${(p.x * 100).toFixed(2)}%;top:${(p.y * 100).toFixed(2)}%"
      ${p.title ? `title="${esc(p.title)}"` : ''}>${esc(p.label ?? '')}</button>`).join('')}</div>`;
}
/** Карточки набора, отмеченные на диаграмме. */
export const pinned = (cards) => cards.filter((c) => c.dx != null && c.dy != null);

/* ---------------------------------------------------------- toast/modal */
export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.classList.add('hide'), 3200);
  setTimeout(() => el.remove(), 3700);
}

/** Копирует текст в буфер обмена с запасным вариантом (клипборд может быть запрещён). */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-999px;opacity:0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* нет поддержки */ }
    ta.remove();
    return ok;
  }
}

/**
 * Открывает модальное окно. html — содержимое; onMount(root, close).
 * Возвращает функцию закрытия.
 */
export function modal(html, onMount, { wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <button class="modal-x" aria-label="Закрыть">×</button>${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  wrap.addEventListener('mousedown', (e) => e.target === wrap && close());
  $('.modal-x', wrap).onclick = close;
  onMount && onMount($('.modal', wrap), close);
  const first = $('input, textarea, select', wrap);
  first && first.focus();
  return close;
}

export function confirmDialog(text, okLabel = 'Удалить') {
  return new Promise((resolve) => {
    let done = false;
    modal(`<p class="confirm-text">${esc(text)}</p>
      <div class="row end"><button class="btn ghost" data-no>Отмена</button><button class="btn danger" data-yes>${esc(okLabel)}</button></div>`,
      (root, close) => {
        $('[data-yes]', root).onclick = () => { done = true; close(); resolve(true); };
        $('[data-no]', root).onclick = () => { close(); };
        new MutationObserver((_, obs) => { if (!root.isConnected) { obs.disconnect(); if (!done) resolve(false); } })
          .observe(document.body, { childList: true });
      });
  });
}

export function promptDialog(title, fields, submitLabel = 'Сохранить') {
  return new Promise((resolve) => {
    let done = false;
    const inputs = fields
      .map((f) => `<label class="field"><span>${esc(f.label)}</span>${f.textarea
        ? `<textarea name="${f.name}" rows="3" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>`
        : `<input name="${f.name}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}">`}</label>`)
      .join('');
    modal(`<h2>${esc(title)}</h2><form>${inputs}<div class="row end"><button class="btn primary">${esc(submitLabel)}</button></div></form>`,
      (root, close) => {
        $('form', root).onsubmit = (e) => {
          e.preventDefault();
          done = true;
          resolve(Object.fromEntries(new FormData(e.target)));
          close();
        };
        new MutationObserver((_, obs) => { if (!root.isConnected) { obs.disconnect(); if (!done) resolve(null); } })
          .observe(document.body, { childList: true });
      });
  });
}

/* --------------------------------------------------------------- router */
export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}
export function currentRoute() {
  const raw = location.hash.slice(1) || '/';
  const [p, q = ''] = raw.split('?');
  return { path: p, query: new URLSearchParams(q) };
}

/* -------------------------------------------------------- answer check */
export function normalize(s) {
  return plain(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // диакритика
    .replace(/ё/g, 'е')
    .replace(/[‘’“”«»"'`´]/g, '')
    .replace(/[.,!?;:()\[\]{}\-–—_/\\*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Варианты правильного ответа: целиком, без скобок, части через ; / , */
function answerVariants(expected) {
  const e = String(expected ?? '');
  const set = new Set([e, e.replace(/\([^)]*\)/g, ' '), e.replace(/[()]/g, ' ')]);
  for (const part of e.split(/[;/\n]|,\s|\bor\b|\bили\b/)) if (part.trim()) set.add(part);
  for (const article of [/^(to|the|a|an)\s+/i, /^(der|die|das|le|la|les|el|los|las)\s+/i]) set.add(e.replace(article, ''));
  return [...set].map(normalize).filter(Boolean);
}

/**
 * Проверяет ответ. Возвращает { correct, almost }.
 * almost — засчитан с опечаткой.
 */
export function checkAnswer(given, expected) {
  const g = normalize(given);
  // Ответ из одних знаков («+», «?») после упрощения пустой: сравниваем как есть.
  if (!g) return { correct: !!given && !normalize(expected) && String(given).trim() === plain(expected).trim(), almost: false };
  const variants = answerVariants(expected);
  const digits = (t) => t.replace(/\D+/g, ' ').trim();
  if (variants.includes(g)) return { correct: true, almost: false };
  for (const v of variants) {
    const tol = v.length <= 4 ? 0 : v.length <= 10 ? 1 : Math.floor(v.length * 0.12);
    // Другая цифра не опечатка: «1243 год» вместо «1242 год» неверно.
    if (tol && digits(g) === digits(v) && levenshtein(g, v) <= tol) return { correct: true, almost: true };
  }
  return { correct: false, almost: false };
}

/** Посимвольное сравнение для «Диктанта»: HTML с подсветкой. */
export function diffHtml(given, expected) {
  const a = String(given), b = plain(expected);
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i].toLowerCase() === b[j].toLowerCase() ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0, out = '';
  while (i < n && j < m) {
    if (a[i].toLowerCase() === b[j].toLowerCase()) { out += `<span class="d-ok">${esc(b[j])}</span>`; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out += `<span class="d-extra">${esc(a[i])}</span>`; i++; }
    else { out += `<span class="d-miss">${esc(b[j])}</span>`; j++; }
  }
  while (i < n) out += `<span class="d-extra">${esc(a[i++])}</span>`;
  while (j < m) out += `<span class="d-miss">${esc(b[j++])}</span>`;
  return out;
}

/* ---------------------------------------------------------------- TTS */
export const LANGS = [
  ['', 'Автоопределение'], ['ru', 'Русский'], ['en', 'Английский'], ['de', 'Немецкий'], ['fr', 'Французский'],
  ['es', 'Испанский'], ['it', 'Итальянский'], ['pt', 'Португальский'], ['uk', 'Украинский'], ['pl', 'Польский'],
  ['tr', 'Турецкий'], ['zh', 'Китайский'], ['ja', 'Японский'], ['ko', 'Корейский'], ['ar', 'Арабский'],
  ['he', 'Иврит'], ['hi', 'Хинди'], ['nl', 'Нидерландский'], ['sv', 'Шведский'], ['fi', 'Финский'],
  ['cs', 'Чешский'], ['el', 'Греческий'], ['la', 'Латынь'], ['kk', 'Казахский'], ['uz', 'Узбекский'],
];

export function detectLang(text) {
  const t = String(text);
  if (/[Ѐ-ӿ]/.test(t)) return /[іїєґ]/i.test(t) ? 'uk' : 'ru';
  if (/[぀-ヿ]/.test(t)) return 'ja';
  if (/[一-鿿]/.test(t)) return 'zh';
  if (/[가-힯]/.test(t)) return 'ko';
  if (/[؀-ۿ]/.test(t)) return 'ar';
  if (/[֐-׿]/.test(t)) return 'he';
  if (/[Ͱ-Ͽ]/.test(t)) return 'el';
  if (/[äöüß]/i.test(t)) return 'de';
  if (/[ñ¿¡]/i.test(t)) return 'es';
  if (/[çàèùâêîôœ]/i.test(t)) return 'fr';
  return 'en';
}

export const ttsSupported = 'speechSynthesis' in window;
/** Есть ли кому произнести: у слов курса только записи курса, у своих наборов голос браузера. */
export const canSpeak = (text) => (local.active() ? local.can(plain(text)) : ttsSupported);
export function speak(text, lang, rate = 1) {
  text = plain(text);
  if (text && local.active()) { local.say(text, rate < 0.9); return; }
  if (!ttsSupported || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const l = lang || detectLang(text);
  u.lang = l;
  u.rate = rate;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(l.toLowerCase()));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}
if (ttsSupported) speechSynthesis.getVoices();

/** Озвучивает термин: собственная запись карточки, если она есть, иначе синтез речи. */
let currentAudio = null;
export function sayTerm(card, lang, rate = 1) {
  if (card && card.audio) {
    if (ttsSupported) speechSynthesis.cancel();
    if (currentAudio) currentAudio.pause();
    currentAudio = new Audio(card.audio);
    currentAudio.playbackRate = rate;
    currentAudio.play().catch(() => speak(card.term, lang, rate));
    return;
  }
  speak(card && card.term, lang, rate);
}

/* ----------------------------------------------- парсер вставленного текста */
/**
 * Разбирает текст экспорта Quizlet (или из Word/Excel/Google Docs).
 * termSep/rowSep: 'tab' | 'comma' | 'dash' | 'newline' | 'semicolon' | 'blank' | произвольная строка.
 */
export function parseImportText(text, termSep = 'auto', rowSep = 'newline') {
  const SEP = { tab: '\t', comma: ',', dash: ' - ', semicolon: ';', newline: '\n', blank: '\n\n' };
  text = String(text || '').replace(/\r\n?/g, '\n');
  if (termSep === 'auto') {
    if (text.includes('\t')) termSep = 'tab';
    else if (/ [-–—] /.test(text)) termSep = 'dash';
    else if (/^[^,\n]+,/m.test(text)) termSep = 'comma';
    else termSep = 'tab';
  }
  const ts = SEP[termSep] ?? termSep;
  const rs = SEP[rowSep] ?? rowSep;
  if (!ts || !rs) return [];
  const rows = text.split(rs);
  const cards = [];
  for (const row of rows) {
    if (!row.trim()) continue;
    let i = row.indexOf(ts);
    let tlen = ts.length;
    if (termSep === 'dash' && i < 0) {
      const m = row.match(/ [–—] /);
      if (m) { i = m.index; tlen = m[0].length; }
    }
    if (i < 0) {
      cards.push({ term: row.trim(), definition: '' });
    } else {
      cards.push({ term: row.slice(0, i).trim(), definition: row.slice(i + tlen).trim() });
    }
  }
  return cards;
}

/* ------------------------------------------------- данные набора для режимов */
export async function loadStudySet(id, query) {
  const set = await api(`/api/sets/${id}`);
  // Пиньинь китайских карточек показываем на обороте, над примером.
  let cards = set.cards.filter((c) => c.term.trim() || c.definition.trim())
    .map((c) => (c.py ? { ...c, example: `*${c.py}*${c.example ? '\n' + c.example : ''}` } : c));
  const starredOnly = query.get('starred') === '1';
  if (starredOnly) {
    const st = new Set(set.starred);
    const only = cards.filter((c) => st.has(c.id));
    if (only.length) cards = only;
  }
  return { set, cards, starredOnly };
}

/** Какой стороной отвечать: 'definition' (вопрос — термин) или 'term'. */
export function sides(card, answerWith, set) {
  const qTerm = answerWith === 'definition';
  return {
    prompt: qTerm ? card.term : card.definition,
    answer: qTerm ? card.definition : card.term,
    promptLang: qTerm ? set.termLang : set.defLang,
    answerLang: qTerm ? set.defLang : set.termLang,
    image: card.image,
  };
}

/* ------------------------------------------------- иероглифы (режим «Прописи») */
const HAN_RE = /\p{Script=Han}/u;
/** Иероглифы строки по порядку, без повторов: «谢谢你» → ['谢', '你']. */
export function hanChars(s) {
  return [...new Set([...plain(s || '')].filter((ch) => HAN_RE.test(ch)))];
}
/** Класс крупного шрифта для текста из одних иероглифов: чем короче слово, тем крупнее. */
export function hanziSize(s) {
  const t = plain(s).replace(/\s+/g, '');
  const n = [...t].filter((ch) => HAN_RE.test(ch)).length;
  if (!n || n < [...t].length * 0.6) return '';
  return n <= 2 ? 'hz-xl' : n <= 4 ? 'hz-l' : n <= 12 ? 'hz-m' : '';
}
/** На какой стороне карточек набора записаны иероглифы: 'term', 'definition' или null. */
export function hanziSide(cards) {
  let t = 0, d = 0;
  for (const c of cards) {
    if (hanChars(c.term).length) t++;
    if (hanChars(c.definition).length) d++;
  }
  if (!t && !d) return null;
  return t >= d ? 'term' : 'definition';
}

/*
 * Прогресс без сети не теряется: ответы копятся в localStorage и отправляются, когда сеть вернётся.
 */
const OUTBOX = 'flashy:outbox';
const readOutbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX)) || []; } catch { return []; } };
const writeOutbox = (items) => { try { items.length ? localStorage.setItem(OUTBOX, JSON.stringify(items.slice(-5000))) : localStorage.removeItem(OUTBOX); } catch { /* ignore */ } };

export function saveProgress(items) {
  if (local.active()) { local.progress(items); return; }
  if (!state.user || !items.length) return;
  api('/api/progress', { method: 'POST', body: { items } }).catch((e) => {
    if (e.offline) writeOutbox([...readOutbox(), ...items]);
  });
}

let flushing = false;
export async function flushOutbox() {
  const items = readOutbox();
  if (flushing || !items.length || !state.user || !navigator.onLine) return;
  flushing = true;
  try {
    await api('/api/progress', { method: 'POST', body: { items } });
    writeOutbox(readOutbox().slice(items.length));
  } catch { /* попробуем позже */ } finally {
    flushing = false;
  }
}

export function prefs(key, def) {
  try {
    const v = JSON.parse(localStorage.getItem('flashy:' + key));
    return v ?? def;
  } catch { return def; }
}
export function setPrefs(key, v) {
  try { localStorage.setItem('flashy:' + key, JSON.stringify(v)); } catch { /* ignore */ }
}
