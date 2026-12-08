'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { AsyncLocalStorage } = require('node:async_hooks');
const { createClient } = require('@libsql/client');

/*
 * Хранилище: облачная база Turso (SQLite), если заданы TURSO_DATABASE_URL и
 * TURSO_AUTH_TOKEN (так работает на Vercel). Иначе локальный файл data/app.db.
 */
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const REMOTE = !!process.env.TURSO_DATABASE_URL;
const MISSING_DB = !REMOTE && !!process.env.VERCEL;
if (!REMOTE && !MISSING_DB) fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const client = createClient({
  url: process.env.TURSO_DATABASE_URL || (MISSING_DB ? ':memory:' : 'file:' + (process.env.DB_PATH || path.join(DATA_DIR, 'app.db'))),
  authToken: process.env.TURSO_AUTH_TOKEN,
  intMode: 'number',
});

const SCHEMA = `

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'public',
  term_lang TEXT NOT NULL DEFAULT '',
  def_lang TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  term TEXT NOT NULL DEFAULT '',
  definition TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_cards_set ON cards(set_id, position);

CREATE TABLE IF NOT EXISTS stars (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, card_id)
);

CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  level INTEGER NOT NULL DEFAULT 0,      -- 0 новый, 1 знакомый (ещё учу), 2 выучен
  correct INTEGER NOT NULL DEFAULT 0,
  incorrect INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (user_id, card_id)
);

CREATE TABLE IF NOT EXISTS set_views (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  last_viewed INTEGER NOT NULL,
  PRIMARY KEY (user_id, set_id)
);

CREATE TABLE IF NOT EXISTS match_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS folder_sets (
  folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (folder_id, set_id)
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  join_code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS class_members (
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (class_id, user_id)
);
CREATE TABLE IF NOT EXISTS class_sets (
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (class_id, set_id)
);

-- Курсы (HSK 1): прогресс пути уроков, XP, серия, сердца — одним JSON на пользователя и курс.
CREATE TABLE IF NOT EXISTS course_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, course)
);

-- Недельные лиги курса: в какой лиге (tier) и группе (grp) пользователь на неделе (week = понедельник, YYYY-MM-DD).
CREATE TABLE IF NOT EXISTS league (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 0,
  grp INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, week)
);
CREATE INDEX IF NOT EXISTS idx_league_week ON league(week, tier, grp);

-- Интервальное повторение: состояние карточки для пользователя (см. src/srs.js).
CREATE TABLE IF NOT EXISTS srs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  ease REAL NOT NULL DEFAULT 2.5,
  interval_days REAL NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL,
  last_review INTEGER NOT NULL,
  PRIMARY KEY (user_id, card_id)
);
CREATE INDEX IF NOT EXISTS idx_srs_due ON srs(user_id, due);

-- Учебная активность по дням (в часовом поясе пользователя): для серий и календаря.
CREATE TABLE IF NOT EXISTS activity (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  answers INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- Задания класса: набор, который нужно выучить к сроку.
CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  due_at INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assignments_class ON assignments(class_id);

-- Сколько запросов к ИИ пользователь сделал за день (дневной лимит расходов).
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- Счётчики попыток (вход, регистрация, смена пароля) для ограничения частоты.
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  win INTEGER NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, win)
);

-- Готовые наборы из каталога (public/library): какой набор в базе соответствует набору каталога.
CREATE TABLE IF NOT EXISTS library_sets (
  slug TEXT PRIMARY KEY,
  set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  version TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

-- Каскадное удаление через триггеры: в облачной базе PRAGMA foreign_keys
-- действует только в пределах одного соединения, поэтому не полагаемся на неё.
CREATE TRIGGER IF NOT EXISTS trg_sets_delete AFTER DELETE ON sets BEGIN
  DELETE FROM cards WHERE set_id = OLD.id;
  DELETE FROM set_views WHERE set_id = OLD.id;
  DELETE FROM match_scores WHERE set_id = OLD.id;
  DELETE FROM folder_sets WHERE set_id = OLD.id;
  DELETE FROM class_sets WHERE set_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_cards_delete AFTER DELETE ON cards BEGIN
  DELETE FROM stars WHERE card_id = OLD.id;
  DELETE FROM progress WHERE card_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_cards_delete_srs AFTER DELETE ON cards BEGIN
  DELETE FROM srs WHERE card_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_sets_delete_library AFTER DELETE ON sets BEGIN
  DELETE FROM library_sets WHERE set_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_sets_delete_assignments AFTER DELETE ON sets BEGIN
  DELETE FROM assignments WHERE set_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_classes_delete_assignments AFTER DELETE ON classes BEGIN
  DELETE FROM assignments WHERE class_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_folders_delete AFTER DELETE ON folders BEGIN
  DELETE FROM folder_sets WHERE folder_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_classes_delete AFTER DELETE ON classes BEGIN
  DELETE FROM class_members WHERE class_id = OLD.id;
  DELETE FROM class_sets WHERE class_id = OLD.id;
END;
`;

