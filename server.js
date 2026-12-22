'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, tx, ready, describeDbError, DATA_DIR, REMOTE } = require('./src/db');
const quizlet = require('./src/quizlet');
const knowt = require('./src/knowt');
const srs = require('./src/srs');
const ai = require('./src/ai');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const now = () => Date.now();

/* ================================================================ helpers */

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const bad = (msg) => new HttpError(400, msg);
const notFound = (msg = 'Не найдено') => new HttpError(404, msg);
const forbidden = (msg = 'Нет доступа') => new HttpError(403, msg);

/** Общие защитные заголовки: запрет встраивания в чужие страницы, аккуратный Referer, HTTPS на проде. */
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), payment=(), microphone=(self)',
  ...(process.env.VERCEL ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
};

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf || typeof body === 'string' ? headers['Content-Type'] || 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    ...SECURITY_HEADERS,
    ...headers,
  });
  res.end(data);
}

function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'Слишком большой запрос'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw bad('Некорректный JSON');
  }
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const str = (v, max = 10000) => String(v ?? '').slice(0, max);

/* =================================================================== auth */

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

async function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  (await db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, now()));
  const secure = process.env.VERCEL || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 90}${secure}`);
}

async function currentUser(req) {
  const sid = parseCookies(req).sid;
  if (!sid) return null;
  return (await db
    .prepare('SELECT u.id, u.username, u.email, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
    .get(sid)) || null;
}

function requireUser(ctx) {
  if (!ctx.user) throw new HttpError(401, 'Нужно войти в аккаунт');
  return ctx.user;
}

/* ============================================================ permissions */

async function getSetRow(id) {
  const s = (await db.prepare('SELECT s.*, u.username AS author FROM sets s JOIN users u ON u.id = s.user_id WHERE s.id = ?').get(id));
  if (!s) throw notFound('Набор не найден');
  return s;
}

async function canViewSet(set, user) {
  if (set.visibility !== 'private') return true; // public и unlisted (по ссылке)
  if (!user) return false;
  if (set.user_id === user.id) return true;
  const viaClass = (await db
    .prepare(
      `SELECT 1 FROM class_sets cs JOIN class_members cm ON cm.class_id = cs.class_id
       WHERE cs.set_id = ? AND cm.user_id = ? LIMIT 1`
    )
    .get(set.id, user.id));
  return !!viaClass;
}

async function onlyViewable(user, rows) {
  const out = [];
  for (const s of rows) if (await canViewSet(s, user)) out.push(s);
  return out;
}

async function viewableSet(id, user) {
  const s = await getSetRow(id);
  if (!(await canViewSet(s, user))) throw forbidden('Это приватный набор');
  return s;
}

async function ownSet(id, user) {
  const s = await getSetRow(id);
  if (s.user_id !== user.id) throw forbidden('Редактировать может только автор');
  return s;
}

function setSummary(s) {
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    visibility: s.visibility,
    author: s.author,
    userId: s.user_id,
    termCount: s.term_count ?? 0,
    kind: s.kind || '',
    createdAt: s.created_at,
    updatedAt: s.updated_at,
    lastViewed: s.last_viewed,
  };
}

const SET_LIST_SQL = `SELECT s.*, u.username AS author, (SELECT COUNT(*) FROM cards c WHERE c.set_id = s.id) AS term_count
  FROM sets s JOIN users u ON u.id = s.user_id`;

/* ============================================================= activity */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Календарный день YYYY-MM-DD в часовом поясе клиента (заголовок X-Tz), иначе UTC. */
function dayKey(ctx, t = now()) {
  const tz = str(ctx.req.headers['x-tz'], 64);
  try {
    return new Date(t).toLocaleDateString('en-CA', { timeZone: tz || 'UTC' });
  } catch {
    return new Date(t).toISOString().slice(0, 10);
  }
}
const shiftDay = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);

async function logActivity(ctx, userId, n) {
  if (!(n > 0)) return;
  await db
    .prepare('INSERT INTO activity (user_id, day, answers) VALUES (?,?,?) ON CONFLICT(user_id, day) DO UPDATE SET answers = activity.answers + excluded.answers')
    .run(userId, dayKey(ctx), n);
}

/** Текущая серия (сегодня ещё можно продлить вчерашнюю) и лучшая серия. */
function streaks(days, today) {
  const has = new Set(days);
  let cur = 0;
  let d = has.has(today) ? today : shiftDay(today, -1);
  while (has.has(d)) { cur++; d = shiftDay(d, -1); }
  let best = 0, run = 0, prev = null;
  for (const day of [...has].sort()) {
    run = prev && shiftDay(prev, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }
  return { streak: cur, bestStreak: best, activeToday: has.has(today) };
}

async function streakInfo(ctx, user) {
  const days = (await db.prepare('SELECT day FROM activity WHERE user_id = ? AND answers > 0').all(user.id)).map((r) => r.day);
  return streaks(days, dayKey(ctx));
}

/* ================================================================ cards */

/** Координата на диаграмме: число от 0 до 1 или null. */
const unit = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.min(1, Math.max(0, Number(v))));

/** Дополнительные поля карточки: пиньинь (py) и номер задания ФИПИ (task). Хранятся строкой JSON. */
function extraOf(v) {
  if (typeof v === 'string') { try { v = JSON.parse(v || '{}'); } catch { v = {}; } }
  if (!v || typeof v !== 'object') return '';
  const o = {};
  if (v.py) o.py = str(v.py, 300);
  if (v.task) o.task = str(v.task, 20);
  return Object.keys(o).length ? JSON.stringify(o) : '';
}
const SET_KINDS = ['', 'en', 'hsk', 'ege'];

function normalizeCards(input) {
  if (!Array.isArray(input)) throw bad('cards должен быть массивом');
  const cards = input
    .map((c) => ({
      id: Number(c.id) || null, term: str(c.term, 5000), definition: str(c.definition, 10000), image: str(c.image, 2000), audio: str(c.audio, 2000),
      example: str(c.example, 3000),
      extra: extraOf(c.extra),
      dx: unit(c.dx), dy: unit(c.dy),
    }))
    .filter((c) => c.term.trim() || c.definition.trim() || c.image.trim() || c.audio.trim());
  if (cards.length > 5000) throw bad('Не больше 5000 карточек в наборе');
  for (const c of cards) {
    if (c.image && !/^(https?:\/\/|\/uploads\/|\/library\/img\/)/i.test(c.image)) c.image = '';
    if (c.audio && !/^(https?:\/\/|\/uploads\/)/i.test(c.audio)) c.audio = '';
    if (c.dx === null || c.dy === null) c.dx = c.dy = null;
  }
  return cards;
}

const LANGS = /^[a-z]{0,3}(-[A-Za-z]{2,4})?$/;
function normalizeSetMeta(b) {
  const title = str(b.title, 300).trim();
  if (!title) throw bad('Введите название набора');
  const visibility = ['public', 'unlisted', 'private'].includes(b.visibility) ? b.visibility : 'public';
  const termLang = LANGS.test(b.termLang || '') ? b.termLang || '' : '';
  const defLang = LANGS.test(b.defLang || '') ? b.defLang || '' : '';
  let diagram = str(b.diagram, 2000).trim();
  if (diagram && !/^(https?:\/\/|\/uploads\/)/i.test(diagram)) diagram = '';
  const kind = SET_KINDS.includes(b.kind) ? b.kind : '';
  return { title, description: str(b.description, 5000), visibility, termLang, defLang, sourceUrl: str(b.sourceUrl, 1000), diagram, kind };
}

async function writeCards(setId, cards) {
  const existing = new Set((await db.prepare('SELECT id FROM cards WHERE set_id = ?').all(setId)).map((r) => r.id));
  const keep = new Set();
  const upd = db.prepare('UPDATE cards SET position = ?, term = ?, definition = ?, image = ?, audio = ?, dx = ?, dy = ?, example = ?, extra = ? WHERE id = ? AND set_id = ?');
  const ins = db.prepare('INSERT INTO cards (set_id, position, term, definition, image, audio, dx, dy, example, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const [i, c] of cards.entries()) {
    if (c.id && existing.has(c.id) && !keep.has(c.id)) {
      await upd.run(i, c.term, c.definition, c.image, c.audio || '', c.dx ?? null, c.dy ?? null, c.example || '', c.extra || '', c.id, setId);
      keep.add(c.id);
    } else {
      await ins.run(setId, i, c.term, c.definition, c.image, c.audio || '', c.dx ?? null, c.dy ?? null, c.example || '', c.extra || '');
    }
  }
  const del = db.prepare('DELETE FROM cards WHERE id = ?');
  for (const id of existing) if (!keep.has(id)) await del.run(id);
}

async function fullSet(id, user) {
  const s = await viewableSet(id, user);
  const cards = (await db.prepare('SELECT id, term, definition, image, audio, dx, dy, example, extra FROM cards WHERE set_id = ? ORDER BY position, id').all(id))
    .map(({ extra, ...c }) => { let x = {}; try { x = extra ? JSON.parse(extra) : {}; } catch { /* ignore */ } return { ...c, ...(x.py ? { py: x.py } : {}), ...(x.task ? { task: x.task } : {}) }; });
  let starred = [];
  let progress = {};
  let dueCount = 0;
  if (user) {
    starred = (await db
      .prepare('SELECT st.card_id FROM stars st JOIN cards c ON c.id = st.card_id WHERE c.set_id = ? AND st.user_id = ?')
      .all(id, user.id))
      .map((r) => r.card_id);
    for (const p of (await db
      .prepare('SELECT p.card_id, p.level, p.correct, p.incorrect FROM progress p JOIN cards c ON c.id = p.card_id WHERE c.set_id = ? AND p.user_id = ?')
      .all(id, user.id))) {
      progress[p.card_id] = { level: p.level, correct: p.correct, incorrect: p.incorrect };
    }
    dueCount = (await db
      .prepare('SELECT COUNT(*) AS n FROM srs r JOIN cards c ON c.id = r.card_id WHERE c.set_id = ? AND r.user_id = ? AND r.due <= ?')
      .get(id, user.id, now())).n;
    (await db.prepare(
      'INSERT INTO set_views (user_id, set_id, last_viewed) VALUES (?, ?, ?) ON CONFLICT(user_id, set_id) DO UPDATE SET last_viewed = excluded.last_viewed'
    ).run(user.id, id, now()));
  }
  return {
    ...setSummary({ ...s, term_count: cards.length }),
    termLang: s.term_lang,
    defLang: s.def_lang,
    sourceUrl: s.source_url,
    diagram: s.diagram || '',
    kind: s.kind || '',
    isOwner: !!user && user.id === s.user_id,
    cards,
    starred,
    progress,
    dueCount,
  };
}

/* ============================================================== routes */

const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$');
  routes.push({ method, re, keys, handler });
};

/* ---- auth */
/** IP клиента: на Vercel заголовок ставит их прокси, локально берём адрес сокета. */
function clientIp(req) {
  if (process.env.VERCEL) return String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  return req.socket?.remoteAddress || 'local';
}
/** Не больше max попыток с ключом за окно (секунды); счётчик в базе, чтобы работал на всех инстансах. */
async function rateLimit(key, max, windowSec) {
  const t = Math.floor(Date.now() / 1000);
  const win = t - (t % windowSec); // начало окна в секундах
  const row = await db.prepare('SELECT n FROM rate_limits WHERE key = ? AND win = ?').get(key, win);
  if (row && row.n >= max) throw new HttpError(429, 'Слишком много попыток. Подождите несколько минут и попробуйте снова.');
  await db.prepare('INSERT INTO rate_limits (key, win, n) VALUES (?,?,1) ON CONFLICT(key, win) DO UPDATE SET n = rate_limits.n + 1').run(key, win);
  if (!row) await db.prepare('DELETE FROM rate_limits WHERE win < ?').run(t - 86400); // старые окна больше не нужны
}
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
route('POST', '/api/auth/register', async (ctx) => {
  const b = await readJson(ctx.req);
  const username = str(b.username, 40).normalize('NFKC').trim();
  const password = str(b.password, 200);
  await rateLimit(`reg:${clientIp(ctx.req)}`, 10, 3600);
  const email = str(b.email, 200).trim() || null;
  if (!/^[\p{L}\p{N}_.-]{3,40}$/u.test(username)) throw bad('Имя пользователя: 3–40 символов (буквы, цифры, _ . -)');
  if (password.length < 6) throw bad('Пароль должен быть не короче 6 символов');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('Некорректный e-mail');
  if ((await db.prepare('SELECT 1 FROM users WHERE username = ?').get(username))) throw bad('Это имя уже занято');
  if (email && (await db.prepare('SELECT 1 FROM users WHERE email = ?').get(email))) throw bad('Этот e-mail уже зарегистрирован');
  const salt = crypto.randomBytes(16).toString('hex');
  const r = (await db
    .prepare('INSERT INTO users (username, email, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(username, email, hashPassword(password, salt), salt, now()));
  await createSession(ctx.res, Number(r.lastInsertRowid));
  return { id: Number(r.lastInsertRowid), username };
});

route('POST', '/api/auth/login', async (ctx) => {
  const b = await readJson(ctx.req);
  const login = str(b.username, 200).normalize('NFKC').trim();
  await rateLimit(`login-ip:${clientIp(ctx.req)}`, 30, 900);
  await rateLimit(`login:${login.toLowerCase()}`, 10, 900);
  const u = (await db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(login, login));
  if (!u) throw bad('Неверное имя пользователя или пароль');
  const h = hashPassword(str(b.password, 200), u.salt);
  if (!sameHash(h, u.pass_hash)) throw bad('Неверное имя пользователя или пароль');
  await createSession(ctx.res, u.id);
  return { id: u.id, username: u.username };
});

route('POST', '/api/auth/logout', async (ctx) => {
  const sid = parseCookies(ctx.req).sid;
  if (sid) (await db.prepare('DELETE FROM sessions WHERE token = ?').run(sid));
  const secure = process.env.VERCEL || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  ctx.res.setHeader('Set-Cookie', `sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`);
  return { ok: true };
});

route('GET', '/api/auth/me', async (ctx) => ({ user: ctx.user }));

route('POST', '/api/auth/password', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  await rateLimit(`pass:${user.id}`, 10, 900);
  const u = (await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id));
  if (!sameHash(hashPassword(str(b.oldPassword, 200), u.salt), u.pass_hash)) throw bad('Старый пароль неверен');
  if (str(b.newPassword).length < 6) throw bad('Новый пароль должен быть не короче 6 символов');
  const salt = crypto.randomBytes(16).toString('hex');
  (await db.prepare('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?').run(hashPassword(str(b.newPassword, 200), salt), salt, user.id));
  // После смены пароля выходим на остальных устройствах.
  const sid = parseCookies(ctx.req).sid;
  await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(user.id, sid || '');
  return { ok: true };
});

/** Удаление аккаунта со всеми данными: нужен текущий пароль. Каскад делаем явно, триггеры чистят карточки и связи. */
route('POST', '/api/auth/delete', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  await rateLimit(`pass:${user.id}`, 10, 900);
  const u = (await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id));
  if (!sameHash(hashPassword(str(b.password, 200), u.salt), u.pass_hash)) throw bad('Неверный пароль');
  await db.prepare('DELETE FROM sets WHERE user_id = ?').run(user.id);
  await db.prepare('DELETE FROM folders WHERE user_id = ?').run(user.id);
  await db.prepare('DELETE FROM classes WHERE owner_id = ?').run(user.id);
  for (const t of ['stars', 'progress', 'set_views', 'match_scores', 'class_members', 'course_progress', 'league', 'srs', 'activity', 'ai_usage', 'sessions']) {
    await db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(user.id);
  }
  await db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  const secure = process.env.VERCEL || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  ctx.res.setHeader('Set-Cookie', `sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`);
  return { ok: true };
});

/* ---- home / library */
route('GET', '/api/home', async (ctx) => {
  const user = requireUser(ctx);
  const recent = (await onlyViewable(user, await db
    .prepare(`${SET_LIST_SQL} JOIN set_views v ON v.set_id = s.id AND v.user_id = ? ORDER BY v.last_viewed DESC LIMIT 12`)
    .all(user.id)))
    .map((s) => setSummary(s));
  const popular = (await db
    .prepare(
      `${SET_LIST_SQL} WHERE s.visibility = 'public' ORDER BY (SELECT COUNT(*) FROM set_views v WHERE v.set_id = s.id) DESC, s.updated_at DESC LIMIT 8`
    )
    .all())
    .map(setSummary);
  const reviewSets = await dueBySet(user);
  const tracked = (await db.prepare('SELECT COUNT(*) AS n FROM srs WHERE user_id = ?').get(user.id)).n;
  const streak = await streakInfo(ctx, user);
  const assignments = await myAssignments(user);
  return { streak, assignments, recent, popular, review: { due: reviewSets.reduce((a, x) => a + x.due, 0), sets: reviewSets, tracked } };
});

route('GET', '/api/library', async (ctx) => {
  const user = requireUser(ctx);
  const sets = (await db.prepare(`${SET_LIST_SQL} WHERE s.user_id = ? ORDER BY s.updated_at DESC`).all(user.id)).map(setSummary);
  const studied = (await onlyViewable(user, await db
    .prepare(`${SET_LIST_SQL} JOIN set_views v ON v.set_id = s.id AND v.user_id = ? WHERE s.user_id != ? ORDER BY v.last_viewed DESC`)
    .all(user.id, user.id)))
    .map((s) => setSummary(s));
  const folders = (await db
    .prepare('SELECT f.*, (SELECT COUNT(*) FROM folder_sets fs WHERE fs.folder_id = f.id) AS set_count FROM folders f WHERE f.user_id = ? ORDER BY f.created_at DESC')
    .all(user.id));
  const classes = (await db
    .prepare(
      `SELECT c.*, cm.role, (SELECT COUNT(*) FROM class_members m WHERE m.class_id = c.id) AS member_count,
       (SELECT COUNT(*) FROM class_sets x WHERE x.class_id = c.id) AS set_count
       FROM classes c JOIN class_members cm ON cm.class_id = c.id AND cm.user_id = ? ORDER BY c.created_at DESC`
    )
    .all(user.id));
  return { sets, studied, folders, classes };
});

route('GET', '/api/stats', async (ctx) => {
  const user = requireUser(ctx);
  const today = dayKey(ctx);
  const since = shiftDay(today, -370);
  const days = await db.prepare('SELECT day, answers FROM activity WHERE user_id = ? AND day >= ? ORDER BY day').all(user.id, since);
  const totals = await db
    .prepare(
      `SELECT COALESCE(SUM(level >= 2), 0) AS mastered, COALESCE(SUM(level = 1), 0) AS learning,
       COALESCE(SUM(correct), 0) AS correct, COALESCE(SUM(incorrect), 0) AS incorrect FROM progress WHERE user_id = ?`
    )
    .get(user.id);
  const setsStudied = (await db.prepare('SELECT COUNT(*) AS n FROM set_views WHERE user_id = ?').get(user.id)).n;
  const allDays = (await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(answers), 0) AS a FROM activity WHERE user_id = ? AND answers > 0').get(user.id));
  const hardRows = await db
    .prepare(
      `SELECT c.id, c.term, c.definition, p.correct, p.incorrect, s.id AS set_id, s.title AS set_title, s.user_id, s.visibility
       FROM progress p JOIN cards c ON c.id = p.card_id JOIN sets s ON s.id = c.set_id
       WHERE p.user_id = ? AND p.incorrect > 0 ORDER BY (p.incorrect * 1.0 / (p.correct + p.incorrect + 1)) DESC, p.incorrect DESC LIMIT 30`
    )
    .all(user.id);
  const hardest = [];
  for (const r of hardRows) {
    if (hardest.length >= 10) break;
    if (await canViewSet({ id: r.set_id, user_id: r.user_id, visibility: r.visibility }, user)) {
      hardest.push({ id: r.id, term: r.term, definition: r.definition, correct: r.correct, incorrect: r.incorrect, setId: r.set_id, setTitle: r.set_title });
    }
  }
  return {
    today,
    ...(await streakInfo(ctx, user)),
    days,
    activeDays: allDays.n,
    totalAnswers: allDays.a,
    mastered: totals.mastered,
    learning: totals.learning,
    correct: totals.correct,
    incorrect: totals.incorrect,
    setsStudied,
    hardest,
  };
});

route('GET', '/api/search', async (ctx) => {
  const q = str(ctx.query.get('q'), 200).trim();
  const page = Math.max(0, Number(ctx.query.get('page')) || 0);
  const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
  const rows = q
    ? (await db
        .prepare(
          `${SET_LIST_SQL} WHERE s.visibility = 'public' AND (s.title LIKE ? ESCAPE '\\' OR s.description LIKE ? ESCAPE '\\'
            OR EXISTS (SELECT 1 FROM cards c WHERE c.set_id = s.id AND (c.term LIKE ? ESCAPE '\\' OR c.definition LIKE ? ESCAPE '\\')))
           ORDER BY s.updated_at DESC LIMIT 31 OFFSET ?`
        )
        .all(like, like, like, like, page * 30))
    : (await db.prepare(`${SET_LIST_SQL} WHERE s.visibility = 'public' ORDER BY s.updated_at DESC LIMIT 31 OFFSET ?`).all(page * 30));
  const users = q
    ? (await db.prepare(`SELECT id, username, (SELECT COUNT(*) FROM sets WHERE user_id = users.id AND visibility = 'public') AS set_count FROM users WHERE username LIKE ? ESCAPE '\\' LIMIT 10`).all(like))
    : [];
  return { sets: rows.slice(0, 30).map(setSummary), hasMore: rows.length > 30, users };
});

route('GET', '/api/users/:name', async (ctx) => {
  const u = (await db.prepare('SELECT id, username, created_at FROM users WHERE username = ?').get(ctx.params.name));
  if (!u) throw notFound('Пользователь не найден');
  const own = ctx.user && ctx.user.id === u.id;
  const sets = (await db
    .prepare(`${SET_LIST_SQL} WHERE s.user_id = ? ${own ? '' : "AND s.visibility = 'public'"} ORDER BY s.updated_at DESC`)
    .all(u.id))
    .map(setSummary);
  return { user: u, sets };
});

/* ---- sets */
route('POST', '/api/sets', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  const meta = normalizeSetMeta(b);
  const cards = normalizeCards(b.cards || []).map((c) => ({ ...c, id: null }));
  if (!cards.length) throw bad('Добавьте хотя бы одну карточку');
  const id = await tx(async () => {
    const r = (await db
      .prepare(
        'INSERT INTO sets (user_id, title, description, visibility, term_lang, def_lang, source_url, diagram, kind, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
      )
      .run(user.id, meta.title, meta.description, meta.visibility, meta.termLang, meta.defLang, meta.sourceUrl, meta.diagram, meta.kind, now(), now()));
    const setId = Number(r.lastInsertRowid);
    await writeCards(setId, cards);
    if (b.folderId) {
      const f = (await db.prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?').get(Number(b.folderId), user.id));
      if (f) (await db.prepare('INSERT OR IGNORE INTO folder_sets (folder_id, set_id, added_at) VALUES (?,?,?)').run(f.id, setId, now()));
    }
    return setId;
  });
  return { id };
});

route('GET', '/api/sets/:id', async (ctx) => await fullSet(Number(ctx.params.id), ctx.user));

route('PUT', '/api/sets/:id', async (ctx) => {
  const user = requireUser(ctx);
  const s = await ownSet(Number(ctx.params.id), user);
  const b = await readJson(ctx.req);
  const meta = normalizeSetMeta(b);
  const cards = normalizeCards(b.cards || []);
  if (!cards.length) throw bad('Добавьте хотя бы одну карточку');
  await tx(async () => {
    (await db.prepare('UPDATE sets SET title=?, description=?, visibility=?, term_lang=?, def_lang=?, source_url=?, diagram=?, kind=?, updated_at=? WHERE id=?').run(
      meta.title, meta.description, meta.visibility, meta.termLang, meta.defLang,
      // пустая строка в теле запроса означает «очистить источник» (раньше поле нельзя было сбросить)
      'sourceUrl' in b ? meta.sourceUrl : s.source_url,
      'diagram' in b ? meta.diagram : s.diagram || '', 'kind' in b ? meta.kind : s.kind || '', now(), s.id
    ));
    await writeCards(s.id, cards);
  });
  return { id: s.id };
});

/** Быстрая смена доступа к набору (общий / по ссылке / приватный) — без изменения карточек. */
route('PUT', '/api/sets/:id/visibility', async (ctx) => {
  const user = requireUser(ctx);
  const s = await ownSet(Number(ctx.params.id), user);
  const b = await readJson(ctx.req);
  if (!['public', 'unlisted', 'private'].includes(b.visibility)) throw bad('Некорректный вид доступа');
  (await db.prepare('UPDATE sets SET visibility = ? WHERE id = ?').run(b.visibility, s.id));
  return { ok: true, visibility: b.visibility };
});

route('DELETE', '/api/sets/:id', async (ctx) => {
  const user = requireUser(ctx);
  const s = await ownSet(Number(ctx.params.id), user);
  (await db.prepare('DELETE FROM sets WHERE id = ?').run(s.id));
  return { ok: true };
});

route('POST', '/api/sets/:id/copy', async (ctx) => {
  const user = requireUser(ctx);
  const s = await viewableSet(Number(ctx.params.id), user);
  const cards = (await db.prepare('SELECT term, definition, image, audio, dx, dy, example, extra FROM cards WHERE set_id = ? ORDER BY position, id').all(s.id));
  const id = await tx(async () => {
    const r = (await db
      .prepare('INSERT INTO sets (user_id, title, description, visibility, term_lang, def_lang, source_url, diagram, kind, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(user.id, `${s.title} (копия)`, s.description, 'private', s.term_lang, s.def_lang, s.source_url, s.diagram || '', s.kind || '', now(), now()));
    const setId = Number(r.lastInsertRowid);
    await writeCards(setId, cards);
    return setId;
  });
  return { id };
});

route('POST', '/api/sets/combine', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  const ids = (Array.isArray(b.setIds) ? b.setIds : []).map(Number).filter(Boolean);
  if (ids.length < 2) throw bad('Выберите минимум два набора');
  const all = [];
  for (const id of ids) {
    await viewableSet(id, user);
    all.push(...(await db.prepare('SELECT term, definition, image, audio, example FROM cards WHERE set_id = ? ORDER BY position, id').all(id)));
  }
  const title = str(b.title, 300).trim() || 'Объединённый набор';
  const id = await tx(async () => {
    const r = (await db
      .prepare('INSERT INTO sets (user_id, title, description, visibility, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run(user.id, title, '', 'private', now(), now()));
    await writeCards(Number(r.lastInsertRowid), all);
    return Number(r.lastInsertRowid);
  });
  return { id };
});

route('POST', '/api/cards/:id/star', async (ctx) => {
  const user = requireUser(ctx);
  const card = (await db.prepare('SELECT * FROM cards WHERE id = ?').get(Number(ctx.params.id)));
  if (!card) throw notFound('Карточка не найдена');
  await viewableSet(card.set_id, user);
  const b = await readJson(ctx.req);
  if (b.starred) (await db.prepare('INSERT OR IGNORE INTO stars (user_id, card_id) VALUES (?, ?)').run(user.id, card.id));
  else (await db.prepare('DELETE FROM stars WHERE user_id = ? AND card_id = ?').run(user.id, card.id));
  return { starred: !!b.starred };
});

route('POST', '/api/sets/:id/stars', async (ctx) => {
  const user = requireUser(ctx);
  const s = await viewableSet(Number(ctx.params.id), user);
  const b = await readJson(ctx.req);
  const ids = (await db.prepare('SELECT id FROM cards WHERE set_id = ?').all(s.id)).map((r) => r.id);
  await tx(async () => {
    for (const id of ids) {
      if (b.starred) (await db.prepare('INSERT OR IGNORE INTO stars (user_id, card_id) VALUES (?, ?)').run(user.id, id));
      else (await db.prepare('DELETE FROM stars WHERE user_id = ? AND card_id = ?').run(user.id, id));
    }
  });
  return { ok: true };
});

/* ---- progress (Заучивание и другие режимы) */
route('POST', '/api/progress', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  const items = Array.isArray(b.items) ? b.items : [b];
  const checked = new Set();
  await tx(async () => {
    for (const it of items) {
      const card = (await db.prepare('SELECT id, set_id FROM cards WHERE id = ?').get(Number(it.cardId)));
      if (!card) continue;
      if (!checked.has(card.set_id)) {
        await viewableSet(card.set_id, user);
        checked.add(card.set_id);
      }
      const prev = (await db.prepare('SELECT * FROM progress WHERE user_id = ? AND card_id = ?').get(user.id, card.id));
      let level = Number.isInteger(it.level) ? Math.max(0, Math.min(2, it.level)) : null;
      if (level === null) {
        const cur = prev ? prev.level : 0;
        // верный ответ повышает уровень, ошибка откатывает к «ещё учу» (не ниже нового)
        level = it.correct ? Math.min(2, cur + 1) : cur > 0 ? 1 : 0;
      }
      (await db.prepare(
        `INSERT INTO progress (user_id, card_id, level, correct, incorrect, last_seen) VALUES (?,?,?,?,?,?)
         ON CONFLICT(user_id, card_id) DO UPDATE SET level = excluded.level,
         correct = progress.correct + excluded.correct, incorrect = progress.incorrect + excluded.incorrect, last_seen = excluded.last_seen`
      ).run(user.id, card.id, level, it.correct ? 1 : 0, it.correct ? 0 : 1, now()));
      // Термин выучен в другом режиме — ставим его в расписание повторений (первый повтор завтра).
      if (level >= 2) {
        const first = srs.schedule(null, 3, now());
        (await db.prepare(
          'INSERT OR IGNORE INTO srs (user_id, card_id, ease, interval_days, reps, lapses, due, last_review) VALUES (?,?,?,?,?,?,?,?)'
        ).run(user.id, card.id, first.ease, first.interval_days, first.reps, first.lapses, first.due, now()));
      }
    }
    await logActivity(ctx, user.id, items.length);
  });
  return { ok: true };
});

/* ============================================================ курсы */
// Прогресс курса хранится на клиенте и синхронизируется целиком: так курс работает и без сети.
const COURSES = new Set(['hsk1', 'hsk2', 'hsk3', 'hsk4', 'ege-hist', 'ege-soc', 'en']);
route('GET', '/api/course/:id', async (ctx) => {
  const user = requireUser(ctx);
  if (!COURSES.has(ctx.params.id)) throw notFound('Курс не найден');
  const row = await db.prepare('SELECT data, updated_at FROM course_progress WHERE user_id = ? AND course = ?').get(user.id, ctx.params.id);
  return { data: row ? JSON.parse(row.data) : null, updatedAt: row ? row.updated_at : 0 };
});

route('PUT', '/api/course/:id', async (ctx) => {
  const user = requireUser(ctx);
  if (!COURSES.has(ctx.params.id)) throw notFound('Курс не найден');
  const b = await readJson(ctx.req);
  if (!b.data || typeof b.data !== 'object' || Array.isArray(b.data)) throw bad('Нет данных прогресса');
  const json = JSON.stringify(b.data);
  if (json.length > 300000) throw bad('Слишком большой прогресс');
  await db.prepare(
    `INSERT INTO course_progress (user_id, course, data, updated_at) VALUES (?,?,?,?)
     ON CONFLICT(user_id, course) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).run(user.id, ctx.params.id, json, now());
  // Ответы в уроках курса считаются в статистике и серии дней, как ответы в наборах.
  await logActivity(ctx, user.id, Math.max(0, Math.min(500, Number(b.answers) || 0)));
  { const w = weekOf(); await leagueRollover(w); await leagueJoin(user.id, w); }
  return { ok: true };
});

