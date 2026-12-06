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