// Внутри tx() запросы идут через объект транзакции.
const txStore = new AsyncLocalStorage();
const conn = () => txStore.getStore() || client;

const toObjects = (rs) => rs.rows.map((row) => Object.fromEntries(rs.columns.map((c, i) => [c, row[i]])));
const clean = (args) => args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? Number(a) : a));

/** API в стиле node:sqlite, но асинхронный: await db.prepare(sql).get/all/run(...args). */
const db = {
  prepare(sql) {
    const exec = (args) => conn().execute({ sql, args: clean(args) });
    return {
      async get(...args) {
        return toObjects(await exec(args))[0];
      },
      async all(...args) {
        return toObjects(await exec(args));
      },
      async run(...args) {
        const rs = await exec(args);
        return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid == null ? 0 : Number(rs.lastInsertRowid) };
      },
    };
  },
};

async function init() {
  if (MISSING_DB) {
    const e = new Error('TURSO_DATABASE_URL is not set');
    e.publicMessage = 'База данных не подключена: добавьте Turso во вкладке Storage проекта на Vercel и сделайте Redeploy.';
    throw e;
  }
  if (!REMOTE) await client.execute('PRAGMA journal_mode = WAL');
  await client.executeMultiple(SCHEMA);
  // Миграции существующих баз: новые столбцы добавляются, если их ещё нет.
  const cols = (await client.execute('PRAGMA table_info(cards)')).rows.map((r) => r[1]);
  if (!cols.includes('audio')) await client.execute("ALTER TABLE cards ADD COLUMN audio TEXT NOT NULL DEFAULT ''");
  // Точка карточки на диаграмме набора: доли ширины и высоты картинки (0…1).
  if (!cols.includes('dx')) await client.execute('ALTER TABLE cards ADD COLUMN dx REAL');
  if (!cols.includes('dy')) await client.execute('ALTER TABLE cards ADD COLUMN dy REAL');
  // Пример употребления: показывается на обороте карточки, в проверке ответов не участвует.
  if (!cols.includes('example')) await client.execute("ALTER TABLE cards ADD COLUMN example TEXT NOT NULL DEFAULT ''");
  const setCols = (await client.execute('PRAGMA table_info(sets)')).rows.map((r) => r[1]);
  if (!setCols.includes('diagram')) await client.execute("ALTER TABLE sets ADD COLUMN diagram TEXT NOT NULL DEFAULT ''");
  // Тип набора: '' свои карточки, en английский, hsk китайский, ege задания ФИПИ.
  if (!setCols.includes('kind')) await client.execute("ALTER TABLE sets ADD COLUMN kind TEXT NOT NULL DEFAULT ''");
  // Поля карточки, которых нет у обычной пары «термин — определение»: пиньинь, номер задания ФИПИ (JSON).
  if (!cols.includes('extra')) await client.execute("ALTER TABLE cards ADD COLUMN extra TEXT NOT NULL DEFAULT ''");
  // Каталог готовых наборов убран: удаляем их копии из базы. Наборы пользователей не трогаем.
  await client.execute("DELETE FROM sets WHERE id IN (SELECT set_id FROM library_sets) OR user_id IN (SELECT id FROM users WHERE username = 'Библиотека Flashy')");
  await client.execute('DELETE FROM library_sets');
}

/*
 * Подготовка базы. Если она не удалась (база была недоступна при холодном старте,
 * гонка миграций между экземплярами функции), следующий запрос пробует заново,
 * а не получает ту же ошибку до перезапуска экземпляра.
 */
let initPromise = null;
function ready() {
  if (!initPromise) {
    initPromise = init().catch((e) => {
      initPromise = null;
      throw e;
    });
  }
  return initPromise;
}
ready().catch(() => {}); // ошибку покажет обработчик запроса

/** Краткое описание ошибки базы без адресов и ключей: для /api/health. */
function describeDbError(e) {
  const msg = String((e && e.message) || e)
    .replace(/(libsql|https?|wss?):\/\/\S+/gi, '<url>')
    .replace(/[A-Za-z0-9_-]{16,}(\.[A-Za-z0-9_-]+)*/g, '<…>')
    .slice(0, 300);
  return { code: (e && e.code) || null, message: msg };
}

/** Run async fn inside a transaction. */
async function tx(fn) {
  const t = await client.transaction('write');
  try {
    const r = await txStore.run(t, fn);
    await t.commit();
    return r;
  } catch (e) {
    await t.rollback().catch(() => {});
    throw e;
  } finally {
    t.close();
  }
}

module.exports = { db, tx, ready, describeDbError, DATA_DIR, REMOTE };
