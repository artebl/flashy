/*
 * Атлас курса ЕГЭ по истории: исторические схемы, как в заданиях 9–12 ЕГЭ.
 * Схемы собираются заранее (scripts/course/build_maps.js → /course/ege-maps.json):
 * суша, реки, озёра, города, места сражений, стрелки походов и подписи областей
 * уже переведены в координаты SVG шириной 1000.
 *
 * Здесь: загрузка, отрисовка схемы, упражнения по картам и страницы атласа.
 */
import { esc, $, $$, shuffle } from './core.js';
import { ic } from './bao.js';
import { haptic } from './fx.js';

let DATA = null;
export async function loadMaps() {
  if (DATA) return DATA;
  const r = await fetch('/course/ege-maps.json');
  if (!r.ok) throw new Error('Не удалось загрузить карты');
  DATA = await r.json();
  DATA.byId = new Map(DATA.maps.map((m) => [m.id, m]));
  return DATA;
}
export const mapsOfBlock = (b) => (DATA ? DATA.maps.filter((m) => m.block === b) : []);
mapsOfBlock.all = () => (DATA ? DATA.maps : []);

const WHO = { enemy: 'Наступление противника', rus: 'Русские (советские) войска', trade: 'Торговый путь, дорога' };
const pts = (d) => d.map((q) => q.join(',')).join(' ');
let uid = 0;

/**
 * SVG схемы.
 * o.labels — подписывать города (по умолчанию да); o.hide — имя места, которое скрыть знаком «?»;
 * o.routes — 'all' | 'none' | [имена]; o.routeLabels — подписывать стрелки номерами;
 * o.pick — режим «найдите на схеме»: все места кнопками без подписей; o.only — показать только эти места.
 */
export function mapSvg(m, o = {}) {
  const id = `egm${++uid}`;
  const W = DATA.w, H = m.h;
  const routes = o.routes === 'none' ? [] : Array.isArray(o.routes) ? m.routes.filter((r) => o.routes.includes(r.n)) : m.routes;
  const places = o.only ? m.places.filter((p) => o.only.includes(p.n)) : m.places;
  const fs = Math.round(W / 34);
  const label = (x, y, t, cls = '') => `<text class="egm-t ${cls}" x="${x}" y="${y}">${esc(t)}</text>`;
  const mark = (p, i) => {
    const [x, y] = p.xy;
    const hidden = o.hide === p.n;
    const shape = p.kind === 'battle'
      ? `<path class="egm-battle" d="M${x - 11} ${y - 11}L${x + 11} ${y + 11}M${x + 11} ${y - 11}L${x - 11} ${y + 11}"/>`
      : `<circle class="egm-city" cx="${x}" cy="${y}" r="8"/>`;
    if (o.pick) {
      return `<g class="egm-pick" data-place="${esc(p.n)}" tabindex="0" role="button" aria-label="Точка ${i + 1}"><circle class="egm-hit" cx="${x}" cy="${y}" r="30"/>${shape}</g>`;
    }
    const tx = x + 14, ty = y + fs * 0.35;
    const flip = x > W - 230;
    return `<g class="egm-place${hidden ? ' q' : ''}" data-place="${esc(p.n)}">${hidden ? `<circle class="egm-ring" cx="${x}" cy="${y}" r="22"/>` : ''}${shape}
      ${hidden ? `<text class="egm-t q" x="${x + 26}" y="${y + fs * 0.4}">?</text>` : o.labels === false ? '' : `<text class="egm-t${flip ? ' end' : ''}" x="${flip ? x - 14 : tx}" y="${ty}">${esc(p.n)}</text>`}</g>`;
  };
  const arrow = (r, i) => {
    const d = r.d;
    return `<polyline class="egm-route ${r.who}${r.dash ? ' dash' : ''}${o.animate ? ' draw' : ''}" points="${pts(d)}" marker-end="url(#${id}-${r.who})" pathLength="1"/>
      ${o.routeLabels ? (() => { const q = d[Math.floor(d.length / 2)]; return `<g class="egm-rn"><circle cx="${q[0]}" cy="${q[1]}" r="20"/><text x="${q[0]}" y="${q[1] + 8}">${i + 1}</text></g>`; })() : ''}`;
  };
  return `<svg class="egm-svg" viewBox="0 0 ${W} ${H}"${o.slice ? ' preserveAspectRatio="xMidYMid slice"' : ''} role="img" aria-label="${esc(o.aria || 'Историческая схема')}" style="--fs:${fs}px">
    <defs>${['enemy', 'rus', 'trade'].map((w) => `<marker id="${id}-${w}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse"><path class="egm-head ${w}" d="M0 0L10 5L0 10z"/></marker>`).join('')}
      <clipPath id="${id}-c"><rect width="${W}" height="${H}"/></clipPath></defs>
    <g clip-path="url(#${id}-c)">
    <rect class="egm-sea" width="${W}" height="${H}"/>
    <path class="egm-land" d="${m.land}" fill-rule="evenodd"/>
    ${m.lakes.map((l) => `<polygon class="egm-lake" points="${pts(l.d)}"/>`).join('')}
    ${m.rivers.map((r) => `<polyline class="egm-river" points="${pts(r.d)}"/>`).join('')}
    ${o.areaLabels === false ? '' : m.labels.map((l) => label(l.xy[0], l.xy[1], l.t, l.sea ? 'sea' : 'area')).join('')}
    ${routes.map(arrow).join('')}
    ${places.map(mark).join('')}
    </g></svg>`;
}

