/*
 * Выбор уровня для английского и китайского и мини-тест, если человек не знает свой уровень.
 * Курс после выбора начинается с нужного места: шаги ниже открыты, но не засчитаны.
 */
import { esc, $, $$, go, shuffle } from './core.js';
import { ic, mascot, confetti } from './bao.js';
import { sfx, haptic } from './fx.js';
import { flag, addCourse } from './topbar.js';
const placeEn = (k) => import('./en.js').then((m) => m.placeAt(k));
const placeHsk = (k) => import('./course.js').then((m) => m.placeAt(k));
const placeEge = (course, k) => import('./ege.js').then((m) => m.placeAt(course, k));

const LEVELS = {
  en: {
    who: 'bird', flag: 'gb', title: 'Какой у вас уровень английского?', place: placeEn,
    items: [
      ['s', 'A0', 'Начинаю с нуля', 'Знаю пару слов или ничего'],
      ['a1', 'A1', 'Знаю основы', 'Могу представиться и рассказать о себе простыми фразами'],
      ['a2', 'A2', 'Объяснюсь в поездке', 'Магазин, дорога, работа, планы на выходные'],
      ['b1', 'B1', 'Уверенно общаюсь', 'Смотрю сериалы с субтитрами, пишу письма'],
      ['b2', 'B2', 'Говорю свободно', 'Спорю, шучу, читаю новости, но ещё ошибаюсь в сложных временах'],
      ['c1', 'C1', 'Почти как носитель', 'Инверсия, эмфаза, официальный стиль и тонкие оттенки смысла'],
    ],
  },
  hsk: {
    who: 'panda', flag: 'cn', title: 'Какой у вас уровень китайского?', place: placeHsk,
    items: [
      ['zero', '0', 'Начинаю с нуля', 'Никогда не учил китайский'],
      ['tones', 'Тоны', 'Знаю пиньинь и тоны', 'Читаю пиньинь и слышу четыре тона'],
      ['half', 'HSK 1', 'Знаю около 70 слов', 'Приветствия, числа, семья, «что это?»'],
      ['hsk1', 'HSK 1+', 'Знаю почти весь HSK 1', 'Начнём с последнего раздела и пробного экзамена'],
      ['hsk2', 'HSK 2', 'Знаю HSK 1', 'Начнём курс HSK 2: прошлое время, сравнения, «因为…所以»'],
      ['hsk3', 'HSK 3', 'Знаю HSK 2', 'Начнём курс HSK 3: 把, 被, длинные диалоги'],
      ['hsk4', 'HSK 4', 'Знаю HSK 3', 'Начнём курс HSK 4: тексты о жизни, учёбе и работе'],
    ],
  },
  hist: {
    who: 'raccoon', flag: 'hist', title: 'Как хорошо вы знаете историю?', place: (k) => placeEge('hist', k),
    items: [
      ['zero', '', 'Начинаю с нуля', 'Начнём с того, как устроен экзамен, и пойдём по эпохам'],
      ['school', '', 'Помню школьный курс', 'Даты и князей знаю, нужно систематизировать и тренировать задания'],
      ['ready', '', 'Готовлюсь давно', 'Весь курс открыт сразу: можно идти в любой блок и решать пробники'],
    ],
  },
  soc: {
    who: 'turtle', flag: 'soc', title: 'Как хорошо вы знаете обществознание?', place: (k) => placeEge('soc', k),
    items: [
      ['zero', '', 'Начинаю с нуля', 'Начнём с того, как устроен экзамен, и пойдём по разделам'],
      ['school', '', 'Помню школьный курс', 'Понятия знаю, нужно разобрать суждения и вторую часть'],
      ['ready', '', 'Готовлюсь давно', 'Весь курс открыт сразу: можно идти в любой раздел и решать пробники'],
    ],
  },
};

/** Значок уровня: столбики сигнала, закрашено по порядку строки (как привычные «полоски» уровня). */
function bars(i, n) {
  const k = Math.max(1, Math.round(((i + 1) / n) * 4));
  return `<svg class="pl-bars" viewBox="0 0 26 22" aria-hidden="true">${[0, 1, 2, 3].map((j) => `<rect x="${j * 7}" y="${16 - j * 5}" width="5" height="${6 + j * 5}" rx="1.5" class="${j < k ? 'on' : ''}"/>`).join('')}</svg>`;
}

