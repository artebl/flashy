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

const WHO = { enemy: 'Наступление противника', enemy2: 'Войска второго противника', rus: 'Русские (советские) войска', trade: 'Торговый путь, дорога', ally: 'Союзники' };
const pts = (d) => d.map((q) => q.join(',')).join(' ');
let uid = 0;

/** Плавная линия через точки (Катмулл–Ром → кривые Безье): реки и стрелки без изломов. */
function smooth(d, closed = false) {
  if (d.length < 3) return `M${d.map((q) => q.join(' ')).join('L')}${closed ? 'Z' : ''}`;
  const P = closed ? [d.at(-1), ...d, d[0], d[1]] : [d[0], ...d, d.at(-1)];
  let s = `M${P[1][0]} ${P[1][1]}`;
  for (let i = 1; i < P.length - 2; i++) {
    const [a, b, c, e] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const c2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    s += `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${c[0]} ${c[1]}`;
  }
  return s + (closed ? 'Z' : '');
}
const poly = (d) => `M${d.map((q) => q.join(' ')).join('L')}Z`;
const f1 = (v) => Math.round(v * 10) / 10;
/** Та же кривая Катмулла–Рома, но частыми точками: по ней строим стрелку-«клин». */
function dense(d, step = 5) {
  if (d.length < 2) return d.slice();
  const P = [d[0], ...d, d.at(-1)], out = [d[0]];
  for (let i = 1; i < P.length - 2; i++) {
    const [a, b, c, e] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], c2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    const n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      out.push([0, 1].map((j) => u * u * u * b[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t * t * t * c[j]));
    }
  }
  return out;
}
/**
 * Стрелка направления удара, как на схемах ЕГЭ: широкий хвост с вырезом «ласточкин хвост»,
 * тело сужается к острию. w0 — ширина хвоста, w1 — у основания острия, hw/hl — ширина и длина острия.
 */
function wedge(d, w0 = 30, w1 = 11, hw = 34, hl = 34) {
  const p = dense(d).filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 0.5);
  if (p.length < 2) return '';
  const L = [0];
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const total = L.at(-1);
  // короткая стрелка — тоньше, чтобы не превращаться в пятно
  const sc = Math.min(1, Math.max(0.5, total / 380));
  w0 *= sc; w1 *= sc; hw *= sc; hl = Math.min(hl * sc, total * 0.4);
  const end = total - hl;
  const dir = (i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const left = [], right = [];
  let k = 0;
  for (; k < p.length && L[k] <= end; k++) {
    const [dx, dy] = dir(k), w = (w0 + (w1 - w0) * (L[k] / (end || 1))) / 2;
    left.push([p[k][0] - dy * w, p[k][1] + dx * w]);
    right.push([p[k][0] + dy * w, p[k][1] - dx * w]);
  }
  // точка начала острия (между k-1 и k)
  const j = Math.min(Math.max(k, 1), p.length - 1), t = (end - L[j - 1]) / ((L[j] - L[j - 1]) || 1);
  const b = [p[j - 1][0] + (p[j][0] - p[j - 1][0]) * t, p[j - 1][1] + (p[j][1] - p[j - 1][1]) * t];
  const tip = p.at(-1), tl = Math.hypot(tip[0] - b[0], tip[1] - b[1]) || 1, ux = (tip[0] - b[0]) / tl, uy = (tip[1] - b[1]) / tl;
  const side = (w, sg) => [b[0] - uy * w * sg, b[1] + ux * w * sg];
  const [sx, sy] = dir(0), notch = [p[0][0] + sx * w0 * 0.55, p[0][1] + sy * w0 * 0.55];
  const ring = [...left, side(w1 / 2, 1), side(hw / 2, 1), tip, side(hw / 2, -1), side(w1 / 2, -1), ...right.reverse(), notch];
  return `M${ring.map((q) => `${f1(q[0])} ${f1(q[1])}`).join('L')}Z`;
}
/** Подпись реки курсивом вдоль русла: ставим в той части русла, что дальше всего от городов. */
function riverLabels(m, W, H) {
  const out = [];
  for (const r of m.rivers || []) {
    if (!r.n) continue;
    const p = dense(r.d, 8).filter(([x, y]) => x > 40 && x < W - 40 && y > 30 && y < H - 30);
    if (p.length < 8) continue;
    let best = null;
    for (const f of [0.3, 0.42, 0.55, 0.68]) {
      const i = Math.floor(p.length * f), q = p[i];
      const near = Math.min(...m.places.map((pl) => Math.hypot(pl.xy[0] - q[0], pl.xy[1] - q[1])), 999);
      if (!best || near > best[0]) best = [near, i];
    }
    const i = best[1], a = p[Math.max(0, i - 3)], c = p[Math.min(p.length - 1, i + 3)];
    let ang = (Math.atan2(c[1] - a[1], c[0] - a[0]) * 180) / Math.PI;
    if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
    if (ang > 72) ang -= 180; // почти вертикальная река: подпись читается снизу вверх
    out.push({ t: r.n, xy: p[i], ang, river: true });
  }
  return out;
}
/** Середина ломаной по длине: туда ставим номер стрелки. */
function midpoint(d) {
  let total = 0;
  for (let i = 1; i < d.length; i++) total += Math.hypot(d[i][0] - d[i - 1][0], d[i][1] - d[i - 1][1]);
  let acc = 0;
  for (let i = 1; i < d.length; i++) {
    const l = Math.hypot(d[i][0] - d[i - 1][0], d[i][1] - d[i - 1][1]);
    if (acc + l >= total / 2) { const t = (total / 2 - acc) / (l || 1); return [d[i - 1][0] + (d[i][0] - d[i - 1][0]) * t, d[i - 1][1] + (d[i][1] - d[i - 1][1]) * t]; }
    acc += l;
  }
  return d[0];
}
/** Подпись территории: слова в столбик, разрядка как в атласе. */
/** Строки подписи территории: слова набираем в строку, пока она не длиннее 14 знаков. */
function areaLines(t) {
  const out = [];
  for (const w of t.split(' ')) {
    const last = out[out.length - 1];
    // «г.» и «гг.» не отрываем от года
    if (last && ((last + ' ' + w).length <= 14 || /^г+\.$/i.test(w))) out[out.length - 1] = last + ' ' + w;
    else out.push(w);
  }
  return out;
}
function areaLabel(a, W, cls = '') {
  const lines = areaLines(a.t.toUpperCase());
  // подпись не должна уходить за край схемы: сдвигаем внутрь (ширина — как в placeLabels)
  const half = (Math.max(...lines.map((l) => l.length)) * 18) / 2 + 8;
  const x = Math.min(Math.max(a.at[0], half), W - half), y = a.at[1];
  return `<text class="egm-t area${cls}" x="${x}" y="${y}">${lines.map((w, i) => `<tspan x="${x}" dy="${i ? '1.15em' : `${-(lines.length - 1) * 0.55 + 0.35}em`}">${esc(w)}</tspan>`).join('')}</text>`;
}

