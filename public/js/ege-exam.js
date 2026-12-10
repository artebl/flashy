/*
 * Экзамен в формате ЕГЭ: полные пробники (обе части) и тренажёр второй части.
 * Материал: /course/ege-exam-hist.json и /course/ege-exam-soc.json (scripts/course/build_exams.js).
 *
 * Первая часть проверяется автоматически, как в ЕГЭ: ответ записывается цифрами или словом,
 * баллы снимаются за ошибки по правилам задания. Вторую часть проверяет сам ученик:
 * после ответа открываются эталон и критерии, ученик отмечает, что у него есть, и получает балл.
 * Первичные баллы переводятся в тестовые по шкале 2026 года.
 */
import { esc, $, $$, toast, shuffle } from './core.js';
import { ic, confetti } from './bao.js';
import { haptic, sfx } from './fx.js';
import { loadMaps, mapBox, wireZoom } from './ege-map.js';

const FILES = { hist: '/course/ege-exam-hist.json', soc: '/course/ege-exam-soc.json' };
const CACHE = {};
const PICS = {}; // изображения заданий 8, 16, 17: имя → { src, w, h, page, name }
async function loadExam(key) {
  if (CACHE[key]) return CACHE[key];
  const r = await fetch(FILES[key]);
  if (!r.ok) throw new Error('Не удалось загрузить экзамен');
  const d = await r.json();
  d.byVar = new Map(d.variants.map((v) => [v.id, v]));
  d.byP2 = new Map(d.part2.map((t) => [t.id, t]));
  Object.assign(PICS, d.images || {});
  if (d.max) MAXP[key] = d.max;
  CACHE[key] = d;
  return d;
}

/**
 * Шкалы перевода первичных баллов в тестовые, ЕГЭ-2026. Шкала 2027 года ещё не опубликована:
 * в истории 2027 года 43 первичных балла, 42 и 43 по шкале 2026 года дают 100.
 */
const SCALE = {
  hist: [0, 4, 8, 12, 16, 20, 24, 28, 32, 34, 36, 38, 40, 42, 44, 45, 47, 49, 51, 53, 55, 57, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 84, 87, 89, 91, 93, 95, 97, 100],
  soc: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 45, 47, 48, 49, 51, 52, 53, 55, 56, 57, 59, 60, 62, 63, 64, 66, 67, 68, 70, 71, 72, 73, 75, 77, 79, 81, 83, 85, 86, 88, 90, 92, 94, 96, 98, 100],
};
const MIN = { hist: { p: 8, t: 32, vuz: 40 }, soc: { p: 21, t: 42, vuz: 45 } };
export const testScore = (key, prim) => SCALE[key][Math.max(0, Math.min(SCALE[key].length - 1, prim))];
const MAXP = { hist: 42, soc: 58 }; // уточняется из файла экзамена (max)

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"'.,;:!?()\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/[^0-9]/g, '');
const balls = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'балл' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'балла' : 'баллов'}`;
const LET = 'АБВГДЕЖЗ';
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many);

/** Разметка: **жирный**, абзацы, «- » списки. */
function md(s) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<i>$1</i>');
  const out = [];
  let list = [];
  const flush = () => { if (list.length) { out.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`); list = []; } };
  for (const line of String(s || '').split('\n')) {
    if (/^\s*-\s+/.test(line)) list.push(line.replace(/^\s*-\s+/, ''));
    else { flush(); if (line.trim()) out.push(`<p>${inline(line)}</p>`); }
  }
  flush();
  return out.join('');
}

/* ================================================================ проверка первой части */
/** Балл за ответ первой части по правилам ЕГЭ. */
export function scoreAuto(t, given) {
  const g = t.kind === 'short' ? norm(given) : digits(given);
  if (!g) return 0;
  if (t.kind === 'short') return t.ans.some((a) => norm(a) === g) ? t.pts : 0;
  if (t.kind === 'order') return g === t.ans ? t.pts : 0;
  if (t.kind === 'multi') {
    // Порядок цифр не важен. Полный балл — всё верно; на балл меньше — один символ не тот, один лишний или одного не хватает.
    const want = new Set(t.ans.split('')), got = new Set(g.split(''));
    let miss = 0, extra = 0;
    for (const x of want) if (!got.has(x)) miss++;
    for (const x of got) if (!want.has(x)) extra++;
    if (!miss && !extra) return t.pts;
    if (t.pts < 2) return 0;
    return miss <= 1 && extra <= 1 ? t.pts - 1 : 0;
  }
  // соответствие и таблица: лишние символы — 0 баллов; каждая неверная позиция снимает балл
  if (g.length > t.ans.length) return 0;
  let err = t.ans.length - g.length;
  for (let i = 0; i < g.length; i++) if (g[i] !== t.ans[i]) err++;
  if (t.kind === 'table' && t.pts === 3) return err === 0 ? 3 : err === 1 ? 2 : err <= 3 ? 1 : 0;
  return Math.max(0, t.pts - err);
}
const ansText = (t) => (t.kind === 'short' ? t.ans[0] : t.ans);

