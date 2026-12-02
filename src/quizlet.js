'use strict';
/**
 * Импорт наборов карточек из Quizlet.
 *
 * Порядок попыток при импорте по ссылке:
 *   1. Внутренний JSON-API Quizlet (studiable-item-documents) — постранично.
 *   2. HTML страницы набора: __NEXT_DATA__ / встроенный JSON / разметка TermText.
 * Если Quizlet отвечает 403/капчей (Cloudflare), возвращается ошибка с кодом
 * BLOCKED — клиент предлагает букмарклет, загрузку HTML или вставку текста.
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

class ImportError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/* ------------------------------------------------------------------ utils */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function htmlToText(s) {
  return decodeEntities(
    String(s)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Извлекает числовой ID набора из любой ссылки Quizlet. */
function extractSetId(url) {
  const s = String(url || '').trim();
  let m = s.match(/quizlet\.com\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?(\d{3,})(?=[/?#-]|$)/i);
  if (m) return m[1];
  m = s.match(/[?&](?:setId|id)=(\d{3,})/i);
  if (m) return m[1];
  if (/^\d{3,}$/.test(s)) return s;
  return null;
}

function isQuizletUrl(url) {
  try {
    const u = new URL(url);
    return /(^|\.)quizlet\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/* ------------------------------------------------ studiable-item формат */

function sideToParts(side) {
  const media = (side && side.media) || [];
  let text = '';
  let image = '';
  let lang = '';
  for (const m of media) {
    if (m.type === 1 || m.plainText != null) {
      if (!text) text = m.plainText ?? htmlToText(m.richText || '');
      if (m.languageCode) lang = m.languageCode;
    }
    if (m.type === 2 || (m.url && /\.(png|jpe?g|gif|webp)|image|qimg/i.test(m.url))) {
      if (!image && m.url) image = m.url.startsWith('//') ? 'https:' + m.url : m.url;
    }
  }
  return { text: text || '', image, lang };
}

function cardFromStudiableItem(it) {
  const sides = it.cardSides || [];
  const word = sides.find((s) => s.label === 'word') || sides[0];
  const def = sides.find((s) => s.label === 'definition') || sides[1];
  const w = sideToParts(word);
  const d = sideToParts(def);
  return {
    term: w.text,
    definition: d.text,
    image: d.image || w.image || '',
    termLang: w.lang,
    defLang: d.lang,
    rank: typeof it.rank === 'number' ? it.rank : 0,
  };
}

function parseStudiableResponse(json) {
  const resp = json && json.responses && json.responses[0];
  const items = (resp && resp.models && resp.models.studiableItem) || [];
  return {
    cards: items.map(cardFromStudiableItem),
    token: resp && resp.paging && resp.paging.token,
  };
}

/* ------------------------------------------------- глубокий обход JSON */

/**
 * Обходит любой JSON и собирает кандидатов: объекты с cardSides,
 * объекты {word, definition}, заголовки наборов. Строки, похожие на JSON,
 * разбираются рекурсивно (Quizlet хранит redux-состояние строкой).
 */
function harvestJson(root) {
  const studiable = new Map();
  const wordDefs = new Map();
  const titles = [];
  const descriptions = [];
  const langs = { word: '', def: '' };
  const seen = new Set();
  let budget = 2_000_000;

  function visit(v, depth) {
    if (budget-- <= 0 || depth > 60 || v == null) return;
    if (typeof v === 'string') {
      const t = v.trim();
      if (t.length > 50 && (t[0] === '{' || t[0] === '[')) {
        try {
          visit(JSON.parse(t), depth + 1);
        } catch { /* not json */ }
      }
      return;
    }
    if (typeof v !== 'object') return;
    if (seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1);
      return;
    }
    if (Array.isArray(v.cardSides) && v.cardSides.length >= 2) {
      const c = cardFromStudiableItem(v);
      const key = v.id ?? `${c.term}\u0000${c.definition}`;
      if (!studiable.has(key)) studiable.set(key, c);
    } else if (typeof v.word === 'string' && typeof v.definition === 'string') {
      const key = v.id ?? `${v.word}\u0000${v.definition}`;
      if (!wordDefs.has(key)) {
        let image = '';
        if (v._imageUrl) image = v._imageUrl;
        else if (v.photo && typeof v.photo === 'string') image = v.photo;
        else if (v.image && typeof v.image === 'string') image = v.image;
        if (image.startsWith('//')) image = 'https:' + image;
        wordDefs.set(key, {
          term: v.word,
          definition: v.definition,
          image,
          rank: typeof v.rank === 'number' ? v.rank : wordDefs.size,
        });
      }
    }
    if (typeof v.title === 'string' && v.title && ('numTerms' in v || 'wordLang' in v || 'termCount' in v)) {
      titles.push(v.title);
      if (typeof v.description === 'string' && v.description) descriptions.push(v.description);
      if (typeof v.wordLang === 'string') langs.word = v.wordLang;
      if (typeof v.defLang === 'string') langs.def = v.defLang;
    }
    for (const k of Object.keys(v)) visit(v[k], depth + 1);
  }

  visit(root, 0);
  const pick = studiable.size >= wordDefs.size ? [...studiable.values()] : [...wordDefs.values()];
  pick.sort((a, b) => a.rank - b.rank);
  return { cards: pick, title: titles[0] || '', description: descriptions[0] || '', langs };
}

/* ---------------------------------------------------------- HTML-парсер */

function parseHtml(html) {
  html = String(html || '');
  const result = { title: '', description: '', cards: [], termLang: '', defLang: '' };

  // 1. __NEXT_DATA__ и другие JSON-скрипты
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of scripts) {
    const body = m[1].trim();
    if (!body) continue;
    let json = null;
    if (body[0] === '{' || body[0] === '[') {
      try { json = JSON.parse(body); } catch { /* ignore */ }
    }
    if (!json) {
      // window.Quizlet["setPageData"] = {...}; и подобные присваивания
      const am = body.match(/=\s*(\{[\s\S]*\})\s*;?\s*(?:QLoad\(|$)/);
      if (am) {
        try { json = JSON.parse(am[1]); } catch { /* ignore */ }
      }
    }
    if (!json) continue;
    const h = harvestJson(json);
    if (h.cards.length > result.cards.length) {
      result.cards = h.cards;
      if (h.title) result.title = h.title;
      if (h.description) result.description = h.description;
      result.termLang = h.langs.word || result.termLang;
      result.defLang = h.langs.def || result.defLang;
    } else if (!result.title && h.title) {
      result.title = h.title;
    }
  }

  // 2. Разметка: <span class="TermText ...">термин</span>
  if (!result.cards.length) {
    const texts = [...html.matchAll(/<(span|div|a)\b[^>]*class="[^"]*\bTermText\b[^"]*"[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) =>
      htmlToText(m[2])
    );
    for (let i = 0; i + 1 < texts.length; i += 2) {
      result.cards.push({ term: texts[i], definition: texts[i + 1], image: '' });
    }
  }

  // 3. Заголовок
  if (!result.title) {
    const og = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i) ||
      html.match(/<meta[^>]+content="([^"]*)"[^>]+property="og:title"/i);
    const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    const t = html.match(/<title>([\s\S]*?)<\/title>/i);
    result.title = htmlToText((og && og[1]) || (h1 && h1[1]) || (t && t[1]) || '');
  }
  result.title = cleanTitle(result.title);

  result.cards = result.cards
    .map((c) => ({ term: String(c.term || '').trim(), definition: String(c.definition || '').trim(), image: c.image || '' }))
    .filter((c) => c.term || c.definition || c.image);
  return result;
}

function cleanTitle(t) {
  return String(t || '')
    .replace(/\s*[|\-–]\s*Quizlet\s*$/i, '')
    .replace(/\s*(Flashcards|Карточки|flash cards)\s*$/i, '')
    .replace(/\s*[|\-–]\s*$/, '')
    .trim();
}

function looksBlocked(status, text) {
  if (status === 403 || status === 429 || status === 503) return true;
  return /cf-chl|challenge-platform|Just a moment|Attention Required|captcha/i.test(text.slice(0, 20000));
}

/* --------------------------------------------------------- HTTP-запросы */

async function httpGet(url, accept) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': UA,
        Accept: accept,
        'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
        'Cache-Control': 'no-cache',
      },
    });
    const text = await res.text();
    return { status: res.status, text, url: res.url };
  } catch (e) {
    throw new ImportError('NETWORK', 'Не удалось связаться с Quizlet: ' + (e.name === 'AbortError' ? 'таймаут' : e.message));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchViaApi(setId) {
  const all = [];
  let token = '';
  let blocked = false;
  for (let page = 1; page <= 40; page++) {
    const q = new URLSearchParams({
      'filters[studiableContainerId]': setId,
      'filters[studiableContainerType]': '1',
      perPage: '500',
      page: String(page),
    });
    if (token) q.set('pagingToken', token);
    const r = await httpGet(`https://quizlet.com/webapi/3.4/studiable-item-documents?${q}`, 'application/json');
    if (r.status !== 200) {
      blocked = looksBlocked(r.status, r.text);
      break;
    }
    let json;
    try { json = JSON.parse(r.text); } catch { blocked = looksBlocked(r.status, r.text); break; }
    const { cards, token: next } = parseStudiableResponse(json);
    if (!cards.length) break;
    all.push(...cards);
    if (cards.length < 500 || !next) break;
    token = next;
  }
  return { cards: all, blocked };
}

/**
 * Главная функция импорта по ссылке.
 * @returns {Promise<{title, description, cards, termLang, defLang, sourceUrl, method}>}
 */
async function importFromUrl(rawUrl) {
  let url = String(rawUrl || '').trim();
  if (!url) throw new ImportError('BAD_URL', 'Вставьте ссылку на набор Quizlet');
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
  if (!isQuizletUrl(url)) throw new ImportError('BAD_URL', 'Это не ссылка на quizlet.com');

  let setId = extractSetId(url);
  let pageHtml = null;
  let blocked = false;

  // Короткие ссылки (quizlet.com/_abc123) — сначала разворачиваем.
  if (!setId) {
    const r = await httpGet(url, 'text/html');
    setId = extractSetId(r.url);
    if (r.status === 200) pageHtml = r.text;
    else blocked = looksBlocked(r.status, r.text);
  }
  if (!setId && !pageHtml) {
    if (blocked) throw new ImportError('BLOCKED', 'Quizlet заблокировал запрос сервера (защита от ботов).');
    throw new ImportError('BAD_URL', 'Не удалось найти номер набора в ссылке');
  }

  let apiCards = [];
  if (setId) {
    const api = await fetchViaApi(setId);
    apiCards = api.cards;
    blocked = blocked || api.blocked;
  }

  // HTML страницы — для заголовка/описания и как запасной источник карточек.
  if (!pageHtml) {
    const pageUrl = setId ? `https://quizlet.com/${setId}/` : url;
    const r = await httpGet(pageUrl, 'text/html,application/xhtml+xml');
    if (r.status === 200 && !looksBlocked(200, r.text)) pageHtml = r.text;
    else blocked = blocked || looksBlocked(r.status, r.text);
  }
  const parsed = pageHtml ? parseHtml(pageHtml) : { title: '', description: '', cards: [] };

  const cards = apiCards.length ? apiCards : parsed.cards;
  if (!cards.length) {
    if (blocked) throw new ImportError('BLOCKED', 'Quizlet заблокировал запрос сервера (защита от ботов).');
    throw new ImportError('NOT_FOUND', 'Карточки не найдены. Набор может быть приватным или удалённым.');
  }
  const termLang = (apiCards.find((c) => c.termLang) || {}).termLang || parsed.termLang || '';
  const defLang = (apiCards.find((c) => c.defLang) || {}).defLang || parsed.defLang || '';
  return {
    title: parsed.title || `Набор Quizlet ${setId || ''}`.trim(),
    description: parsed.description || '',
    termLang,
    defLang,
    sourceUrl: setId ? `https://quizlet.com/${setId}/` : url,
    method: apiCards.length ? 'api' : 'html',
    cards: cards.map((c) => ({ term: c.term, definition: c.definition, image: c.image || '' })),
  };
}

function importFromHtml(html, sourceUrl) {
  const parsed = parseHtml(html);
  if (!parsed.cards.length) throw new ImportError('NOT_FOUND', 'В HTML не найдено карточек');
  const m = String(html).match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i);
  return { ...parsed, sourceUrl: sourceUrl || (m ? m[1] : ''), method: 'html' };
}

module.exports = {
  ImportError,
  importFromUrl,
  importFromHtml,
  parseHtml,
  parseStudiableResponse,
  extractSetId,
  harvestJson,
  htmlToText,
  httpGet,
};
