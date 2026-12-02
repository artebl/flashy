'use strict';
/**
 * Импорт наборов карточек из Knowt (knowt.com).
 *
 * Knowt — приложение Next.js: данные набора приходят в HTML страницы внутри
 * RSC-потока (массивы self.__next_f.push([1,"…"])), где лежит объект
 * serverFlashcardSet: { title, description, termLanguage, definitionLanguage,
 * flashcards: [{ flashcardId, term, definition, … }] }.
 *
 * Если разметка поменяется, вся логика собрана здесь: править parseKnowtHtml.
 */

const { htmlToText, httpGet } = require('./quizlet');

class ImportError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

function extractSetId(url) {
  const s = String(url || '').trim();
  let m = s.match(new RegExp('knowt\\.com\\/flashcards\\/(' + UUID_RE + ')', 'i'));
  if (m) return m[1];
  m = s.match(/[?&](?:setId|id)=([0-9a-f-]{10,44})/i);
  if (m) return m[1];
  if (new RegExp('^' + UUID_RE + '$', 'i').test(s)) return s;
  return null;
}

function isKnowtUrl(url) {
  try {
    const u = new URL(url);
    return /(^|\.)knowt\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/* ------------------------------------------------- извлечение RSC-потока */

/** Склеивает все self.__next_f.push([1,"…"]) в один текст. */
function flightPayload(html) {
  let out = '';
  for (const m of String(html || '').matchAll(/self\.__next_f\.push\(\[1,\s*"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      out += JSON.parse('"' + m[1] + '"');
    } catch { /* повреждённый чанк — пропускаем */ }
  }
  return out;
}

/** Индекс символа за закрывающей фигурной скобкой объекта, начавшегося в start. */
function matchBraces(s, start) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function parseObjectAt(s, start) {
  const end = matchBraces(s, start);
  if (end < 0) return null;
  try {
    return JSON.parse(s.slice(start, end));
  } catch {
    return null;
  }
}

const IMAGE_KEYS = ['image', 'imageUrl', 'mediaUrl', 'photo', 'picture'];

function imageFromCard(card) {
  for (const k of IMAGE_KEYS) {
    const v = card[k];
    if (typeof v === 'string' && /^(https?:\/\/|\/\/)/.test(v)) return v.startsWith('//') ? 'https:' + v : v;
  }
  return '';
}

function cardsFromSetObject(obj) {
  const list = Array.isArray(obj && obj.flashcards) ? obj.flashcards : [];
  return list.map((fc, i) => ({
    term: typeof fc.term === 'string' ? fc.term : '',
    definition: typeof fc.definition === 'string' ? fc.definition : '',
    image: imageFromCard(fc),
    rank: typeof fc.rank === 'number' ? fc.rank : i,
  }));
}

/** Достаёт объект набора из RSC-потока. */
function setFromPayload(payload) {
  const marker = payload.search(/serverFlashcardSet"\s*:\s*\{/);
  if (marker >= 0) {
    const start = payload.indexOf('{', marker);
    if (start >= 0) {
      const obj = parseObjectAt(payload, start);
      const cards = cardsFromSetObject(obj);
      if (cards.length) {
        return {
          cards,
          title: typeof obj.title === 'string' ? obj.title : '',
          description: typeof obj.description === 'string' ? obj.description : '',
          termLang: typeof obj.termLanguage === 'string' ? obj.termLanguage : '',
          defLang: typeof obj.definitionLanguage === 'string' ? obj.definitionLanguage : '',
        };
      }
    }
  }
  return null;
}

/** Запасной путь: все объекты-карточки по маркеру flashcardId. */
function cardsFromPayload(payload) {
  const out = [];
  const re = /\{\s*"flashcardId"\s*:/g;
  let m;
  while ((m = re.exec(payload))) {
    const obj = parseObjectAt(payload, m.index);
    if (!obj || typeof obj.term !== 'string') continue;
    out.push({ term: obj.term, definition: typeof obj.definition === 'string' ? obj.definition : '', image: imageFromCard(obj), rank: out.length });
  }
  return out;
}

/* ------------------------------------------------------------ парсер HTML */

function parseKnowtHtml(html) {
  html = String(html || '');
  const result = { title: '', description: '', cards: [], termLang: '', defLang: '' };

  const payload = flightPayload(html);
  let found = payload ? setFromPayload(payload) : null;
  if (!found && payload) {
    const cards = cardsFromPayload(payload);
    if (cards.length) found = { cards, title: '', description: '', termLang: '', defLang: '' };
  }

  if (found) {
    result.cards = found.cards;
    result.title = found.title;
    result.description = found.description;
    result.termLang = found.termLang;
    result.defLang = found.defLang;
  }

  if (!result.cards.length) {
    // Страница могла отрендериться без RSC-данных (простая серверная выдача).
    const texts = [...html.matchAll(/<(?:span|div|p)\b[^>]*class="[^"]*\b(?:term|definition)\b[^"]*"[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => htmlToText(m[1]));
    for (let i = 0; i + 1 < texts.length; i += 2) result.cards.push({ term: texts[i], definition: texts[i + 1], image: '', rank: result.cards.length });
  }

  if (!result.title) {
    const og = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i) || html.match(/<title>([\s\S]*?)<\/title>/i);
    result.title = htmlToText((og && og[1]) || '');
  }

  result.cards = result.cards
    .map((c, i) => ({ term: htmlToText(c.term), definition: htmlToText(c.definition), image: c.image || '', rank: c.rank ?? i }))
    .filter((c) => c.term || c.definition || c.image);
  result.title = result.title.replace(/\s*[|\-–—]\s*(Knowt|Flashcards?)\s*$/i, '').trim();
  return result;
}

/* ------------------------------------------------------------- импорт */

async function importFromUrl(rawUrl) {
  let url = String(rawUrl || '').trim();
  if (!url) throw new ImportError('BAD_URL', 'Вставьте ссылку на набор Knowt');
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
  if (!isKnowtUrl(url)) throw new ImportError('BAD_URL', 'Это не ссылка на knowt.com');

  const setId = extractSetId(url);
  const pageUrl = setId ? `https://knowt.com/flashcards/${setId}` : url;
  const r = await httpGet(pageUrl, 'text/html,application/xhtml+xml');
  if (r.status === 404) throw new ImportError('NOT_FOUND', 'Набор Knowt не найден: проверьте ссылку.');
  if (r.status !== 200) {
    throw new ImportError(r.status === 403 || r.status === 429 || r.status === 503 ? 'BLOCKED' : 'NETWORK',
      'Knowt не отдал страницу набора (код ' + r.status + ').');
  }

  const parsed = parseKnowtHtml(r.text);
  if (!parsed.cards.length) throw new ImportError('NOT_FOUND', 'Карточки не найдены. Набор может быть приватным или это страница без карточек.');

  return {
    title: parsed.title || 'Набор Knowt',
    description: parsed.description || '',
    termLang: parsed.termLang,
    defLang: parsed.defLang,
    sourceUrl: setId ? `https://knowt.com/flashcards/${setId}` : r.url,
    method: 'html',
    cards: parsed.cards.map((c) => ({ term: c.term, definition: c.definition, image: c.image || '' })),
  };
}

function importFromHtml(html, sourceUrl) {
  const parsed = parseKnowtHtml(html);
  if (!parsed.cards.length) throw new ImportError('NOT_FOUND', 'В HTML не найдено карточек Knowt');
  return { ...parsed, sourceUrl: sourceUrl || '', method: 'html' };
}

module.exports = {
  ImportError,
  importFromUrl,
  importFromHtml,
  parseKnowtHtml,
  flightPayload,
  extractSetId,
  isKnowtUrl,
};