/* ================================================================ отрисовка задания */
/** Диаграмма опроса к заданию 9 по обществознанию: по каждому ответу две полосы — первая и вторая группа. */
function chartHtml(c) {
  const max = Math.max(...c.rows.flatMap((r) => [r[1], r[2]]));
  const bar = (v, k) => `<span class="ex-cb g${k}"><span><i style="width:${(v / max) * 100}%"></i></span><b>${v}</b></span>`;
  return `<figure class="ex-chart" aria-label="Диаграмма: результаты опроса в процентах">
    <figcaption>${c.groups.map((g, k) => `<span class="ex-cleg g${k}">${esc(g)}</span>`).join('')}</figcaption>
    ${c.rows.map((r) => `<div class="ex-crow"><span class="ex-rl">${esc(r[0])}</span><span class="ex-cbars">${bar(r[1], 0)}${bar(r[2], 1)}</span></div>`).join('')}
  </figure>`;
}

/** График спроса и предложения к заданию 21: исходная линия сплошная, новая пунктиром. */
function graphSvg(g) {
  const shift = g[1] === '+' ? 46 : -46, isS = g[0] === 'S';
  const D = 'M70 40 L300 230', S = 'M70 230 L300 40';
  const moved = (d) => d.replace(/(\d+) (\d+)/g, (_, x, y) => `${Number(x) + shift} ${y}`);
  return `<svg class="ex-graph" viewBox="0 0 380 290" role="img" aria-label="График спроса и предложения: ${isS ? 'предложение' : 'спрос'} ${g[1] === '+' ? 'выросло' : 'снизилось'}">
    <path class="ax" d="M50 20 V260 H360"/><text x="34" y="26">P</text><text x="352" y="280">Q</text>
    <path class="ln" d="${D}"/><text x="${isS ? 304 : 304}" y="244">D</text>
    <path class="ln" d="${S}"/><text x="304" y="36">S</text>
    <path class="ln new" d="${moved(isS ? S : D)}"/><text x="${304 + shift}" y="${isS ? 36 : 244}" class="new">${isS ? 'S1' : 'D1'}</text>
  </svg>`;
}

/** Изображение задания. Без сети вместо картинки показываем её словесное описание. */
function picture(id, alt, n) {
  const p = PICS[id];
  if (!p) return alt ? `<p class="ex-img-no">${esc(alt)}</p>` : '';
  const a = alt || p.name || '';
  return `<figure class="ex-img">${n ? `<b class="ex-img-n">${n}</b>` : ''}<img src="${esc(p.src)}" width="${p.w}" height="${p.h}" alt="${esc(a)}" loading="lazy" decoding="async">
    <figcaption><a href="${esc(p.page)}" target="_blank" rel="noopener">Источник: Викисклад</a></figcaption></figure>`;
}
function pictures(t) {
  if (t.imgs) return `<div class="ex-imgs">${t.imgs.map((id, j) => picture(id, '', j + 1)).join('')}</div>`;
  return t.img ? picture(t.img, t.alt) : '';
}
function wirePics(root) {
  for (const img of $$('.ex-img img', root)) img.onerror = () => {
    img.hidden = true;
    img.closest('.ex-img').classList.add('no');
    img.insertAdjacentHTML('afterend', `<p>${esc(img.alt)}</p>`);
  };
}

function taskBody(t, i) {
  let h = `<div class="ex-k"><b>${t.n}</b><span>${t.n <= 0 ? '' : `Задание ${t.n}`} · ${balls(t.pts)}</span></div>`;
  if (t.text) h += `<div class="ex-text">${md(t.text)}</div>`;
  if (t.src) h += `<blockquote class="ex-src">${md(t.src)}${t.srcFrom ? `<cite>${esc(t.srcFrom)}</cite>` : ''}</blockquote>`;
  h += pictures(t);
  if (t.map) h += `<div class="ex-map" data-mapid="${t.map}"></div>`;
  if (t.graph) h += graphSvg(t.graph);
  if (t.chart) h += chartHtml(t.chart);
  if (t.left) {
    h += `<div class="ex-match"><div><h4>${esc(t.leftH || 'Левый столбец')}</h4><ol class="ex-l">${t.left.map((x, j) => `<li><b>${LET[j]})</b> ${esc(x)}</li>`).join('')}</ol></div>
      <div><h4>${esc(t.rightH || 'Правый столбец')}</h4><ol class="ex-r">${t.right.map((x, j) => `<li><b>${j + 1})</b> ${esc(x)}</li>`).join('')}</ol></div></div>`;
  }
  if (t.table) {
    h += `<div class="ex-table-wrap"><table class="ex-table"><thead><tr>${t.table.head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead>
      <tbody>${t.table.rows.map((r) => `<tr>${r.map((c) => `<td>${/^__[А-Е]__$/.test(c) ? `<b class="ex-gap">${c.replace(/_/g, '')}</b>` : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <ol class="ex-r cols">${t.list.map((x, j) => `<li><b>${j + 1})</b> ${esc(x)}</li>`).join('')}</ol>`;
  }
  if (t.opts) h += `<ol class="ex-r">${t.opts.map((x, j) => `<li><b>${j + 1})</b> ${esc(x)}</li>`).join('')}</ol>`;
  if (t.ask) h += `<div class="ex-ask">${md(t.ask)}</div>`;
  if (t.kind === 'open') {
    h += `<textarea class="ex-open" data-a="${i}" rows="6" placeholder="Ваш развёрнутый ответ" aria-label="Ответ на задание ${t.n}"></textarea>`;
  } else {
    const hint = t.kind === 'short' ? 'слово или словосочетание' : t.kind === 'match' || t.kind === 'table' ? 'цифры под буквами' : t.kind === 'order' ? 'цифры в нужном порядке' : 'цифры верных ответов';
    h += `<label class="ex-ans"><span>Ответ:</span><input data-a="${i}" ${t.kind === 'short' ? 'autocapitalize="off"' : 'inputmode="numeric"'} autocomplete="off" spellcheck="false" placeholder="${hint}"></label>`;
  }
  return h;
}

