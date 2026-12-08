#!/usr/bin/env node
/*
 * Собирает атлас курса ЕГЭ по истории: public/course/ege-maps.json.
 *
 * Источник исторического слоя — атласы из папки «история+общ / Атласы История России»
 * (6, 7, 8, 9 классы и 10–11 классы). Для каждой схемы в scripts/course/ege/maps-atlas.js
 * записаны страницы атласа, опорные точки (пиксель страницы ↔ широта и долгота города)
 * и обведённые по странице территории государств, границы и стрелки походов в пикселях.
 * Здесь пиксели атласа пересчитываются в широту и долготу (подгонка по опорным точкам),
 * а затем в координаты схемы шириной 1000.
 *
 * Суша — береговая линия Natural Earth 1:50m (scripts/course/geo/land-50m.json, пакет world-atlas, ISC):
 * только как подложка, всё историческое содержание взято из атласов.
 * Города, места сражений, суждения — scripts/course/ege/maps.js.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { FRAMES, RIVERS, LAKES, MAPS } = require('./ege/maps.js');
const ATLAS = require('./ege/maps-atlas.js');

const W = 1000; // ширина схемы в условных пикселях
const topo = JSON.parse(fs.readFileSync(path.join(__dirname, 'geo', 'land-50m.json'), 'utf8'));

/* --- раскодировать TopoJSON (квантованные дуги с дельта-кодированием) --- */
const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
const arcs = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
const ring = (ids) => { const out = []; for (const i of ids) { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; out.push(...(out.length ? a.slice(1) : a)); } return out; };
const polys = [];
for (const g of topo.objects.land.geometries) {
  const P = g.type === 'Polygon' ? [g.arcs] : g.arcs;
  for (const poly of P) polys.push(poly.map(ring));
}

function projector(fr) {
  const [lon0, lon1] = fr.lon, [lat0, lat1] = fr.lat;
  const k = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180);
  const sc = W / ((lon1 - lon0) * k);
  const H = Math.round((lat1 - lat0) * sc);
  const p = ([lat, lon]) => [+(((lon - lon0) * k) * sc).toFixed(1), +((lat1 - lat) * sc).toFixed(1)];
  return { p, H, sc };
}

/** Путь суши, обрезанный по рамке с запасом и прореженный до ~2 px. */
function landPath(fr, proj) {
  const pad = 3;
  const inBox = (r) => { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const [lon, lat] of r) { a = Math.min(a, lon); b = Math.max(b, lon); c = Math.min(c, lat); e = Math.max(e, lat); } return b > fr.lon[0] - pad && a < fr.lon[1] + pad && e > fr.lat[0] - pad && c < fr.lat[1] + pad; };
  let d = '';
  // рамка за 180-м меридианом (Чукотка): западное полушарие переносим на +360°, иначе шов полигона рисует полосы через всю схему
  // (кольцо целиком в западном полушарии — переносим всё, у Евразии — только чукотский край западнее −100°)
  const wrap = fr.lon[1] > 180 ? (r) => {
    const all = r.every(([lon]) => lon < 0);
    return r.map(([lon, lat]) => [all || lon < -100 ? lon + 360 : lon, lat]);
  } : (r) => r;
  for (const poly0 of polys) {
    const poly = poly0.map(wrap);
    if (!inBox(poly[0])) continue;
    for (const r of poly) {
      if (r.length < 4 || !inBox(r)) continue;
      // точки за рамкой прижимаем к её краю; подряд идущие точки на одном краю схлопываем
      const box = { la0: fr.lat[0] - pad, la1: fr.lat[1] + pad, lo0: fr.lon[0] - pad, lo1: fr.lon[1] + pad };
      const edge = ([la, lo]) => (la <= box.la0 ? 'S' : la >= box.la1 ? 'N' : '') + (lo <= box.lo0 ? 'W' : lo >= box.lo1 ? 'E' : '');
      const cl = r.map(([lon, lat]) => [Math.max(box.la0, Math.min(box.la1, lat)), Math.max(box.lo0, Math.min(box.lo1, lon))]);
      const keep = cl.filter((q, i) => { const e = edge(q); if (!e) return true; const a = cl[i - 1], b = cl[i + 1]; return !(a && b && edge(a) === e && edge(b) === e); });
      const pts = [];
      let last = null;
      for (const ll of keep) {
        const q = proj.p(ll);
        if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 2) continue;
        pts.push(q); last = q;
      }
      if (pts.length < 3) continue;
      d += 'M' + pts.map((q) => `${Math.round(q[0])} ${Math.round(q[1])}`).join('L') + 'Z';
    }
  }
  return d;
}

