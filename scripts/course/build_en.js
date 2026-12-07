#!/usr/bin/env node
/*
 * Сборка курса английского: scripts/course/en/*.txt → public/course/en.json.
 * Запуск: node scripts/course/build_en.js
 *
 * Формат файла уровня (одна строка — одна запись, поля через « | »):
 *   = КОД | Название | Русское название | Подзаголовок     — уровень
 *   # N | Title | Название                                  — юнит
 *   can: что ученик сможет после юнита
 *   theory: Заголовок карточки, на следующих строках текст, потом
 *     > пример | перевод
 *     ? вопрос | верный ответ | неверный | неверный
 *   words:     слово | перевод | эмодзи | пример | перевод примера
 *   dialog: обстановка, затем «Имя: фраза | перевод»; строка «~ неверный / неверный» после реплики
 *            делает её точкой выбора в «Переписке»
 *   fill:      фраза с ___ | ответ | неверный, неверный | перевод
 *   fix:       фраза с ошибкой | ошибочное слово | верная фраза | почему
 *   read: заголовок, затем текст, «ru: перевод» и вопросы «? вопрос | верный | неверный | неверный»
 *   pairs:     слово | похожее слово | перевод | перевод   (только старт)
 *   verbs:     go | went | gone | идти                    (только старт)
 * Все тексты курса написаны для flashy; учебники задают только порядок тем.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'en');
const OUT = path.join(__dirname, '..', '..', 'public', 'course', 'en.json');
const FILES = ['start.txt', 'a1.txt', 'a2.txt', 'b1.txt', 'b2.txt', 'c1.txt'];
const split = (s) => s.split('|').map((x) => x.trim());
const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const toks = (s) => s.toLowerCase().replace(/[.,!?;:«»"]/g, ' ').split(/\s+/).filter(Boolean);

const course = { id: 'en', title: 'Английский с нуля до C1', levels: [], verbs: [] };
for (const file of FILES) {
  const lines = fs.readFileSync(path.join(DIR, file), 'utf8').split('\n');
  let level = null, unit = null, sec = null, card = null;
  lines.forEach((raw, i) => {
    const where = `${file}:${i + 1}`;
    const line = raw.trim();
    if (!line || line.startsWith('#') && !/^# \d/.test(line)) return;
    if (line.startsWith('= ')) {
      const [code, title, ru, sub] = split(line.slice(2));
      level = { code, title, ru, sub, units: [] };
      course.levels.push(level);
      return;
    }
    if (/^# \d/.test(line)) {
      const [n, title, ru] = split(line.slice(2));
      unit = { n: Number(n), title, ru, can: '', theory: [], words: [], dialog: null, fill: [], fix: [], read: null, pairs: [] };
      level.units.push(unit);
      sec = null;
      return;
    }
    const head = line.match(/^(can|theory|words|dialog|fill|fix|read|pairs|verbs|ru):\s*(.*)$/);
    if (head && !(sec === 'read' && head[1] !== 'ru' && head[1] !== 'theory' && false)) {
      const [, k, rest] = head;
      if (k === 'can') { unit.can = rest; return; }
      if (k === 'ru') { if (!unit.read) fail(where, 'ru: вне read'); else unit.read.ru = rest; return; }
      sec = k;
      if (k === 'theory') { card = { t: rest, text: '', ex: [], q: null }; unit.theory.push(card); }
      if (k === 'dialog') unit.dialog = { scene: rest, lines: [] };
      if (k === 'read') unit.read = { title: rest, text: '', ru: '', qs: [] };
      return;
    }
    if (sec === 'theory') {
      if (line.startsWith('> ')) { const [en, ru] = split(line.slice(2)); card.ex.push([en, ru]); }
      else if (line.startsWith('? ')) {
        const [ask, ...opts] = split(line.slice(2));
        if (opts.length < 2) fail(where, 'мало вариантов');
        card.q = { ask, opts, a: 0 };
      } else card.text += (card.text ? ' ' : '') + line;
      return;
    }
    if (sec === 'words') {
      const [en, ru, img, ex, exRu] = split(line);
      if (!en || !ru || !ex || !exRu) fail(where, 'слово: не хватает полей');
      unit.words.push({ en, ru, img: img || '', ex, exRu });
      return;
    }
    if (sec === 'dialog') {
      if (line.startsWith('~ ')) {
        const last = unit.dialog.lines[unit.dialog.lines.length - 1];
        last.alt = line.slice(2).split(' / ').map((x) => x.trim());
        return;
      }
      const m = line.match(/^([A-Z][A-Za-z]*):\s*(.+)$/);
      if (!m) { fail(where, 'реплика без имени'); return; }
      const [en, ru] = split(m[2]);
      if (!ru) fail(where, 'реплика без перевода');
      unit.dialog.lines.push({ who: m[1], en, ru });
      return;
    }
    if (sec === 'fill') {
      const [q, a, opts, ru] = split(line);
      if (!q.includes('___')) fail(where, 'нет ___');
      const o = opts.split(',').map((x) => x.trim());
      if (o.includes(a)) fail(where, 'ответ среди неверных');
      unit.fill.push({ q, a, opts: [a, ...o], ru });
      return;
    }
    if (sec === 'fix') {
      const [s, bad, good, why] = split(line);
      if (!toks(s).includes(bad.toLowerCase())) fail(where, `нет слова «${bad}» в фразе`);
      if (!good || !why) fail(where, 'fix: не хватает полей');
      unit.fix.push({ s, bad, good, why });
      return;
    }
    if (sec === 'read') {
      if (line.startsWith('? ')) { const [ask, ...opts] = split(line.slice(2)); unit.read.qs.push({ ask, opts, a: 0 }); }
      else unit.read.text += (unit.read.text ? ' ' : '') + line;
      return;
    }
    if (sec === 'pairs') { const [a, b, ra, rb] = split(line); unit.pairs.push({ a, b, ra, rb }); return; }
    if (sec === 'verbs') { const [base, past, pp, ru] = split(line); course.verbs.push({ base, past, pp, ru }); return; }
    fail(where, `строка вне раздела: ${line.slice(0, 40)}`);
  });
}

// Записи из учебников (scripts/course/en_book_audio.py): шаг «Аудио из учебника» в юните.
const BOOK = path.join(__dirname, 'en-book.json');
if (fs.existsSync(BOOK)) {
  const book = JSON.parse(fs.readFileSync(BOOK, 'utf8'));
  for (const L of course.levels) for (const u of L.units) {
    const tr = (book[`${L.code.toLowerCase()}${u.n}`] || []).filter((t) => t.clip && (t.lines.length >= 3 || t.whole_track));
    if (tr.length) u.listen = tr.map((t) => ({ title: t.title, clip: t.clip, lines: t.lines.map(({ en, s, e }) => ({ en, s, e })) }));
  }
}

// Проверки целостности.
for (const L of course.levels) for (const u of L.units) {
  const where = `${L.code} юнит ${u.n}`;
  for (const c of u.theory) if (!c.q) fail(where, `карточка «${c.t}» без вопроса`);
  if (L.code !== '0') {
    if (u.words.length < 8) fail(where, 'мало слов');
    if (!u.dialog || u.dialog.lines.length < 4) fail(where, 'нет диалога');
    if (!u.dialog.lines.some((l) => l.alt)) fail(where, 'в диалоге нет точек выбора');
    if (u.fill.length < 4) fail(where, 'мало заданий fill');
    if (!u.read || !u.read.ru || u.read.qs.length < 1) fail(where, 'нет чтения');
  }
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
fs.writeFileSync(OUT, JSON.stringify(course));
const units = course.levels.reduce((a, L) => a + L.units.length, 0);
const words = course.levels.reduce((a, L) => a + L.units.reduce((b, u) => b + u.words.length, 0), 0);
console.log(`en.json: ${course.levels.length} уровня, ${units} юнитов, ${words} слов, ${course.verbs.length} глаголов, ${(fs.statSync(OUT).size / 1024).toFixed(0)} КБ`);
