'use strict';
/*
 * Собирает public/course/hskN.json (N = 2, 3, 4) из scripts/course/hskN.txt — выписки из учебников
 * «新HSK教程 2 / 3» (New HSK Course, 2026) и «HSK Standard Course 4A/4B» (标准教程). HSK 1 собирает build_hsk1.js.
 * Запуск: node scripts/course/build_hsk.js 2   (или без аргумента — все уровни)
 *
 * Формат hskN.txt тот же, что у hsk1.txt (см. build_hsk1.js). У реплик D английский перевод можно не писать.
 * Дополнительно в JSON уходят:
 *   prev  — слова прошлых уровней (иероглифы, пиньинь, перевод): по ним во фразах показываются пиньинь и подсказки;
 *   chars — чтение отдельных иероглифов, которых нет ни в одном слове (scripts/course/hskN.chars.json,
 *           готовит pinyin_chars.py по контексту фраз);
 *   names, males — имена героев уровня (пиньинь) и мужские роли (для голоса и маскота).
 */
const fs = require('node:fs');
const path = require('node:path');

const HERE = __dirname;
const OUT = (n) => path.join(HERE, '..', '..', 'public', 'course', `hsk${n}.json`);

const LEVELS = {
  2: {
    title: 'HSK 2',
    source: 'учебник «新HSK教程 2 · New HSK Course 2»',
    sections: [['Пекин и путешествия', [1, 2, 3]], ['Покупки и гости', [4, 5, 6]], ['Спорт и сравнения', [7, 8, 9]], ['Учёба и здоровье', [10, 11, 12]], ['Праздники и поездки', [13, 14, 15]]],
    names: { 刘爷爷: 'Liú yéye' },
    males: ['刘爷爷'],
  },
  3: {
    title: 'HSK 3',
    source: 'учебник «新HSK教程 3 · New HSK Course 3»',
    sections: [['Переезд и новая жизнь', [1, 2, 3]], ['Поездки', [4, 5, 6]], ['Покупки, здоровье, спорт', [7, 8, 9]], ['Школа, работа, погода', [10, 11, 12]], ['Соседи и города', [13, 14, 15]], ['Животные, планы, праздники', [16, 17, 18]]],
    names: { 小李: 'Xiǎo Lǐ', 李老师: 'Lǐ lǎoshī', 同事: 'tóngshì', 同学: 'tóngxué', 店员: 'diànyuán', 张阿姨: 'Zhāng āyí', 李叔叔: 'Lǐ shūshu' },
    males: ['小李', '李叔叔'],
  },
  4: {
    title: 'HSK 4',
    source: 'учебник «新HSK教程 4 · New HSK Course 4» (части A и B)',
    sections: [['Учёба и жильё', [1, 2, 3]], ['Помощь, еда, врач', [4, 5, 6]], ['Работа и отдых', [7, 8, 9]], ['Климат и учёба', [10, 11, 12]], ['Праздники и покупки', [13, 14, 15]], ['Перемены и спорт', [16, 17, 18]], ['Искусство и путешествия', [19, 20]]],
    names: { 旁白: 'pángbái', 老师: 'lǎoshī', 房东: 'fángdōng', 同学: 'tóngxué', 路人: 'lùrén', 邻居: 'línjū', 护士: 'hùshi', 同事: 'tóngshì', 广播员: 'guǎngbōyuán', 值机员: 'zhíjīyuán', 王一飞: 'Wáng Yīfēi' },
    males: ['路人', '同事'],
  },
};

function parse(text) {
  const lessons = [];
  let L = null, T = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [k, ...f] = line.split('|');
    if (k === 'L') {
      L = { n: Number(f[0]), title: f[1], en: f[2], ru: f[3], words: [], texts: [], grammar: [], fill: [], bonus: null };
      lessons.push(L);
      T = null;
    } else if (k === 'W' || k === 'P') {
      const [hz, py, pos, en, ru] = f;
      L.words.push({ hz, py, pos: pos || '', en, ru, ...(k === 'P' ? { proper: true } : {}) });
    } else if (k === 'T') {
      T = { n: Number(f[0]), scene: f[1], lines: [] };
      L.texts.push(T);
    } else if (k === 'D') {
      T.lines.push({ who: f[0], zh: f[1], ...(f[2] ? { en: f[2] } : {}), ru: f[3] });
    } else if (k === 'G') L.grammar.push(f[0]);
    else if (k === 'F') L.fill.push({ q: f[0], a: f[1], opts: f[2].split(',') });
    else if (k === 'X') L.bonus = { zh: f[0], py: f[1], ru: f[2] };
    else throw new Error('Неизвестная строка: ' + line);
  }
  return lessons;
}

/** Слово относится к тексту, где оно впервые встречается (как в учебнике: словарик после каждого текста). */
function assignWords(L) {
  let last = 0;
  for (const w of L.words) {
    let t = L.texts.findIndex((tx) => tx.lines.some((ln) => ln.zh.includes(w.hz) || ln.who.includes(w.hz)));
    if (t < 0) t = last;
    w.text = t + 1;
    last = t;
  }
}

/** Слова уровней ниже n: hsk1.txt … hsk(n-1).txt. */
function prevWords(n) {
  const out = new Map();
  for (let k = 1; k < n; k++) {
    const f = path.join(HERE, `hsk${k}.txt`);
    if (!fs.existsSync(f)) continue;
    for (const L of parse(fs.readFileSync(f, 'utf8'))) for (const w of L.words) if (!out.has(w.hz)) out.set(w.hz, { hz: w.hz, py: w.py, ru: w.ru });
  }
  return [...out.values()];
}

function build(n) {
  const cfg = LEVELS[n];
  const src = path.join(HERE, `hsk${n}.txt`);
  if (!fs.existsSync(src)) { console.log(`HSK ${n}: нет ${path.basename(src)}, пропускаю`); return; }
  const lessons = parse(fs.readFileSync(src, 'utf8'));
  lessons.forEach(assignWords);
  const charsFile = path.join(HERE, `hsk${n}.chars.json`);
  const sections = cfg.sections.length ? cfg.sections : lessons.reduce((a, L, i) => { if (i % 3 === 0) a.push([`Уроки ${L.n}–${Math.min(L.n + 2, lessons.length)}`, []]); a[a.length - 1][1].push(L.n); return a; }, []);
  const course = {
    id: `hsk${n}`,
    title: cfg.title,
    source: cfg.source,
    sections: sections.map(([title, ls]) => ({ title, lessons: ls.filter((x) => x <= lessons.length) })).filter((s) => s.lessons.length),
    names: cfg.names,
    males: cfg.males,
    prev: prevWords(n),
    chars: fs.existsSync(charsFile) ? JSON.parse(fs.readFileSync(charsFile, 'utf8')) : {},
    lessons,
  };
  fs.writeFileSync(OUT(n), JSON.stringify(course));
  const words = lessons.reduce((s, l) => s + l.words.length, 0);
  const lines = lessons.reduce((s, l) => s + l.texts.reduce((a, t) => a + t.lines.length, 0), 0);
  console.log(`HSK ${n}: уроков ${lessons.length}, слов ${words}, реплик ${lines}, слов прошлых уровней ${course.prev.length}`);
}

const arg = Number(process.argv[2]);
for (const n of arg ? [arg] : Object.keys(LEVELS).map(Number)) build(n);
