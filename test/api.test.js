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

test('полный сценарий', async () => {
  const a = client();
  const b = client();
  assert.equal((await a('POST', '/api/auth/register', { username: 'teacher', password: 'secret1' })).status, 200);
  assert.equal((await b('POST', '/api/auth/register', { username: 'student', password: 'secret2' })).status, 200);
  assert.equal((await a('POST', '/api/auth/register', { username: 'teacher', password: 'secret1' })).status, 400);

  const cards = [{ term: 'cat', definition: 'кошка' }, { term: 'dog', definition: 'собака' }, { term: 'bird', definition: 'птица' }];
  const pub = (await a('POST', '/api/sets', { title: 'Животные', cards, termLang: 'en', defLang: 'ru' })).data;
  const priv = (await a('POST', '/api/sets', { title: 'Секрет', cards, visibility: 'private' })).data;

  let s = (await b('GET', `/api/sets/${pub.id}`)).data;
  assert.equal(s.cards.length, 3);
  assert.equal(s.isOwner, false);
  assert.equal((await b('GET', `/api/sets/${priv.id}`)).status, 403);
  assert.equal((await b('PUT', `/api/sets/${pub.id}`, { title: 'x', cards })).status, 403);

  // редактирование сохраняет id карточек
  s = (await a('GET', `/api/sets/${pub.id}`)).data;
  const edited = [...s.cards.slice(1), { term: 'fish', definition: 'рыба' }];
  await a('PUT', `/api/sets/${pub.id}`, { title: 'Животные 2', cards: edited });
  const s2 = (await a('GET', `/api/sets/${pub.id}`)).data;
  assert.deepEqual(s2.cards.map((c) => c.term), ['dog', 'bird', 'fish']);
  assert.equal(s2.cards[0].id, s.cards[1].id);

  // звёзды и прогресс
  await b('POST', `/api/cards/${s2.cards[0].id}/star`, { starred: true });
  await b('POST', '/api/progress', { items: [{ cardId: s2.cards[0].id, correct: true, level: 2 }, { cardId: s2.cards[1].id, correct: false }] });
  const s3 = (await b('GET', `/api/sets/${pub.id}`)).data;
  assert.deepEqual(s3.starred, [s2.cards[0].id]);
  assert.equal(s3.progress[s2.cards[0].id].level, 2);
  assert.equal(s3.progress[s2.cards[1].id].incorrect, 1);

  // подбор
  assert.equal((await b('POST', `/api/sets/${pub.id}/match`, { ms: 9000 })).data.personalBest, true);
  assert.equal((await b('POST', `/api/sets/${pub.id}/match`, { ms: 12000 })).data.personalBest, false);
  assert.equal((await a('GET', `/api/sets/${pub.id}/match`)).data.top[0].ms, 9000);

  // экспорт
  const ex = (await a('GET', `/api/sets/${pub.id}/export?term=${encodeURIComponent(' - ')}&row=;`)).data.text;
  assert.equal(ex, 'dog - собака;bird - птица;fish - рыба');

  // класс открывает доступ к приватному набору
  const cls = (await a('POST', '/api/classes', { name: '7Б' })).data;
  const code = (await a('GET', `/api/classes/${cls.id}`)).data.join_code;
  await a('POST', `/api/classes/${cls.id}/sets`, { setId: priv.id });
  await b('POST', '/api/classes/join', { code });
  assert.equal((await b('GET', `/api/sets/${priv.id}`)).status, 200);
  assert.equal((await b('POST', `/api/classes/${cls.id}/sets`, { setId: pub.id })).status, 403);

  // папки, копия, объединение
  const f = (await b('POST', '/api/folders', { name: 'Английский' })).data;
  await b('POST', `/api/folders/${f.id}/sets`, { setId: pub.id });
  assert.equal((await b('GET', `/api/folders/${f.id}`)).data.sets.length, 1);
  const cp = (await b('POST', `/api/sets/${pub.id}/copy`)).data;
  assert.equal((await b('GET', `/api/sets/${cp.id}`)).data.isOwner, true);
  const comb = (await b('POST', '/api/sets/combine', { setIds: [pub.id, priv.id] })).data;
  assert.equal((await b('GET', `/api/sets/${comb.id}`)).data.cards.length, 6);

  // поиск
  const found = (await b('GET', '/api/search?q=рыба')).data.sets;
  assert.ok(found.some((x) => x.id === pub.id));
  assert.ok(!found.some((x) => x.id === priv.id));

  // быстрая смена доступа (общий / по ссылке / приватный)
  assert.equal((await a('PUT', `/api/sets/${pub.id}/visibility`, { visibility: 'private' })).data.visibility, 'private');
  assert.equal((await b('GET', `/api/sets/${pub.id}`)).status, 403);
  assert.equal((await a('PUT', `/api/sets/${pub.id}/visibility`, { visibility: 'unlisted' })).data.visibility, 'unlisted');
  assert.equal((await b('GET', `/api/sets/${pub.id}`)).status, 200);
  assert.equal((await a('PUT', `/api/sets/${pub.id}/visibility`, { visibility: 'public' })).data.visibility, 'public');
  assert.equal((await b('PUT', `/api/sets/${pub.id}/visibility`, { visibility: 'public' })).status, 403); // не автор
  assert.equal((await a('PUT', `/api/sets/${pub.id}/visibility`, { visibility: 'wrong' })).status, 400);

  // очистка источника при редактировании (раньше поле нельзя было сбросить)
  await a('PUT', `/api/sets/${pub.id}`, { title: 'Животные 3', cards, sourceUrl: '' });
  assert.equal((await a('GET', `/api/sets/${pub.id}`)).data.sourceUrl, '');

  // импорт HTML
  const html = '<title>Тест | Quizlet</title><span class="TermText">a</span><span class="TermText">б</span>';
  const imp = (await a('POST', '/api/import/quizlet-html', { html })).data;
  assert.equal(imp.cards.length, 1);
  assert.equal((await a('POST', '/api/import/quizlet', { url: 'https://example.com/1' })).status, 400);

  // CSRF и авторизация
  const r = await fetch(base + '/api/sets', { method: 'POST', body: '{}' });
  assert.equal(r.status, 403);
  assert.equal((await client()('GET', '/api/library')).status, 401);

  // удаление
  assert.equal((await a('DELETE', `/api/sets/${priv.id}`)).status, 200);
  assert.equal((await a('GET', `/api/sets/${priv.id}`)).status, 404);
});