async function mountMaps(root, items) {
  wirePics(root);
  const need = $$('[data-mapid]', root);
  if (!need.length) return;
  const D = await loadMaps();
  for (const el of need) {
    const t = items.find((x) => x.map === el.dataset.mapid);
    const m = D.byId.get(el.dataset.mapid);
    if (m) el.innerHTML = mapBox(m, { ...(t && t.mapOpts ? t.mapOpts : {}) });
  }
  wireZoom(root);
}

/* ================================================================ самопроверка второй части */
function selfCheck(t, answer) {
  return `<div class="ex-sc" data-sc="${t.id || t.n}">
    <div class="ex-sc-mine"><h4>Ваш ответ</h4>${answer ? `<p>${esc(answer).replace(/\n/g, '<br>')}</p>` : '<p class="muted">Ответа нет</p>'}</div>
    <div class="ex-sc-model"><h4>Эталон</h4>${md(t.answer)}</div>
    <h4 class="ex-sc-h">Отметьте, что есть в вашем ответе</h4>
    <div class="ex-sc-list">${t.checks.map((c, j) => `<label class="ex-chk"><input type="checkbox" data-c="${j}" data-p="${c.p}"><span>${md(c.t)}</span>${t.scale ? '' : `<b>+${c.p}</b>`}</label>`).join('')}</div>
    ${t.crit ? `<details class="ex-crit"><summary>Критерии оценивания</summary>${md(t.crit)}</details>` : ''}
    <p class="ex-sc-sum">Ваш балл: <b data-sum>0</b> из ${t.pts}</p></div>`;
}
function wireSelfCheck(root, t, onChange) {
  const marked = () => $$('[data-c]', root).filter((c) => c.checked);
  // scale: перевод числа отмеченных элементов в баллы (критерии ФИПИ «три элемента — 2 балла, два — 1»)
  const sum = () => (t.scale ? t.scale[marked().length] : Math.min(t.pts, marked().reduce((s, c) => s + Number(c.dataset.p), 0)));
  $$('[data-c]', root).forEach((c) => (c.onchange = () => { const v = sum(); $('[data-sum]', root).textContent = v; onChange(v); }));
  return sum;
}

/* ================================================================ страницы */
const draftKey = (key, vid) => `flashy-ege-exam-${key}-${vid}`;
const examStore = (p) => (p.exams = p.exams || {});

export async function renderExamHub(app, key, head, ctx) {
  const D = await loadExam(key);
  const p = ctx.load();
  const ex = examStore(p);
  const groups = new Map();
  for (const t of D.part2) { if (!groups.has(t.n)) groups.set(t.n, []); groups.get(t.n).push(t); }
  const m = MIN[key];
  app.innerHTML = `${head}
    <section class="ex-hero"><h1>Пробники в формате ЕГЭ</h1>
      <p>${esc(D.format)}</p>
      <ul class="ex-facts"><li>${ic('clock')}<span><b>${D.minutes} минут</b> на весь вариант</span></li><li>${ic('target')}<span><b>${MAXP[key]} первичных</b> = 100 тестовых</span></li>
        <li>${ic('flag')}<span>Минимум: <b>${m.t}</b> тестовых (${m.p} первичных), для вуза не ниже <b>${m.vuz}</b></span></li></ul></section>
    <a class="exb-cta" href="#/ege/${key}/exam/build"><span class="exb-cta-ic">${ic('layers')}</span><span><b>Собрать свой вариант</b><small>Выберите номера: например, все задания 8 или по пять заданий 1 и 7</small></span>${ic('next')}</a>
    <h2 class="ex-h2">Полные варианты</h2>
    <div class="ex-vars">${D.variants.map((v) => { const r = ex[v.id]; return `<a class="ex-var" href="#/ege/${key}/exam/${v.id}">
      <span class="ex-var-n">${esc(v.short || v.id)}</span><span class="ex-var-t"><b>${esc(v.title)}</b><small>${esc(v.sub || '')}</small>
      ${r ? `<small class="ex-var-r">Лучший результат: ${r.best} первичных, ${testScore(key, r.best)} тестовых</small>` : ''}</span>${ic('next')}</a>`; }).join('')}</div>
    <h2 class="ex-h2">Тренажёр второй части</h2>
    <p class="ex-note">Каждое задание с эталоном и критериями. Пишите ответ полностью, как на экзамене, потом сверяйтесь.</p>
    ${[...groups.entries()].sort((a, b) => a[0] - b[0]).map(([n, ts]) => `<details class="eg-acc ex-p2"><summary><span class="eg-acc-n">${n}</span>
      <span class="eg-acc-t"><b>${esc(D.p2names[n] || `Задание ${n}`)}</b><small>${ts.length} заданий · до ${ts[0].pts} ${ts[0].pts === 1 ? 'балла' : 'баллов'}${ts.filter((t) => (p.p2 || {})[t.id] != null).length ? ` · решено ${ts.filter((t) => (p.p2 || {})[t.id] != null).length}` : ''}</small></span>
      <span class="eg-acc-ar" aria-hidden="true">${ic('next')}</span></summary><div class="eg-acc-body"><ul class="ex-p2-list">${ts.map((t) => `<li><a href="#/ege/${key}/exam/p2/${t.id}"><span>${esc(t.title)}</span>${(p.p2 || {})[t.id] != null ? `<b>${p.p2[t.id]}/${t.pts}</b>` : ''}${ic('next')}</a></li>`).join('')}</ul></div></details>`).join('')}
    <p class="cz-foot-note">${key === 'hist' ? 'Формат ЕГЭ-2027 (22 задания, 43 балла) сверен со сборником ФИПИ «ЕГЭ-2027. История. 30 вариантов» под ред. И.А. Артасова. Задания составлены для Flashy и не повторяют задания сборника. Шкала перевода баллов 2027 года ещё не опубликована, используется шкала 2026 года.' : 'Формат ЕГЭ-2027 (25 заданий, 58 баллов) сверен со сборником ФИПИ «ЕГЭ-2027. Обществознание. 30 вариантов» О.А. Котовой и Т.Е. Лисковой. Задания составлены для Flashy и не повторяют задания сборника. Шкала перевода баллов 2027 года ещё не опубликована, используется шкала 2026 года.'}</p>`;
}