/* --- привязка страницы атласа: пиксель (x, y) → [широта, долгота] --- */
/** Решить систему линейных уравнений (метод Гаусса с выбором главного элемента). */
function solve(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('вырожденная система опорных точек');
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}
/** Подогнать преобразование по опорным точкам: аффинное (меньше 8 точек) или квадратичное. */
function fitGeo(ctrl, id) {
  const quad = ctrl.length >= 8;
  // на развороте с целой Сибирью (коническая проекция, 150° долготы) квадратичной поправки мало: при 30+ точках — кубическая
  const cubic = ctrl.length >= 30;
  // нормируем пиксели, чтобы квадратичные члены не теряли точность
  const cx = ctrl.reduce((s, c) => s + c.x, 0) / ctrl.length, cy = ctrl.reduce((s, c) => s + c.y, 0) / ctrl.length;
  const basis = (x, y) => { const u = (x - cx) / 1000, v = (y - cy) / 1000; return cubic ? [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v] : quad ? [1, u, v, u * u, u * v, v * v] : [1, u, v]; };
  const fitOne = (key) => {
    const rows = ctrl.map((c) => basis(c.x, c.y));
    const k = rows[0].length;
    const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)));
    const b = Array.from({ length: k }, (_, i) => rows.reduce((s, r, n) => s + r[i] * ctrl[n][key], 0));
    return solve(A, b);
  };
  const cLat = fitOne('lat'), cLon = fitOne('lon');
  const f = (x, y) => { const bs = basis(x, y); return [bs.reduce((s, v, i) => s + v * cLat[i], 0), bs.reduce((s, v, i) => s + v * cLon[i], 0)]; };
  // невязка в километрах: если точка прочитана со страницы неверно, сборка об этом скажет
  const res = ctrl.map((c) => { const [la, lo] = f(c.x, c.y); return { n: c.n, km: Math.hypot((la - c.lat) * 111, (lo - c.lon) * 111 * Math.cos(c.lat * Math.PI / 180)) }; });
  const worst = res.reduce((a, b) => (b.km > a.km ? b : a), { km: 0 });
  if (process.env.GEO_DEBUG === id) console.log(res.map((r) => `${r.n}: ${r.km.toFixed(0)}`).join(', '));
  return { f, worst, mean: res.reduce((s, r) => s + r.km, 0) / res.length, quad, cubic };
}

const inFrame = (fr, pts) => pts.some(([lat, lon]) => lon >= fr.lon[0] - 1 && lon <= fr.lon[1] + 1 && lat >= fr.lat[0] - 1 && lat <= fr.lat[1] + 1);
const r1 = (v) => Math.round(v * 10) / 10;
const line = (proj, pts) => pts.map((q) => proj.p(q).map(r1));
/** Убрать точки ближе 3 px друг к другу (обводка по странице бывает частой). */
const thin = (d, min = 3) => d.filter((q, i) => i === 0 || i === d.length - 1 || Math.hypot(q[0] - d[i - 1][0], q[1] - d[i - 1][1]) >= min);

/** Все города всех схем: опорные точки можно указывать по имени. */
const KNOWN = new Map();
for (const m of MAPS) for (const p of m.places) if (!KNOWN.has(p.n)) KNOWN.set(p.n, p.ll);
for (const [n, ll] of Object.entries(ATLAS.TOWNS || {})) KNOWN.set(n, ll);

const KINDS = new Set(['rus', 'foe', 'ally', 'other', 'other2', 'lost', 'won']);
const WHO = new Set(['rus', 'enemy', 'enemy2', 'trade', 'ally']);

