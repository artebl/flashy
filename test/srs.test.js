'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const srs = require('../src/srs');

const DAY = srs.DAY;

test('schedule: интервалы растут при верных ответах и сбрасываются при «Снова»', () => {
  const t = 0;
  let s = srs.schedule(null, 3, t);
  assert.equal(s.interval_days, 1);
  assert.equal(s.reps, 1);
  s = srs.schedule(s, 3, t);
  assert.equal(s.interval_days, 3);
  s = srs.schedule(s, 3, t);
  assert.equal(s.interval_days, Math.round(3 * 2.5));
  const easy = srs.schedule(s, 4, t);
  const hard = srs.schedule(s, 2, t);
  assert.ok(easy.interval_days > s.interval_days && hard.interval_days < easy.interval_days);
  assert.ok(easy.ease > s.ease && hard.ease < s.ease);
  const again = srs.schedule(s, 1, t);
  assert.equal(again.reps, 0);
  assert.equal(again.lapses, 1);
  assert.ok(again.due - t < DAY);
  assert.ok(again.ease >= 1.3);
  // предпросмотр монотонен по оценке
  const p = srs.preview(s, t);
  assert.ok(p[0] < p[1] && p[1] < p[2] && p[2] < p[3]);
});

test('schedule: интервал не превышает года и ease не ниже 1.3', () => {
  let s = null;
  for (let i = 0; i < 30; i++) s = srs.schedule(s, 4, 0);
  assert.equal(s.interval_days, 365);
  for (let i = 0; i < 30; i++) s = srs.schedule(s, 2, 0);
  assert.ok(s.ease >= 1.3);
});

test('API повторения', async (t) => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-srs-'));
  const { server } = require('../server');
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'flashy', Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json() };
  };

  assert.equal((await call('GET', '/api/review')).status, 401);
  await call('POST', '/api/auth/register', { username: 'srsuser', password: 'secret1' });
  const cards = [{ term: 'a', definition: '1' }, { term: 'b', definition: '2' }, { term: 'c', definition: '3' }];
  const { id } = (await call('POST', '/api/sets', { title: 'SRS', cards })).data;

  // Новые карточки набора доступны для изучения, просроченных пока нет.
  let r = (await call('GET', `/api/review?set=${id}&new=2`)).data;
  assert.equal(r.cards.length, 2);
  assert.ok(r.cards.every((c) => c.isNew && c.preview.length === 4));
  assert.equal(r.newTotal, 3);
  assert.equal((await call('GET', '/api/home')).data.review.due, 0);

  // Оценка «Хорошо» откладывает карточку на завтра, «Снова» — на 10 минут.
  const [c1, c2] = r.cards;
  const g = (await call('POST', '/api/review', { cardId: c1.id, grade: 3 })).data;
  assert.equal(g.intervalDays, 1);
  assert.equal((await call('POST', '/api/review', { cardId: c2.id, grade: 1 })).data.intervalDays, 0);
  assert.equal((await call('POST', '/api/review', { cardId: c2.id, grade: 9 })).status, 400);

  r = (await call('GET', `/api/review?set=${id}&new=0`)).data;
  assert.equal(r.cards.length, 0);
  assert.equal(r.dueNext24h, 2);
  assert.equal(r.newTotal, 1);

  // Выученный в «Заучивании» термин тоже попадает в расписание.
  const set = (await call('GET', `/api/sets/${id}`)).data;
  const c3 = set.cards.find((c) => c.id !== c1.id && c.id !== c2.id);
  await call('POST', '/api/progress', { items: [{ cardId: c3.id, correct: true, level: 2 }] });
  r = (await call('GET', `/api/review?set=${id}`)).data;
  assert.equal(r.newTotal, 0);
  assert.equal(set.progress[c1.id].level, 1);

  // Сброс прогресса очищает и расписание.
  await call('DELETE', `/api/sets/${id}/progress`);
  assert.equal((await call('GET', `/api/review?set=${id}&new=5`)).data.newTotal, 3);
});
