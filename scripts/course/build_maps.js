#!/usr/bin/env node
/*
 * Собирает атлас курса ЕГЭ по истории: public/course/ege-maps.json.
 * Суша — Natural Earth 1:50m из пакета world-atlas (scripts/course/geo/land-50m.json, ISC),
 * реки, озёра, города и походы — scripts/course/ege/maps.js.
 * Проекция равнопромежуточная с поправкой на широту середины рамки: для схем этого
 * масштаба искажения незаметны, зато координаты легко проверять.
 * Все координаты переводятся в пиксели заранее, браузеру остаётся только нарисовать SVG.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { FRAMES, RIVERS, LAKES, MAPS } = require('./ege/maps.js');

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

/** Путь суши, обрезанный по рамке с запасом и прореженный до ~1.5 px. */
function landPath(fr, proj) {
  const pad = 3;
  const inBox = (r) => { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const [lon, lat] of r) { a = Math.min(a, lon); b = Math.max(b, lon); c = Math.min(c, lat); e = Math.max(e, lat); } return b > fr.lon[0] - pad && a < fr.lon[1] + pad && e > fr.lat[0] - pad && c < fr.lat[1] + pad; };
  let d = '';
  for (const poly of polys) {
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

const inFrame = (fr, pts) => pts.some(([lat, lon]) => lon >= fr.lon[0] - 1 && lon <= fr.lon[1] + 1 && lat >= fr.lat[0] - 1 && lat <= fr.lat[1] + 1);
const line = (proj, pts) => pts.map((q) => proj.p(q).map((v) => Math.round(v * 10) / 10));

const out = { w: W, maps: [] };
// изображения исторических атласов (public/course/maps/<id>.jpg + credits.json)
const CREDITS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'course', 'maps', 'credits.json'), 'utf8'));
const errors = [];
for (const m of MAPS) {
  const fr = m.frameOverride || FRAMES[m.frame];
  if (!fr) { errors.push(`${m.id}: нет рамки`); continue; }
  const proj = projector(fr);
  const check = (what, ll) => { if (!inFrame({ lon: [fr.lon[0] + 0.3, fr.lon[1] - 0.3], lat: [fr.lat[0] + 0.3, fr.lat[1] - 0.3] }, [ll])) errors.push(`${m.id}: ${what} вне рамки`); };
  m.places.forEach((pl) => { if (!/за рамкой/.test(pl.note || '')) check(pl.n, pl.ll); });
  out.maps.push({
    id: m.id, block: m.block, title: m.title, sub: m.sub, lead: m.lead, war: m.war, h: proj.H,
    land: landPath(fr, proj),
    rivers: Object.entries(RIVERS).filter(([, pts]) => inFrame(fr, pts)).map(([n, pts]) => ({ n, d: line(proj, pts) })),
    lakes: Object.entries(LAKES).filter(([, pts]) => inFrame(fr, pts)).map(([n, pts]) => ({ n, d: line(proj, pts) })),
    places: m.places.filter((pl) => !/за рамкой/.test(pl.note || '')).map((pl) => ({ n: pl.n, xy: proj.p(pl.ll), kind: pl.kind || 'city', ...(pl.note ? { note: pl.note } : {}) })),
    routes: m.routes.map((r) => ({ n: r.n, who: r.who, when: r.when, ...(r.note ? { note: r.note } : {}), ...(r.dash ? { dash: true } : {}), d: line(proj, r.pts) })),
    labels: (m.labels || []).map((l) => ({ t: l.t, xy: proj.p(l.ll), ...(l.sea ? { sea: true } : {}) })),
    judg: (m.judg || []).map(([ok, s]) => ({ ok, s })),
    ...(CREDITS[m.id] ? { real: { src: `/course/maps/${CREDITS[m.id].file}`, title: CREDITS[m.id].title, author: CREDITS[m.id].author, page: CREDITS[m.id].page, source: CREDITS[m.id].source, ...(CREDITS[m.id].url ? { url: CREDITS[m.id].url } : {}) } } : {}),
  });
  if (!CREDITS[m.id]) errors.push(`${m.id}: нет настоящей карты в public/course/maps/credits.json`);
  else if (!fs.existsSync(path.join(__dirname, '..', '..', 'public', 'course', 'maps', CREDITS[m.id].file))) errors.push(`${m.id}: нет файла ${CREDITS[m.id].file}`);
}
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
const file = path.join(__dirname, '..', '..', 'public', 'course', 'ege-maps.json');
fs.writeFileSync(file, JSON.stringify(out));
console.log(`ege-maps.json: карт ${out.maps.length}, ${(fs.statSync(file).size / 1024).toFixed(0)} КБ`);