const out = { w: W, maps: [] };
const errors = [];
const report = [];
for (const m of MAPS) {
  const A = ATLAS.MAPS[m.id];
  const fr = (A && A.frame) || m.frameOverride || FRAMES[m.frame];
  if (!fr) { errors.push(`${m.id}: нет рамки`); continue; }
  const proj = projector(fr);
  const check = (what, ll) => { if (!inFrame({ lon: [fr.lon[0] + 0.3, fr.lon[1] - 0.3], lat: [fr.lat[0] + 0.3, fr.lat[1] - 0.3] }, [ll])) errors.push(`${m.id}: ${what} вне рамки`); };
  m.places.forEach((pl) => { if (!/за рамкой/.test(pl.note || '')) check(pl.n, pl.ll); });

  let areas = [], borders = [], routes, rivers, lakes, src = null;
  const sheetLabels = [];
  if (A) {
    const sheets = A.sheets || [A];
    for (const [si, S] of sheets.entries()) {
      const ctrl = S.ctrl.map(([x, y, a, b]) => {
        const ll = typeof a === 'string' ? KNOWN.get(a) : [a, b];
        if (!ll) { errors.push(`${m.id}: опорная точка «${a}» без координат`); return null; }
        return { x, y, lat: ll[0], lon: ll[1], n: typeof a === 'string' ? a : `${a}°, ${b}°` };
      }).filter(Boolean);
      if (ctrl.length < 4) { errors.push(`${m.id}: меньше 4 опорных точек`); continue; }
      // допуск — 4% ширины схемы: на мелкомасштабных картах атласа точка города занимает десятки километров
      const tol = Math.max(40, 0.04 * (fr.lon[1] - fr.lon[0]) * 111 * Math.cos(((fr.lat[0] + fr.lat[1]) / 2) * Math.PI / 180));
      // точку, прочитанную со страницы с ошибкой, отбрасываем (пока остаётся не меньше 8), и сообщаем об этом
      let geo = fitGeo(ctrl, m.id), used = ctrl.slice();
      const dropped = [];
      while (geo.worst.km > tol && used.length > 8) {
        dropped.push(`${geo.worst.n} (${geo.worst.km.toFixed(0)} км)`);
        used = used.filter((c) => c.n !== geo.worst.n);
        geo = fitGeo(used, m.id);
      }
      report.push(`${(m.id + (sheets.length > 1 ? '/' + (si + 1) : '')).padEnd(15)} опорных ${String(used.length).padStart(2)} (${geo.cubic ? 'куб.' : geo.quad ? 'квадр.' : 'афф.'}), невязка ср. ${geo.mean.toFixed(0)} км, макс. ${geo.worst.km.toFixed(0)} км (${geo.worst.n})`);
      if (dropped.length) report.push(`${''.padEnd(15)} отброшены: ${dropped.join(', ')}`);
      if (geo.worst.km > tol) errors.push(`${m.id}: опорная точка «${geo.worst.n}» не сходится с остальными на ${geo.worst.km.toFixed(0)} км`);
      const toLL = (q) => (q[2] === 'll' ? [q[0], q[1]] : geo.f(q[0], q[1]));
      const conv = (px) => thin(px.map((q) => proj.p(toLL(q)).map(r1)));
      for (const a of S.areas || []) {
        if (!KINDS.has(a.kind)) errors.push(`${m.id}: неизвестный вид территории ${a.kind}`);
        areas.push({ t: a.t, kind: a.kind, d: conv(a.px), ...(a.at ? { at: proj.p(toLL(a.at)).map(r1) } : {}), ...(a.hatch ? { hatch: true } : {}), ...(a.legend ? { legend: a.legend } : {}) });
      }
      for (const b of S.borders || []) borders.push({ ...(b.t ? { t: b.t } : {}), ...(b.front ? { front: b.front } : {}), d: conv(b.px) });
      for (const r of S.routes || []) {
        if (!WHO.has(r.who)) errors.push(`${m.id}: неизвестная сторона ${r.who}`);
        (routes = routes || []).push({ n: r.n, who: r.who, ...(r.when ? { when: r.when } : {}), ...(r.note ? { note: r.note } : {}), ...(r.dash ? { dash: true } : {}), ...(r.thin ? { thin: true } : {}), d: conv(r.px) });
      }
      for (const r of S.rivers || []) (rivers = rivers || []).push({ n: r.n, d: conv(r.px) });
      for (const l of S.lakes || []) (lakes = lakes || []).push({ n: l.n, d: conv(l.px) });
      for (const l of S.labels || []) sheetLabels.push({ t: l.t, xy: proj.p(toLL(l.px)).map(r1), ...(l.sea ? { sea: true } : {}), ...(l.river ? { river: true } : {}), ...(l.people ? { people: true } : {}) });
    }
    src = A.src;
  }
  if (!routes) routes = m.routes.map((r) => ({ n: r.n, who: r.who, ...(r.when ? { when: r.when } : {}), ...(r.note ? { note: r.note } : {}), ...(r.dash ? { dash: true } : {}), d: line(proj, r.pts) }));
  if (!rivers) rivers = Object.entries(RIVERS).filter(([, pts]) => inFrame(fr, pts)).map(([n, pts]) => ({ n, d: line(proj, pts) }));
  // в легенде стрелок одно имя — одна строка, несколько стрелок одного похода объединяются
  out.maps.push({
    id: m.id, block: m.block, title: m.title, sub: m.sub, lead: m.lead, war: m.war, h: proj.H, ...(m.ws ? { ws: m.ws } : {}),
    land: landPath(fr, proj),
    rivers,
    lakes: lakes || Object.entries(LAKES).filter(([, pts]) => inFrame(fr, pts)).map(([n, pts]) => ({ n, d: line(proj, pts) })),
    areas, borders,
    places: m.places.filter((pl) => !/за рамкой/.test(pl.note || '')).map((pl) => ({ n: pl.n, xy: proj.p(pl.ll), kind: pl.kind || 'city', ...(pl.note ? { note: pl.note } : {}), ...(pl.win ? { win: pl.win } : {}), ...(pl.pos ? { pos: pl.pos } : {}) })),
    routes,
    labels: (m.labels || []).map((l) => ({ t: l.t, xy: proj.p(l.ll), ...(l.sea ? { sea: true } : {}) })).concat(sheetLabels, (A && A.sheets && A.labels || []).map((l) => ({ t: l.t, xy: proj.p(l.ll), ...(l.sea ? { sea: true } : {}), ...(l.river ? { river: true } : {}) }))),
    judg: (m.judg || []).map(([ok, s]) => ({ ok, s })),
    ...(src ? { src } : {}),
  });
}
if (report.length) console.log(report.join('\n'));
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
const file = path.join(__dirname, '..', '..', 'public', 'course', 'ege-maps.json');
fs.writeFileSync(file, JSON.stringify(out));
console.log(`ege-maps.json: карт ${out.maps.length}, по атласу ${Object.keys(ATLAS.MAPS).length}, ${(fs.statSync(file).size / 1024).toFixed(0)} КБ`);
