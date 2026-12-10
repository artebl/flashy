/*
 * Смахивание карточек: одно на все колоды.
 * Пока палец на экране, карточка стоит ровно под ним, без сглаживания. Отпустили: дальше ведёт физика,
 * с той скоростью, с какой шёл палец. Карточку, которая ещё пружинит, можно поймать и повести дальше.
 */
/** Полоска у левого края экрана: свайп отсюда не двигает карточку, а возвращает назад (nav.js). */
export const DECK_EDGE = 30;
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Пружина: ведёт точку из from в to с начальной скоростью v (пикселей в миллисекунду). */
export function spring(from, to, v, paint, done, { k = 400, c = 30 } = {}) {
  const x = [...from], s = v.map((n) => n * 1000);
  let raf = 0, last = performance.now();
  const step = (now) => {
    let left = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    while (left > 0) {
      const h = Math.min(0.004, left);
      left -= h;
      for (let i = 0; i < x.length; i++) { s[i] += (-k * (x[i] - to[i]) - c * s[i]) * h; x[i] += s[i] * h; }
    }
    if (x.every((n, i) => Math.abs(n - to[i]) < 0.4 && Math.abs(s[i]) < 12)) { paint(...to); done(); return; }
    paint(...x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return { stop: () => cancelAnimationFrame(raf) };
}

/** Наклон карточки, уведённой на x пикселей. */
export const slant = (x) => (still() ? 0 : Math.max(-14, Math.min(14, x / 18)));

/**
 * Карточка улетает туда, куда её вели, с той же скоростью. После кнопки сначала маленький замах.
 * from: { x, y, v } — где её отпустили и как быстро шёл палец; без него карточку бросила кнопка.
 * Возвращает длительность. По дороге карточку уже не нажать, поэтому следующая готова сразу.
 */
export function toss(el, dir, from) {
  const drop = () => el.remove();
  if (!el.animate || still()) { drop(); return 0; }
  const x0 = from ? from.x : 0, y0 = from ? from.y : 0;
  const way = Math.max(80, innerWidth / 2 + el.offsetWidth * 0.7 - Math.abs(x0));
  const v = from ? Math.abs(from.v) : 0;
  const ms = from ? Math.round(Math.max(140, Math.min(260, way / Math.max(v, 1.5)))) : 260;
  // Разгон от скорости пальца: начало кривой совпадает с ней, рывка в момент отпускания нет.
  const s = Math.min(1.6, (v * ms) / way);
  const start = `translate3d(${x0}px, ${y0}px, 0) rotate(${slant(x0)}deg)`;
  const out = { transform: `translate3d(${dir * (way + Math.abs(x0))}px, ${from ? y0 * 1.6 : -30}px, 0) rotate(${dir * 20}deg)` };
  el.style.transition = 'none';
  el.style.transform = start;
  el.animate(from
    ? [{ transform: start }, out]
    : [{ transform: 'none', easing: 'ease-out' }, { transform: `translate3d(${-dir * 10}px, 4px, 0) rotate(${-dir * 2}deg)`, offset: 0.25, easing: 'cubic-bezier(.5, 0, .9, .6)' }, out],
  { duration: ms, easing: from ? `cubic-bezier(.333, ${(s / 3).toFixed(3)}, .667, ${((1 + s) / 3).toFixed(3)})` : 'linear', fill: 'forwards' });
  setTimeout(drop, ms + 20);
  return ms;
}

/**
 * Жест смахивания на поле host. o:
 *   ready(e)     можно начинать (есть карточка, палец не на кнопке)
 *   start()      карточка пошла за пальцем, rest() — вернулась на место
 *   paint(x, y)  нарисовать её в этом положении
 *   far()        с какого расстояния смахивание засчитано
 *   can(dir)     листать ли в эту сторону; некуда — карточка тянется туго, как резинка
 *   swipe(dir, { x, y, v }), tap(e)
 *   scroll(dy, e) если задано, движение вверх-вниз прокручивает, а карточку не двигает
 * Возвращает { drop() }: карточку забрали (ответили кнопкой), жест с неё снят. Отдаёт место, где она была, если не в покое.
 */
export function swipeable(host, o) {
  let id = null, mode = '', x0 = 0, y0 = 0, bx = 0, by = 0, x = 0, y = 0, far = 96, lastY = 0, track = [], run = null;
  const can = (dir) => !o.can || o.can(dir);
  const put = (nx, ny) => { x = nx; y = ny; o.paint(x, y); };
  const stop = () => { if (run) { run.stop(); run = null; } };
  const home = (vx, vy) => {
    stop();
    const end = () => { run = null; if (o.rest) o.rest(); };
    if (still()) { put(0, 0); end(); return; }
    run = spring([x, y], [0, 0], [vx, vy], put, end);
  };
  // Safari иначе тянет страницу, обновляет её или листает историю посреди смахивания.
  host.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  host.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (e.cancelable && (t.clientX < DECK_EDGE || t.clientX > innerWidth - 30) && !e.target.closest('button, a')) e.preventDefault(); }, { passive: false });
  host.addEventListener('pointerdown', (e) => {
    if (id !== null || !e.isPrimary || e.button > 0 || (e.pointerType !== 'mouse' && e.clientX < DECK_EDGE) || !o.ready(e)) return;
    id = e.pointerId;
    x0 = e.clientX; y0 = lastY = e.clientY;
    track = [[e.timeStamp, x0, y0]];
    mode = run ? 'x' : '';
    stop();
    bx = x; by = y;
    far = o.far();
  });
  host.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!mode) {
      if (Math.hypot(dx, dy) < 7) return;
      mode = !o.scroll || e.pointerType === 'mouse' || Math.abs(dx) > Math.abs(dy) * 0.6 ? 'x' : 'y';
      try { host.setPointerCapture(id); } catch { /* палец уже поднят */ }
      if (mode === 'x') o.start();
    }
    if (mode === 'y') { o.scroll(lastY - e.clientY, e); lastY = e.clientY; return; }
    track.push([e.timeStamp, e.clientX, e.clientY]);
    while (track.length > 2 && e.timeStamp - track[0][0] > 90) track.shift();
    const nx = bx + dx, dir = Math.sign(nx);
    put(can(dir) ? nx : dir * 60 * (1 - Math.exp(-Math.abs(nx) / 160)), o.scroll ? 0 : by + dy * 0.6);
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (!mode) { if (e.type === 'pointerup' && o.tap) o.tap(e); return; }
    if (mode === 'y') return;
    const [t0, xs, ys] = track[0], [t1, xe, ye] = track[track.length - 1];
    const fresh = e.type === 'pointerup' && t1 > t0 && e.timeStamp - t1 < 100;
    const vx = fresh ? (xe - xs) / (t1 - t0) : 0, vy = fresh && !o.scroll ? ((ye - ys) / (t1 - t0)) * 0.6 : 0;
    const dir = Math.sign(x), toward = Math.sign(vx) === dir;
    const flick = toward && Math.abs(vx) > 0.3 && Math.abs(x) > 20;
    const away = !toward && Math.abs(vx) > 0.4;
    if (e.type !== 'pointercancel' && dir && can(dir) && (flick || (Math.abs(x) >= far && !away))) {
      const m = { x, y, v: vx };
      x = y = 0;
      o.swipe(dir, m);
      return;
    }
    home(vx, vy);
  };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
  // Захват уходит и с дочернего элемента, когда его берёт поле: это ещё не конец жеста.
  host.addEventListener('lostpointercapture', (e) => { if (e.target === host) end(e); });
  return { drop() { const at = x || y ? { x, y, v: 0 } : null; stop(); id = null; x = y = 0; return at; } };
}

