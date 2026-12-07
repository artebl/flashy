/*
 * Экзамен в формате ЕГЭ: полные пробники (обе части) и тренажёр второй части.
 * Материал: /course/ege-exam-hist.json и /course/ege-exam-soc.json (scripts/course/build_exams.js).
 *
 * Первая часть проверяется автоматически, как в ЕГЭ: ответ записывается цифрами или словом,
 * баллы снимаются за ошибки по правилам задания. Вторую часть проверяет сам ученик:
 * после ответа открываются эталон и критерии, ученик отмечает, что у него есть, и получает балл.
 * Первичные баллы переводятся в тестовые по шкале 2026 года.
 */
import { esc, $, $$, toast } from './core.js';
import { ic, confetti } from './bao.js';
import { haptic, sfx } from './fx.js';
import { loadMaps, mapBox, wireZoom } from './ege-map.js';

const FILES = { hist: '/course/ege-exam-hist.json', soc: '/course/ege-exam-soc.json' };
const CACHE = {};
async function loadExam(key) {
  if (CACHE[key]) return CACHE[key];
  const r = await fetch(FILES[key]);
  if (!r.ok) throw new Error('Не удалось загрузить экзамен');
  const d = await r.json();
  d.byVar = new Map(d.variants.map((v) => [v.id, v]));
  d.byP2 = new Map(d.part2.map((t) => [t.id, t]));
  CACHE[key] = d;
  return d;
}

