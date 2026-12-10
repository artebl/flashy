#!/usr/bin/env node
/*
 * Собирает курсы ЕГЭ из текстовых исходников scripts/course/ege/<курс>-*.txt
 * в public/course/ege-history.json и public/course/ege-social.json.
 *
 * Формат строк (поля через «|»):
 *   !title|… !hello|… !note|…   свойства курса
 *   @B|Название блока|подзаголовок     новый блок; @B0 — вводный блок (без контрольной)
 *   @U|Название темы                   новая тема блока
 *   @+|блок.тема                       дописать материал в конец уже готовой темы (номера прежних карточек не сдвигаются)
 *   T|Заголовок карточки               карточка теории, ниже её строки:
 *   >текст                             абзац («>- » — пункт списка)
 *   ?|вопрос|верный|неверный|…         вопрос к последней карточке
 *   D|год|событие|подсказка            дата
 *   P|имя|чем известен                 личность
 *   W|понятие|определение              понятие
 *   C|памятник|описание|вид|статья     культура (статья — точное название статьи Википедии для картинки)
 *   P|имя|чем известен|статья          личность
 *   X|памятник|памятник|…|как различать  «часто путают»: группа похожих памятников
 *   +|верное суждение|пояснение        суждение (верно)
 *   -|неверное суждение|почему неверно суждение (неверно)
 *   Q|вопрос|верный|неверный|…         вопрос с вариантами
 *   # комментарий
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, 'ege');
const OUT = path.join(__dirname, '..', '..', 'public', 'course');
const COURSES = { history: { id: 'ege-hist', out: 'ege-history.json' }, social: { id: 'ege-soc', out: 'ege-social.json' } };

function build(name) {
  const files = fs.readdirSync(SRC).filter((f) => f.startsWith(name + '-') && f.endsWith('.txt')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const c = { id: COURSES[name].id, title: '', hello: '', note: '', blocks: [], confuse: [] };
  let B = null, U = null, card = null;
  const errors = [];
  for (const f of files) {
    fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').forEach((raw, i) => {
      const line = raw.replace(/\s+$/, '');
      const where = `${f}:${i + 1}`;
      if (!line.trim() || line.startsWith('#')) return;
      if (line.startsWith('>')) {
        if (!card) return errors.push(`${where}: текст без карточки`);
        card.text += (card.text ? '\n' : '') + line.slice(1).trim();
        return;
      }
      const [k, ...a] = line.split('|').map((s) => s.trim());
      const need = (n) => { if (a.length < n || a.slice(0, n).some((x) => !x)) { errors.push(`${where}: мало полей`); return false; } return true; };
      const unit = () => { if (!U) errors.push(`${where}: нет темы (@U)`); return U; };
      if (k === '!title') c.title = a[0];
      else if (k === '!hello') c.hello = a[0];
      else if (k === '!note') c.note = a[0];
      else if (k === '@B' || k === '@B0') { B = { n: c.blocks.length + (c.blocks[0] && c.blocks[0].intro ? 0 : 1), title: a[0], sub: a[1] || '', units: [] }; if (k === '@B0') { B.intro = true; B.n = 0; } c.blocks.push(B); U = null; card = null; }
      else if (k === '@U') { if (!B) return errors.push(`${where}: тема вне блока`); U = { n: B.units.length + 1, title: a[0], cards: [], dates: [], persons: [], terms: [], culture: [], judg: [], qs: [] }; B.units.push(U); card = null; }
      else if (k === '@+') { const [bn, un] = String(a[0]).split('.').map(Number); B = c.blocks.find((b) => b.n === bn); U = B && B.units[un - 1]; card = null; if (!U) errors.push(`${where}: нет темы ${a[0]}`); }
      else if (k === 'T') { if (unit() && need(1)) { card = { t: a[0], text: '' }; U.cards.push(card); } }
      else if (k === '?') { if (!card) return errors.push(`${where}: вопрос без карточки`); if (need(3)) card.q = { ask: a[0], opts: a.slice(1).filter(Boolean), a: 0 }; }
      else if (k === 'D') { if (unit() && need(2)) U.dates.push({ y: a[0], ev: a[1], ...(a[2] ? { hint: a[2] } : {}) }); }
      else if (k === 'P') { if (unit() && need(2)) U.persons.push({ name: a[0], info: a[1], ...(a[2] ? { wiki: a[2] } : {}) }); }
      else if (k === 'W') { if (unit() && need(2)) U.terms.push({ term: a[0], def: a[1] }); }
      else if (k === 'C') { if (unit() && need(2)) U.culture.push({ name: a[0], info: a[1], ...(a[2] ? { type: a[2] } : {}), ...(a[3] ? { wiki: a[3] } : {}) }); }
      else if (k === '+' || k === '-') { if (unit() && need(1)) U.judg.push({ s: a[0], ok: k === '+', ...(a[1] ? { why: a[1] } : {}) }); }
      else if (k === 'Q') { if (unit() && need(3)) U.qs.push({ ask: a[0], a: a[1], opts: a.slice(2).filter(Boolean) }); }
      else if (k === 'X') { if (need(3)) c.confuse.push({ names: a.slice(0, -1).filter(Boolean), tip: a[a.length - 1] }); }
      else errors.push(`${where}: непонятная строка «${line.slice(0, 40)}»`);
    });
  }
  // «часто путают»: все названия должны быть в материале
  const names = new Set(c.blocks.flatMap((b) => b.units.flatMap((u) => [...(u.culture || []), ...(u.persons || [])].map((x) => x.name))));
  for (const g of c.confuse) for (const n of g.names) if (!names.has(n)) errors.push(`X: нет памятника «${n}»`);
  if (!c.confuse.length) delete c.confuse;
  // схемы атласа по блокам (только список, сами схемы грузятся отдельно)
  if (name === 'history') {
    const { MAPS } = require('./ege/maps.js');
    for (const b of c.blocks) { const ms = MAPS.filter((m) => m.block === b.n).map((m) => ({ id: m.id, title: m.title })); if (ms.length) b.maps = ms; }
  }
  // чистим пустые массивы, чтобы JSON был компактнее
  for (const b of c.blocks) for (const u of b.units) for (const k of Object.keys(u)) if (Array.isArray(u[k]) && !u[k].length) delete u[k];
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  fs.writeFileSync(path.join(OUT, COURSES[name].out), JSON.stringify(c));
  const count = (k) => c.blocks.reduce((s, b) => s + b.units.reduce((t, u) => t + (u[k] || []).length, 0), 0);
  console.log(`${COURSES[name].out}: блоков ${c.blocks.length}, тем ${c.blocks.reduce((s, b) => s + b.units.length, 0)}, карточек ${count('cards')}, дат ${count('dates')}, личностей ${count('persons')}, понятий ${count('terms')}, культуры ${count('culture')}, суждений ${count('judg')}, вопросов ${count('qs')}`);
}

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(COURSES)) build(name);
