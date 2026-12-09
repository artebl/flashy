'use strict';
// Приложение открывается из кэша сервис-воркера: забыли обновить версию — люди останутся на старой.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', 'public');
const sw = fs.readFileSync(path.join(PUB, 'sw.js'), 'utf8');
const list = [...sw.match(/SHELL_FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('версия оболочки обновлена после правок в public/', () => {
  const { now, was } = require('../scripts/shell.js');
  assert.equal(was, now, 'запустите: node scripts/shell.js');
});

test('весь код приложения лежит в кэше, иначе без сети откроется не всё', () => {
  const js = fs.readdirSync(path.join(PUB, 'js')).filter((f) => f.endsWith('.js')).map((f) => `/js/${f}`);
  assert.deepEqual(js.filter((f) => !list.includes(f)), []);
});

test('в списке оболочки нет файлов, которых уже не существует', () => {
  // Одна ненайденная строка срывает установку воркера целиком.
  assert.deepEqual(list.filter((f) => f !== '/' && !fs.existsSync(path.join(PUB, f))), []);
});
