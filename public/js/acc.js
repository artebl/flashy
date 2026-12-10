/*
 * Раскрывающиеся разделы (details): открываются и сворачиваются плавно, а не прыжком.
 * В списке разделов (.eg-acc) открыт только один: нажали на другой, прошлый сворачивается,
 * а заголовок под пальцем остаётся на своём месте. Нажать можно и посреди движения: раздел повернёт обратно.
 */
import { $$ } from './core.js';

const MS = 260, EASE = 'cubic-bezier(.3, .9, .3, 1)';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const moving = new WeakMap(); // раздел → { anim, open }
/** Открыт или уже открывается. */
const isOpen = (d) => (moving.has(d) ? moving.get(d).open : d.open);

function turn(d, open) {
  if (isOpen(d) === open) return;
  const was = moving.get(d), from = d.offsetHeight;
  if (was) was.anim.cancel();
  moving.delete(d);
  if (still()) { d.classList.remove('folding'); d.open = open; return; }
  d.open = true;
  d.classList.toggle('folding', !open); // стрелка поворачивается сразу, а содержимое прячется в конце
  const cs = getComputedStyle(d);
  const edge = ['borderTopWidth', 'borderBottomWidth', 'paddingTop', 'paddingBottom'].reduce((n, k) => n + (parseFloat(cs[k]) || 0), 0);
  const full = d.offsetHeight, shut = d.firstElementChild.offsetHeight + edge;
  // Ниже экрана движения не видно: длинный список раскрываем до края, дальше он встаёт сам.
  const top = d.getBoundingClientRect().top, room = Math.max(shut, Math.min(full, innerHeight - top + 40));
  const a = open || top > 0 ? Math.min(from, room) : from, b = open ? room : shut;
  const frame = (h) => ({ height: `${h}px`, overflow: 'clip', boxSizing: 'border-box' });
  const anim = d.animate([frame(a), frame(b)], { duration: MS, easing: EASE });
  const me = { anim, open };
  moving.set(d, me);
  anim.onfinish = () => {
    if (moving.get(d) !== me) return;
    moving.delete(d);
    d.classList.remove('folding');
    d.open = open;
  };
}
/** Пока разделы двигаются, держит el на той же высоте экрана. */
function hold(el) {
  const y = el.getBoundingClientRect().top, until = performance.now() + MS + 60;
  const root = document.documentElement;
  root.style.overflowAnchor = 'none';
  let stop = false;
  const halt = () => { stop = true; };
  // Человек сам повёл страницу: не спорим с пальцем.
  window.addEventListener('touchmove', halt, { passive: true });
  window.addEventListener('wheel', halt, { passive: true });
  const step = () => {
    const off = el.getBoundingClientRect().top - y;
    if (!stop && Math.abs(off) >= 0.5) window.scrollBy(0, off);
    if (!stop && el.isConnected && performance.now() < until) { requestAnimationFrame(step); return; }
    root.style.overflowAnchor = '';
    window.removeEventListener('touchmove', halt);
    window.removeEventListener('wheel', halt);
  };
  return step;
}
export function initAcc() {
  document.addEventListener('click', (e) => {
    const sum = e.target.closest('summary'), d = sum && sum.parentElement;
    if (!d || d.tagName !== 'DETAILS' || e.defaultPrevented || e.target.closest('a, button, input')) return;
    e.preventDefault();
    const open = !isOpen(d);
    let keep = null;
    if (open && d.matches('.eg-acc')) {
      const rest = $$('details.eg-acc', d.closest('#app') || document).filter((x) => x !== d && isOpen(x) && !x.contains(d) && !d.contains(x));
      if (rest.length) { keep = hold(sum); rest.forEach((x) => turn(x, false)); }
    }
    turn(d, open);
    if (keep) keep();
  });
}