/* ------------------------------------------------------------ недельные лиги
 * Опыт недели считается по дням из прогресса курса (data.days). Неделя начинается в понедельник (UTC).
 * В конце недели верхние 20% группы поднимаются в следующую лигу, нижние 20% (в группе от 5 человек) опускаются.
 * Итоги подводятся лениво: при первом запросе новой недели. В группе не больше 30 человек. */
const LEAGUE_GROUP = 30;
const LEAGUE_TOP = 4;
const ymd = (d) => d.toISOString().slice(0, 10);
function weekOf(t = Date.now()) {
  const d = new Date(t);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return ymd(d);
}
const addDaysKey = (key, n) => { const d = new Date(key + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
function weekXp(data, week) {
  const days = (data && data.days) || {};
  let s = 0;
  for (let i = 0; i < 7; i++) s += Math.max(0, Math.min(5000, Number(days[addDaysKey(week, i)]) || 0));
  return s;
}
async function progressOf(ids) {
  if (!ids.length) return new Map();
  // Опыт складывается из всех курсов: HSK 1 и курсов ЕГЭ.
  const rows = await db.prepare(`SELECT user_id, data FROM course_progress WHERE user_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  const m = new Map();
  for (const r of rows) {
    let d;
    try { d = JSON.parse(r.data); } catch { continue; /* битый JSON — без опыта */ }
    const acc = m.get(r.user_id) || { days: {} };
    for (const [k, v] of Object.entries((d && d.days) || {})) acc.days[k] = (acc.days[k] || 0) + Math.max(0, Math.min(5000, Number(v) || 0));
    m.set(r.user_id, acc);
  }
  return m;
}
/** Подводит итоги прошлой недели и раскладывает участников по лигам новой, если это ещё не сделано. */
async function leagueRollover(week) {
  const has = await db.prepare('SELECT 1 FROM league WHERE week = ? LIMIT 1').get(week);
  if (has) return;
  const prev = addDaysKey(week, -7);
  const rows = await db.prepare('SELECT user_id, tier, grp FROM league WHERE week = ?').all(prev);
  if (!rows.length) return;
  const data = await progressOf(rows.map((r) => r.user_id));
  const groups = new Map();
  for (const r of rows) {
    const k = r.tier + ':' + r.grp;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ id: r.user_id, tier: r.tier, xp: weekXp(data.get(r.user_id), prev) });
  }
  const next = [];
  for (const g of groups.values()) {
    g.sort((a, b) => b.xp - a.xp || a.id - b.id);
    const n = g.length, up = Math.max(1, Math.floor(n * 0.2)), down = n >= 5 ? Math.floor(n * 0.2) : 0;
    g.forEach((u, i) => {
      let tier = u.tier;
      if (i < up && u.xp > 0 && tier < LEAGUE_TOP) tier++;
      else if (i >= n - down && tier > 0) tier--;
      if (u.xp > 0 || tier > 0) next.push({ id: u.id, tier });
    });
  }
  for (const u of next) await leagueJoin(u.id, week, u.tier);
}
/** Ставит пользователя в лигу недели (группа с местом в его лиге), если его там ещё нет. */
async function leagueJoin(userId, week, tier) {
  const cur = await db.prepare('SELECT tier, grp FROM league WHERE user_id = ? AND week = ?').get(userId, week);
  if (cur) return cur;
  if (tier === undefined) {
    const last = await db.prepare('SELECT tier FROM league WHERE user_id = ? AND week < ? ORDER BY week DESC LIMIT 1').get(userId, week);
    tier = last ? last.tier : 0;
  }
  const cnt = await db.prepare('SELECT COUNT(*) AS n FROM league WHERE week = ? AND tier = ?').get(week, tier);
  const grp = Math.floor(((cnt && cnt.n) || 0) / LEAGUE_GROUP);
  await db.prepare('INSERT OR IGNORE INTO league (user_id, week, tier, grp) VALUES (?,?,?,?)').run(userId, week, tier, grp);
  return { tier, grp };
}
route('GET', '/api/league', async (ctx) => {
  const user = requireUser(ctx);
  const week = weekOf();
  await leagueRollover(week);
  const me = await leagueJoin(user.id, week);
  const rows = await db.prepare('SELECT l.user_id, u.username FROM league l JOIN users u ON u.id = l.user_id WHERE l.week = ? AND l.tier = ? AND l.grp = ?').all(week, me.tier, me.grp);
  const data = await progressOf(rows.map((r) => r.user_id));
  const list = rows.map((r) => ({ name: r.username, me: r.user_id === user.id, xp: weekXp(data.get(r.user_id), week) }))
    .sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name));
  const n = list.length;
  const prevRow = await db.prepare('SELECT tier FROM league WHERE user_id = ? AND week = ?').get(user.id, addDaysKey(week, -7));
  return {
    week, ends: Date.parse(addDaysKey(week, 7) + 'T00:00:00Z'), tier: me.tier, top: LEAGUE_TOP,
    up: me.tier < LEAGUE_TOP ? Math.max(1, Math.floor(n * 0.2)) : 0, down: me.tier > 0 && n >= 5 ? Math.floor(n * 0.2) : 0,
    moved: prevRow ? Math.sign(me.tier - prevRow.tier) : 0,
    list,
  };
});

route('DELETE', '/api/sets/:id/progress', async (ctx) => {
  const user = requireUser(ctx);
  const s = await viewableSet(Number(ctx.params.id), user);
  (await db.prepare('DELETE FROM progress WHERE user_id = ? AND card_id IN (SELECT id FROM cards WHERE set_id = ?)').run(user.id, s.id));
  (await db.prepare('DELETE FROM srs WHERE user_id = ? AND card_id IN (SELECT id FROM cards WHERE set_id = ?)').run(user.id, s.id));
  return { ok: true };
});

/* ---- интервальное повторение */

/** Сколько карточек ждут повторения: всего и по наборам (только доступные пользователю наборы). */
async function dueBySet(user, t = now()) {
  const rows = await db
    .prepare(
      `SELECT s.*, u.username AS author, COUNT(*) AS due_count FROM srs r
       JOIN cards c ON c.id = r.card_id JOIN sets s ON s.id = c.set_id JOIN users u ON u.id = s.user_id
       WHERE r.user_id = ? AND r.due <= ? GROUP BY s.id ORDER BY due_count DESC`
    )
    .all(user.id, t);
  return (await onlyViewable(user, rows)).map((s) => ({ id: s.id, title: s.title, due: s.due_count }));
}

route('GET', '/api/review', async (ctx) => {
  const user = requireUser(ctx);
  const t = now();
  const setId = Number(ctx.query.get('set')) || null;
  const newLimit = Math.max(0, Math.min(100, Number(ctx.query.get('new') ?? 20) || 0));
  let set = null;
  if (setId) set = await viewableSet(setId, user);

  const due = await db
    .prepare(
      `SELECT c.id, c.term, c.definition, c.image, c.audio, c.example, c.set_id, r.ease, r.interval_days, r.reps, r.lapses
       FROM srs r JOIN cards c ON c.id = r.card_id
       WHERE r.user_id = ? AND r.due <= ? ${setId ? 'AND c.set_id = ?' : ''} ORDER BY r.due LIMIT 300`
    )
    .all(...(setId ? [user.id, t, setId] : [user.id, t]));
  const fresh = setId && newLimit
    ? await db
        .prepare(
          `SELECT c.id, c.term, c.definition, c.image, c.audio, c.example, c.set_id FROM cards c
           WHERE c.set_id = ? AND NOT EXISTS (SELECT 1 FROM srs r WHERE r.user_id = ? AND r.card_id = c.id)
           ORDER BY c.position, c.id LIMIT ?`
        )
        .all(setId, user.id, newLimit)
    : [];

  // Метаданные наборов и проверка доступа (набор мог стать приватным).
  const sets = new Map();
  if (set) sets.set(set.id, set);
  const cards = [];
  for (const [isNew, list] of [[false, due], [true, fresh]]) {
    for (const c of list) {
      if (!sets.has(c.set_id)) {
        const s = await getSetRow(c.set_id);
        sets.set(c.set_id, (await canViewSet(s, user)) ? s : null);
      }
      const s = sets.get(c.set_id);
      if (!s) continue;
      cards.push({
        id: c.id, term: c.term, definition: c.definition, image: c.image, audio: c.audio, example: c.example || '', isNew,
        setId: s.id, setTitle: s.title, termLang: s.term_lang, defLang: s.def_lang,
        preview: srs.preview(isNew ? null : c, t),
      });
    }
  }
  const later = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM srs r JOIN cards c ON c.id = r.card_id
       WHERE r.user_id = ? AND r.due > ? AND r.due <= ? ${setId ? 'AND c.set_id = ?' : ''}`
    )
    .get(...(setId ? [user.id, t, t + srs.DAY, setId] : [user.id, t, t + srs.DAY]));
  const newLeft = setId
    ? (await db
        .prepare('SELECT COUNT(*) AS n FROM cards c WHERE c.set_id = ? AND NOT EXISTS (SELECT 1 FROM srs r WHERE r.user_id = ? AND r.card_id = c.id)')
        .get(setId, user.id)).n
    : 0;
  return {
    set: set ? { id: set.id, title: set.title } : null,
    cards,
    dueNext24h: later.n,
    newTotal: newLeft,
  };
});

route('POST', '/api/review', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  const grade = Math.round(Number(b.grade));
  if (!(grade >= 1 && grade <= 4)) throw bad('Оценка должна быть от 1 до 4');
  const card = await db.prepare('SELECT id, set_id FROM cards WHERE id = ?').get(Number(b.cardId));
  if (!card) throw notFound('Карточка не найдена');
  await viewableSet(card.set_id, user);
  const t = now();
  return await tx(async () => {
    const prev = await db.prepare('SELECT * FROM srs WHERE user_id = ? AND card_id = ?').get(user.id, card.id);
    const next = srs.schedule(prev || null, grade, t);
    await db.prepare(
      `INSERT INTO srs (user_id, card_id, ease, interval_days, reps, lapses, due, last_review) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id, card_id) DO UPDATE SET ease = excluded.ease, interval_days = excluded.interval_days,
       reps = excluded.reps, lapses = excluded.lapses, due = excluded.due, last_review = excluded.last_review`
    ).run(user.id, card.id, next.ease, next.interval_days, next.reps, next.lapses, next.due, t);
    // Прогресс набора: «выучено» после двух успешных повторов подряд, «ещё учу» — иначе.
    const level = grade >= 3 && next.reps >= 2 ? 2 : 1;
    const ok = grade >= 2;
    await db.prepare(
      `INSERT INTO progress (user_id, card_id, level, correct, incorrect, last_seen) VALUES (?,?,?,?,?,?)
       ON CONFLICT(user_id, card_id) DO UPDATE SET level = excluded.level,
       correct = progress.correct + excluded.correct, incorrect = progress.incorrect + excluded.incorrect, last_seen = excluded.last_seen`
    ).run(user.id, card.id, level, ok ? 1 : 0, ok ? 0 : 1, t);
    await logActivity(ctx, user.id, 1);
    return { due: next.due, intervalDays: next.interval_days, preview: srs.preview(next, t) };
  });
});