/** Одно задание второй части: ответ, эталон, самопроверка. */
export async function renderP2(app, key, head, id, ctx) {
  const D = await loadExam(key);
  const t = D.byP2.get(id);
  if (!t) { app.innerHTML = `${head}<p class="eg-empty">Задание не найдено.</p>`; return; }
  const same = D.part2.filter((x) => x.n === t.n);
  const next = same[(same.indexOf(t) + 1) % same.length];
  app.innerHTML = `${head}<a class="egm-back" href="#/ege/${key}/exam">${ic('back')} Все задания</a>
    <article class="ex-task open">${taskBody(t, 0)}</article>
    <div class="ex-actions"><button class="cz-btn" data-show>Проверить по эталону</button></div><div data-check></div>`;
  await mountMaps(app, [t]);
  const ta = $('textarea', app);
  const dk = `flashy-ege-p2-${key}-${id}`;
  try { ta.value = sessionStorage.getItem(dk) || ''; } catch { /* ignore */ }
  ta.oninput = () => { try { sessionStorage.setItem(dk, ta.value); } catch { /* ignore */ } };
  $('[data-show]', app).onclick = () => {
    $('[data-show]', app).hidden = true;
    ta.readOnly = true;
    const host = $('[data-check]', app);
    host.innerHTML = selfCheck(t, ta.value.trim()) + `<div class="ex-actions"><button class="cz-btn" data-save>Сохранить результат</button>${next !== t ? `<a class="cz-btn ghost" href="#/ege/${key}/exam/p2/${next.id}">Следующее задание ${t.n}</a>` : ''}</div>`;
    let v = 0;
    wireSelfCheck(host, t, (x) => (v = x));
    host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('[data-save]', host).onclick = () => {
      const p = ctx.load();
      p.p2 = p.p2 || {};
      p.p2[id] = Math.max(v, p.p2[id] || 0);
      ctx.finish(p, 5);
      try { sessionStorage.removeItem(dk); } catch { /* ignore */ }
      toast(`Записано: ${balls(v)} из ${t.pts}. +5 XP`);
      $('[data-save]', host).disabled = true;
    };
  };
}

/** Полный вариант: все задания на одной странице, таймер, затем проверка и итог. */
export async function renderVariant(app, key, head, vid, ctx) {
  const D = await loadExam(key);
  let V = D.byVar.get(vid);
  if (vid === 'custom') { try { V = JSON.parse(localStorage.getItem(customKey(key)) || 'null'); } catch { V = null; } }
  if (!V || !V.tasks || !V.tasks.length) { app.innerHTML = `${head}<p class="eg-empty">Вариант не найден. <a href="#/ege/${key}/exam/build">Собрать свой</a></p>`; return; }
  const minutes = V.minutes || D.minutes;
  let draft = {};
  try { draft = JSON.parse(localStorage.getItem(draftKey(key, vid)) || '{}'); } catch { draft = {}; }
  if (!draft.start) draft = { start: Date.now(), a: {} };
  const saveDraft = () => { try { localStorage.setItem(draftKey(key, vid), JSON.stringify(draft)); } catch { /* ignore */ } };
  saveDraft();
  const part1 = V.tasks.filter((t) => t.kind !== 'open'), part2 = V.tasks.filter((t) => t.kind === 'open');
  app.innerHTML = `${head}
    <div class="ex-bar"><a class="cz-icon-btn" href="#/ege/${key}/exam${V.custom ? '/build' : ''}" aria-label="${V.custom ? 'К выбору заданий' : 'К списку вариантов'}">${ic('close')}</a>
      <b>${esc(V.title)}</b><span class="ex-timer" data-timer aria-live="off"></span><button class="cz-btn small" data-finish>Завершить</button></div>
    <p class="ex-note">${V.custom ? `${V.tasks.length} ${plural(V.tasks.length, 'задание', 'задания', 'заданий')} · ${minutes} мин. Ответы сохраняются, можно вернуться позже.` : esc(D.howto)}</p>
    ${part1.length ? `<h2 class="ex-part">Часть 1</h2>
    ${part1.map((t) => `<article class="ex-task" id="t${V.tasks.indexOf(t)}">${taskBody(t, V.tasks.indexOf(t))}</article>`).join('')}` : ''}
    ${part2.length ? `<h2 class="ex-part">Часть 2</h2><p class="ex-note">Ответы на задания второй части пишите развёрнуто. После завершения откроются эталоны и критерии для самопроверки.</p>
    ${part2.map((t) => `<article class="ex-task open" id="t${V.tasks.indexOf(t)}">${taskBody(t, V.tasks.indexOf(t))}</article>`).join('')}` : ''}
    <div class="ex-actions"><button class="cz-btn" data-finish>Завершить и проверить</button></div>`;
  await mountMaps(app, V.tasks);
  $$('[data-a]', app).forEach((el) => {
    el.value = draft.a[el.dataset.a] || '';
    el.oninput = () => { draft.a[el.dataset.a] = el.value; saveDraft(); };
  });
  const timer = $('[data-timer]', app);
  const tick = () => {
    if (!timer.isConnected) { clearInterval(iv); return; }
    const left = minutes * 60 - Math.floor((Date.now() - draft.start) / 1000);
    const a = Math.abs(left);
    timer.textContent = `${left < 0 ? '−' : ''}${Math.floor(a / 3600)}:${String(Math.floor((a % 3600) / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
    timer.classList.toggle('late', left < 0);
  };
  const iv = setInterval(tick, 1000);
  tick();
  $$('[data-finish]', app).forEach((b) => (b.onclick = () => {
    const empty = V.tasks.filter((t, i) => !String(draft.a[i] || '').trim()).length;
    if (empty && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Без ответа: ${empty}. Всё равно завершить`; return; }
    clearInterval(iv);
    review(app, key, head, V, draft, ctx);
  }));
}

