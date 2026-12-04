'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-stats-'));
const { server, streaks } = require('../server');

test('streaks: текущая и лучшая серия', () => {
  assert.deepEqual(streaks([], '2026-12-02'), { streak: 0, bestStreak: 0, activeToday: false });
  // сегодня ещё не занимались — серия со вчера не прерывается
  assert.deepEqual(streaks(['2026-11-30', '2026-12-01'], '2026-12-02'), { streak: 2, bestStreak: 2, activeToday: false });
  assert.deepEqual(streaks(['2026-11-30', '2026-12-01', '2026-12-02'], '2026-12-02'), { streak: 3, bestStreak: 3, activeToday: true });
  // пропуск дня обнуляет текущую серию, лучшая остаётся; переход через месяц и год
  assert.deepEqual(streaks(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-11-29'], '2026-12-02'),
    { streak: 0, bestStreak: 4, activeToday: false });
});

test('API статистики', async (t) => {
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'flashy', 'X-Tz': 'Europe/Moscow', Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
  assert.equal((await call('GET', '/api/stats')).status, 401);
  await call('POST', '/api/auth/register', { username: 'statuser', password: 'secret1' });
  let s = (await call('GET', '/api/stats')).data;
  assert.equal(s.streak, 0);
  assert.equal(s.days.length, 0);

  const { id } = (await call('POST', '/api/sets', { title: 'S', cards: [{ term: 'a', definition: '1' }, { term: 'b', definition: '2' }] })).data;
  const set = (await call('GET', `/api/sets/${id}`)).data;
  await call('POST', '/api/progress', { items: [
    { cardId: set.cards[0].id, correct: true, level: 2 },
    { cardId: set.cards[1].id, correct: false },
  ] });

  s = (await call('GET', '/api/stats')).data;
  assert.equal(s.streak, 1);
  assert.equal(s.activeToday, true);
  assert.equal(s.days.length, 1);
  assert.equal(s.days[0].answers, 2);
  assert.equal(s.mastered, 1);
  assert.equal(s.correct, 1);
  assert.equal(s.incorrect, 1);
  assert.deepEqual(s.hardest.map((c) => c.term), ['b']);
  assert.equal((await call('GET', '/api/home')).data.streak.streak, 1);
});