/* ---- match leaderboard */
route('GET', '/api/sets/:id/match', async (ctx) => {
  const s = await viewableSet(Number(ctx.params.id), ctx.user);
  const top = (await db
    .prepare(
      `SELECT u.username, MIN(m.ms) AS ms FROM match_scores m JOIN users u ON u.id = m.user_id
       WHERE m.set_id = ? GROUP BY m.user_id ORDER BY ms ASC LIMIT 10`
    )
    .all(s.id));
  const best = ctx.user ? (await db.prepare('SELECT MIN(ms) AS ms FROM match_scores WHERE set_id = ? AND user_id = ?').get(s.id, ctx.user.id)).ms : null;
  return { top, best };
});

route('POST', '/api/sets/:id/match', async (ctx) => {
  const user = requireUser(ctx);
  const s = await viewableSet(Number(ctx.params.id), user);
  const b = await readJson(ctx.req);
  const ms = Math.round(Number(b.ms));
  if (!Number.isFinite(ms) || ms < 500 || ms > 3_600_000) throw bad('Некорректное время');
  const best = (await db.prepare('SELECT MIN(ms) AS ms FROM match_scores WHERE set_id = ? AND user_id = ?').get(s.id, user.id)).ms;
  (await db.prepare('INSERT INTO match_scores (set_id, user_id, ms, created_at) VALUES (?,?,?,?)').run(s.id, user.id, ms, now()));
  await logActivity(ctx, user.id, 1);
  return { personalBest: best == null || ms < best, previousBest: best };
});