/** Схема с подложкой и кнопкой увеличения. */
export function mapBox(m, o = {}, extra = '') {
  const focus = o.focus ? m.places.find((p) => p.n === o.focus) : null;
  return `<div class="egm-box${o.pick ? ' pick' : ''}" data-map="${m.id}"${o.near ? ' data-near="1"' : ''}${focus ? ` data-fx="${focus.xy[0]}" data-fy="${focus.xy[1]}"` : ''}><div class="egm-scroll">${mapSvg(m, o)}</div>
    <button class="egm-zoom cz-icon-btn" type="button" data-zoom aria-label="Увеличить схему" title="Увеличить">${ic('eye')}</button>${extra}</div>`;
}
/** Подписи и значки в экранных пикселях не мельче ~12 px: на телефоне схема ужимается в 3 раза. */
export function fitMap(root) {
  $$('.egm-svg', root).forEach((svg) => {
    const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
    if (!r.width) return;
    const k = 1 / Math.min(r.width / vb.width, r.height / vb.height);
    const fs = Math.max(24, Math.min(46, 12.5 * k));
    const mk = Math.max(1, Math.min(2.4, k / 1.7));
    svg.style.setProperty('--fs', `${fs.toFixed(1)}px`);
    svg.style.setProperty('--mk', mk.toFixed(2));
    $$('.egm-city', svg).forEach((c) => c.setAttribute('r', (8 * mk).toFixed(1)));
  });
}
/** Центрировать увеличенную схему на точке (или на середине). */
function centerOn(box) {
  const sc = $('.egm-scroll', box), svg = $('.egm-svg', box);
  const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
  const fx = box.dataset.fx ? Number(box.dataset.fx) / vb.width : 0.5, fy = box.dataset.fy ? Number(box.dataset.fy) / vb.height : 0.5;
  sc.scrollLeft = Math.max(0, fx * r.width - sc.clientWidth / 2);
  sc.scrollTop = Math.max(0, fy * r.height - sc.clientHeight / 2);
}
export function wireZoom(root) {
  // на узком экране схемы «вблизи» (атлас, «что здесь?», «найдите») сразу увеличены, остальные целиком
  $$('.egm-box[data-near]', root).forEach((box) => { if (box.clientWidth && box.clientWidth < 560) box.classList.add('big'); });
  requestAnimationFrame(() => { fitMap(root); $$('.egm-box.big', root).forEach(centerOn); });
  $$('[data-zoom]', root).forEach((b) => (b.onclick = () => {
    const box = b.closest('.egm-box');
    const on = box.classList.toggle('big');
    fitMap(box);
    b.setAttribute('aria-label', on ? 'Уменьшить схему' : 'Увеличить схему');
    if (on) centerOn(box);
  }));
}

