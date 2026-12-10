'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-'));
const { server } = require('../server');

let base;
test.before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => server.close());

async function call(cookie, method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'flashy', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json(), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

test('прогресс курса HSK 1 сохраняется и считается в статистике', async () => {
  assert.equal((await call('', 'GET', '/api/course/hsk1')).status, 401);
  const { cookie } = await call('', 'POST', '/api/auth/register', { username: 'learner', password: 'secret1' });
  assert.deepEqual((await call(cookie, 'GET', '/api/course/hsk1')).data.data, null);
  const data = { v: 1, done: { '1w1': 1 }, xp: 15 };
  assert.equal((await call(cookie, 'PUT', '/api/course/hsk1', { data, answers: 7 })).status, 200);
  assert.deepEqual((await call(cookie, 'GET', '/api/course/hsk1')).data.data, data);
  assert.equal((await call(cookie, 'GET', '/api/stats')).data.totalAnswers, 7);
  assert.equal((await call(cookie, 'PUT', '/api/course/hsk1', { data: [] })).status, 400);
  assert.equal((await call(cookie, 'GET', '/api/course/nope')).status, 404);
});

test('данные курса собраны из учебника: 15 уроков, у каждого слова, тексты и черты иероглифов', () => {
  const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'course', 'hsk1.json'), 'utf8'));
  assert.equal(c.lessons.length, 15);
  for (const L of c.lessons) {
    assert.ok(L.words.length >= 10, `урок ${L.n}: слова`);
    assert.equal(L.texts.length, 3, `урок ${L.n}: три текста`);
    assert.ok(L.grammar.length >= 1, `урок ${L.n}: грамматика`);
    for (const w of L.words) {
      assert.ok(w.hz && w.py && w.ru, `урок ${L.n}: ${w.hz}`);
      for (const ch of w.hz) if (/[㐀-鿿]/.test(ch)) {
        assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'course', 'strokes', ch.codePointAt(0).toString(16) + '.json')), `черты ${ch}`);
      }
    }
    for (const f of L.fill) assert.ok(f.opts.includes(f.a), `урок ${L.n}: ответ «${f.a}» среди вариантов`);
  }
});

test('теория курса: у каждой карточки есть вопрос с верным ответом, все примеры озвучены', () => {
  const pub = path.join(__dirname, '..', 'public', 'course');
  const theory = JSON.parse(fs.readFileSync(path.join(pub, 'theory.json'), 'utf8'));
  const audio = JSON.parse(fs.readFileSync(path.join(pub, 'audio.json'), 'utf8'));
  assert.ok(theory[0] && theory[0].length >= 3, 'есть юнит «Звуки и тоны»');
  for (let n = 1; n <= 15; n++) assert.ok(theory[n] && theory[n].length, `теория урока ${n}`);
  for (const cards of Object.values(theory)) {
    for (const c of cards) {
      assert.ok(c.t && c.text && c.q && c.q.opts[c.q.a], `карточка «${c.t}»`);
      for (const [zh] of c.ex || []) {
        const id = audio[`f|${zh}`];
        assert.ok(id, `клип для «${zh}»`);
        assert.ok(fs.existsSync(path.join(pub, 'audio', id + '.mp3')), `файл клипа для «${zh}»`);
      }
    }
  }
  for (const ch of '妈麻马骂') assert.ok(audio[`f|${ch}`], `клип тона ${ch}`);
});

test('недельная лига: участники курса в одной группе, порядок по опыту недели, итоги недели', async () => {
  const { db } = require('../src/db');
  const today = new Date().toISOString().slice(0, 10);
  const a = await call('', 'POST', '/api/auth/register', { username: 'leaguea', password: 'secret1' });
  const b = await call('', 'POST', '/api/auth/register', { username: 'leagueb', password: 'secret1' });
  assert.equal((await call('', 'GET', '/api/league')).status, 401);
  await call(a.cookie, 'PUT', '/api/course/hsk1', { data: { v: 2, xp: 30, days: { [today]: 30, '2001-01-01': 999 } } });
  await call(b.cookie, 'PUT', '/api/course/hsk1', { data: { v: 2, xp: 50, days: { [today]: 50 } } });
  const r = (await call(a.cookie, 'GET', '/api/league')).data;
  assert.equal(r.tier, 0);
  const names = r.list.map((x) => x.name);
  assert.ok(names.indexOf('leagueb') < names.indexOf('leaguea'));
  assert.equal(r.list.find((x) => x.me).xp, 30);
  // прошлая неделя: лидер группы поднимается в следующую лигу
  const wk = r.week;
  const prev = new Date(wk + 'T00:00:00Z'); prev.setUTCDate(prev.getUTCDate() - 7);
  const pk = prev.toISOString().slice(0, 10);
  await db.prepare('DELETE FROM league').run();
  const ids = await db.prepare("SELECT id FROM users WHERE username IN ('leaguea','leagueb') ORDER BY username").all();
  for (const u of ids) await db.prepare('INSERT INTO league (user_id, week, tier, grp) VALUES (?,?,0,0)').run(u.id, pk);
  await call(b.cookie, 'PUT', '/api/course/hsk1', { data: { v: 2, xp: 50, days: { [pk]: 40 } } });
  const r2 = (await call(b.cookie, 'GET', '/api/league')).data;
  assert.equal(r2.tier, 1);
  assert.equal(r2.moved, 1);
});

test('курс английского: прогресс сохраняется, в каждом юните есть слова, диалог с выбором, задания и чтение', async () => {
  const { cookie } = await call('', 'POST', '/api/auth/register', { username: 'englearner', password: 'secret1' });
  const data = { v: 1, done: { a11t: 1 }, xp: 10 };
  assert.equal((await call(cookie, 'PUT', '/api/course/en', { data, answers: 3 })).status, 200);
  assert.deepEqual((await call(cookie, 'GET', '/api/course/en')).data.data, data);
  const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'course', 'en.json'), 'utf8'));
  assert.deepEqual(c.levels.map((L) => L.code), ['0', 'A1', 'A2', 'B1', 'B2', 'C1']);
  assert.ok(c.verbs.length >= 50);
  for (const L of c.levels.slice(1)) {
    assert.equal(L.units.length, 18);
    assert.ok(L.units.reduce((n, u) => n + u.words.length, 0) >= 500, `${L.code}: слов мало`);
    for (const u of L.units) {
      assert.equal(new Set(u.words.map((w) => `${w.en}|${w.ru}`)).size, u.words.length, `${L.code} ${u.n}: слова повторяются`);
      for (const w of u.words) assert.ok(w.en && w.ru, `${L.code} ${u.n}: слово без перевода`);
      if (u.n > 12) assert.ok(u.write.model && u.write.check.length >= 2, `${L.code} ${u.n}: письмо`);
      assert.ok(u.words.length >= 8, `${L.code} ${u.n}`);
      assert.ok(u.dialog.lines.some((l) => l.alt), `${L.code} ${u.n}: выбор в диалоге`);
      for (const f of u.fill) assert.equal(f.q.split('___').length, 2);
      for (const x of u.fix) assert.ok(x.s.toLowerCase().includes(x.bad.toLowerCase()));
      assert.ok(u.read.qs.length >= 1);
      for (const t of u.theory) assert.ok(t.q && t.q.opts.length >= 2);
    }
  }
});
