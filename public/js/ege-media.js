/*
 * Иллюстрации к курсам ЕГЭ: картины, храмы, памятники и портреты.
 * Берём свободные изображения из Википедии (Викисклад) прямо в браузере: по точному
 * названию статьи (поле wiki в материале) или поиском по названию памятника.
 * Найденную картинку проверяем: в заголовке статьи должно быть слово из названия,
 * иначе лучше без картинки, чем с чужой. Ответы кэшируются в localStorage.
 */
const API = 'https://ru.wikipedia.org/w/api.php';
const LS = 'flashy-wimg-v2';
const DAY = 86400000;
let store = {};
try { store = JSON.parse(localStorage.getItem(LS) || '{}'); } catch { store = {}; }
let saveTm;
const persist = () => { clearTimeout(saveTm); saveTm = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch { /* полный localStorage: живём без кэша */ } }, 400); };

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"“”„()\[\],.:;!?]/g, ' ');
const STOP = new Set(['в', 'на', 'и', 'о', 'об', 'по', 'из', 'для', 'при', 'год', 'годы', 'века', 'век', 'князь', 'царь', 'собор', 'храм', 'церковь', 'картина', 'икона', 'памятник', 'святой']);
const words = (s) => norm(s).split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
/** Слово считается общим, если совпадают первые 5 букв (падежи: «Рублёва» и «Рублёв»). */
const shares = (a, b) => { const wb = words(b).map((w) => w.slice(0, 5)); return words(a).some((w) => wb.includes(w.slice(0, 5))); };

const TYPE_HINT = { 'живопись': 'картина', 'архитектура': '', 'скульптура': 'памятник', 'литература': '', 'икона': 'икона' };
/** Поисковый запрос: название без кавычек плюс автор или подсказка из описания. */
export function wikiQuery(it) {
  if (it.wiki) return it.wiki;
  if (it.kind === 'person') return `${it.name} ${String(it.info || '').split(/[,.;:]/)[0]}`.slice(0, 90);
  const lead = String(it.info || '').split(/[,.;]/)[0];
  const author = (lead.match(/[А-ЯЁ][а-яё]+(?:ого|ова|ева|ина|ского|кого)\b/) || [''])[0];
  return `${String(it.name).replace(/[«»]/g, '')} ${author || ''} ${TYPE_HINT[it.type] || ''}`.replace(/\s+/g, ' ').trim();
}
/** Есть ли смысл искать картинку: культура и личности. */
export const hasPicture = (it) => it && (it.kind === 'culture' || it.kind === 'person') && it.img !== false;

let running = 0;
const queue = [];
const slot = () => new Promise((res) => { if (running < 4) { running++; res(); } else queue.push(res); });
const free = () => { const next = queue.shift(); if (next) next(); else running--; };

async function ask(params) {
  const u = new URL(API);
  Object.entries({ format: 'json', origin: '*', formatversion: '2', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
  await slot();
  try {
    const r = await fetch(u, { mode: 'cors' });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } finally { free(); }
}

const pending = new Map();
/**
 * Картинка для факта: { src, page, title } или null.
 * Пустой результат тоже кэшируем, но на неделю: вдруг статья появится.
 */
export function wikiImage(it, size = 480) {
  if (!hasPicture(it)) return Promise.resolve(null);
  const q = wikiQuery(it);
  const key = `${q}|${size}`;
  const hit = store[key];
  if (hit && (hit.src || Date.now() - hit.t < 7 * DAY)) return Promise.resolve(hit.src ? hit : null);
  if (pending.has(key)) return pending.get(key);
  const pr = (async () => {
    try {
      const base = { prop: 'pageimages|info', piprop: 'thumbnail', pithumbsize: String(size), inprop: 'url' };
      const j = it.wiki
        ? await ask({ action: 'query', titles: it.wiki, redirects: '1', ...base })
        : await ask({ action: 'query', generator: 'search', gsrsearch: q, gsrlimit: '3', gsrnamespace: '0', ...base });
      const pages = ((j.query && j.query.pages) || []).sort((a, b) => (a.index || 0) - (b.index || 0));
      const page = pages.find((pg) => pg.thumbnail && (it.wiki || shares(it.name, pg.title)));
      const out = page ? { src: page.thumbnail.source, page: page.fullurl || `https://ru.wikipedia.org/wiki/${encodeURIComponent(page.title)}`, title: page.title, w: page.thumbnail.width, h: page.thumbnail.height, t: Date.now() } : { src: '', t: Date.now() };
      store[key] = out;
      persist();
      return out.src ? out : null;
    } catch {
      return null; // офлайн или Википедия недоступна: просто без картинки, в кэш не пишем
    } finally { pending.delete(key); }
  })();
  pending.set(key, pr);
  return pr;
}

/** Картинка уже в кэше (для мгновенной отрисовки без мигания). */
export function cachedImage(it, size = 480) {
  if (!hasPicture(it)) return null;
  const hit = store[`${wikiQuery(it)}|${size}`];
  return hit && hit.src ? hit : null;
}

/** Загрузить сам файл картинки, чтобы упражнение показалось уже с ней. */
export function preload(src, ms = 6000) {
  return new Promise((res) => {
    const img = new Image();
    const tm = setTimeout(() => res(false), ms);
    img.onload = () => { clearTimeout(tm); res(true); };
    img.onerror = () => { clearTimeout(tm); res(false); };
    img.src = src;
  });
}

/** Находит картинки для списка фактов и возвращает только те, что реально загрузились. */
export async function withPictures(items, size = 480, ms = 7000) {
  const res = await Promise.all(items.map(async (it) => {
    const im = await Promise.race([wikiImage(it, size), new Promise((r) => setTimeout(() => r(null), ms))]);
    if (!im) return null;
    return (await preload(im.src, ms)) ? { it, im } : null;
  }));
  return res.filter(Boolean);
}

/** HTML-фигура с подписью-источником. */
export function figure(im, alt, cls = '') {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<figure class="eg-fig ${cls}"><img src="${esc(im.src)}" alt="${esc(alt)}" loading="lazy" decoding="async"${im.w ? ` width="${im.w}" height="${im.h}"` : ''}>
    <figcaption><a href="${esc(im.page)}" target="_blank" rel="noopener">Изображение: Википедия</a></figcaption></figure>`;
}