/**
 * Шторку снизу экрана стягивают вниз пальцем: она закрывается туда же, откуда вышла.
 * bg — подложка во весь экран, sel — сама шторка в ней, close() закрывает.
 */
export function dragSheet(bg, sel, close) {
  let sheet = null, mode = '', x0 = 0, y0 = 0, y = 0, base = 0, track = [], run = null;
  const dim = getComputedStyle(bg);
  const paint = (v) => {
    y = v;
    sheet.style.transform = v ? `translateY(${v}px)` : '';
    bg.style.backgroundColor = v > 0 ? `rgba(43, 33, 26, ${(0.45 * (1 - Math.min(1, v / sheet.offsetHeight))).toFixed(3)})` : '';
  };
  const home = (v) => {
    const end = () => { run = null; sheet.style.transition = ''; bg.style.transition = ''; };
    if (still()) { paint(0); end(); return; }
    run = spring([y], [0], [v], paint, end, { k: 420, c: 38 });
  };
  bg.addEventListener('touchstart', (e) => {
    const el = e.target.closest(sel), t = e.touches[0];
    mode = '';
    // В окне по центру (широкий экран) тянуть некуда.
    if (!el || e.touches.length > 1 || dim.alignItems === 'center' || e.target.closest('input, textarea, select')) { mode = 'no'; return; }
    sheet = el;
    x0 = t.clientX; y0 = t.clientY;
    base = 0;
    if (run) { run.stop(); run = null; mode = 'drag'; base = y; } else if (el.scrollTop > 0) mode = 'no';
    track = [[e.timeStamp, y0]];
  }, { passive: true });
  bg.addEventListener('touchmove', (e) => {
    if (mode === 'no' || !sheet) return;
    const t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (!mode) {
      if (Math.hypot(dx, dy) < 8) return;
      if (dy <= 0 || dy < Math.abs(dx)) { mode = 'no'; return; }
      mode = 'drag';
      y0 = t.clientY; // трогается с места без рывка
      sheet.style.transition = 'none';
      bg.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    track.push([e.timeStamp, t.clientY]);
    while (track.length > 2 && e.timeStamp - track[0][0] > 90) track.shift();
    paint(Math.max(0, base + t.clientY - y0));
  }, { passive: false });
  const end = (e) => {
    if (mode !== 'drag') return;
    mode = '';
    const [t0, a] = track[0], [t1, b] = track[track.length - 1];
    const v = t1 > t0 && e.timeStamp - t1 < 100 ? (b - a) / (t1 - t0) : 0;
    const h = sheet.offsetHeight;
    if (e.type === 'touchend' && ((y > 24 && v > 0.35) || (y > h * 0.35 && v > -0.2))) {
      const ms = Math.round(Math.max(120, Math.min(200, (h - y) / Math.max(v, 2))));
      if (sheet.animate && !still()) sheet.animate([{ transform: `translateY(${y}px)` }, { transform: 'translateY(100%)' }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
      bg.style.transition = '';
      close();
      return;
    }
    home(v);
  };
  bg.addEventListener('touchend', end);
  bg.addEventListener('touchcancel', end);
}
