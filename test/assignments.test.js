'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-assign-'));
const { server } = require('../server');

test('задания класса', async (t) => {
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    return async (method, p, body) => {
      const res = await fetch(base + p, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'flashy', Cookie: cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const sc = res.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      return { status: res.status, data: await res.json() };
    };
  };
  const teacher = client();
  const student = client();
  await teacher('POST', '/api/auth/register', { username: 'teach', password: 'secret1' });
  await student('POST', '/api/auth/register', { username: 'kid', password: 'secret1' });

  const cards = [{ term: 'a', definition: '1' }, { term: 'b', definition: '2' }];
  const { id: setId } = (await teacher('POST', '/api/sets', { title: 'Приватный', cards, visibility: 'private' })).data;
  const { id: classId } = (await teacher('POST', '/api/classes', { name: '7Б' })).data;
  const cls = (await teacher('GET', `/api/classes/${classId}`)).data;
  await student('POST', '/api/classes/join', { code: cls.join_code });

  // ученик не может создавать задания
  assert.equal((await student('POST', `/api/classes/${classId}/assignments`, { setId })).status, 403);
  const due = Date.now() + 3 * 86400000;
  const a = (await teacher('POST', `/api/classes/${classId}/assignments`, { setId, dueAt: due, note: 'к пятнице' }));
  assert.equal(a.status, 200);

  // набор задания автоматически добавлен в класс, ученик его видит
  const sset = await student('GET', `/api/sets/${setId}`);
  assert.equal(sset.status, 200);

  let home = (await student('GET', '/api/home')).data;
  assert.equal(home.assignments.length, 1);
  assert.equal(home.assignments[0].note, 'к пятнице');
  assert.equal(home.assignments[0].dueAt, due);

  await student('POST', '/api/progress', { items: [{ cardId: sset.data.cards[0].id, correct: true, level: 2 }] });
  let tv = (await teacher('GET', `/api/classes/${classId}`)).data.assignments[0];
  assert.deepEqual(tv.students.map((s) => [s.username, s.mastered, s.done]), [['kid', 1, false]]);
  const sv = (await student('GET', `/api/classes/${classId}`)).data.assignments[0];
  assert.equal(sv.students, undefined);
  assert.equal(sv.my.mastered, 1);

  await student('POST', '/api/progress', { items: [{ cardId: sset.data.cards[1].id, correct: true, level: 2 }] });
  tv = (await teacher('GET', `/api/classes/${classId}`)).data.assignments[0];
  assert.equal(tv.students[0].done, true);
  home = (await student('GET', '/api/home')).data;
  assert.equal(home.assignments.length, 0);

  assert.equal((await student('DELETE', `/api/classes/${classId}/assignments/${tv.id}`)).status, 403);
  await teacher('DELETE', `/api/classes/${classId}/assignments/${tv.id}`);
  assert.equal((await teacher('GET', `/api/classes/${classId}`)).data.assignments.length, 0);
});
