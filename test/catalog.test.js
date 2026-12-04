'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-'));
const { server } = require('../server');

const LIB = path.join(__dirname, '..', 'public', 'library');
let base;
test.before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => server.close());

function client() {
  let cookie = '';
  return async (method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'flashy', Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
}

test('файлы каталога согласованы', () => {
  const index = JSON.parse(fs.readFileSync(path.join(LIB, 'index.json'), 'utf8'));
  assert.deepEqual(index.courses.map((c) => c.id), ['english', 'chinese', 'ege-history', 'ege-social']);
  const slugs = new Set();
  for (const course of index.courses) {
    const seen = new Set();
    for (const g of course.groups) {
      for (const s of g.sets) {
        assert.ok(!slugs.has(s.slug), `повтор набора ${s.slug}`);
        slugs.add(s.slug);
        const data = JSON.parse(fs.readFileSync(path.join(LIB, 'sets', `${s.slug}.json`), 'utf8'));
        assert.equal(data.cards.length, s.count);
        assert.ok(s.count >= 4 && s.count <= 50, `${s.slug}: ${s.count} карточек`);
        for (const c of data.cards) {
          assert.ok(c.term.trim() && c.definition.trim(), `${s.slug}: пустая карточка`);
          const key = `${c.term}\u0000${c.definition.split('\n')[0]}`;
          assert.ok(!seen.has(key), `${course.id}: дубликат «${c.term}»`);
          seen.add(key);
          if (c.image.startsWith('/library/')) assert.ok(fs.existsSync(path.join(LIB, '..', c.image)), `нет файла ${c.image}`);
          else if (c.image) assert.match(c.image, /^https:\/\/(upload|thumb)\.wikimedia\.org\//);
        }
      }
    }
  }
  assert.ok(slugs.size > 250);
});

test('открытие набора из каталога', async () => {
  const a = client();
  const anon = client();
  const cat = (await anon('GET', '/api/catalog')).data;
  assert.ok(cat.courses.length);
  const slug = cat.courses[1].groups[0].sets[0].slug; // китайский HSK 1, часть 1

  // открыть может и гость; повторное открытие возвращает тот же набор
  const first = await anon('POST', `/api/catalog/${slug}/open`);
  assert.equal(first.status, 200);
  const [again, parallel] = await Promise.all([a('POST', `/api/catalog/${slug}/open`), a('POST', `/api/catalog/${slug}/open`)]);
  assert.equal(again.data.id, first.data.id);
  assert.equal(parallel.data.id, first.data.id);
  assert.equal((await anon('POST', '/api/catalog/..%2Fsets/open')).status, 404);
  assert.equal((await anon('POST', '/api/catalog/no-such-set/open')).status, 404);

  await a('POST', '/api/auth/register', { username: 'reader', password: 'secret1' });
  const set = (await a('GET', `/api/sets/${first.data.id}`)).data;
  assert.equal(set.author, 'Библиотека Flashy');
  assert.equal(set.isOwner, false);
  assert.equal(set.visibility, 'public');
  assert.equal(set.termLang, 'zh');
  assert.ok(set.cards.some((c) => c.example), 'у карточек есть примеры');
  assert.match(set.description, /Источники/);

  // прогресс по набору виден в каталоге
  await a('POST', '/api/progress', { items: [{ cardId: set.cards[0].id, correct: true, level: 2 }] });
  const cat2 = (await a('GET', '/api/catalog')).data;
  assert.equal(cat2.opened[slug], first.data.id);
  assert.equal(cat2.mastered[first.data.id].mastered, 1);

  // копия к себе сохраняет примеры и картинки
  const copy = (await a('POST', `/api/sets/${first.data.id}/copy`)).data;
  const mine = (await a('GET', `/api/sets/${copy.id}`)).data;
  assert.deepEqual(mine.cards.map((c) => c.example), set.cards.map((c) => c.example));
  assert.equal(mine.isOwner, true);

  // под системным пользователем войти нельзя
  assert.notEqual((await client()('POST', '/api/auth/login', { username: 'Библиотека Flashy', password: '' })).status, 200);
});

test('пример сохраняется при создании и правке набора', async () => {
  const a = client();
  await a('POST', '/api/auth/register', { username: 'writer', password: 'secret1' });
  const { id } = (await a('POST', '/api/sets', { title: 'С примерами', cards: [{ term: 'go', definition: 'идти', example: 'Let’s go! — Пойдём!' }] })).data;
  let s = (await a('GET', `/api/sets/${id}`)).data;
  assert.equal(s.cards[0].example, 'Let’s go! — Пойдём!');
  await a('PUT', `/api/sets/${id}`, { title: 'С примерами', cards: [{ ...s.cards[0], example: '' }] });
  s = (await a('GET', `/api/sets/${id}`)).data;
  assert.equal(s.cards[0].example, '');
});