/**
 * Подписи городов: для каждого места выбираем сторону (справа, слева, сверху, снизу), где подпись
 * меньше всего налезает на уже поставленные подписи, значки, подписи территорий и край схемы.
 * Кегль берём с запасом (как на телефоне), p.pos — предпочтительная сторона.
 */
/** Длинное название из нескольких слов — в две строки. */
function labelLines(n) {
  if (n.length <= 14 || !n.includes(' ')) return [n];
  const sp = [...n.matchAll(/ /g)].map((m) => m.index);
  const i = sp.reduce((a, b) => (Math.abs(b - n.length / 2) < Math.abs(a - n.length / 2) ? b : a));
  return [n.slice(0, i), n.slice(i + 1)];
}
// сторона подписи: по горизонтали (справа, слева, по центру) и по вертикали (центр, сверху, снизу); порядок — предпочтение
const POS = { r: ['r', 'c'], l: ['l', 'c'], t: ['m', 't'], b: ['m', 'b'], tr: ['r', 't'], br: ['r', 'b'], tl: ['l', 't'], bl: ['l', 'b'] };
function placeLabels(places, areas, labels, W, H) {
  const fs = 30, ch = fs * 0.6, gap = 14;
  const ov = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const box = ([x, y], pos, w, n) => {
    const h = fs * (0.95 + 1.15 * (n - 1));
    const [hx, vy] = POS[pos];
    const x0 = hx === 'r' ? x + gap * (vy === 'c' ? 1 : 0.6) : hx === 'l' ? x - gap * (vy === 'c' ? 1 : 0.6) - w : x - w / 2;
    const y0 = vy === 't' ? y - gap * (hx === 'm' ? 1 : 0.6) - h : vy === 'b' ? y + gap * (hx === 'm' ? 1 : 0.6) : y - h / 2 - fs * 0.12;
    return [x0, y0, x0 + w, y0 + h];
  };
  const marks = places.map(({ xy: [x, y] }) => [x - 13, y - 13, x + 13, y + 13]);
  // подписи территорий: заглавные с разрядкой, кегль 0,74, длинные — по словам в столбик (см. areaLabel)
  const taken = areas.filter((a) => a.at).map((a) => {
    const lines = areaLines(a.t);
    const w = Math.max(...lines.map((l) => l.length)) * fs * 0.6, h = lines.length * fs * 0.85;
    return [a.at[0] - w / 2, a.at[1] - h / 2, a.at[0] + w / 2, a.at[1] + h / 2];
  });
  // подписи морей, рек и народов (по центру, кегль меньше)
  for (const l of labels) {
    const w = l.t.length * fs * 0.5;
    taken.push([l.xy[0] - w / 2, l.xy[1] - fs * 0.6, l.xy[0] + w / 2, l.xy[1] + fs * 0.2]);
  }
  const out = new Map();
  // сначала длинные подписи: им труднее найти место
  for (const p of places.slice().sort((a, b) => b.n.length - a.n.length)) {
    const lines = labelLines(p.n);
    const w = Math.max(...lines.map((l) => l.length)) * ch;
    let best = null;
    for (const [k, pos] of Object.keys(POS).entries()) {
      const b = box(p.xy, pos, w, lines.length);
      const area = (b[2] - b[0]) * (b[3] - b[1]);
      const inside = ov(b, [0, 0, W, H]);
      let cost = (area - inside) * 8 + k * 40 + (p.pos && p.pos !== pos ? 400 : 0);
      for (const t of taken) cost += ov(b, t) * 2;
      for (const m of marks) cost += ov(b, m) * 10;
      if (!best || cost < best[0]) best = [cost, pos, b];
    }
    out.set(p.n, best[1]);
    taken.push(best[2]);
  }
  return out;
}