function review(app, key, head, V, draft, ctx) {
  const auto = V.tasks.map((t, i) => (t.kind === 'open' ? null : scoreAuto(t, draft.a[i])));
  const self = {};
  const p2 = V.tasks.filter((t) => t.kind === 'open');
  const minutes = Math.round((Date.now() - draft.start) / 60000);
  app.innerHTML = `${head}
    <h1 class="ex-res-h">Проверка: ${esc(V.title)}</h1>
    <p class="ex-note">Первая часть проверена автоматически. Ниже вторая часть: сравните свой ответ с эталоном и честно отметьте, что в нём есть. Экзаменатор засчитывает только конкретные факты, без общих рассуждений.</p>
    <div class="ex-p1-res">${V.tasks.map((t, i) => (t.kind === 'open' ? '' : `<div class="ex-p1-i ${auto[i] === t.pts ? 'ok' : auto[i] ? 'part' : 'bad'}"><b>${t.n}</b><span>${auto[i]}/${t.pts}</span></div>`)).join('')}</div>
    <details class="ex-crit"><summary>Ответы первой части</summary><ol class="ex-keys">${V.tasks.map((t, i) => (t.kind === 'open' ? '' : `<li><b>${t.n}.</b> Верно: <code>${esc(ansText(t))}</code> · ваш ответ: <code>${esc(draft.a[i] || '—')}</code>${t.why ? `<small>${esc(t.why)}</small>` : ''}</li>`)).join('')}</ol></details>
    ${p2.map((t) => `<article class="ex-task open"><div class="ex-k"><b>${t.n}</b><span>Задание ${t.n} · ${balls(t.pts)}</span></div>${pictures(t)}${t.ask ? `<div class="ex-ask">${md(t.ask)}</div>` : ''}${selfCheck(t, String(draft.a[V.tasks.indexOf(t)] || '').trim())}</article>`).join('')}
    <div class="ex-actions"><button class="cz-btn" data-total>Подсчитать итог</button></div>`;
  wirePics(app);
  p2.forEach((t) => wireSelfCheck($(`[data-sc="${t.id || t.n}"]`, app), t, (v) => (self[V.tasks.indexOf(t)] = v)));
  $('[data-total]', app).onclick = () => {
    const prim = auto.reduce((s, x) => s + (x || 0), 0) + Object.values(self).reduce((s, x) => s + x, 0);
    const p1 = auto.reduce((s, x) => s + (x || 0), 0);
    if (V.custom) return customResult(app, key, head, V, prim, p1, minutes, ctx);
    const ts = testScore(key, prim);
    const p = ctx.load();
    const ex = examStore(p);
    const r = ex[V.id] || { best: 0, tries: 0 };
    ex[V.id] = { best: Math.max(r.best, prim), last: prim, tries: (r.tries || 0) + 1, at: Date.now() };
    ctx.finish(p, 50);
    try { localStorage.removeItem(draftKey(key, V.id)); } catch { /* ignore */ }
    const m = MIN[key];
    const verdict = ts >= 90 ? 'Это уровень 90+. Держите темп и решайте варианты регулярно.' : ts >= 70 ? 'Хороший результат. Добирайте баллы на второй части: причины, аргументы, сравнение.' : ts >= m.vuz ? 'Порог для вуза пройден. Повторите слабые блоки в справочнике и решите ещё вариант.' : 'Пока ниже порога для вуза. Пройдите уроки блоков, где были ошибки, и вернитесь к варианту.';
    if (ts >= 70) { confetti(); sfx('win'); } else sfx('celebrate');
    haptic('ok');
    app.innerHTML = `${head}<section class="ex-result">
      <p class="ex-k2">Итог варианта</p><div class="ex-score"><b>${ts}</b><span>тестовых баллов</span></div>
      <p class="ex-prim">${prim} из ${MAXP[key]} первичных · часть 1: ${p1} · часть 2: ${prim - p1} · время: ${minutes} мин</p>
      <div class="ex-meter" role="img" aria-label="${ts} из 100"><span style="width:${ts}%"></span><i style="left:${m.t}%" title="Минимум ${m.t}"></i><i style="left:${m.vuz}%" title="Для вуза ${m.vuz}"></i></div>
      <p>${esc(verdict)}</p>
      <div class="ex-actions"><a class="cz-btn" href="#/ege/${key}/exam">К вариантам</a><a class="cz-btn ghost" href="#/ege/${key}/exam/${V.id}">Решить заново</a></div>
      <p class="muted">+50 XP за полный вариант</p></section>`;
  };
}

