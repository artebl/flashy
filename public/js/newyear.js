/*
 * Новогоднее оформление: гирлянда под верхней панелью, тихий снег за карточками, колпаки у героев
 * (рисунок в bao.js, показывает их класс ny на html) и дни до праздника на пути курса.
 * Включено сразу, выключается в настройках. Снег молчит в уроках, в фоне и при «уменьшить движение».
 */
import { plural } from './core.js';

const KEY = 'flashy-ny';
export const nyOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export function setNewYear(on) {
  try { on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, 'off'); } catch { /* приватный режим */ }
  apply();
}
function apply() {
  const on = nyOn();
  document.documentElement.classList.toggle('ny', on);
  on ? startSnow() : stopSnow();
}
export function initNewYear() {
  const nav = document.querySelector('.nav');
  if (nav) {
    const g = document.createElement('div');
    g.className = 'ny-lights';
    g.setAttribute('aria-hidden', 'true');
    g.innerHTML = '<i></i><i></i>';
    nav.append(g);
  }
  apply();
}

/* ---------------------------------------------------------------- дни до праздника */
const TREE = '<svg class="ny-tree" viewBox="0 0 40 44" aria-hidden="true"><path d="M18 36h4v6h-4z" fill="#C98A4B"/><path d="M20 5 30 18h-5l8 10h-6l7 9H6l7-9H7l8-10h-5z" fill="#8BE36B"/><path d="M20 1l1.6 3.3 3.6.5-2.6 2.5.6 3.6L20 9.2l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" fill="#FFB948"/><circle cx="17" cy="20" r="2.2" fill="#FF5A55"/><circle cx="24" cy="26" r="2.2" fill="#00ABFE"/><circle cx="14" cy="32" r="2.2" fill="#00ABFE"/><circle cx="26" cy="33" r="2.2" fill="#FF5A55"/></svg>';
/** Плашка на пути курса: сколько дней до Нового года, в первые дни января поздравление. */
export function nyCount() {
  if (!nyOn()) return '';
  const d = new Date();
  if (d.getMonth() === 0 && d.getDate() <= 10) return `<div class="ny-count">${TREE}<b>С Новым годом!</b></div>`;
  if (d.getMonth() < 10) return '';
  const left = Math.round((new Date(d.getFullYear() + 1, 0, 1) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  return `<div class="ny-count">${TREE}<span>До Нового года</span><b>${plural(left, 'день', 'дня', 'дней')}</b></div>`;
}

/* ---------------------------------------------------------------- снег */
let cv = null, raf = 0, flakes = [], last = 0, W = 0, H = 0;
const quiet = () => document.hidden || document.body.matches('.cz-playing, .study-mode') || !!document.querySelector('.atl-view, .tb-pick');
const flake = () => ({ x: Math.random() * W, y: Math.random() * H, r: 1.6 + Math.random() * 2.6, v: 12 + Math.random() * 22, a: Math.random() * 6.28, w: 0.4 + Math.random() * 0.7 });
/**
 * Холст по размеру экрана. Safari при обновлении и прокрутке шлёт resize на каждом кадре (высота окна меняется),
 * поэтому смотрим на сам холст, а летящие снежинки оставляем на месте: новые добавляем, только если не хватает.
 */
function size() {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h || (w === W && h === H)) return;
  if (W) for (const f of flakes) f.x *= w / W;
  W = w; H = h;
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = W * dpr;
  cv.height = H * dpr;
  cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.max(14, Math.min(44, Math.round((W * H) / 24000)));
  flakes.length = Math.min(flakes.length, n);
  while (flakes.length < n) flakes.push(flake());
  if (!quiet()) draw();
}
function frame(t) {
  raf = requestAnimationFrame(frame);
  if (t - last < 33) return; // 30 кадров в секунду снегу хватает
  const dt = Math.min(0.05, (t - last) / 1000); // после подвисания снег не догоняет упущенное
  last = t;
  const hide = quiet();
  cv.style.opacity = hide ? '0' : '1';
  if (hide) return;
  for (const f of flakes) {
    f.y += f.v * dt;
    f.a += f.w * dt;
    if (f.y > H + 8) { f.y = -8; f.x = Math.random() * W; }
  }
  draw();
}
function draw() {
  const g = cv.getContext('2d');
  g.clearRect(0, 0, W, H);
  const col = document.documentElement.classList.contains('dark') ? 'rgba(255,255,255,.45)' : '#CDE5F6';
  g.fillStyle = col;
  g.strokeStyle = col;
  for (const f of flakes) {
    const x = f.x + Math.sin(f.a) * 14;
    g.beginPath();
    if (f.r > 3.2) { // крупные: снежинки из трёх палочек
      g.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) { const b = f.a * 0.5 + (k * Math.PI) / 3, dx = Math.cos(b) * f.r * 1.7, dy = Math.sin(b) * f.r * 1.7; g.moveTo(x - dx, f.y - dy); g.lineTo(x + dx, f.y + dy); }
      g.stroke();
    } else { g.arc(x, f.y, f.r, 0, 6.283); g.fill(); }
  }
}
function startSnow() {
  if (cv || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  cv = document.createElement('canvas');
  cv.className = 'ny-snow';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  size();
  addEventListener('resize', size);
  last = performance.now();
  raf = requestAnimationFrame(frame);
}
function stopSnow() {
  if (!cv) return;
  cancelAnimationFrame(raf);
  removeEventListener('resize', size);
  cv.parentNode.removeChild(cv);
  cv = null;
  flakes = [];
  W = H = 0;
}