/* Мини-тест: по три вопроса на ступень, от простого к сложному. Ступень сдана, если верно два из трёх. */
const TEST = {
  en: [
    { band: 'A1', q: 'Как сказать «Мне двадцать лет»?', a: ['I am twenty years old.', 'I have twenty years.', 'I am twenty years.', 'My age is twenty years old.'] },
    { band: 'A1', q: 'She ___ a doctor.', a: ['is', 'are', 'am', 'be'] },
    { band: 'A1', q: 'Where ___ you live?', a: ['do', 'does', 'are', 'is'] },
    { band: 'A2', q: 'I ___ to London last summer.', a: ['went', 'go', 'have gone', 'was go'] },
    { band: 'A2', q: 'This book is ___ than that one.', a: ['more interesting', 'interestinger', 'most interesting', 'more interestinger'] },
    { band: 'A2', q: 'We ___ dinner when the phone rang.', a: ['were having', 'have', 'are having', 'has had'] },
    { band: 'B1', q: 'If I ___ more time, I would learn Japanese.', a: ['had', 'have', 'will have', 'would have'] },
    { band: 'B1', q: 'She has lived here ___ 2015.', a: ['since', 'for', 'from', 'during'] },
    { band: 'B1', q: 'The bridge ___ in 1890.', a: ['was built', 'built', 'has built', 'is building'] },
    { band: 'B2', q: 'I wish I ___ that. It was a mistake.', a: ["hadn't said", "didn't say", "wouldn't say", "haven't said"] },
    { band: 'B2', q: 'By the time we arrived, the film ___.', a: ['had already started', 'already starts', 'has already started', 'is already starting'] },
    { band: 'B2', q: 'He denied ___ the money.', a: ['taking', 'to take', 'take', 'that he take'] },
    { band: 'C1', q: 'Never ___ such a beautiful view.', a: ['have I seen', 'I have seen', 'I saw', 'did I saw'] },
    { band: 'C1', q: '___ I known, I would have helped.', a: ['Had', 'If', 'Have', 'Should'] },
    { band: 'C1', q: 'What I need ___ a long holiday.', a: ['is', 'it is', 'are', 'that is'] },
  ],
  hsk: [
    { band: 'Пиньинь', q: 'Как читается 你好?', zh: true, a: ['nǐ hǎo', 'nì hào', 'ní hāo', 'nī hǎo'] },
    { band: 'Пиньинь', q: 'Какой тон у слога mā?', a: ['Первый, ровный высокий', 'Второй, восходящий', 'Третий, нисходяще-восходящий', 'Четвёртый, резкий падающий'] },
    { band: 'Пиньинь', q: 'Как пиньинем записать 谢谢 «спасибо»?', zh: true, a: ['xièxie', 'shèshe', 'xiéxie', 'sièsie'] },
    { band: 'HSK 1', q: '我是学生。', zh: true, a: ['Я студент.', 'Я учитель.', 'Он студент.', 'Я учусь в школе.'] },
    { band: 'HSK 1', q: '这是我妈妈。', zh: true, a: ['Это моя мама.', 'Это мой папа.', 'Где моя мама?', 'Моя мама дома.'] },
    { band: 'HSK 1', q: 'Что значит 几?', zh: true, a: ['Сколько (до десяти)', 'Где', 'Кто', 'Почему'] },
    { band: 'HSK 1+', q: '我明天去北京。', zh: true, a: ['Завтра я поеду в Пекин.', 'Вчера я ездил в Пекин.', 'Я живу в Пекине.', 'Мне нравится Пекин.'] },
    { band: 'HSK 1+', q: '你会说汉语吗？', zh: true, a: ['Ты умеешь говорить по-китайски?', 'Ты любишь китайский чай?', 'Ты из Китая?', 'Ты учишь английский?'] },
    { band: 'HSK 1+', q: '我___喝茶。«Я люблю пить чай»', zh: true, a: ['喜欢', '认识', '叫', '住'] },
    { band: 'HSK 2', q: '因为下雨，所以我们没去。', zh: true, a: ['Так как шёл дождь, мы не пошли.', 'Мы пошли, хотя шёл дождь.', 'Если пойдёт дождь, мы не пойдём.', 'Мы не любим дождь.'] },
    { band: 'HSK 2', q: '他比我高。', zh: true, a: ['Он выше меня.', 'Он ниже меня.', 'Он такого же роста, как я.', 'Он старше меня.'] },
    { band: 'HSK 2', q: '我已经吃过饭了。', zh: true, a: ['Я уже поел.', 'Я ещё не ел.', 'Я поем потом.', 'Я ем сейчас.'] },
    { band: 'HSK 3', q: '我把作业做完了。', zh: true, a: ['Я доделал домашнее задание.', 'Я ещё делаю домашнее задание.', 'Я не сделал домашнее задание.', 'Мне задали домашнее задание.'] },
    { band: 'HSK 3', q: '我的自行车被人骑走了。', zh: true, a: ['На моём велосипеде кто-то уехал.', 'Я уехал на велосипеде.', 'Я купил велосипед.', 'Мой велосипед сломался.'] },
    { band: 'HSK 3', q: '虽然下雨了，___他还是来了。', zh: true, a: ['但是', '所以', '因为', '如果'] },
  ],
};
/** Сколько ступеней сдано → с какого уровня начать. */
const RESULT = {
  en: (passed, firstScore) => (passed === 0 ? (firstScore ? 'a1' : 's') : ['a2', 'b1', 'b2', 'c1', 'c1'][passed - 1]),
  hsk: (passed, firstScore) => (passed === 0 ? 'zero' : ['tones', 'half', 'hsk2', 'hsk3', 'hsk4'][passed - 1]),
};

async function start(id, key) {
  addCourse(id);
  const href = await LEVELS[id].place(key);
  go(href);
}