/* ---- export */
route('GET', '/api/sets/:id/export', async (ctx) => {
  const s = await viewableSet(Number(ctx.params.id), ctx.user);
  const decode = (v, def) => (v == null ? def : v.replace(/\\t/g, '\t').replace(/\\n/g, '\n'));
  const termSep = decode(ctx.query.get('term'), '\t');
  const rowSep = decode(ctx.query.get('row'), '\n');
  const cards = (await db.prepare('SELECT term, definition FROM cards WHERE set_id = ? ORDER BY position, id').all(s.id));
  const text = cards.map((c) => `${c.term}${termSep}${c.definition}`).join(rowSep);
  if (ctx.query.get('download')) {
    const ext = termSep === ',' ? 'csv' : 'txt';
    return {
      raw: text,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="set-${s.id}.${ext}"; filename*=UTF-8''${encodeURIComponent(s.title)}.${ext}`,
      },
    };
  }
  return { text };
});

/* ---- import */
route('POST', '/api/import/quizlet', async (ctx) => {
  requireUser(ctx);
  const b = await readJson(ctx.req);
  try {
    return await quizlet.importFromUrl(b.url);
  } catch (e) {
    if (e instanceof quizlet.ImportError) throw new HttpError(e.code === 'BAD_URL' ? 400 : 422, e.message, e.code);
    throw e;
  }
});

route('POST', '/api/import/quizlet-html', async (ctx) => {
  requireUser(ctx);
  const b = await readJson(ctx.req);
  try {
    return quizlet.importFromHtml(str(b.html, 12 * 1024 * 1024), str(b.sourceUrl, 1000));
  } catch (e) {
    if (e instanceof quizlet.ImportError) throw new HttpError(422, e.message, e.code);
    throw e;
  }
});

route('POST', '/api/import/knowt', async (ctx) => {
  requireUser(ctx);
  const b = await readJson(ctx.req);
  try {
    return await knowt.importFromUrl(b.url);
  } catch (e) {
    if (e instanceof knowt.ImportError) throw new HttpError(e.code === 'BAD_URL' ? 400 : 422, e.message, e.code);
    throw e;
  }
});

route('POST', '/api/import/knowt-html', async (ctx) => {
  requireUser(ctx);
  const b = await readJson(ctx.req);
  try {
    return knowt.importFromHtml(str(b.html, 12 * 1024 * 1024), str(b.sourceUrl, 1000));
  } catch (e) {
    if (e instanceof knowt.ImportError) throw new HttpError(422, e.message, e.code);
    throw e;
  }
});

/* ---- uploads (картинки) */
const IMG_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const AUDIO_TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };
function matchesUploadType(type, buf) {
  if (!buf.length) return false;
  if (type === 'image/png') return buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/jpeg') return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (type === 'image/gif') return buf.subarray(0, 6).toString('ascii').match(/^GIF8[79]a$/) !== null;
  if (type === 'image/webp') return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  if (type === 'audio/webm') return buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (type === 'audio/ogg') return buf.length >= 4 && buf.toString('ascii', 0, 4) === 'OggS';
  if (type === 'audio/mpeg') return buf.length >= 3 && (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0));
  if (type === 'audio/mp4' || type === 'audio/x-m4a') return buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp';
  if (type === 'audio/wav' || type === 'audio/x-wav') return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
  return false;
}
route('POST', '/api/upload', async (ctx) => {
  requireUser(ctx);
  const type = (ctx.req.headers['content-type'] || '').split(';')[0];
  const ext = IMG_TYPES[type] || AUDIO_TYPES[type];
  if (!ext) throw bad('Поддерживаются картинки PNG, JPEG, GIF, WEBP и аудио WEBM, OGG, MP3, M4A, WAV');
  const buf = await readBody(ctx.req, 5 * 1024 * 1024);
  if (!matchesUploadType(type, buf)) throw bad('Содержимое файла не соответствует заявленному типу');
  const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    // На Vercel картинки хранятся в Vercel Blob (диск сервера там не сохраняется).
    const { put } = require('@vercel/blob');
    const blob = await put(`uploads/${name}`, buf, { access: 'public', contentType: ctx.req.headers['content-type'].split(';')[0] });
    return { url: blob.url };
  }
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return { url: `/uploads/${name}` };
});

/* ---- folders */
async function ownFolder(id, user) {
  const f = (await db.prepare('SELECT * FROM folders WHERE id = ?').get(id));
  if (!f) throw notFound('Папка не найдена');
  if (f.user_id !== user.id) throw forbidden();
  return f;
}

route('POST', '/api/folders', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  const name = str(b.name, 200).trim();
  if (!name) throw bad('Введите название папки');
  const r = (await db.prepare('INSERT INTO folders (user_id, name, description, created_at) VALUES (?,?,?,?)').run(user.id, name, str(b.description, 2000), now()));
  return { id: Number(r.lastInsertRowid) };
});

route('GET', '/api/folders/:id', async (ctx) => {
  const user = requireUser(ctx);
  const f = await ownFolder(Number(ctx.params.id), user);
  const sets = (await onlyViewable(user, await db
    .prepare(`${SET_LIST_SQL} JOIN folder_sets fs ON fs.set_id = s.id WHERE fs.folder_id = ? ORDER BY fs.added_at DESC`)
    .all(f.id)))
    .map(setSummary);
  return { ...f, sets };
});

route('PUT', '/api/folders/:id', async (ctx) => {
  const user = requireUser(ctx);
  const f = await ownFolder(Number(ctx.params.id), user);
  const b = await readJson(ctx.req);
  const name = str(b.name, 200).trim();
  if (!name) throw bad('Введите название папки');
  (await db.prepare('UPDATE folders SET name = ?, description = ? WHERE id = ?').run(name, str(b.description, 2000), f.id));
  return { ok: true };
});

route('DELETE', '/api/folders/:id', async (ctx) => {
  const user = requireUser(ctx);
  const f = await ownFolder(Number(ctx.params.id), user);
  (await db.prepare('DELETE FROM folders WHERE id = ?').run(f.id));
  return { ok: true };
});

route('POST', '/api/folders/:id/sets', async (ctx) => {
  const user = requireUser(ctx);
  const f = await ownFolder(Number(ctx.params.id), user);
  const b = await readJson(ctx.req);
  const s = await viewableSet(Number(b.setId), user);
  if (b.remove) (await db.prepare('DELETE FROM folder_sets WHERE folder_id = ? AND set_id = ?').run(f.id, s.id));
  else (await db.prepare('INSERT OR IGNORE INTO folder_sets (folder_id, set_id, added_at) VALUES (?,?,?)').run(f.id, s.id, now()));
  return { ok: true };
});

route('GET', '/api/sets/:id/containers', async (ctx) => {
  const user = requireUser(ctx);
  const id = Number(ctx.params.id);
  const folders = (await db
    .prepare('SELECT f.id, f.name, EXISTS(SELECT 1 FROM folder_sets fs WHERE fs.folder_id = f.id AND fs.set_id = ?) AS has FROM folders f WHERE f.user_id = ?')
    .all(id, user.id));
  const classes = (await db
    .prepare(
      `SELECT c.id, c.name, EXISTS(SELECT 1 FROM class_sets cs WHERE cs.class_id = c.id AND cs.set_id = ?) AS has
       FROM classes c JOIN class_members cm ON cm.class_id = c.id AND cm.user_id = ? WHERE cm.role IN ('owner','teacher')`
    )
    .all(id, user.id));
  return { folders, classes };
});

/* ---- classes */
async function classFor(id, user) {
  const c = (await db.prepare('SELECT * FROM classes WHERE id = ?').get(id));
  if (!c) throw notFound('Класс не найден');
  const m = (await db.prepare('SELECT role FROM class_members WHERE class_id = ? AND user_id = ?').get(c.id, user.id));
  if (!m) throw forbidden('Вы не состоите в этом классе');
  return { ...c, role: m.role };
}
const canManageClass = (c) => c.role === 'owner' || c.role === 'teacher';

async function newJoinCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let code = '';
    for (const b of crypto.randomBytes(6)) code += alphabet[b % alphabet.length];
    if (!(await db.prepare('SELECT 1 FROM classes WHERE join_code = ?').get(code))) return code;
  }
}

route('POST', '/api/classes', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  const name = str(b.name, 200).trim();
  if (!name) throw bad('Введите название класса');
  const id = await tx(async () => {
    const r = (await db
      .prepare('INSERT INTO classes (owner_id, name, description, join_code, created_at) VALUES (?,?,?,?,?)')
      .run(user.id, name, str(b.description, 2000), await newJoinCode(), now()));
    (await db.prepare('INSERT INTO class_members (class_id, user_id, role, joined_at) VALUES (?,?,?,?)').run(Number(r.lastInsertRowid), user.id, 'owner', now()));
    return Number(r.lastInsertRowid);
  });
  return { id };
});

route('POST', '/api/classes/join', async (ctx) => {
  const user = requireUser(ctx);
  const b = await readJson(ctx.req);
  const code = str(b.code, 20).trim().toUpperCase();
  const c = (await db.prepare('SELECT * FROM classes WHERE join_code = ?').get(code));
  if (!c) throw notFound('Класс с таким кодом не найден');
  (await db.prepare('INSERT OR IGNORE INTO class_members (class_id, user_id, role, joined_at) VALUES (?,?,?,?)').run(c.id, user.id, 'member', now()));
  return { id: c.id };
});

route('GET', '/api/classes/:id', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  const sets = (await db
    .prepare(`${SET_LIST_SQL} JOIN class_sets cs ON cs.set_id = s.id WHERE cs.class_id = ? ORDER BY cs.added_at DESC`)
    .all(c.id))
    .map(setSummary);
  const members = (await db
    .prepare('SELECT u.id, u.username, cm.role, cm.joined_at FROM class_members cm JOIN users u ON u.id = cm.user_id WHERE cm.class_id = ? ORDER BY cm.joined_at')
    .all(c.id));
  const assignments = await classAssignments(c, user, members);
  return { ...c, sets, members, assignments, canManage: canManageClass(c) };
});

route('PUT', '/api/classes/:id', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  if (!canManageClass(c)) throw forbidden();
  const b = await readJson(ctx.req);
  const name = str(b.name, 200).trim();
  if (!name) throw bad('Введите название класса');
  (await db.prepare('UPDATE classes SET name = ?, description = ? WHERE id = ?').run(name, str(b.description, 2000), c.id));
  return { ok: true };
});

route('DELETE', '/api/classes/:id', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  if (c.role !== 'owner') throw forbidden('Удалить класс может только владелец');
  (await db.prepare('DELETE FROM classes WHERE id = ?').run(c.id));
  return { ok: true };
});

route('POST', '/api/classes/:id/leave', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  if (c.role === 'owner') throw bad('Владелец не может покинуть класс — удалите его');
  (await db.prepare('DELETE FROM class_members WHERE class_id = ? AND user_id = ?').run(c.id, user.id));
  return { ok: true };
});

route('POST', '/api/classes/:id/sets', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  if (!canManageClass(c)) throw forbidden('Добавлять наборы может только преподаватель');
  const b = await readJson(ctx.req);
  const s = await viewableSet(Number(b.setId), user);
  if (b.remove) (await db.prepare('DELETE FROM class_sets WHERE class_id = ? AND set_id = ?').run(c.id, s.id));
  else (await db.prepare('INSERT OR IGNORE INTO class_sets (class_id, set_id, added_at) VALUES (?,?,?)').run(c.id, s.id, now()));
  return { ok: true };
});

/* ---- задания класса */

/** Прогресс пользователей по набору: сколько терминов выучено и сколько начато. */
async function setProgressFor(setId, userIds) {
  if (!userIds.length) return new Map();
  const rows = await db
    .prepare(
      `SELECT p.user_id, COALESCE(SUM(p.level >= 2), 0) AS mastered, COUNT(*) AS studied, MAX(p.last_seen) AS last_seen
       FROM progress p JOIN cards c ON c.id = p.card_id
       WHERE c.set_id = ? AND p.user_id IN (${userIds.map(() => '?').join(',')}) GROUP BY p.user_id`
    )
    .all(setId, ...userIds);
  return new Map(rows.map((r) => [r.user_id, r]));
}

async function classAssignments(c, user, members) {
  const rows = await db
    .prepare(
      `SELECT a.*, s.title AS set_title, (SELECT COUNT(*) FROM cards x WHERE x.set_id = a.set_id) AS term_count
       FROM assignments a JOIN sets s ON s.id = a.set_id WHERE a.class_id = ?
       ORDER BY CASE WHEN a.due_at = 0 THEN 1 ELSE 0 END, a.due_at, a.id DESC`
    )
    .all(c.id);
  const manage = canManageClass(c);
  const students = members.filter((m) => m.role === 'member');
  const out = [];
  for (const a of rows) {
    const ids = manage ? [...new Set([user.id, ...students.map((m) => m.id)])] : [user.id];
    const prog = await setProgressFor(a.set_id, ids);
    const view = (uid) => {
      const p = prog.get(uid);
      const mastered = p ? p.mastered : 0;
      return { mastered, studied: p ? p.studied : 0, lastSeen: p ? p.last_seen : null, done: a.term_count > 0 && mastered >= a.term_count };
    };
    out.push({
      id: a.id,
      setId: a.set_id,
      setTitle: a.set_title,
      termCount: a.term_count,
      note: a.note,
      dueAt: a.due_at || null,
      createdAt: a.created_at,
      my: view(user.id),
      students: manage ? students.map((m) => ({ userId: m.id, username: m.username, ...view(m.id) })) : undefined,
    });
  }
  return out;
}

route('POST', '/api/classes/:id/assignments', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  if (!canManageClass(c)) throw forbidden('Задания создаёт только преподаватель');
  const b = await readJson(ctx.req);
  const s = await viewableSet(Number(b.setId), user);
  const dueAt = b.dueAt == null || b.dueAt === '' ? 0 : Math.round(Number(b.dueAt));
  if (!Number.isFinite(dueAt) || dueAt < 0) throw bad('Некорректный срок');
  const id = await tx(async () => {
    // Набор задания должен быть виден ученикам класса.
    await db.prepare('INSERT OR IGNORE INTO class_sets (class_id, set_id, added_at) VALUES (?,?,?)').run(c.id, s.id, now());
    const r = await db
      .prepare('INSERT INTO assignments (class_id, set_id, note, due_at, created_by, created_at) VALUES (?,?,?,?,?,?)')
      .run(c.id, s.id, str(b.note, 1000).trim(), dueAt, user.id, now());
    return r.lastInsertRowid;
  });
  return { id };
});

route('DELETE', '/api/classes/:id/assignments/:aid', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  if (!canManageClass(c)) throw forbidden('Удалять задания может только преподаватель');
  await db.prepare('DELETE FROM assignments WHERE id = ? AND class_id = ?').run(Number(ctx.params.aid), c.id);
  return { ok: true };
});

/** Невыполненные задания пользователя во всех его классах (для главной). */
async function myAssignments(user) {
  const rows = await db
    .prepare(
      `SELECT a.id, a.set_id, a.due_at, a.note, s.title AS set_title, cl.id AS class_id, cl.name AS class_name,
       (SELECT COUNT(*) FROM cards x WHERE x.set_id = a.set_id) AS term_count
       FROM assignments a JOIN class_members cm ON cm.class_id = a.class_id AND cm.user_id = ? AND cm.role = 'member'
       JOIN classes cl ON cl.id = a.class_id JOIN sets s ON s.id = a.set_id
       ORDER BY CASE WHEN a.due_at = 0 THEN 1 ELSE 0 END, a.due_at LIMIT 50`
    )
    .all(user.id);
  const out = [];
  for (const a of rows) {
    const p = (await setProgressFor(a.set_id, [user.id])).get(user.id);
    const mastered = p ? p.mastered : 0;
    if (a.term_count > 0 && mastered >= a.term_count) continue;
    out.push({ id: a.id, setId: a.set_id, setTitle: a.set_title, classId: a.class_id, className: a.class_name, dueAt: a.due_at || null, note: a.note, termCount: a.term_count, mastered });
    if (out.length >= 6) break;
  }
  return out;
}

route('POST', '/api/classes/:id/members/:uid', async (ctx) => {
  const user = requireUser(ctx);
  const c = await classFor(Number(ctx.params.id), user);
  if (c.role !== 'owner') throw forbidden();
  const b = await readJson(ctx.req);
  const uid = Number(ctx.params.uid);
  if (uid === user.id) throw bad('Нельзя изменить себя');
  if (b.remove) (await db.prepare('DELETE FROM class_members WHERE class_id = ? AND user_id = ?').run(c.id, uid));
  else if (['member', 'teacher'].includes(b.role)) (await db.prepare('UPDATE class_members SET role = ? WHERE class_id = ? AND user_id = ?').run(b.role, c.id, uid));
  return { ok: true };
});

/* ---- ИИ: карточки из конспекта и репетитор */

const AI_DAILY_LIMIT = Math.max(1, Number(process.env.AI_DAILY_LIMIT) || 50);

/** Учитывает запрос к ИИ и не даёт превысить дневной лимит на пользователя. */
async function takeAiQuota(ctx, user) {
  const day = dayKey(ctx);
  const row = await db.prepare('SELECT requests FROM ai_usage WHERE user_id = ? AND day = ?').get(user.id, day);
  if (row && row.requests >= AI_DAILY_LIMIT) {
    throw new HttpError(429, `Дневной лимит запросов к ИИ исчерпан (${AI_DAILY_LIMIT}). Попробуйте завтра.`);
  }
  await db
    .prepare('INSERT INTO ai_usage (user_id, day, requests) VALUES (?,?,1) ON CONFLICT(user_id, day) DO UPDATE SET requests = ai_usage.requests + 1')
    .run(user.id, day);
}

async function aiCall(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ai.AiError) throw new HttpError(e.status, e.message);
    throw e;
  }
}

route('GET', '/api/ai/status', async (ctx) => {
  let left = null;
  if (ctx.user) {
    const row = await db.prepare('SELECT requests FROM ai_usage WHERE user_id = ? AND day = ?').get(ctx.user.id, dayKey(ctx));
    left = AI_DAILY_LIMIT - (row ? row.requests : 0);
  }
  return { enabled: ai.enabled(), dailyLimit: AI_DAILY_LIMIT, left };
});

route('POST', '/api/ai/cards', async (ctx) => {
  const user = requireUser(ctx);
  if (!ai.enabled()) throw new HttpError(503, 'ИИ не настроен: добавьте ANTHROPIC_API_KEY в переменные окружения.');
  const b = await readJson(ctx.req);
  const text = str(b.text, 60000).trim();
  if (text.length < 20) throw bad('Вставьте конспект: хотя бы пару предложений');
  const count = Math.round(Number(b.count)) || 0;
  await takeAiQuota(ctx, user);
  return await aiCall(() => ai.generateCards({ text, count: count > 0 ? Math.min(count, 100) : 0, hint: str(b.hint, 500).trim() }));
});

route('POST', '/api/sets/:id/tutor', async (ctx) => {
  const user = requireUser(ctx);
  if (!ai.enabled()) throw new HttpError(503, 'ИИ не настроен: добавьте ANTHROPIC_API_KEY в переменные окружения.');
  const s = await viewableSet(Number(ctx.params.id), user);
  const b = await readJson(ctx.req);
  // История чата: чередование ученик / репетитор, первое и последнее — от ученика.
  const raw = (Array.isArray(b.messages) ? b.messages : []).slice(-30);
  const history = [];
  for (const m of raw) {
    const role = m && m.role === 'assistant' ? 'assistant' : 'user';
    const content = str(m && m.content, 4000).trim();
    if (!content) continue;
    if (history.length && history[history.length - 1].role === role) history[history.length - 1].content += '\n\n' + content;
    else history.push({ role, content });
  }
  while (history.length && history[0].role !== 'user') history.shift();
  if (!history.length || history[history.length - 1].role !== 'user') throw bad('Напишите сообщение');
  const cards = await db.prepare('SELECT term, definition FROM cards WHERE set_id = ? ORDER BY position, id LIMIT 500').all(s.id);
  await takeAiQuota(ctx, user);
  const reply = await aiCall(() => ai.tutorReply({ set: { title: s.title, cards }, history }));
  return { reply };
});

/* ============================================================ static */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

// index.html читаем заранее: на Vercel переходы по адресам вроде /set/5 обслуживает функция.
const INDEX_HTML = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');

function serveStatic(req, res, pathname) {
  if (pathname === '/index.html') {
    return send(res, 200, INDEX_HTML, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  }
  let base = PUBLIC_DIR;
  let rel = pathname;
  if (pathname.startsWith('/uploads/')) {
    base = UPLOAD_DIR;
    rel = pathname.slice('/uploads'.length);
  }
  const file = path.normalize(path.join(base, decodeURIComponent(rel)));
  if (!file.startsWith(base)) return send(res, 403, 'Forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      if (base === PUBLIC_DIR && !path.extname(pathname)) {
        return send(res, 200, INDEX_HTML, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      }
      return send(res, 404, 'Not found');
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || pathname === '/sw.js' ? 'no-cache' : /^\/(art|fonts)\//.test(pathname) ? 'public, max-age=2592000' : 'public, max-age=300',
      ...SECURITY_HEADERS,
    });
    fs.createReadStream(file).pipe(res);
  });
}

/* ============================================================ server */

async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname === '/' ? '/index.html' : pathname);
  }
  if (pathname === '/api/health') return health(res);
  await ready();
  // CSRF: для изменяющих запросов требуем JSON/наш заголовок.
  if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'flashy') {
    return send(res, 403, { error: 'CSRF check failed' });
  }
  try {
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = pathname.match(r.re);
      if (!m) continue;
      const params = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      const ctx = { req, res, params, query: url.searchParams, user: await currentUser(req) };
      const out = await r.handler(ctx);
      if (out && out.raw !== undefined) return send(res, 200, out.raw, out.headers);
      return send(res, 200, out ?? { ok: true });
    }
    throw notFound('Неизвестный API-метод');
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e.message);
    send(res, status, { error: status === 500 ? 'Внутренняя ошибка сервера' : e.message, code: e.code });
  }
}

/** Состояние базы: отвечает 200 даже при сбое, чтобы причину было видно снаружи. */
async function health(res) {
  const out = { ok: true, remote: REMOTE, vercel: !!process.env.VERCEL };
  try {
    await ready();
    const t = Date.now();
    out.sets = (await db.prepare('SELECT COUNT(*) AS n FROM sets').get()).n;
    out.ms = Date.now() - t;
  } catch (e) {
    out.ok = false;
    out.error = e.publicMessage ? { code: null, message: e.publicMessage } : describeDbError(e);
  }
  send(res, 200, out, { 'Cache-Control': 'no-store' });
}

function entry(req, res) {
  handler(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: e.publicMessage || 'Внутренняя ошибка сервера' });
  });
}

const server = http.createServer(entry);

if (require.main === module) {
  server.listen(PORT, () => console.log(`Flashy запущен: http://localhost:${PORT}`));
}

// Vercel вызывает экспортированную функцию как обработчик запросов.
module.exports = entry;
module.exports.server = server;
module.exports.handler = handler;
module.exports.streaks = streaks;