/**
 * SVG схемы.
 * o.labels — подписывать города (по умолчанию да); o.hide — имя места, которое скрыть знаком «?»;
 * o.routes — 'all' | 'none' | [имена]; o.routeLabels — подписывать стрелки номерами;
 * o.pick — режим «найдите на схеме»: все места кнопками без подписей; o.only — показать только эти места;
 * o.hideArea — подпись территории заменить знаком «?» и выделить её; o.areaLabels — подписи территорий.
 */
export function mapSvg(m, o = {}) {
  const id = `egm${++uid}`;
  const W = DATA.w, H = m.h;
  const routes = o.routes === 'none' ? [] : Array.isArray(o.routes) ? m.routes.filter((r) => o.routes.includes(r.n)) : m.routes;
  const places = o.only ? m.places.filter((p) => o.only.includes(p.n)) : m.places;
  const areas = m.areas || [];
  const fs = Math.round(W / 34);
  const rivL = o.areaLabels === false ? [] : riverLabels(m, W, H);
  const placed = placeLabels(places, areas, o.areaLabels === false ? [] : [...m.labels, ...rivL], W, H);
  // подписи морей и народов тоже не уходят за край: оценка ширины по длине строки
  const label = (x, y, t, cls = '') => {
    const cw = cls === 'sea' ? 15.5 : cls === 'people' ? 13 : cls === 'area' ? 18.5 : 0;
    const lines = cls === 'sea' || cls === 'area' ? areaLines(t) : [t];
    if (cw) { const half = (Math.max(...lines.map((l) => l.length)) * cw) / 2 + 6; x = Math.min(Math.max(x, half), W - half); }
    if (lines.length === 1) return `<text class="egm-t ${cls}" x="${x}" y="${y}">${esc(t)}</text>`;
    return `<text class="egm-t ${cls}" x="${x}" y="${y}">${lines.map((w, i) => `<tspan x="${x}" dy="${i ? '1.1em' : `${-(lines.length - 1) * 0.55 + 0.35}em`}">${esc(w)}</tspan>`).join('')}</text>`;
  };
  const mark = (p, i) => {
    const [x, y] = p.xy;
    const hidden = o.hide === p.n;
    // сражение — скрещённые сабли (клинки, гарды, рукояти), город — кружок
    const sab = `M${x - 13} ${y - 13}L${x + 7} ${y + 7}M${x + 13} ${y - 13}L${x - 7} ${y + 7}M${x + 5} ${y + 9.5}L${x + 9.5} ${y + 5}M${x - 5} ${y + 9.5}L${x - 9.5} ${y + 5}`;
    const hilt = `M${x + 7.5} ${y + 7.5}L${x + 12} ${y + 12}M${x - 7.5} ${y + 7.5}L${x - 12} ${y + 12}`;
    const shape = p.kind === 'battle'
      ? `<path class="egm-battle-halo" d="${sab}${hilt}"/><path class="egm-battle" d="${sab}"/><path class="egm-battle hilt" d="${hilt}"/>`
      : `<circle class="egm-city" cx="${x}" cy="${y}" r="6"/>`;
    if (o.pick) {
      return `<g class="egm-pick" data-place="${esc(p.n)}" tabindex="0" role="button" aria-label="Точка ${i + 1}"><circle class="egm-hit" cx="${x}" cy="${y}" r="30"/>${shape}</g>`;
    }
    const pos = placed.get(p.n) || 'r';
    const lines = labelLines(p.n), n = lines.length;
    const [hx, vy] = POS[pos], g = vy === 'c' || hx === 'm' ? 16 : 10;
    const lx = hx === 'r' ? x + g : hx === 'l' ? x - g : x, ly = vy === 't' ? y - g : vy === 'b' ? y + g : y;
    const dy0 = vy === 't' ? -(n - 1) * 1.15 : vy === 'b' ? 0.8 : 0.35 - (n - 1) * 0.575;
    const cls = hx === 'l' ? ' end' : hx === 'm' ? ' mid' : '';
    const text = lines.map((l, i) => `<tspan x="${lx}" dy="${i ? '1.15em' : `${dy0.toFixed(3)}em`}">${esc(l)}</tspan>`).join('');
    return `<g class="egm-place${hidden ? ' q' : ''}" data-place="${esc(p.n)}">${hidden ? `<circle class="egm-ring" cx="${x}" cy="${y}" r="16"/>` : ''}${shape}
      ${hidden ? `<g class="egm-qm"><circle cx="${x + 36}" cy="${y - 4}" r="20"/><text x="${x + 36}" y="${y + 5}">?</text></g>` : o.labels === false ? '' : `<text class="egm-t${cls}" x="${lx}" y="${ly}">${text}</text>`}</g>`;
  };
  // главные удары — клинья с заливкой, рейды, отступления, флот и торговые пути — тонкие стрелки
  const ws = m.ws || 1;
  const arrow = (r, i) => {
    const q = midpoint(r.d);
    const num = o.routeLabels ? `<g class="egm-rn"><circle cx="${q[0]}" cy="${q[1]}" r="20"/><text x="${q[0]}" y="${q[1] + 8}">${i + 1}</text></g>` : '';
    const anim = o.animate ? ` style="animation-delay:${(i * 60).toFixed(0)}ms"` : '';
    if (r.dash || r.thin || r.who === 'trade') {
      const d = smooth(r.d);
      return `<g class="egm-thin${o.animate ? ' draw' : ''}"${anim}><path class="egm-route-halo" d="${d}"/><path class="egm-route ${r.who}${r.dash ? ' dash' : ''}" d="${d}" marker-end="url(#${id}-head)"/></g>${num}`;
    }
    const [a, b] = [r.d[0], r.d.at(-1)];
    const fill = r.who === 'rus' ? `url(#${id}-g${i})` : r.who === 'enemy' ? `url(#${id}-h2)` : r.who === 'ally' ? `url(#${id}-dots)` : '#fff';
    return `<linearGradient id="${id}-g${i}" gradientUnits="userSpaceOnUse" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#6E6E6E"/></linearGradient>
      <path class="egm-wedge ${r.who}${o.animate ? ' draw' : ''}" d="${wedge(r.d, 30 * ws, 11 * ws, 34 * ws, 34 * ws)}" style="fill:${fill}${o.animate ? `;animation-delay:${i * 60}ms` : ''}"/>${num}`;
  };
  const showAreaLabels = o.areaLabels !== false;
  return `<svg class="egm-svg" viewBox="0 0 ${W} ${H}"${o.slice ? ' preserveAspectRatio="xMidYMid slice"' : ''} role="img" aria-label="${esc(o.aria || m.title || 'Историческая схема')}" style="--fs:${fs}px">
    <defs><marker id="${id}-head" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4.2" markerHeight="4.2" orient="auto-start-reverse" markerUnits="userSpaceOnUse" style="overflow:visible"><path class="egm-head" d="M-8 -6L10 5L-8 16L-3 5z"/></marker>
      <clipPath id="${id}-c"><rect width="${W}" height="${H}"/></clipPath>
      <clipPath id="${id}-l"><path d="${m.land}" clip-rule="evenodd"/></clipPath>
      <pattern id="${id}-h" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V11" class="egm-hatch"/></pattern>
      <pattern id="${id}-h2" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="9" height="9" fill="#fff"/><path d="M0 0V9" class="egm-hatch"/></pattern>
      <pattern id="${id}-dots" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#fff"/><circle cx="5" cy="5" r="1.6" class="egm-dot"/></pattern></defs>
    <g clip-path="url(#${id}-c)">
    <rect class="egm-sea" width="${W}" height="${H}"/>
    <path class="egm-land" d="${m.land}" fill-rule="evenodd"/>
    ${areas.length ? `<g clip-path="url(#${id}-l)">${areas.map((a) => `<path class="egm-area ${a.kind}${a.hatch ? ' hatch' : ''}${o.hideArea === a.t ? ' q' : ''}" d="${poly(a.d)}"${a.kind === 'won' || a.kind === 'lost' || a.hatch || o.hideArea === a.t ? ` style="fill:url(#${id}-${a.kind === 'lost' ? 'dots' : 'h'})"` : ''}/>`).join('')}
      ${areas.filter((a) => a.kind === 'rus').map((a) => `<path class="egm-area-in" d="${poly(a.d)}"/>`).join('')}</g>` : ''}
    ${m.lakes.map((l) => `<path class="egm-lake" d="${l.d.length > 4 ? smooth(l.d, true) : poly(l.d)}"/>`).join('')}
    ${m.rivers.map((r) => `<path class="egm-river" d="${smooth(r.d)}"/>`).join('')}
    <path class="egm-coast" d="${m.land}" fill-rule="evenodd"/>
    ${(m.borders || []).map((b) => `<path class="egm-border${b.front ? ` front f${b.front}` : ''}" d="${smooth(b.d)}"/>`).join('')}
    ${showAreaLabels ? rivL.map((l) => `<text class="egm-t river" transform="translate(${f1(l.xy[0])} ${f1(l.xy[1])}) rotate(${f1(l.ang)})" y="-7">${esc(l.t)}</text>`).join('') : ''}
    ${showAreaLabels ? areas.filter((a) => a.at).map((a) => (o.hideArea === a.t ? `<g class="egm-qm"><circle cx="${a.at[0]}" cy="${a.at[1]}" r="22"/><text x="${a.at[0]}" y="${a.at[1] + 9}">?</text></g>` : areaLabel(a, W))).join('') : ''}
    ${showAreaLabels ? m.labels.map((l) => label(l.xy[0], l.xy[1], l.t, l.sea ? 'sea' : l.river ? 'river' : l.people ? 'people' : 'area')).join('') : ''}
    ${routes.map(arrow).join('')}
    ${places.map(mark).join('')}
    </g></svg>`;
}

