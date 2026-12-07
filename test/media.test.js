'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@libsql/client');

// База «старой» версии: в cards нет столбца audio — сервер должен добавить его сам.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-media-'));
fs.mkdirSync(path.join(dir, 'uploads'));
process.env.DATA_DIR = dir;

test('миграция старой базы и аудио у карточек', async (t) => {
  const old = createClient({ url: 'file:' + path.join(dir, 'app.db') });
  await old.execute(`CREATE TABLE cards (id INTEGER PRIMARY KEY AUTOINCREMENT, set_id INTEGER NOT NULL, position INTEGER NOT NULL,
    term TEXT NOT NULL DEFAULT '', definition TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '')`);
  old.close();

  const { server } = require('../server');
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, p, body, type = 'application/json') => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': type, 'X-Requested-With': 'flashy', Cookie: cookie },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
  await call('POST', '/api/auth/register', { username: 'voice', password: 'secret1' });

  const up = await call('POST', '/api/upload', Buffer.from('OggS fake audio'), 'audio/ogg; codecs=opus');
  assert.equal(up.status, 200);
  assert.match(up.data.url, /^\/uploads\/[0-9a-f]+\.ogg$/);
  assert.equal((await call('POST', '/api/upload', Buffer.from('OggS fake audio'), 'image/png')).status, 400, 'подмена MIME-типа отклоняется');
  assert.equal((await call('POST', '/api/upload', Buffer.from('x'), 'application/zip')).status, 400);

  const cards = [
    { term: '**bonjour**', definition: '==привет==', audio: up.data.url },
    { term: 'merci', definition: 'спасибо', audio: 'javascript:alert(1)' },
  ];
  const { id } = (await call('POST', '/api/sets', { title: 'Аудио', cards })).data;
  const set = (await call('GET', `/api/sets/${id}`)).data;
  assert.equal(set.cards[0].audio, up.data.url);
  assert.equal(set.cards[0].term, '**bonjour**');
  assert.equal(set.cards[1].audio, '', 'небезопасная ссылка отбрасывается');

  const res = await fetch(base + up.data.url);
  assert.equal(res.headers.get('content-type'), 'audio/ogg');

  const copy = (await call('POST', `/api/sets/${id}/copy`)).data;
  assert.equal((await call('GET', `/api/sets/${copy.id}`)).data.cards[0].audio, up.data.url);
});
