'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Поддельный Claude API: проверяем, что уходит в запросе, и отдаём заготовленный ответ.
const seen = [];
let nextReply = null;
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
    const r = nextReply();
    res.writeHead(r.status || 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(r.body));
  });
});
const message = (text, stop = 'end_turn') => ({
  status: 200,
  body: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stop, stop_sequence: null,
    content: text == null ? [] : [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 10 } },
});

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flashy-ai-'));
process.env.AI_DAILY_LIMIT = '3';

test('ИИ: карточки из конспекта, репетитор, лимит', async (t) => {
  await new Promise((r) => fake.listen(0, r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const { server } = require('../server');
  await new Promise((r) => server.listen(0, r));
  t.after(() => { server.close(); fake.close(); });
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

  assert.equal((await call('POST', '/api/ai/cards', { text: 'x'.repeat(50) })).status, 401);
  await call('POST', '/api/auth/register', { username: 'aiuser', password: 'secret1' });
  assert.deepEqual((await call('GET', '/api/ai/status')).data, { enabled: true, dailyLimit: 3, left: 3 });
  assert.equal((await call('POST', '/api/ai/cards', { text: 'коротко' })).status, 400);

  // 1. Карточки: структурированный ответ, запрос со схемой и резервной моделью.
  nextReply = () => message(JSON.stringify({ title: 'Клетка', cards: [
    { term: 'Митохондрия', definition: 'Органоид, вырабатывающий **энергию**' },
    { term: '', definition: 'пустой термин отбрасывается' },
  ] }));
  const gen = await call('POST', '/api/ai/cards', { text: 'Митохондрия — органоид клетки, который вырабатывает энергию.', count: 5 });
  assert.equal(gen.status, 200);
  assert.deepEqual(gen.data, { title: 'Клетка', cards: [{ term: 'Митохондрия', definition: 'Органоид, вырабатывающий **энергию**' }] });
  const req1 = seen.at(-1);
  assert.equal(req1.body.model, 'claude-opus-5-5');
  assert.equal(req1.body.fallbacks, 'default');
  assert.match(req1.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.equal(req1.body.output_config.format.type, 'json_schema');
  assert.equal(req1.body.thinking, undefined);
  assert.match(req1.body.messages[0].content, /ровно 5 карточек/);

  // 2. Репетитор: история нормализуется, карточки набора в системном промпте.
  const { id } = (await call('POST', '/api/sets', { title: 'Клетка', cards: [{ term: 'Ядро', definition: 'хранит ДНК' }] })).data;
  nextReply = () => message('Что хранит **ядро**?');
  const tr = await call('POST', `/api/sets/${id}/tutor`, { messages: [
    { role: 'assistant', content: 'привет' }, // первое сообщение не от ученика — отбрасывается
    { role: 'user', content: 'Проверь меня' },
  ] });
  assert.equal(tr.status, 200);
  assert.equal(tr.data.reply, 'Что хранит **ядро**?');
  const req2 = seen.at(-1);
  assert.deepEqual(req2.body.messages, [{ role: 'user', content: 'Проверь меня' }]);
  assert.match(req2.body.system[0].text, /Ядро — хранит ДНК/);
  assert.equal((await call('POST', `/api/sets/${id}/tutor`, { messages: [{ role: 'assistant', content: 'x' }] })).status, 400);

  // 3. Отказ модели — понятная ошибка; лимит в 3 запроса за день.
  nextReply = () => message(null, 'refusal');
  const ref = await call('POST', `/api/sets/${id}/tutor`, { messages: [{ role: 'user', content: '?' }] });
  assert.equal(ref.status, 422);
  assert.equal((await call('GET', '/api/ai/status')).data.left, 0);
  const lim = await call('POST', `/api/sets/${id}/tutor`, { messages: [{ role: 'user', content: '?' }] });
  assert.equal(lim.status, 429);
  assert.match(lim.data.error, /лимит/);

  // 4. Ошибка ключа превращается в понятное сообщение (на другом пользователе, чтобы не упереться в лимит).
  cookie = '';
  await call('POST', '/api/auth/register', { username: 'aiuser2', password: 'secret1' });
  nextReply = () => ({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
  const bad = await call('POST', '/api/ai/cards', { text: 'Митохондрия — органоид клетки, который вырабатывает энергию.' });
  assert.equal(bad.status, 503);
  assert.match(bad.data.error, /ANTHROPIC_API_KEY/);
});