/** Экран выбора уровня: крупные строки, как в онбординге Duolingo. */
export function renderLevel(app, route, id) {
  const L = LEVELS[id];
  const rec = route.query && route.query.get && route.query.get('rec');
  let chosen = rec || '';
  app.innerHTML = `<div class="cz-page pl-page">
    <div class="pl-head">${mascot(L.who, 'happy', 'md')}<p class="cz-bubble-say">${esc(rec ? 'Готово! Я отметил уровень по тесту. Можно выбрать и другой.' : L.title)}</p></div>
    <div class="pl-list" role="radiogroup" aria-label="${esc(L.title)}">
      ${L.items.map(([k, code, t, sub], i) => `<button type="button" class="pl-opt${k === chosen ? ' on' : ''}" role="radio" aria-checked="${k === chosen}" data-k="${k}" style="--i:${i}">
        ${bars(i, L.items.length)}<span class="pl-t"><b>${esc(t)}${code ? ` <span class="pl-code">${esc(code)}</span>` : ''}</b><small>${esc(sub)}</small></span>${k === rec ? '<span class="pl-rec">по тесту</span>' : ''}</button>`).join('')}
    </div>
    ${TEST[id] ? `<a class="pl-test" href="#/level/${id}/test">${ic('target')}<span><b>Не знаю свой уровень</b><small>Мини-тест: ${TEST[id].length} вопросов, пара минут</small></span>${ic('next')}</a>` : ''}
    <div class="pl-foot"><button class="cz-btn" data-go ${chosen ? '' : 'disabled'}>Продолжить</button></div></div>`;
  const goBtn = $('[data-go]', app);
  $$('.pl-opt', app).forEach((b) => (b.onclick = () => {
    chosen = b.dataset.k;
    $$('.pl-opt', app).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    goBtn.disabled = false;
    sfx('tap'); haptic('tap');
  }));
  goBtn.onclick = () => { if (chosen) { goBtn.disabled = true; start(id, chosen); } };
}

/** Мини-тест: ступени по очереди, тест кончается на первой несданной. */
export function renderTest(app, route, id) {
  const qs = TEST[id];
  const bands = [...new Set(qs.map((q) => q.band))];
  let bi = 0, qi = 0, right = 0, passed = 0, firstScore = 0, total = 0;
  const L = LEVELS[id];
  const inBand = () => qs.filter((q) => q.band === bands[bi]);

  const finish = () => {
    const key = RESULT[id](passed, firstScore);
    const item = L.items.find((x) => x[0] === key);
    sfx('combo'); haptic('combo');
    if (passed) confetti();
    app.innerHTML = `<div class="cz-page pl-page pl-done">
      <div class="pl-res">${mascot(L.who, passed ? 'cheer' : 'happy', 'xl')}
        <span class="pl-res-k">Ваш стартовый уровень</span><div class="pl-res-code">${esc(item[1])}</div><h1>${esc(item[2])}</h1><p class="muted">${esc(item[3])}</p></div>
      <div class="pl-foot"><button class="cz-btn" data-go>Начать с этого уровня</button>
        <a class="cz-btn ghost" href="#/level/${id}?rec=${key}">Выбрать другой</a></div></div>`;
    $('[data-go]', app).onclick = (e) => { e.target.disabled = true; start(id, key); };
  };

  const ask = () => {
    const q = inBand()[qi];
    const opts = shuffle(q.a.map((t, i) => ({ t, ok: i === 0 })));
    total++;
    const pct = Math.min(100, ((bi * 3 + qi) / qs.length) * 100);
    app.innerHTML = `<div class="cz-page pl-page pl-q">
      <div class="pl-top"><a class="pl-x" href="#/level/${id}" aria-label="Выйти из теста">${ic('close')}</a>
        <div class="cz-bar" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${Math.max(4, pct)}%"></span></div>
        <span class="pl-band">${flag(L.flag)}${esc(bands[bi])}</span></div>
      <h2 class="pl-qt${q.zh ? ' zh' : ''}">${esc(q.q)}</h2>
      <div class="pl-opts">${opts.map((o, i) => `<button type="button" class="cz-opt pl-ans" data-i="${i}">${esc(o.t)}</button>`).join('')}</div>
      <p class="pl-skip"><button type="button" class="pl-idk" data-idk>Не знаю</button></p></div>`;
    const answer = (i) => {
      const ok = i >= 0 && opts[i].ok;
      $$('.pl-ans', app).forEach((b, k) => { b.disabled = true; if (opts[k].ok) b.classList.add('ok'); else if (k === i) b.classList.add('bad'); });
      sfx(ok ? 'ok' : 'bad'); haptic(ok ? 'ok' : 'bad');
      if (ok) right++;
      setTimeout(next, ok ? 450 : 900);
    };
    $$('.pl-ans', app).forEach((b) => (b.onclick = () => answer(Number(b.dataset.i))));
    $('[data-idk]', app).onclick = () => answer(-1);
  };

  const next = () => {
    qi++;
    if (qi < inBand().length) return ask();
    if (bi === 0) firstScore = right;
    if (right >= 2) passed++;
    else return finish();
    bi++; qi = 0; right = 0;
    if (bi >= bands.length) return finish();
    ask();
  };
  ask();
}