test('типы наборов: английский, HSK с пиньинем, задания ФИПИ', async () => {
  const a = client();
  await a('POST', '/api/auth/register', { username: 'kinds', password: 'secret1' });
  const r = (await a('POST', '/api/sets', { title: 'HSK', kind: 'hsk', termLang: 'zh', defLang: 'ru',
    cards: [{ term: '天气', definition: 'погода', extra: { py: 'tiānqì' } }] })).data;
  let s = (await a('GET', `/api/sets/${r.id}`)).data;
  assert.equal(s.kind, 'hsk');
  assert.equal(s.cards[0].py, 'tiānqì');
  await a('PUT', `/api/sets/${r.id}`, { title: 'ЕГЭ', kind: 'ege', cards: [{ id: s.cards[0].id, term: '1480', definition: 'Стояние на Угре', extra: { task: 'h-date' } }] });
  s = (await a('GET', `/api/sets/${r.id}`)).data;
  assert.equal(s.kind, 'ege');
  assert.equal(s.cards[0].task, 'h-date');
  assert.equal(s.cards[0].py, undefined);
  const bad = (await a('POST', '/api/sets', { title: 'x', kind: 'nope', cards: [{ term: 'a', definition: 'b' }] })).data;
  assert.equal((await a('GET', `/api/sets/${bad.id}`)).data.kind, '');
  const lib = (await a('GET', '/api/library')).data;
  assert.ok(lib.sets.some((x) => x.kind === 'ege'));
});
