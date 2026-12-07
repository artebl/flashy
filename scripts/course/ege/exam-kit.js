/*
 * Конструкторы заданий ЕГЭ для банка: правильный ответ считается из данных, а не пишется руками.
 *   match(n, текст, [левыйЗаголовок, правыйЗаголовок], [[лево, право] ×4], [лишние справа ×2])
 *   table(текст, шапка, строки с { g: 'значение' } на месте пропусков, [лишние элементы])
 *   multi(n, текст, [[верно?, суждение] ×6], extra) — extra: { src, srcFrom, map }
 *   order(события [[год, событие] ×3]) — задание 2
 * Порядок вариантов перемешивается детерминированно (от текста), чтобы сборка была стабильной.
 */
'use strict';

const LET = 'АБВГДЕЖЗ';

function rng(seedText) {
  let a = 0;
  for (const ch of String(seedText)) a = (Math.imul(a, 31) + ch.codePointAt(0)) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(arr, seed) {
  const r = rng(seed), a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function match(n, text, [leftH, rightH], pairs, extra, more = {}) {
  const right = shuffle([...pairs.map((p) => p[1]), ...extra], pairs.map((p) => p[0]).join('|'));
  return { n, pts: 2, kind: 'match', text, leftH, rightH, left: pairs.map((p) => p[0]), right, ans: pairs.map((p) => String(right.indexOf(p[1]) + 1)).join(''), ...more };
}

function table(text, head, rows, extra) {
  const vals = [];
  let k = 0;
  const cells = rows.map((r) => r.map((c) => { if (c && typeof c === 'object') { vals.push(c.g); return `__${LET[k++]}__`; } return c; }));
  const list = shuffle([...vals, ...extra.slice(0, 9 - vals.length)], vals.join('|')); // как в КИМ: не больше 9 элементов
  return { n: 4, pts: 3, kind: 'table', text, table: { head, rows: cells, gaps: LET.slice(0, k) }, list, ans: vals.map((v) => String(list.indexOf(v) + 1)).join('') };
}

function multi(n, text, judg, more = {}) {
  const opts = shuffle(judg, judg.map((j) => j[1]).join('|'));
  return { n, pts: 2, kind: 'multi', text, opts: opts.map((j) => j[1]), ans: opts.map((j, i) => (j[0] ? String(i + 1) : '')).join(''), ...more };
}

function order(evs) {
  const opts = shuffle(evs, evs.map((e) => e[1]).join('|'));
  const ans = opts.map((e, i) => [e[0], i + 1]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('');
  return { n: 2, pts: 1, kind: 'order', text: 'Расположите в хронологической последовательности исторические события. Запишите цифры, которыми обозначены исторические события, в правильной последовательности.', opts: opts.map((e) => e[1]), ans };
}

/**
 * Соответствие «позиции → категории» (обществознание): категории справа идут в заданном порядке
 * и повторяются в ответе. items — [[позиция, номер категории с 1] ×4–5].
 */
function cls(n, pts, text, [leftH, rightH], cats, items) {
  const left = shuffle(items, items.map((x) => x[0]).join('|'));
  return { n, pts, kind: 'match', text, leftH, rightH, left: left.map((x) => x[0]), right: cats, ans: left.map((x) => String(x[1])).join('') };
}

/** Выбор из списка с заданным баллом (обществознание: 1 балл за 1, 9, 12; 2 балла за остальные). */
function pick(n, pts, text, judg, more = {}) {
  return { ...multi(n, text, judg, more), pts };
}

/** Открытое задание: checks — [[текст, баллы], …]. */
function open(n, pts, title, o) {
  return { n, pts, kind: 'open', title, ...o, checks: o.checks.map(([t, p]) => ({ t, p })) };
}

module.exports = { match, table, multi, order, open, shuffle, cls, pick };
