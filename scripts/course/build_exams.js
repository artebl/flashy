#!/usr/bin/env node
/*
 * Собирает пробники ЕГЭ: scripts/course/ege/exam-*.js → public/course/ege-exam-*.json.
 * Проверяет формат ответов и сумму баллов варианта: число заданий и максимум берутся из файла (n, max),
 * по умолчанию история — 21 задание и 42 балла, обществознание — 25 и 58.
 * Банк первой части (bank1) уходит в тренажёр «Свой вариант» вместе с заданиями вариантов.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SRC = { hist: { file: 'exam-hist.js', max: 42, n: 21 }, soc: { file: 'exam-soc.js', max: 58, n: 25 } };
const LET = 'АБВГДЕЖЗ';
const IMAGES = require('./ege/images.json');

for (const [key, cfg] of Object.entries(SRC)) {
  const D = require(path.join(__dirname, 'ege', cfg.file));
  cfg.n = D.n || cfg.n; cfg.max = D.max || cfg.max;
  const errors = [];
  const checkTask = (t, where) => {
    const w = `${where}, задание ${t.n}`;
    if (!t.pts) errors.push(`${w}: нет баллов`);
    for (const id of [t.img, ...(t.imgs || [])].filter(Boolean)) if (!IMAGES[id]) errors.push(`${w}: нет изображения ${id}`);
    if (t.img && !t.alt) errors.push(`${w}: нет описания изображения`);
    if (t.kind === 'open') {
      if (!t.answer || !(t.checks || []).length) errors.push(`${w}: нет эталона или критериев`);
      const sum = (t.checks || []).reduce((s, c) => s + c.p, 0);
      if (sum < t.pts) errors.push(`${w}: элементов самопроверки меньше, чем баллов`);
      if (t.scale) {
        if (t.scale.length !== t.checks.length + 1) errors.push(`${w}: шкала не по числу элементов`);
        if (Math.max(...t.scale) !== t.pts) errors.push(`${w}: максимум шкалы не равен баллу задания`);
      }
      return;
    }
    if (t.kind === 'short') { if (!Array.isArray(t.ans) || !t.ans.length) errors.push(`${w}: нет вариантов ответа`); return; }
    if (t.kind === 'match' && new Set(t.right).size !== t.right.length) errors.push(`${w}: повтор в правом столбце`);
    if (!/^\d+$/.test(t.ans)) errors.push(`${w}: ответ должен быть цифрами`);
    const nOpts = t.right ? t.right.length : t.list ? t.list.length : t.opts ? t.opts.length : 0;
    for (const d of t.ans) if (Number(d) < 1 || Number(d) > nOpts) errors.push(`${w}: цифра ${d} вне списка`);
    if (t.kind === 'match' && t.ans.length !== t.left.length) errors.push(`${w}: длина ответа не равна числу букв`);
    if (t.kind === 'table' && t.ans.length !== t.table.gaps.length) errors.push(`${w}: длина ответа не равна числу пропусков`);
    if (t.kind === 'order' && new Set(t.ans).size !== t.opts.length) errors.push(`${w}: последовательность неполная`);
    if (t.kind === 'table') {
      const gaps = t.table.rows.flat().filter((c) => /^__[А-Е]__$/.test(c)).map((c) => c.replace(/_/g, ''));
      if (gaps.join('') !== t.table.gaps) errors.push(`${w}: пропуски в таблице не по порядку`);
    }
  };
  const variants = D.variants.map((v) => {
    const sum = v.tasks.reduce((s, t) => s + t.pts, 0);
    if (sum !== cfg.max) errors.push(`${v.id}: сумма баллов ${sum}, нужно ${cfg.max}`);
    const ns = v.tasks.map((t) => t.n);
    for (let i = 1; i <= cfg.n; i++) if (ns.filter((x) => x === i).length !== 1) errors.push(`${v.id}: задание ${i} встречается ${ns.filter((x) => x === i).length} раз`);
    v.tasks.forEach((t) => checkTask(t, v.id));
    return { ...v, tasks: v.tasks.slice().sort((a, b) => a.n - b.n).map((t) => { const c = { ...t }; delete c.title; delete c.id; return c; }) };
  });
  // банк второй части: свои задания плюс открытые задания вариантов, которых в банке нет
  const bank = D.part2.map((t, i) => ({ ...t, id: t.id || `p${i}` }));
  const seen = new Set(bank.map((t) => t.ask));
  for (const v of D.variants) for (const t of v.tasks) {
    if (t.kind !== 'open' || seen.has(t.ask)) continue;
    seen.add(t.ask);
    bank.push({ ...t, id: `${v.id}-${t.n}`, title: t.title || `${D.p2names[t.n] || 'Задание'}: ${v.title.toLowerCase()}` });
  }
  bank.forEach((t) => { t.kind = 'open'; checkTask(t, `банк ${t.id}`); });
  const ids = new Set();
  for (const t of bank) { if (ids.has(t.id)) errors.push(`банк: повтор id ${t.id}`); ids.add(t.id); }
  const bank1 = (D.bank1 || []).map((t, i) => { checkTask(t, `банк1 №${i}`); return { ...t, id: `b${t.n}-${i}` }; });
  // адреса изображений лежат один раз, задания ссылаются на них по имени
  const used = [...variants.flatMap((v) => v.tasks), ...bank1, ...bank].flatMap((t) => [t.img, ...(t.imgs || [])]).filter(Boolean);
  const images = Object.fromEntries([...new Set(used)].sort().map((id) => [id, { src: IMAGES[id].src, w: IMAGES[id].w, h: IMAGES[id].h, page: IMAGES[id].page, ...(IMAGES[id].name ? { name: IMAGES[id].name } : {}) }]));
  const out = { format: D.format, howto: D.howto, minutes: D.minutes, n: cfg.n, max: cfg.max, p2names: D.p2names, variants, bank1, part2: bank, ...(used.length ? { images } : {}) };
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  const file = path.join(__dirname, '..', '..', 'public', 'course', `ege-exam-${key}.json`);
  fs.writeFileSync(file, JSON.stringify(out));
  const per = {};
  for (const t of [...bank1, ...bank]) per[t.n] = (per[t.n] || 0) + 1;
  console.log(`ege-exam-${key}.json: вариантов ${variants.length}, банк части 1 ${bank1.length}, части 2 ${bank.length} (${Object.entries(per).map(([n, c]) => `${n}: ${c}`).join(', ')}), ${(fs.statSync(file).size / 1024).toFixed(0)} КБ`);
}
void LET;