/** Шкалы перевода первичных баллов в тестовые, ЕГЭ-2026. */
const SCALE = {
  hist: [0, 4, 8, 12, 16, 20, 24, 28, 32, 34, 36, 38, 40, 42, 44, 45, 47, 49, 51, 53, 55, 57, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 84, 87, 89, 91, 93, 95, 97, 100],
  soc: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 45, 47, 48, 49, 51, 52, 53, 55, 56, 57, 59, 60, 62, 63, 64, 66, 67, 68, 70, 71, 72, 73, 75, 77, 79, 81, 83, 85, 86, 88, 90, 92, 94, 96, 98, 100],
};
const MIN = { hist: { p: 8, t: 32, vuz: 40 }, soc: { p: 21, t: 42, vuz: 45 } };
export const testScore = (key, prim) => SCALE[key][Math.max(0, Math.min(SCALE[key].length - 1, prim))];
const MAXP = { hist: 42, soc: 58 };

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"'.,;:!?()\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/[^0-9]/g, '');
const balls = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'балл' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'балла' : 'баллов'}`;
const LET = 'АБВГДЕЖЗ';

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
    const want = new Set(t.ans.split('')), got = new Set(g.split(''));
    let err = 0;
    for (const x of want) if (!got.has(x)) err++;
    for (const x of got) if (!want.has(x)) err++;
    return Math.max(0, t.pts - err * (t.pts > 1 ? 1 : t.pts));
  }
  // соответствие и таблица: ошибка в позиции снимает балл
  let err = Math.abs(g.length - t.ans.length);
  for (let i = 0; i < Math.min(g.length, t.ans.length); i++) if (g[i] !== t.ans[i]) err++;
  return Math.max(0, t.pts - err);
}
const ansText = (t) => (t.kind === 'short' ? t.ans[0] : t.ans);

/* ================================================================ отрисовка задания */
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

function taskBody(t, i) {
  let h = `<div class="ex-k"><b>${t.n}</b><span>${t.n <= 0 ? '' : `Задание ${t.n}`} · ${balls(t.pts)}</span></div>`;
  if (t.text) h += `<div class="ex-text">${md(t.text)}</div>`;
  if (t.src) h += `<blockquote class="ex-src">${md(t.src)}${t.srcFrom ? `<cite>${esc(t.srcFrom)}</cite>` : ''}</blockquote>`;
  if (t.map) h += `<div class="ex-map" data-mapid="${t.map}"></div>`;
  if (t.graph) h += graphSvg(t.graph);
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
    <div class="ex-sc-list">${t.checks.map((c, j) => `<label class="ex-chk"><input type="checkbox" data-c="${j}" data-p="${c.p}"><span>${md(c.t)}</span><b>+${c.p}</b></label>`).join('')}</div>
    ${t.crit ? `<details class="ex-crit"><summary>Критерии оценивания</summary>${md(t.crit)}</details>` : ''}
    <p class="ex-sc-sum">Ваш балл: <b data-sum>0</b> из ${t.pts}</p></div>`;
}
function wireSelfCheck(root, t, onChange) {
  const sum = () => Math.min(t.pts, $$('[data-c]', root).filter((c) => c.checked).reduce((s, c) => s + Number(c.dataset.p), 0));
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
    <h2 class="ex-h2">Полные варианты</h2>
    <div class="ex-vars">${D.variants.map((v) => { const r = ex[v.id]; return `<a class="ex-var" href="#/ege/${key}/exam/${v.id}">
      <span class="ex-var-n">${esc(v.short || v.id)}</span><span class="ex-var-t"><b>${esc(v.title)}</b><small>${esc(v.sub || '')}</small>
      ${r ? `<small class="ex-var-r">Лучший результат: ${r.best} первичных, ${testScore(key, r.best)} тестовых</small>` : ''}</span>${ic('next')}</a>`; }).join('')}</div>
    <h2 class="ex-h2">Тренажёр второй части</h2>
    <p class="ex-note">Каждое задание с эталоном и критериями. Пишите ответ полностью, как на экзамене, потом сверяйтесь.</p>
    ${[...groups.entries()].sort((a, b) => a[0] - b[0]).map(([n, ts]) => `<details class="eg-acc ex-p2"><summary><span class="eg-acc-n">${n}</span>
      <span class="eg-acc-t"><b>${esc(D.p2names[n] || `Задание ${n}`)}</b><small>${ts.length} заданий · до ${balls(ts[0].pts)}${ts.filter((t) => (p.p2 || {})[t.id] != null).length ? ` · решено ${ts.filter((t) => (p.p2 || {})[t.id] != null).length}` : ''}</small></span>
      <span class="eg-acc-ar" aria-hidden="true">${ic('next')}</span></summary><div class="eg-acc-body"><ul class="ex-p2-list">${ts.map((t) => `<li><a href="#/ege/${key}/exam/p2/${t.id}"><span>${esc(t.title)}</span>${(p.p2 || {})[t.id] != null ? `<b>${p.p2[t.id]}/${t.pts}</b>` : ''}${ic('next')}</a></li>`).join('')}</ul></div></details>`).join('')}
    <p class="cz-foot-note">Задания составлены для Flashy по спецификации ЕГЭ-2026 и не повторяют реальные КИМ. Шкала перевода баллов: 2026 год.</p>`;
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
  const V = D.byVar.get(vid);
  if (!V) { app.innerHTML = `${head}<p class="eg-empty">Вариант не найден.</p>`; return; }
  let draft = {};
  try { draft = JSON.parse(localStorage.getItem(draftKey(key, vid)) || '{}'); } catch { draft = {}; }
  if (!draft.start) draft = { start: Date.now(), a: {} };
  const saveDraft = () => { try { localStorage.setItem(draftKey(key, vid), JSON.stringify(draft)); } catch { /* ignore */ } };
  saveDraft();
  const part1 = V.tasks.filter((t) => t.kind !== 'open'), part2 = V.tasks.filter((t) => t.kind === 'open');
  app.innerHTML = `${head}
    <div class="ex-bar"><a class="cz-icon-btn" href="#/ege/${key}/exam" aria-label="К списку вариантов">${ic('close')}</a>
      <b>${esc(V.title)}</b><span class="ex-timer" data-timer aria-live="off"></span><button class="cz-btn small" data-finish>Завершить</button></div>
    <p class="ex-note">${esc(D.howto)}</p>
    <h2 class="ex-part">Часть 1</h2>
    ${part1.map((t) => `<article class="ex-task" id="t${t.n}">${taskBody(t, V.tasks.indexOf(t))}</article>`).join('')}
    <h2 class="ex-part">Часть 2</h2><p class="ex-note">Ответы на задания второй части пишите развёрнуто. После завершения откроются эталоны и критерии для самопроверки.</p>
    ${part2.map((t) => `<article class="ex-task open" id="t${t.n}">${taskBody(t, V.tasks.indexOf(t))}</article>`).join('')}
    <div class="ex-actions"><button class="cz-btn" data-finish>Завершить и проверить</button></div>`;
  await mountMaps(app, V.tasks);
  $$('[data-a]', app).forEach((el) => {
    el.value = draft.a[el.dataset.a] || '';
    el.oninput = () => { draft.a[el.dataset.a] = el.value; saveDraft(); };
  });
  const timer = $('[data-timer]', app);
  const tick = () => {
    if (!timer.isConnected) { clearInterval(iv); return; }
    const left = D.minutes * 60 - Math.floor((Date.now() - draft.start) / 1000);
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
    ${p2.map((t) => `<article class="ex-task open"><div class="ex-k"><b>${t.n}</b><span>Задание ${t.n} · ${balls(t.pts)}</span></div>${t.ask ? `<div class="ex-ask">${md(t.ask)}</div>` : ''}${selfCheck(t, String(draft.a[V.tasks.indexOf(t)] || '').trim())}</article>`).join('')}
    <div class="ex-actions"><button class="cz-btn" data-total>Подсчитать итог</button></div>`;
  p2.forEach((t) => wireSelfCheck($(`[data-sc="${t.id || t.n}"]`, app), t, (v) => (self[t.n] = v)));
  $('[data-total]', app).onclick = () => {
    const prim = auto.reduce((s, x) => s + (x || 0), 0) + Object.values(self).reduce((s, x) => s + x, 0);
    const p1 = auto.reduce((s, x) => s + (x || 0), 0);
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
