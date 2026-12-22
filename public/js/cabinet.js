/*
 * Главная страница курса: сцена с Луном, карточка «Сегодня» и шкаф, где ящик это урок, а внутри его шаги.
 * Одна на все курсы. Картинки (public/art, исходники в design/3d) только украшают: пока их нет, стоят цвет и размытая
 * заготовка того же размера, поэтому страница работает и ничего не прыгает.
 */
import { $, $$, esc } from './core.js';
import { ic } from './bao.js';
import { sfx, haptic } from './fx.js';

const ART = '/art/1/';
const drawn = new Set(); // сцены, которые уже показали: при перерисовке не проявляем их заново

/** Сцена и карточка «Сегодня». o: { key, met, kicker, title, text, href, cta, done, total } */
export function hero(o) {
  const src = `${ART}room-${o.key}${o.met ? '-done' : ''}`, seen = drawn.has(src);
  return `<section class="lx-hero" aria-label="Сегодня">
    <div class="lx-room"><picture><source srcset="${src}.avif" type="image/avif"><img src="${src}.webp" width="780" height="820" alt="" fetchpriority="low" decoding="${seen ? 'sync' : 'async'}" data-room="${src}"${seen ? ' class="on"' : ''}></picture></div>
    <div class="lx-today lx-paper"><p class="lx-k">${esc(o.kicker)}</p><h1>${esc(o.title)}</h1>${o.text ? `<p class="lx-sub">${esc(o.text)}</p>` : ''}
      ${o.total ? `<div class="cz-meter" role="img" aria-label="Пройдено ${o.done} из ${o.total}"><span style="width:${(o.done / o.total) * 100}%"></span></div>` : ''}
      ${o.href ? `<a class="cz-btn" href="${o.href}">${esc(o.cta)}</a>` : ''}</div></section>`;
}

/**
 * Шкаф. Один на показ страницы, а не на отрисовку: помнит, какие ящики открыты.
 * unit: { id, k, title, sub, guide, guideWhat, rows }, строка: { id, title, note, kind, icon, done, cur, lock } или { html }.
 */
export function cabinet() {
  const open = new Map(); // ящик → открыт ли, если его трогали руками
  const row = (r) => (r.html !== undefined ? `<li class="lx-step">${r.html}</li>`
    : `<li class="lx-step"><button type="button" class="cz-node ${r.kind}${r.done ? ' done' : ''}${r.cur ? ' cur' : ''}${r.lock ? ' lock' : ''}" data-node="${esc(r.id)}" id="n-${esc(r.id)}"${r.cur ? ' aria-current="step"' : ''}>
      <span class="lx-ic">${ic(r.done ? 'check' : r.icon)}</span><span class="lx-t"><b>${esc(r.title)}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}</span>
      ${r.cur ? '<span class="lx-now">Сейчас</span>' : ''}</button></li>`);
  return {
    level: (o) => `<div class="lx-level"><h2>${esc(o.title)}</h2>${o.sub ? `<p>${esc(o.sub)}</p>` : ''}
      <button type="button" class="cz-btn ghost small" data-levels>${esc(o.pick)}${ic('down')}</button></div>`,
    unit(u) {
      const steps = u.rows.filter((r) => r.id), done = steps.filter((r) => r.done).length, cur = steps.some((r) => r.cur);
      const st = done === steps.length ? 'full' : cur ? 'due' : 'new', on = open.has(u.id) ? open.get(u.id) : cur;
      return `<section class="lx-unit ${st}${on ? ' on' : ''}" data-unit="${esc(u.id)}">
        <h3><button type="button" class="lx-drawer" aria-expanded="${on}" aria-controls="u-${esc(u.id)}"><span class="lx-uk">${esc(u.k)}<i>${done === steps.length ? `${ic('check')} пройден` : done || cur ? `${done} из ${steps.length}` : ''}</i></span>
          <span class="lx-ut">${esc(u.title)}</span>${u.sub ? `<span class="lx-us" lang="zh-CN">${esc(u.sub)}</span>` : ''}</button></h3>
        <div class="lx-in" id="u-${esc(u.id)}"${on ? '' : ' inert'}><div class="lx-paper"><ul>${u.rows.map(row).join('')}
          ${u.guide ? `<li class="lx-step"><a class="lx-guide" href="${u.guide}"><span class="lx-ic">${ic('book')}</span><span class="lx-t"><b>${esc(u.guideWhat)}</b></span></a></li>` : ''}</ul></div></div></section>`;
    },
    /** Оживить: root уже на экране, onLevels открывает выбор уровня, at — шаг, который просят показать, cur — текущий. */
    bind(root, { onLevels, at, cur }) {
      const img = $('[data-room]', root);
      if (img && !img.classList.contains('on')) {
        const show = () => { drawn.add(img.dataset.room); img.classList.add('on'); };
        if (img.complete && img.naturalWidth) show(); else img.onload = show;
      }
      const lv = $('[data-levels]', root);
      if (lv) lv.onclick = onLevels;
      const toggle = (box, on) => {
        open.set(box.dataset.unit, on);
        box.classList.toggle('on', on);
        $('.lx-drawer', box).setAttribute('aria-expanded', on);
        $('.lx-in', box).inert = !on;
      };
      $$('.lx-drawer', root).forEach((b) => (b.onclick = () => { const box = b.closest('.lx-unit'); sfx('tap'); haptic('tap'); toggle(box, !box.classList.contains('on')); }));
      // Возврат к своему шагу не прокручиваем: он и так в карточке «Сегодня» наверху.
      const el = at && at !== cur && document.getElementById(`n-${at}`);
      if (el) { toggle(el.closest('.lx-unit'), true); requestAnimationFrame(() => el.scrollIntoView({ block: 'center' })); }
    },
  };
}

/** Окошко шага раскрывается прямо под его строкой, второе нажатие закрывает. */
export function stepPop(root, id, html) {
  const old = $('.cz-pop-node', root), same = old && old.dataset.id === id;
  if (old) old.remove();
  if (same) return;
  const pop = document.createElement('div'), b = document.getElementById(`n-${id}`);
  pop.className = 'cz-pop-node';
  pop.dataset.id = id;
  pop.innerHTML = html;
  b.after(pop);
  const close = (e) => { if (!pop.isConnected || !pop.contains(e.target)) { pop.remove(); document.removeEventListener('click', close); } };
  setTimeout(() => document.addEventListener('click', close), 0);
}

/** Пока курс грузится: та же раскладка, что у готовой страницы. */
export const pathSkeleton = () => `<div class="cz-page lx-home has-rail" aria-busy="true"><div class="cz-rail"><section class="lx-hero"><div class="lx-room"></div>
  <div class="lx-today lx-paper"><div class="cz-skel lx-sk1"></div><div class="cz-skel lx-sk2"></div><div class="cz-skel lx-sk3"></div></div></section></div>
  <div class="cz-col"><div class="cz-skel lx-skd"></div><div class="cz-skel lx-skd"></div><div class="cz-skel lx-skd"></div></div></div>`;
