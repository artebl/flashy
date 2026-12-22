/*
 * Дорожка курса: лента, которая закрашивается по мере учёбы, и шаги на ней. У каждого шага видно название,
 * у текущего вместо подписи карточка с маскотом и одной кнопкой. Общая для всех курсов.
 */
import { $, $$, esc } from './core.js';
import { ic, mascot } from './bao.js';

const wave = (i) => Math.round(Math.sin((i * Math.PI) / 2.5) * 20);

/**
 * Шаги одного урока. rows: { id, title, note, kind, icon, done, cur, soon, href, cta, xp } или { html } для подарка.
 * tint — цвет урока, who — маскот курса.
 */
export function steps(rows, { tint, who }) {
  return `<ol class="st-path ${tint}">${rows.map((r, i) => {
    const x = `style="--x:${wave(i)}px"`;
    if (r.html !== undefined) return `<li class="st" ${x}>${r.html}</li>`;
    const node = (tag) => `<${tag} class="cz-node ${r.kind} ${tint}${r.done ? ' done' : ''}${r.cur ? ' cur' : ''}${r.soon ? ' soon' : ''}" id="n-${esc(r.id)}">${ic(r.done && r.icon !== 'trophy' ? 'check' : r.icon)}</${tag}>`;
    if (r.cur) {
      return `<li class="st cur" ${x} aria-current="step">${node('span')}
        <div class="st-card">${mascot(who, 'happy', 'st-m')}<b>${esc(r.title)}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}
        <a class="cz-btn" href="${r.href}">${esc(r.cta)}<span class="st-xp">+${r.xp} XP</span></a></div></li>`;
    }
    return `<li class="st" ${x}><button type="button" class="st-b" data-node="${esc(r.id)}" aria-expanded="false">${node('span')}
      <span class="st-t"><b>${esc(r.title)}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}</span><span class="cz-sr">${r.done ? ', пройден' : ''}</span></button></li>`;
  }).join('')}</ol>`;
}

/** Описание шага открывается прямо под его названием, второе нажатие закрывает. */
export function stepPop(root, id, html) {
  const b = $(`[data-node="${id}"]`, root), was = b.getAttribute('aria-expanded') === 'true';
  $$('.st-pop', root).forEach((x) => x.remove());
  $$('.st-b[aria-expanded="true"]', root).forEach((x) => x.setAttribute('aria-expanded', 'false'));
  if (was) return;
  const pop = document.createElement('div');
  pop.className = 'st-pop';
  pop.innerHTML = html;
  b.after(pop);
  b.setAttribute('aria-expanded', 'true');
}

/** Лента за шагами: рисуется по их настоящим местам, поэтому длинные названия и открытые описания её не ломают. */
export function ribbon(root) {
  const lists = $$('.st-path', root);
  const draw = (ol) => {
    const box = ol.getBoundingClientRect();
    if (!box.height) return;
    const pts = $$('.cz-node, .cz-chest', ol).map((n) => {
      const r = n.getBoundingClientRect();
      return { x: Math.round(r.left - box.left + r.width / 2), y: Math.round(r.top - box.top + r.height / 2), on: n.matches('.done, .cur, .open') };
    });
    let last = -1;
    pts.forEach((p, i) => { if (p.on) last = i; });
    const line = (a) => a.map((p, i) => { if (!i) return `M${p.x} ${p.y}`; const q = a[i - 1], m = (q.y + p.y) / 2; return `C${q.x} ${m} ${p.x} ${m} ${p.x} ${p.y}`; }).join('');
    let svg = $('.st-line', ol);
    if (!svg) { ol.insertAdjacentHTML('afterbegin', '<svg class="st-line" aria-hidden="true"><path/><path class="on"/></svg>'); svg = $('.st-line', ol); }
    const [all, on] = $$('path', svg);
    all.setAttribute('d', line(pts));
    on.setAttribute('d', last > 0 ? line(pts.slice(0, last + 1)) : '');
  };
  lists.forEach(draw);
  if (!('ResizeObserver' in window)) return;
  const ro = new ResizeObserver((es) => { if (!root.isConnected) ro.disconnect(); else es.forEach((e) => draw(e.target)); });
  lists.forEach((l) => ro.observe(l));
}