const legend = (m) => `<ul class="egm-legend">${m.routes.map((r) => `<li><span class="egm-sw ${r.who}${r.dash ? ' dash' : ''}"></span><span><b>${esc(r.n)}</b>${r.when ? `, ${esc(r.when)}` : ''}${r.note ? `<small>${esc(r.note)}</small>` : ''}</span></li>`).join('')}
  <li><span class="egm-sw city"></span><span>Город</span></li><li><span class="egm-sw battle"></span><span>Место сражения, осады</span></li></ul>`;

/* ================================================================ упражнения */
const opt = (html, ok) => ({ html, ok });
const allPlaces = () => DATA.maps.flatMap((m) => m.places.map((p) => ({ ...p, map: m })));

/** Упражнения по одной схеме: изучить, «что здесь?», «найдите», «какой поход», «какая война», суждения. */
export function mapExercises(m, { study = true, n = 6 } = {}) {
  const ex = [];
  if (study) ex.push({ type: 'mapStudy', m });
  const places = shuffle(m.places.slice());
  const others = (p, k) => shuffle(m.places.filter((x) => x.n !== p.n)).slice(0, k).map((x) => x.n);
  const pool = [];
  for (const p of places.slice(0, 3)) pool.push({ type: 'mapWhere', m, p, label: 'Какой объект обозначен на схеме знаком «?»', opts: shuffle([opt(esc(p.n), true), ...others(p, 3).map((x) => opt(esc(x), false))]), right: `<b>${esc(p.n)}</b>${p.note ? `: ${esc(p.note)}` : ''}` });
  for (const p of places.slice(3, 5)) pool.push({ type: 'mapFind', m, p, label: `Найдите на схеме: ${esc(p.n)}` });
  for (const r of shuffle(m.routes.filter((x) => x.who !== 'trade' || m.routes.length === 1)).slice(0, 2)) pool.push(routeEx(m, r));
  pool.push(warEx(m));
  if (m.judg.length >= 4) pool.push(judgEx(m));
  ex.push(...shuffle(pool.filter(Boolean)).slice(0, n));
  return ex;
}
export function routeEx(m, r) {
  const cand = DATA.maps.flatMap((x) => x.routes.map((y) => ({ ...y, b: x.block }))).filter((x) => x.n !== r.n && x.who === r.who);
  const alt = shuffle(cand.sort((a, b) => Math.abs(a.b - m.block) - Math.abs(b.b - m.block)).slice(0, 6)).slice(0, 3);
  if (alt.length < 3) return null;
  return { type: 'mapRoute', m, r, label: 'Какой поход (маршрут) обозначен стрелкой на схеме?', opts: shuffle([opt(esc(r.n), true), ...alt.map((x) => opt(esc(x.n), false))]), right: `<b>${esc(r.n)}</b>${r.when ? `, ${esc(r.when)}` : ''}${r.note ? `<br><span class="muted">${esc(r.note)}</span>` : ''}` };
}
export function warEx(m) {
  const alt = shuffle(DATA.maps.filter((x) => x.war !== m.war).sort((a, b) => Math.abs(a.block - m.block) - Math.abs(b.block - m.block)).slice(0, 6)).slice(0, 3);
  return { type: 'mapWar', m, label: 'Каким событиям посвящена схема?', opts: shuffle([opt(esc(m.war), true), ...alt.map((x) => opt(esc(x.war), false))]), right: `<b>${esc(m.war)}</b> (${esc(m.sub)})` };
}
export function judgEx(m) {
  const t = shuffle(m.judg.filter((x) => x.ok)), f = shuffle(m.judg.filter((x) => !x.ok));
  const set = shuffle([...t.slice(0, 3), ...f.slice(0, 2)]);
  return { type: 'mapJudg', m, items: set, label: 'Какие суждения, относящиеся к схеме, верны?' };
}
/** Для итоговых и мини-контрольных: случайные вопросы по схемам периода. */
export function mapQuiz(maps, k) {
  const ex = [];
  for (const m of shuffle(maps.slice()).slice(0, k)) ex.push(pickOne([warEx(m), judgEx(m), ...m.routes.filter((r) => r.who !== 'trade').map((r) => routeEx(m, r))].filter(Boolean)));
  return ex.filter(Boolean);
}
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

