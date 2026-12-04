'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-diagram-'));
const { server } = require('../server');

test('диаграмма набора и точки карточек', async (t) => {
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
  await call('POST', '/api/auth/register', { username: 'map', password: 'secret1' });
  const cards = [
    { term: 'сердце', definition: 'heart', dx: 0.5, dy: 0.25 },
    { term: 'лёгкое', definition: 'lung', dx: 1.7, dy: -3 }, // приводится к 0…1
    { term: 'печень', definition: 'liver', dx: 0.3 }, // без второй координаты точки нет
    { term: 'мозг', definition: 'brain' },
  ];
  const { id } = (await call('POST', '/api/sets', { title: 'Анатомия', diagram: 'https://example.com/body.png', cards })).data;
  let s = (await call('GET', `/api/sets/${id}`)).data;
  assert.equal(s.diagram, 'https://example.com/body.png');
  assert.deepEqual(s.cards.map((c) => [c.dx, c.dy]), [[0.5, 0.25], [1, 0], [null, null], [null, null]]);

  // небезопасная ссылка на диаграмму отбрасывается; без поля diagram в запросе диаграмма сохраняется
  await call('PUT', `/api/sets/${id}`, { title: 'Анатомия', cards: s.cards });
  assert.equal((await call('GET', `/api/sets/${id}`)).data.diagram, 'https://example.com/body.png');
  await call('PUT', `/api/sets/${id}`, { title: 'Анатомия', diagram: 'javascript:alert(1)', cards: s.cards });
  s = (await call('GET', `/api/sets/${id}`)).data;
  assert.equal(s.diagram, '');

  await call('PUT', `/api/sets/${id}`, { title: 'Анатомия', diagram: '/uploads/abc.png', cards: s.cards });
  const copy = (await call('POST', `/api/sets/${id}/copy`)).data;
  const c = (await call('GET', `/api/sets/${copy.id}`)).data;
  assert.equal(c.diagram, '/uploads/abc.png');
  assert.deepEqual(c.cards[0].dx, 0.5);
});