/** Схема с подложкой и кнопкой увеличения. */
export function mapBox(m, o = {}, extra = '') {
  const area = o.hideArea ? (m.areas || []).find((a) => a.t === o.hideArea && a.at) : null;
  const focus = o.focus ? m.places.find((p) => p.n === o.focus) : area ? { xy: area.at } : null;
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
  // схема сразу видна целиком; увеличение только по кнопке с глазом
  requestAnimationFrame(() => fitMap(root));
  $$('[data-zoom]', root).forEach((b) => (b.onclick = () => {
    const box = b.closest('.egm-box');
    const on = box.classList.toggle('big');
    fitMap(box);
    b.setAttribute('aria-label', on ? 'Уменьшить схему' : 'Увеличить схему');
    if (on) centerOn(box);
  }));
}

/** Значки легенды — те же знаки, что на схеме (мини-SVG 44×22). */
let swId = 0;
function swatch(kind, who, dash, thin) {
  const id = `egsw${++swId}`;
  const defs = `<defs><pattern id="${id}-h" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V6" class="egm-hatch"/></pattern>
    <pattern id="${id}-d" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.1" class="egm-dot"/></pattern>
    <linearGradient id="${id}-g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#6E6E6E"/></linearGradient>
    <marker id="${id}-m" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto" markerUnits="userSpaceOnUse"><path class="egm-head" d="M0 0L10 5L0 10L3 5z"/></marker></defs>`;
  let body = '';
  if (kind === 'area') {
    if (who === 'rus') body = '<path d="M3 11H41" class="egm-area rus"/><path d="M3 11H41" class="egm-area-in"/>';
    else if (who === 'won' || who === 'hatch') body = `<rect x="3" y="3" width="38" height="16" style="fill:url(#${id}-h)" class="egm-area won"/>`;
    else if (who === 'lost') body = `<rect x="3" y="3" width="38" height="16" style="fill:url(#${id}-d)" class="egm-area lost"/>`;
    else body = '<path d="M3 11H41" class="egm-area"/>';
  } else if (kind === 'route') {
    if (dash || thin || who === 'trade') body = `<path d="M3 11H34" class="egm-route${dash ? ' dash' : thin ? '' : ' trade'}" style="stroke-width:2.2;stroke-dasharray:${dash ? '6 3' : thin ? 'none' : '2 3'}" marker-end="url(#${id}-m)"/>`;
    else {
      const fill = who === 'rus' ? `url(#${id}-g)` : who === 'enemy' ? `url(#${id}-h)` : who === 'ally' ? `url(#${id}-d)` : '#fff';
      body = `<path d="M2 4L9 11L2 18L28 15L28 19L42 11L28 3L28 7Z" class="egm-wedge ${who}" style="fill:${fill};stroke-width:1.2"/>`;
    }
  } else if (kind === 'city') body = '<circle cx="22" cy="11" r="5" class="egm-city" style="stroke-width:2"/>';
  else if (kind === 'front') body = `<path d="M3 11H41" class="egm-border front f${who}"/>`;
  else if (kind === 'battle') body = '<path d="M14 3L27 16M30 3L17 16M24 19L29 14M20 19L15 14" class="egm-battle" style="stroke-width:2"/><path d="M27 16L30 19M17 16L14 19" class="egm-battle hilt" style="stroke-width:3.4"/>';
  return `<svg class="egm-sw" viewBox="0 0 44 22" aria-hidden="true">${defs}${body}</svg>`;
}
/** Стрелки одного похода (одно имя и годы) — одна строка легенды, пояснения собираем вместе. */
function legendRoutes(routes) {
  const rows = new Map();
  for (const r of routes) {
    const k = `${r.n}|${r.when || ''}|${r.who}|${r.dash ? 1 : 0}|${r.thin ? 1 : 0}`;
    const row = rows.get(k) || rows.set(k, { ...r, notes: [] }).get(k);
    if (r.note && !row.notes.includes(r.note)) row.notes.push(r.note);
  }
  return [...rows.values()];
}
const legend = (m) => `<ul class="egm-legend">${(m.areas || []).map((a) => `<li>${swatch('area', a.hatch ? 'hatch' : a.kind)}<span><b>${esc(a.legend || a.t)}</b></span></li>`).join('')}
  ${(m.borders || []).filter((b) => b.front && b.t).map((b) => `<li>${swatch('front', b.front)}<span><b>${esc(b.t)}</b></span></li>`).join('')}
  ${legendRoutes(m.routes).map((r) => `<li>${swatch('route', r.who, r.dash, r.thin)}<span><b>${esc(r.n)}</b>${r.when ? `, ${esc(r.when)}` : ''}${r.notes.length ? `<small>${esc(r.notes.join('; '))}</small>` : ''}</span></li>`).join('')}
  <li>${swatch('city')}<span>Город</span></li>${m.places.some((p) => p.kind === 'battle') ? `<li>${swatch('battle')}<span>Место сражения, осады</span></li>` : ''}</ul>`;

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
  // стрелки одного похода (несколько отрезков с одним именем) — один вопрос
  const uniq = [...new Map(m.routes.filter((x) => x.who !== 'trade' || m.routes.length === 1).map((x) => [x.n, x])).values()];
  for (const r of shuffle(uniq).slice(0, 2)) pool.push(routeEx(m, r));
  const ar = shuffle((m.areas || []).filter((a) => a.at))[0];
  if (ar) pool.push(areaEx(m, ar));
  pool.push(warEx(m));
  if (m.judg.length >= 4) pool.push(judgEx(m));
  ex.push(...shuffle(pool.filter(Boolean)).slice(0, n));
  return ex;
}
/** «Какая территория обозначена знаком «?»»: варианты — другие территории этой и соседних схем. */
export function areaEx(m, a) {
  const names = [...new Set(DATA.maps.slice().sort((x, y) => (x.id === m.id ? -1 : y.id === m.id ? 1 : Math.abs(x.block - m.block) - Math.abs(y.block - m.block)))
    .flatMap((x) => (x.areas || []).filter((y) => y.at).map((y) => y.t)))].filter((t) => t !== a.t);
  const alt = shuffle(names.slice(0, 6)).slice(0, 3);
  if (alt.length < 3) return null;
  return { type: 'mapArea', m, a, label: 'Какая территория обозначена на схеме знаком «?»', opts: shuffle([opt(esc(a.t), true), ...alt.map((x) => opt(esc(x), false))]), right: `<b>${esc(a.t)}</b>` };
}
export function routeEx(m, r) {
  const seen = new Set([r.n]);
  const cand = DATA.maps.flatMap((x) => x.routes.map((y) => ({ ...y, b: x.block }))).filter((x) => x.who === r.who && !seen.has(x.n) && seen.add(x.n));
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
  loadAtlasPhotos();
  return {
    mapStudy(host, ctx, e) {
      host.innerHTML = `<p class="cz-label">Изучите схему</p><h2 class="egm-h">${esc(e.m.title)} <small>${esc(e.m.sub)}</small></h2>
        ${mapBox(e.m, { animate: true })}${atlasBtn(e.m.id)}<p class="egm-lead">${esc(e.m.lead)}</p>${legend(e.m)}`;
      wireZoom(host);
      wireAtlasBtn(host, e.m);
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
    mapArea(host, ctx, e) {
      const r = choice(host, ctx, { ...e, prompt: mapBox(e.m, { hideArea: e.a.t, routes: 'none', near: true }) });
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

/* ================================================================ фото карты из атласа */
let atlasPhotos = null, atlasReady = null;
const loadAtlasPhotos = () => (atlasPhotos ||= fetch('/course/maps/atlas.json').then((r) => r.json()).catch(() => ({})).then((P) => (atlasReady = P)));

/** Кнопка атласа: если листы уже загружены, видна сразу (без сдвига вёрстки). */
const atlasBtn = (id) => `<div class="egm-atl-row"><button type="button" class="cz-btn small ghost atl-btn" data-atlas${atlasReady?.[id]?.length ? '' : ' hidden'}
  title="Нажмите, чтобы открыть. Удерживайте, чтобы взглянуть">${ic('map')} Показать атлас</button></div>`;

/** Короткое нажатие открывает атлас целиком (закрыть крестиком), удержание показывает его, пока кнопка нажата. */
function wireAtlasBtn(root, m) {
  loadAtlasPhotos().then((P) => {
    const sheets = P[m.id], b = $('[data-atlas]', root);
    if (!sheets?.length || !b) return;
    b.hidden = false;
    let timer = 0, peek = null, skipUntil = 0;
    const preload = () => { const im = new Image(); im.src = sheets[0].src; };
    const end = () => {
      clearTimeout(timer); timer = 0;
      if (peek) { peek(); peek = null; skipUntil = Date.now() + 500; }
    };
    b.onpointerdown = (ev) => {
      if (ev.button !== 0) return;
      preload();
      try { b.setPointerCapture(ev.pointerId); } catch { /* старые браузеры */ }
      timer = setTimeout(() => { timer = 0; peek = peekAtlas(sheets[0], b); haptic('tap'); }, 260);
    };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = end;
    b.oncontextmenu = (ev) => ev.preventDefault();
    b.onfocus = b.onmouseenter = preload;
    b.onclick = () => { if (Date.now() < skipUntil) return; openAtlas(sheets, m.title, b); };
  });
}

/** Взгляд на карту из атласа: карточка вырастает из кнопки и исчезает, когда кнопку отпускают. */
function peekAtlas(sh, from) {
  const v = document.createElement('div');
  v.className = 'atl-peek';
  v.setAttribute('aria-hidden', 'true');
  v.innerHTML = `<figure class="atl-peek-card"><img src="${esc(sh.src)}" width="${sh.w}" height="${sh.h}" alt=""><figcaption>${esc(sh.cap)}</figcaption></figure>`;
  document.body.appendChild(v);
  const card = v.firstElementChild, r = from.getBoundingClientRect();
  card.style.transformOrigin = `${r.left + r.width / 2 - card.offsetLeft}px ${r.top + r.height / 2 - card.offsetTop}px`;
  return () => { v.classList.add('out'); setTimeout(() => v.remove(), 140); };
}

/** Полноэкранный просмотр страниц атласа: листы переключаются, нажатие на карту увеличивает её до натурального размера. */
function openAtlas(sheets, title, opener) {
  let i = 0;
  const v = document.createElement('div');
  v.className = 'atl-view';
  v.setAttribute('role', 'dialog');
  v.setAttribute('aria-modal', 'true');
  v.setAttribute('aria-label', `Карта из атласа: ${title}`);
  v.innerHTML = `<div class="atl-bar"><b class="atl-cap" aria-live="polite"></b>
      ${sheets.length > 1 ? `<div class="atl-pg" role="tablist" aria-label="Листы атласа">${sheets.map((_, k) => `<button role="tab" data-pg="${k}" aria-label="Лист ${k + 1}">${k + 1}</button>`).join('')}</div>` : ''}
      <button class="atl-x" data-x aria-label="Закрыть">${ic('close')}</button></div>
    <div class="atl-scroll"><img class="atl-img" alt="" decoding="async"></div>
    <p class="atl-hint">Нажмите на карту, чтобы увеличить</p>`;
  const img = $('.atl-img', v), box = $('.atl-scroll', v);
  const show = (k) => {
    i = k;
    const sh = sheets[k];
    v.classList.remove('zoom');
    img.width = sh.w; img.height = sh.h;
    img.src = sh.src;
    img.alt = sh.cap;
    $('.atl-cap', v).textContent = sh.cap;
    $$('[data-pg]', v).forEach((b, n) => b.setAttribute('aria-selected', String(n === k)));
  };
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    document.body.classList.remove('atl-lock');
    v.classList.add('out');
    setTimeout(() => v.remove(), 160);
    opener?.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowRight' && i < sheets.length - 1) show(i + 1);
    else if (e.key === 'ArrowLeft' && i > 0) show(i - 1);
  };
  img.onclick = (e) => {
    const zoomed = v.classList.toggle('zoom');
    if (zoomed) {
      // Увеличиваем к точке нажатия.
      const r = img.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      requestAnimationFrame(() => box.scrollTo(fx * img.offsetWidth - box.clientWidth / 2, fy * img.offsetHeight - box.clientHeight / 2));
    }
  };
  $$('[data-pg]', v).forEach((b) => (b.onclick = () => show(Number(b.dataset.pg))));
  $('[data-x]', v).onclick = close;
  document.addEventListener('keydown', onKey, true);
  document.body.classList.add('atl-lock');
  document.body.appendChild(v);
  show(0);
  $('[data-x]', v).focus();
}

/* ================================================================ страницы атласа */
export async function renderAtlas(app, key, head, blocks) {
  const D = await loadMaps();
  const groups = blocks.map((b) => ({ b, maps: D.maps.filter((m) => m.block === b.n) })).filter((g) => g.maps.length);
  app.innerHTML = `${head}
    <div class="egm-intro"><p>Схемы по картам школьных атласов истории России, как в заданиях ЕГЭ 9–12: территории, походы, сражения, города. Откройте схему, разберите легенду и проверьте себя.</p>
      <a class="cz-btn small" href="#/ege/${key}/train/maps">${ic('dumbbell')} Тренировать все карты</a></div>
    ${groups.map(({ b, maps }) => `<section class="egm-group"><h2><span class="eg-acc-n">${b.n}</span>${esc(b.title)}</h2>
      <div class="egm-list">${maps.map((m) => `<a class="egm-card" href="#/ege/${key}/atlas/${m.id}"><span class="egm-thumb">${mapSvg(m, { labels: false, areaLabels: false, aria: m.title, slice: true })}</span>
        <span class="egm-card-t"><b>${esc(m.title)}</b><small>${esc(m.sub)}</small></span></a>`).join('')}</div></section>`).join('')}`;
}

export async function renderAtlasMap(app, key, head, id) {
  const D = await loadMaps();
  const m = D.byId.get(id);
  if (!m) { app.innerHTML = `${head}<p class="eg-empty">Схема не найдена. <a href="#/ege/${key}/atlas">К атласу</a></p>`; return; }
  let hideLabels = false;
  const draw = () => {
    $('[data-mapslot]', app).innerHTML = mapBox(m, { labels: !hideLabels, animate: true });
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
    <div data-mapslot></div>
    <div class="egm-tip" data-tip hidden aria-live="polite"></div>
    <div class="egm-tools"><label class="cz-switch"><input type="checkbox" data-hide><span></span>Скрыть подписи и проверить себя</label>
      <span class="egm-tools-b"><button type="button" class="cz-btn small ghost atl-btn" data-atlas hidden title="Нажмите, чтобы открыть. Удерживайте, чтобы взглянуть">${ic('map')} Показать атлас</button>
      <a class="cz-btn small" href="#/ege/${key}/train/map-${m.id}">${ic('dumbbell')} Тренировать эту карту</a></span></div>
    <p class="egm-lead">${esc(m.lead)}</p>
    <h2 class="egm-sub">Легенда</h2>${legend(m)}${m.src ? `<p class="egm-src">По карте: ${esc(m.src.atlas)}, с. ${esc(m.src.pages)}</p>` : ''}
    <h2 class="egm-sub">Объекты на схеме</h2>
    <div class="egm-places">${m.places.map((p) => `<button class="egm-pl ${p.kind}" data-pl="${esc(p.n)}"><b>${esc(p.n)}</b>${p.note ? `<small>${esc(p.note)}</small>` : ''}</button>`).join('')}</div>`;
  draw();
  wireAtlasBtn(app, m);
  $('[data-hide]', app).onchange = (ev) => { hideLabels = ev.target.checked; $('[data-tip]', app).hidden = true; draw(); };
  $$('[data-pl]', app).forEach((b) => (b.onclick = () => {
    const g = $$('.egm-place', app).find((x) => x.dataset.place === b.dataset.pl);
    showPlace(b.dataset.pl, g);
    $('[data-mapslot]', app).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
}
export { WHO };