/* ================================================================ отрисовка в плеере */
/** choice — общий рендер вариантов из ege.js (передаётся, чтобы не было циклического импорта). */
export function mapRenderers(choice) {
  return {
    mapStudy(host, ctx, e) {
      host.innerHTML = `<p class="cz-label">Изучите схему</p><h2 class="egm-h">${esc(e.m.title)} <small>${esc(e.m.sub)}</small></h2>
        ${mapBox(e.m, { animate: true, near: true })}<p class="egm-lead">${esc(e.m.lead)}</p>${legend(e.m)}`;
      wireZoom(host);
      ctx.ready(true, 'Запомнил');
      return { check: () => ({ ok: true, silent: true }) };
    },
    mapWhere(host, ctx, e) {
      const r = choice(host, ctx, { ...e, prompt: mapBox(e.m, { hide: e.p.n, routes: 'all', near: true, focus: e.p.n }) });
      wireZoom(host);
      return r;
    },
    mapRoute(host, ctx, e) {
      const r = choice(host, ctx, { ...e, prompt: mapBox(e.m, { routes: [e.r.n], animate: true, areaLabels: true }) });
      wireZoom(host);
      return r;
    },
    mapWar(host, ctx, e) {
      const r = choice(host, ctx, { ...e, prompt: mapBox(e.m, {}) });
      wireZoom(host);
      return r;
    },
    mapJudg(host, ctx, e) {
      const opts = e.items.map((x) => opt(esc(x.s), x.ok));
      const r = choice(host, ctx, { ...e, opts, cls: 'multi', prompt: mapBox(e.m, {}) }, true);
      wireZoom(host);
      return { check() { const res = r.check(); return { ...res, right: res.ok ? '' : `Схема: ${esc(e.m.war)}. Верные суждения отмечены зелёным.` }; } };
    },
    mapFind(host, ctx, e) {
      host.innerHTML = `<p class="cz-label">${e.label}</p>${mapBox(e.m, { pick: true, routes: 'all', near: true })}<p class="eg-hint">Нажмите на точку на схеме</p>`;
      wireZoom(host);
      let chosen = null;
      const marks = $$('.egm-pick', host);
      const sel = (g) => { marks.forEach((x) => x.classList.remove('sel')); g.classList.add('sel'); chosen = g.dataset.place; haptic('tap'); ctx.ready(true); };
      marks.forEach((g) => { g.onclick = () => sel(g); g.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); sel(g); } }; });
      ctx.keys = null;
      return {
        check() {
          marks.forEach((g) => { g.onclick = null; g.style.pointerEvents = 'none'; if (g.dataset.place === e.p.n) g.classList.add('ok'); else if (g.dataset.place === chosen) g.classList.add('bad'); });
          return { ok: chosen === e.p.n, right: `<b>${esc(e.p.n)}</b>${e.p.note ? `: ${esc(e.p.note)}` : ''}` };
        },
      };
    },
  };
}

/* ================================================================ страницы атласа */
export async function renderAtlas(app, key, head, blocks) {
  const D = await loadMaps();
  const groups = blocks.map((b) => ({ b, maps: D.maps.filter((m) => m.block === b.n) })).filter((g) => g.maps.length);
  app.innerHTML = `${head}
    <div class="egm-intro"><p>Настоящие исторические карты и учебные схемы как в заданиях ЕГЭ 9–12: походы, сражения, города. Откройте карту, сверьте её со схемой и легендой, потом проверьте себя: «что здесь?», «найдите на карте», «чей поход?».</p>
      <a class="cz-btn small" href="#/ege/${key}/train/maps">${ic('dumbbell')} Тренировать все карты</a></div>
    ${groups.map(({ b, maps }) => `<section class="egm-group"><h2><span class="eg-acc-n">${b.n}</span>${esc(b.title)}</h2>
      <div class="egm-list">${maps.map((m) => `<a class="egm-card" href="#/ege/${key}/atlas/${m.id}"><span class="egm-thumb">${m.real ? `<img src="${esc(m.real.src)}" alt="" loading="lazy" decoding="async">` : mapSvg(m, { labels: false, areaLabels: false, aria: m.title, slice: true })}</span>
        <span class="egm-card-t"><b>${esc(m.title)}</b><small>${esc(m.sub)}</small></span></a>`).join('')}</div></section>`).join('')}`;
}

