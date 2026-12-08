'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-sec-'));

test('лимит попыток входа, удаление аккаунта, защитные заголовки', async (t) => {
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
    return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
  };

  const page = await fetch(base + '/');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);

  assert.equal((await call('POST', '/api/auth/register', { username: 'owner', password: 'secret1' })).status, 200);
  const set = await call('POST', '/api/sets', { title: 'Мой набор', cards: [{ term: 'a', definition: 'b' }, { term: 'c', definition: 'd' }] });
  assert.equal(set.status, 200);

  // 10 неверных паролей подряд, дальше 429 даже с верным.
  const saved = cookie;
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/api/auth/login', { username: 'Owner2', password: 'wrong' })).status, 400);
  assert.equal((await call('POST', '/api/auth/login', { username: 'owner2', password: 'wrong' })).status, 429);
  assert.equal((await call('POST', '/api/auth/login', { username: 'owner', password: 'secret1' })).status, 200, 'другой логин не заблокирован');
  cookie = saved;

  assert.equal((await call('POST', '/api/auth/delete', { password: 'nope' })).status, 400);
  assert.equal((await call('POST', '/api/auth/delete', { password: 'secret1' })).status, 200);
  assert.equal((await call('GET', '/api/auth/me')).data.user, null);
  assert.equal((await call('POST', '/api/auth/login', { username: 'owner', password: 'secret1' })).status, 400, 'аккаунта больше нет');
  assert.equal((await call('POST', '/api/auth/register', { username: 'owner', password: 'secret1' })).status, 200, 'имя освободилось');
});