/* ================================================================ свой вариант из банка заданий */
/*
 * Ученик собирает тренировку из заданий по номерам КИМ: например, все задания 8, пять заданий 1
 * и шесть заданий 7. Банк номера: задания из полных вариантов, задания второй части и задания,
 * собранные из фактов курса в том же формате (номера 1, 2, 7 по истории; суждения по обществознанию).
 * Задания из фактов строятся с постоянным зерном, поэтому «все задания 1» каждый раз одни и те же.
 */
const NAMES = {
  hist: { 1: 'События и годы', 2: 'Хронология событий', 3: 'Процессы и факты', 4: 'Таблица', 5: 'События и участники',
    6: 'Исторический источник', 7: 'Памятники культуры', 8: 'Изображение: марка, плакат, медаль', 9: 'Карта или схема (задания 9–12)' },
  soc: { 1: 'Два лишних термина', 2: 'Суждения: человек и общество', 3: 'Соответствие: человек и общество', 4: 'Человек и общество: выбор из списка', 5: 'Суждения: экономика',
    6: 'Соответствие: экономика', 7: 'Экономика: ситуация', 8: 'Суждения: социальные отношения', 9: 'Диаграмма опроса', 10: 'Суждения: политика',
    11: 'Политика: ситуация', 12: 'Конституция: права и основы строя', 13: 'Федерация и органы власти', 14: 'Суждения: право', 15: 'Соответствие: право', 16: 'Право: ситуация' },
};
const COURSE_FILES = { hist: '/course/ege-history.json', soc: '/course/ege-social.json' };
const BANKS = {};

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const sh = (arr, r) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const yr = (y) => (/^\d{3,4}$/.test(String(y)) ? Number(y) : null);