export async function renderAtlasMap(app, key, head, id) {
  const D = await loadMaps();
  const m = D.byId.get(id);
  if (!m) { app.innerHTML = `${head}<p class="eg-empty">Схема не найдена. <a href="#/ege/${key}/atlas">К атласу</a></p>`; return; }
  let hideLabels = false;
  const draw = () => {
    $('[data-mapslot]', app).innerHTML = mapBox(m, { labels: !hideLabels, animate: true, near: true });
    wireZoom(app);
    $$('.egm-place', app).forEach((g) => (g.onclick = () => showPlace(g.dataset.place, g)));
  };
  const showPlace = (n, g) => {
    const p = m.places.find((x) => x.n === n);
    $$('.egm-place', app).forEach((x) => x.classList.toggle('on', x === g));
    const tip = $('[data-tip]', app);
    tip.innerHTML = `<b>${esc(p.n)}</b>${p.note ? `<span>${esc(p.note)}</span>` : ''}`;
    tip.hidden = false;
    if (hideLabels && g && !g.querySelector('text')) { const c = g.querySelector('circle,path'); g.insertAdjacentHTML('beforeend', `<text class="egm-t" x="${p.xy[0] + 14}" y="${p.xy[1] + 10}">${esc(p.n)}</text>`); void c; }
  };
  app.innerHTML = `${head}
    <a class="egm-back" href="#/ege/${key}/atlas">${ic('back')} Все схемы</a>
    <h1 class="egm-title">${esc(m.title)} <small>${esc(m.sub)}</small></h1>
    ${m.real ? `<figure class="egm-real"><a href="${esc(m.real.src)}" target="_blank" rel="noopener" aria-label="Открыть страницу атласа целиком"><img src="${esc(m.real.src)}" alt="${esc(m.real.title)}" loading="lazy" decoding="async"></a>
      <figcaption>${esc(m.real.title)}. ${esc(m.real.author)}. PDF, стр. ${esc(m.real.page)}. Источник: ${esc(m.real.source)}.${m.real.url ? ` <a href="${esc(m.real.url)}" target="_blank" rel="noopener">Открыть источник</a>` : ''}</figcaption></figure>
    <h2 class="egm-sub">Схема для заданий</h2>` : ''}
    <div data-mapslot></div>
    <div class="egm-tip" data-tip hidden aria-live="polite"></div>
    <div class="egm-tools"><label class="cz-switch"><input type="checkbox" data-hide><span></span>Скрыть подписи и проверить себя</label>
      <a class="cz-btn small" href="#/ege/${key}/train/map-${m.id}">${ic('dumbbell')} Тренировать эту карту</a></div>
    <p class="egm-lead">${esc(m.lead)}</p>
    <h2 class="egm-sub">Легенда</h2>${legend(m)}
    <h2 class="egm-sub">Объекты на схеме</h2>
    <div class="egm-places">${m.places.map((p) => `<button class="egm-pl ${p.kind}" data-pl="${esc(p.n)}"><b>${esc(p.n)}</b>${p.note ? `<small>${esc(p.note)}</small>` : ''}</button>`).join('')}</div>`;
  draw();
  $('[data-hide]', app).onchange = (ev) => { hideLabels = ev.target.checked; $('[data-tip]', app).hidden = true; draw(); };
  $$('[data-pl]', app).forEach((b) => (b.onclick = () => {
    const g = $$('.egm-place', app).find((x) => x.dataset.place === b.dataset.pl);
    showPlace(b.dataset.pl, g);
    $('[data-mapslot]', app).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
}
export { WHO };