/** Задания из фактов курса в формате КИМ. */
function generated(key, C) {
  const out = [];
  const units = C.blocks.flatMap((b) => b.units.map((u) => ({ ...u, block: b.n })));
  if (key === 'hist') {
    const good = (us) => uniqBy(us.flatMap((u) => u.dates || []).filter((d) => yr(d.y) && d.ev), (d) => d.y);
    const isWorld = (u) => u.block === C.blocks[C.blocks.length - 1].n;
    const dates = good(units.filter((u) => !isWorld(u))), world = good(units.filter(isWorld));
    const culture = uniqBy(units.flatMap((u) => u.culture || []).filter((c) => c.name && c.info), (c) => c.name);
    for (let k = 0; k < 30; k++) {
      const r = seeded(1000 + k);
      const pick = sh(dates, r).slice(0, 6);
      const left = pick.slice(0, 4), right = sh(pick.map((d) => d.y), r);
      out.push({ n: 1, ref: `g1-${k}`, t: { n: 1, pts: 2, kind: 'match', text: 'Установите соответствие между событиями и годами: к каждой позиции первого столбца подберите позицию второго.',
        leftH: 'События', rightH: 'Годы', left: left.map((d) => d.ev), right, ans: left.map((d) => right.indexOf(d.y) + 1).join('') } });
    }
    for (let k = 0; k < 30; k++) {
      const r = seeded(2000 + k);
      // как в КИМ-2027: одно из трёх событий из всеобщей истории
      const w = world[Math.floor(r() * world.length)];
      const pick = sh([...sh(dates.filter((d) => !w || d.y !== w.y), r).slice(0, w ? 2 : 3), ...(w ? [w] : [])], r);
      out.push({ n: 2, ref: `g2-${k}`, t: { n: 2, pts: 1, kind: 'order', text: 'Расположите в хронологической последовательности события. Запишите цифры в правильном порядке.',
        opts: pick.map((d) => d.ev), ans: pick.map((d, i) => [yr(d.y), i + 1]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('') } });
    }
    for (let k = 0; k < 20 && culture.length >= 6; k++) {
      const r = seeded(7000 + k);
      const pick = sh(culture, r).slice(0, 6);
      const left = pick.slice(0, 4), right = sh(pick.map((c) => c.info), r);
      out.push({ n: 7, ref: `g7-${k}`, t: { n: 7, pts: 2, kind: 'match', text: 'Установите соответствие между памятниками культуры и их характеристиками.',
        leftH: 'Памятники', rightH: 'Характеристики', left: left.map((c) => c.name), right, ans: left.map((c) => right.indexOf(c.info) + 1).join('') } });
    }
  } else {
    // Суждения по блокам (формат 2027): человек и общество → 2, экономика → 5, социальные отношения → 8, политика → 10, право → 14.
    const NUM = { 1: 2, 2: 5, 3: 8, 4: 10, 5: 14 };
    const TOPIC = { 1: 'о человеке и обществе', 2: 'об экономике', 3: 'о социальных отношениях', 4: 'о политике', 5: 'о праве' };
    for (const [b, n] of Object.entries(NUM)) {
      const judg = units.filter((u) => u.block === Number(b)).flatMap((u) => u.judg || []);
      const yes = judg.filter((j) => j.ok), no = judg.filter((j) => !j.ok);
      if (yes.length < 4 || no.length < 3) continue;
      for (let k = 0; k < 15; k++) {
        const r = seeded(n * 100 + k);
        const nYes = 2 + Math.floor(r() * 2);
        const opts = sh([...sh(yes, r).slice(0, nYes), ...sh(no, r).slice(0, 5 - nYes)], r);
        out.push({ n, ref: `g${n}-${k}`, t: { n, pts: 2, kind: 'multi', text: `Выберите верные суждения ${TOPIC[b]} и запишите цифры, под которыми они указаны.`,
          opts: opts.map((j) => j.s), ans: opts.map((j, i) => (j.ok ? i + 1 : 0)).filter(Boolean).join('') } });
      }
    }
  }
  return out;
}
function uniqBy(arr, f) { const s = new Set(); return arr.filter((x) => { const k = f(x); if (s.has(k)) return false; s.add(k); return true; }); }

/** Задания 9–12 по каждой схеме атласа: три объекта по описанию и суждения к схеме. Подписи на схеме скрыты. */
async function mapGroups() {
  const M = await loadMaps().catch(() => ({ maps: [] }));
  const out = [];
  for (const m of M.maps) {
    const named = m.places.filter((p) => p.note && !m.places.some((q) => q !== p && q.n === p.n));
    if (named.length < 3 || !m.judg || m.judg.length < 5) continue;
    const r = seeded(9000 + out.length);
    const [a, b, c] = sh(named, r);
    const opts = sh(m.judg, r);
    const ask = (p) => `Назовите объект (город, место сражения), обозначенный на схеме, с которым связано: «${p.note}».`;
    out.push({ ref: `map-${m.id}`, tasks: [
      { n: 9, pts: 1, kind: 'short', text: `Рассмотрите схему «${m.title}» и выполните задания 9–12. Подписи городов на схеме скрыты.`, map: m.id, mapOpts: { labels: false }, ask: ask(c), ans: [c.n] },
      { n: 10, pts: 1, kind: 'short', ask: ask(a), ans: [a.n] },
      { n: 11, pts: 1, kind: 'short', ask: ask(b), ans: [b.n] },
      { n: 12, pts: 2, kind: 'multi', text: 'Какие суждения, относящиеся к схеме, являются верными? Запишите цифры, под которыми они указаны.', opts: opts.map((j) => j.s), ans: opts.map((j, i) => (j.ok ? String(i + 1) : '')).join('') },
    ] });
  }
  return out;
}

/** Банк по номерам: Map номер → [{ ref, tasks }]. Схема 9–12 по истории идёт одним блоком. */
async function bank(key) {
  if (BANKS[key]) return BANKS[key];
  const D = await loadExam(key);
  const C = await fetch(COURSE_FILES[key]).then((r) => (r.ok ? r.json() : { blocks: [] })).catch(() => ({ blocks: [] }));
  const B = new Map();
  const add = (n, ref, tasks) => { if (!B.has(n)) B.set(n, []); B.get(n).push({ ref, tasks }); };
  for (const V of D.variants) {
    const byN = new Map(V.tasks.map((t) => [t.n, t]));
    for (const t of V.tasks) {
      if (t.kind === 'open') continue;
      if (key === 'hist' && t.n >= 9 && t.n <= 12) {
        if (t.n === 9) add(9, `${V.id}-map`, [9, 10, 11, 12].map((n) => byN.get(n)).filter(Boolean));
        continue;
      }
      add(t.n, `${V.id}-${t.n}`, [t]);
    }
  }
  for (const t of D.part2) {
    let task = t;
    // Задание 16 по истории опирается на изображение из задания 15 того же варианта.
    const m = /^(v\d+)-16$/.exec(t.id || '');
    if (key === 'hist' && m) { const t15 = D.byP2.get(`${m[1]}-15`); if (t15 && t15.text && !t.src) task = { ...t, src: t15.text }; }
    add(t.n, `p2:${t.id}`, [task]);
  }
  for (const t of D.bank1 || []) add(t.n, `b:${t.id}`, [t]);
  for (const g of generated(key, C)) add(g.n, g.ref, [g.t]);
  if (key === 'hist') for (const grp of await mapGroups()) add(9, grp.ref, grp.tasks);
  BANKS[key] = B;
  return B;
}
const customKey = (key) => `flashy-ege-custom-${key}`;
const picksKey = (key) => `flashy-ege-picks-${key}`;

/** Конструктор: номера заданий и сколько взять каждого. */
export async function renderBuilder(app, key, head) {
  const [D, B] = await Promise.all([loadExam(key), bank(key)]);
  let picks = {};
  try { picks = JSON.parse(localStorage.getItem(picksKey(key)) || '{}'); } catch { picks = {}; }
  const nums = [...B.keys()].sort((a, b) => a - b);
  const name = (n) => (NAMES[key][n] || D.p2names[n] || `Задание ${n}`);
  const row = (n) => {
    const max = B.get(n).length, c = Math.min(picks[n] || 0, max);
    return `<div class="exb-row${c ? ' on' : ''}" data-n="${n}"><span class="exb-n">${n === 9 && key === 'hist' ? '9–12' : n}</span>
      <span class="exb-t"><b>${esc(name(n))}</b><small>в банке ${max} · <button type="button" class="exb-all" data-all>${c === max ? 'убрать все' : 'взять все'}</button></small></span>
      <span class="exb-step"><button type="button" data-d="-1" aria-label="Меньше заданий ${n}" ${c ? '' : 'disabled'}>−</button><b aria-live="polite">${c}</b><button type="button" data-d="1" aria-label="Больше заданий ${n}" ${c >= max ? 'disabled' : ''}>+</button></span></div>`;
  };
  const total = () => nums.reduce((s, n) => s + Math.min(picks[n] || 0, B.get(n).length) * (n === 9 && key === 'hist' ? 4 : 1), 0);
  const draw = () => {
    const p1 = nums.filter((n) => B.get(n)[0].tasks[0].kind !== 'open'), p2 = nums.filter((n) => B.get(n)[0].tasks[0].kind === 'open');
    app.innerHTML = `${head}<a class="egm-back" href="#/ege/${key}/exam">${ic('back')} Пробники</a>
      <div class="exb-head"><h1>Свой вариант</h1>
        <div class="fc-seg" role="tablist" aria-label="Предмет"><a role="tab" href="#/ege/hist/exam/build" aria-selected="${key === 'hist'}">История</a><a role="tab" href="#/ege/soc/exam/build" aria-selected="${key === 'soc'}">Обществознание</a></div></div>
      <p class="ex-note">Выберите номера заданий и сколько взять каждого.</p>
      <div class="exb-quick"><button type="button" class="exb-chip" data-full>По одному каждого</button>${total() ? '<button type="button" class="exb-chip" data-clear>Сбросить</button>' : ''}</div>
      <h2 class="ex-part">Часть 1</h2><div class="exb-list">${p1.map(row).join('')}</div>
      <h2 class="ex-part">Часть 2</h2><div class="exb-list">${p2.map(row).join('')}</div>
      <div class="pl-foot"><button class="cz-btn" data-start ${total() ? '' : 'disabled'}>${total() ? `Начать · ${total()} ${plural(total(), 'задание', 'задания', 'заданий')}` : 'Выберите задания'}</button></div>`;
    const set = (n, v) => { picks[n] = Math.max(0, Math.min(B.get(n).length, v)); if (!picks[n]) delete picks[n]; try { localStorage.setItem(picksKey(key), JSON.stringify(picks)); } catch { /* ignore */ } draw(); };
    $$('.exb-row', app).forEach((r) => {
      const n = Number(r.dataset.n);
      $$('[data-d]', r).forEach((b) => (b.onclick = () => { set(n, (picks[n] || 0) + Number(b.dataset.d)); haptic('tap'); }));
      $('[data-all]', r).onclick = () => { set(n, (picks[n] || 0) === B.get(n).length ? 0 : B.get(n).length); haptic('tap'); };
    });
    $('[data-full]', app).onclick = () => { picks = Object.fromEntries(nums.map((n) => [n, 1])); set(nums[0], 1); };
    if ($('[data-clear]', app)) $('[data-clear]', app).onclick = () => { picks = {}; set(nums[0], 0); };
    $('[data-start]', app).onclick = () => {
      const tasks = [];
      for (const n of nums) {
        const c = Math.min(picks[n] || 0, B.get(n).length);
        if (c) tasks.push(...shuffle(B.get(n)).slice(0, c).flatMap((x) => x.tasks));
      }
      const full = D.variants[0].tasks.length;
      const V = { id: 'custom', custom: true, title: 'Свой вариант', minutes: Math.max(10, Math.round((D.minutes * tasks.length) / full / 5) * 5), tasks };
      try { localStorage.setItem(customKey(key), JSON.stringify(V)); localStorage.removeItem(draftKey(key, 'custom')); } catch { /* ignore */ }
      location.hash = `#/ege/${key}/exam/custom`;
    };
  };
  draw();
}

/** Итог своего варианта: баллы по номерам, без перевода в тестовые (шкала рассчитана на полный вариант). */
function customResult(app, key, head, V, prim, p1, minutes, ctx) {
  const max = V.tasks.reduce((s, t) => s + t.pts, 0);
  const pct = max ? Math.round((prim / max) * 100) : 0;
  const xp = Math.min(50, 5 * V.tasks.length);
  const p = ctx.load();
  ctx.finish(p, xp);
  try { localStorage.removeItem(draftKey(key, 'custom')); } catch { /* ignore */ }
  if (pct >= 80) { confetti(); sfx('win'); } else sfx('celebrate');
  haptic('ok');
  app.innerHTML = `${head}<section class="ex-result">
    <p class="ex-k2">Свой вариант</p><div class="ex-score"><b>${prim}<small>/${max}</small></b><span>первичных баллов</span></div>
    <p class="ex-prim">${pct}% · часть 1: ${p1} · часть 2: ${prim - p1} · время: ${minutes} мин</p>
    <div class="ex-meter" role="img" aria-label="${pct}%"><span style="width:${pct}%"></span></div>
    <p>${esc(pct >= 80 ? 'Эти номера у вас получаются. Добавьте в следующий вариант те, что даются труднее.' : pct >= 50 ? 'Половина пути. Повторите номера с ошибками и соберите их ещё раз.' : 'Пока сложно. Разберите ответы и пройдите уроки по этим темам в курсе.')}</p>
    <div class="ex-actions"><a class="cz-btn" href="#/ege/${key}/exam/build">Собрать новый</a><a class="cz-btn ghost" href="#/ege/${key}/exam/custom">Решить заново</a></div>
    <p class="muted">+${xp} XP</p></section>`;
}
