/*
 * «Дофамин» курса: свои звуковые эффекты, вибрация и полноэкранный праздник с маскотом.
 *
 * Звук. Все звуки играют через один AudioContext. На iPhone Web Audio молчит, когда включён
 * беззвучный режим: поэтому сессия переводится в тип «playback» (Safari 16.4+), как у видео.
 * Эффекты — свои mp3 из public/course/sfx (синтез: scripts/course/gen_sfx.py).
 *
 * Вибрация. В приложении (Capacitor) — нативный Taptic Engine через плагин Haptics.
 * В браузере на Android — navigator.vibrate. В Safari на iPhone веб-вибрации нет; там работает
 * только системный «щелчок» переключателя <input switch> (iOS 18+), им и пользуемся.
 */
import { mascot } from './bao.js';

export const fxPrefs = { sound: true, haptics: true };

/* ------------------------------------------------------------------ звук */
let actx = null;
export function audioCtx() {
  if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); }
  return actx;
}
function setSession(type) {
  try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch { /* старый Safari */ }
}
/** Перед записью с микрофона сессию надо переключить, иначе iOS не даст записывать. */
export function micSession(on) { setSession(on ? 'play-and-record' : 'playback'); }

if (typeof window !== 'undefined') {
  setSession('playback');
  const unlock = () => {
    setSession('playback');
    const c = audioCtx();
    if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    // Короткая тишина: iOS считает контекст разрешённым только после реального воспроизведения.
    try { const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch { /* ignore */ }
    loadSfx();
  };
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));
}

const SFX = ['ok', 'bad', 'combo', 'celebrate', 'win', 'streak', 'tap', 'thunder', 'impact'];
const VOL = { ok: 0.75, bad: 0.7, combo: 0.8, celebrate: 0.85, win: 0.85, streak: 0.8, tap: 0.35, thunder: 0.7, impact: 0.95 };
const sfxBufs = new Map();
let sfxLoading = false;
export function loadSfx() {
  const c = audioCtx();
  if (!c || sfxLoading) return;
  sfxLoading = true;
  for (const name of SFX) {
    fetch(`/course/sfx/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((ab) => new Promise((res, rej) => c.decodeAudioData(ab, res, rej)))
      .then((buf) => sfxBufs.set(name, buf))
      .catch(() => { sfxLoading = false; });
  }
}
/** Сыграть эффект. Если файл ещё не загружен, звучит простой синтезированный заменитель. */
export function sfx(name) {
  if (!fxPrefs.sound) return;
  const c = audioCtx();
  if (!c) return;
  setSession('playback');
  if (c.state !== 'running') c.resume().catch(() => {});
  const buf = sfxBufs.get(name);
  if (!buf) { loadSfx(); return fallback(c, name); }
  const src = c.createBufferSource(), g = c.createGain();
  src.buffer = buf; g.gain.value = VOL[name] ?? 0.8;
  src.connect(g).connect(c.destination);
  src.start();
}
function fallback(c, name) {
  if (name === 'thunder' || name === 'impact') return;
  const tone = (f, at, dur, vol) => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(f, at);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(c.destination); o.start(at); o.stop(at + dur + 0.02);
  };
  const t = c.currentTime + 0.01;
  const seq = { ok: [[659, 0], [880, 0.07]], bad: [[196, 0], [147, 0.08]], tap: [[1047, 0]] }[name] || [[523, 0], [659, 0.1], [784, 0.2], [1047, 0.3]];
  seq.forEach(([f, d]) => tone(f, t + d, name === 'tap' ? 0.06 : 0.3, name === 'tap' ? 0.05 : 0.13));
}

/* ------------------------------------------------------------------ вибрация */
// Шаг узора: [задержка от начала, мс, сила]. Узоры совпадают по ритму со звуками и анимацией.
const PATTERNS = {
  tap: [[0, 'light']],
  ok: [[0, 'light'], [80, 'medium']],
  bad: [[0, 'medium'], [110, 'medium']],
  combo: [[0, 'light'], [60, 'light'], [120, 'medium'], [190, 'heavy']],
  celebrate: [[0, 'light'], [90, 'light'], [180, 'light'], [330, 'heavy'], [480, 'medium'], [600, 'light']],
  win: [[0, 'medium'], [110, 'medium'], [220, 'medium'], [330, 'medium'], [500, 'heavy'], [700, 'light']],
  streak: [[0, 'light'], [220, 'heavy'], [380, 'light']],
  thunder: [[0, 'heavy'], [55, 'medium'], [150, 'heavy'], [260, 'light']],
  impact: [[0, 'heavy'], [70, 'heavy'], [150, 'medium'], [260, 'light']],
};
const MS = { light: 10, medium: 22, heavy: 40 };
const isIOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
let iosSwitch = null;
function iosTick() {
  if (!iosSwitch) {
    iosSwitch = document.createElement('label');
    iosSwitch.setAttribute('aria-hidden', 'true');
    iosSwitch.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
    iosSwitch.innerHTML = '<input type="checkbox" switch tabindex="-1">';
    document.body.append(iosSwitch);
  }
  const active = document.activeElement;
  iosSwitch.click();
  if (active && active !== document.activeElement && active.focus) active.focus({ preventScroll: true });
}
export function haptic(kind) {
  if (!fxPrefs.haptics) return;
  const pat = PATTERNS[kind] || PATTERNS.tap;
  const H = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
  if (H) {
    const style = { light: 'LIGHT', medium: 'MEDIUM', heavy: 'HEAVY' };
    if (kind === 'bad' && H.notification) { H.notification({ type: 'ERROR' }).catch(() => {}); return; }
    pat.forEach(([at, s]) => setTimeout(() => H.impact({ style: style[s] }).catch(() => {}), at));
    return;
  }
  if (navigator.vibrate && !isIOS) {
    const seq = [];
    let tEnd = 0;
    pat.forEach(([at, s]) => { if (seq.length) seq.push(Math.max(0, at - tEnd)); seq.push(MS[s]); tEnd = at + MS[s]; });
    try { navigator.vibrate(seq); } catch { /* ignore */ }
    return;
  }
  if (isIOS) pat.forEach(([at, s]) => { setTimeout(iosTick, at); if (s === 'heavy') setTimeout(iosTick, at + 45); });
}

/* ------------------------------------------------------------------ праздник */
const THEMES = {
  bao: ['#FF6A10', '#FFB54A', '#FFE6A8'],
  mao: ['#6A45E0', '#A68CFF', '#E4DBFF'],
  lun: ['#0B9A63', '#4FD99C', '#C9F7E2'],
  sky: ['#1F7FE0', '#6CB8FF', '#D6ECFF'],
};
const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;

/** Молния: ломаная из середины отрезка со смещением, с ответвлениями. */
function bolt(x0, y0, x1, y1, spread, depth = 7, branchy = true) {
  let pts = [[x0, y0], [x1, y1]];
  let off = spread;
  for (let d = 0; d < depth; d++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      const nx = -(by - ay), ny = bx - ax, L = Math.hypot(nx, ny) || 1;
      const k = rnd(-off, off);
      next.push([mx + (nx / L) * k, my + (ny / L) * k], pts[i + 1]);
    }
    pts = next;
    off *= 0.55;
  }
  const branches = [];
  for (let i = 6; branchy && i < pts.length - 6; i += 6) {
    if (Math.random() < 0.28) {
      const [bx, by] = pts[i];
      const ang = Math.atan2(y1 - y0, x1 - x0) + rnd(-1.1, 1.1);
      const len = Math.hypot(x1 - x0, y1 - y0) * rnd(0.12, 0.3);
      branches.push(bolt(bx, by, bx + Math.cos(ang) * len, by + Math.sin(ang) * len, spread * 0.3, 5, false).main);
    }
  }
  return { main: pts, branches };
}
function strokePath(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.stroke();
}

/**
 * Праздник на весь экран, как короткая сцена:
 * удар молнии с громом → маскот падает сверху и «приземляется» с ударной волной,
 * пылью и тряской экрана → вспышка, искры, надпись по буквам → искрящая аура и мини-разряды.
 * Звук и вибрация идут в такт. epic = большая сцена (конец урока), иначе короткая (серия).
 */
export function celebrate({ who = 'bao', title = '', sub = '', theme, epic = false, ms } = {}) {
  ms ||= epic ? 2600 : 2000;
  return new Promise((resolve) => {
    const [c1, c2, c3] = THEMES[theme || who] || THEMES.bao;
    const el = document.createElement('div');
    el.className = `fx-cel${epic ? ' epic' : ''}`;
    el.setAttribute('role', 'status');
    el.style.setProperty('--fc', c1);
    el.style.setProperty('--fc2', c2);
    el.style.setProperty('--fc3', c3);
    let li = 0;
    const letters = title.split(' ').map((w) => `<em>${[...w].map((ch) => `<i style="--i:${li++}">${ch}</i>`).join('')}</em>`).join(' ');
    el.innerHTML = `<div class="fx-stage"><div class="fx-bg"></div><div class="fx-rays"></div><div class="fx-glow"></div>
      <canvas class="fx-cv"></canvas>
      <div class="fx-hero"><div class="fx-hero-in">${mascot(who, 'star', 'fx-mascot')}</div></div>
      <div class="fx-text"><b aria-label="${title}">${letters}</b>${sub ? `<span>${sub}</span>` : ''}</div></div><div class="fx-flash"></div>`;
    document.body.append(el);
    const stage = el.querySelector('.fx-stage'), flash = el.querySelector('.fx-flash');
    const hero = el.querySelector('.fx-hero'), heroIn = el.querySelector('.fx-hero-in');
    const cv = el.querySelector('.fx-cv'), g = cv.getContext('2d');
    const W = window.innerWidth, H = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; g.scale(dpr, dpr);
    const size = Math.min(W * 0.62, H * 0.34, 300);
    const cx = W / 2, groundY = H * 0.36 + size * 0.46; // точка «приземления» — низ маскота
    hero.style.width = `${size}px`;

    let closed = false, raf = 0;
    const close = () => {
      if (closed) return;
      closed = true;
      el.classList.add('out');
      setTimeout(() => { cancelAnimationFrame(raf); el.remove(); resolve(); }, 260);
    };
    el.addEventListener('pointerdown', close);
    const onKey = (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); close(); } };
    document.addEventListener('keydown', onKey, true);
    const tEnd = setTimeout(close, ms);
    const cleanupKeys = () => { document.removeEventListener('keydown', onKey, true); clearTimeout(tEnd); };
    el.addEventListener('transitionend', cleanupKeys, { once: true });
    setTimeout(cleanupKeys, ms + 400);

    if (reduced()) {
      el.classList.add('still');
      sfx('celebrate'); haptic('celebrate');
      return;
    }

    // ---- сцена
    const bolts = [], parts = [], rings = [];
    let shake = 0, flashA = 0;
    const strike = (x0, y0, x1, y1, life = 220, w = 1) => { bolts.push({ ...bolt(x0, y0, x1, y1, Math.hypot(x1 - x0, y1 - y0) * 0.18), t: 0, life, w }); };
    const burst = (x, y, n, kind) => {
      for (let i = 0; i < n; i++) {
        const a = kind === 'dust' ? rnd(Math.PI * 1.05, Math.PI * 1.95) : rnd(0, Math.PI * 2);
        const sp = kind === 'dust' ? rnd(1.5, 5) : kind === 'debris' ? rnd(4, 11) : rnd(3, 9);
        parts.push({ kind, x, y, vx: Math.cos(a) * sp * (kind === 'dust' ? 1.6 : 1), vy: Math.sin(a) * sp, life: kind === 'dust' ? rnd(500, 900) : rnd(450, 900), t: 0,
          r: kind === 'dust' ? rnd(10, 26) : kind === 'debris' ? rnd(3, 7) : rnd(1.5, 3), rot: rnd(0, 6), vr: rnd(-0.3, 0.3),
          col: kind === 'debris' ? [c1, c2, '#FFFFFF', '#FFD34D'][i % 4] : '#FFFFFF' });
      }
    };
    const T = { strike1: 0, strike2: 150, drop: 230, land: epic ? 560 : 520 };
    const events = [
      [T.strike1, () => { strike(rnd(W * 0.2, W * 0.4), -20, cx + rnd(-30, 30), groundY - size * 0.3, 260, 1.2); flashA = 0.85; shake = 6; sfx('thunder'); haptic('thunder'); }],
      [T.strike2, () => { strike(rnd(W * 0.6, W * 0.85), -20, cx + rnd(-40, 40), groundY - size * 0.4, 200, 0.9); flashA = Math.max(flashA, 0.5); }],
      [T.land - 30, () => { if (epic) strike(W * 0.1, -20, cx - size * 0.3, groundY, 240, 1); }],
      [T.land, () => {
        shake = epic ? 22 : 15; flashA = 0.65;
        rings.push({ t: 0, life: 650, max: Math.max(W, H) * 0.75, w: 14 }, { t: -90, life: 700, max: Math.max(W, H) * 0.5, w: 8 });
        burst(cx, groundY, epic ? 26 : 18, 'dust'); burst(cx, groundY - size * 0.2, epic ? 46 : 30, 'debris'); burst(cx, groundY - size * 0.4, 40, 'spark');
        sfx('impact'); haptic('impact');
        el.classList.add('landed');
      }],
      [Math.max(0, T.land - 320), () => { sfx('celebrate'); }],
      [T.land + 420, () => { strike(cx - size * 0.55, groundY - size * 0.9, cx - size * 0.15, groundY - size * 0.55, 160, 0.5); haptic('tap'); }],
      [T.land + 760, () => { strike(cx + size * 0.55, groundY - size * 0.95, cx + size * 0.18, groundY - size * 0.6, 160, 0.5); haptic('tap'); }],
    ];
    if (epic) events.push([T.land + 1100, () => { strike(rnd(W * 0.3, W * 0.7), -20, cx, groundY - size * 0.5, 220, 0.9); flashA = 0.35; shake = 8; haptic('impact'); burst(cx, groundY - size * 0.5, 30, 'spark'); }]);
    events.sort((a, b) => a[0] - b[0]);
    let fired = 0;
    const t0 = performance.now();
    let last = t0;
    const frame = (now) => {
      const t = now - t0, dt = Math.min(40, now - last); last = now;
      while (fired < events.length && events[fired][0] <= t) { events[fired][1](); fired++; }

      // маскот: падение → сплющивание при ударе → упругое распрямление → покачивание
      let y, sx = 1, sy = 1, rot = 0;
      if (t < T.drop) { y = -H; }
      else if (t < T.land) { const k = easeIn((t - T.drop) / (T.land - T.drop)); y = -H * 0.9 * (1 - k); sy = 1 + 0.18 * k; sx = 1 - 0.1 * k; rot = -8 * (1 - k); }
      else {
        const k = (t - T.land) / 1000;
        const sq = Math.exp(-k * 7) * Math.cos(k * 28);
        sy = 1 - 0.28 * sq; sx = 1 + 0.22 * sq;
        y = -Math.abs(Math.sin(k * 3.2)) * 10 * Math.exp(-k * 0.6);
        rot = Math.sin(k * 5) * 3 * Math.exp(-k);
      }
      heroIn.style.transform = `translateY(${y}px) rotate(${rot}deg) scale(${sx}, ${sy})`;

      // тряска «земли»: затухающий случайный сдвиг всей сцены
      if (shake > 0.3) {
        stage.style.transform = `translate(${rnd(-shake, shake)}px, ${rnd(-shake, shake)}px) rotate(${rnd(-shake, shake) * 0.06}deg)`;
        shake *= Math.pow(0.86, dt / 16);
      } else stage.style.transform = '';
      flash.style.opacity = flashA.toFixed(3);
      flashA *= Math.pow(0.8, dt / 16);

      // холст: кольца, частицы, молнии
      g.clearRect(0, 0, W, H);
      for (const r of rings) {
        r.t += dt;
        if (r.t < 0 || r.t > r.life) continue;
        const k = easeOut(r.t / r.life);
        g.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.85})`;
        g.lineWidth = r.w * (1 - k) + 1;
        g.beginPath(); g.ellipse(cx, groundY, r.max * k, r.max * k * 0.42, 0, 0, Math.PI * 2); g.stroke();
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.t += dt;
        if (p.t > p.life) { parts.splice(i, 1); continue; }
        const f = dt / 16, k = p.t / p.life;
        p.x += p.vx * f; p.y += p.vy * f;
        if (p.kind === 'debris') { p.vy += 0.35 * f; p.rot += p.vr * f; }
        else if (p.kind === 'dust') { p.vx *= 0.94; p.vy *= 0.94; p.r += 0.5 * f; }
        else { p.vx *= 0.96; p.vy = p.vy * 0.96 - 0.04 * f; }
        g.save();
        if (p.kind === 'dust') {
          g.fillStyle = `rgba(255,255,255,${0.42 * (1 - k)})`;
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
        } else if (p.kind === 'debris') {
          g.translate(p.x, p.y); g.rotate(p.rot); g.globalAlpha = 1 - k * k;
          g.fillStyle = p.col; g.fillRect(-p.r, -p.r * 0.6, p.r * 2, p.r * 1.2);
        } else {
          g.globalAlpha = 1 - k;
          g.strokeStyle = '#FFFFFF'; g.lineWidth = p.r; g.lineCap = 'round';
          g.shadowColor = c3; g.shadowBlur = 8;
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); g.stroke();
        }
        g.restore();
      }
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.t += dt;
        if (b.t > b.life) { bolts.splice(i, 1); continue; }
        const k = b.t / b.life;
        const flick = k < 0.15 ? 1 : (Math.sin(b.t * 0.09) > -0.2 ? 1 - k : 0.15);
        g.save();
        g.globalAlpha = flick;
        g.shadowColor = c3; g.shadowBlur = 28;
        g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 18 * b.w; strokePath(g, b.main);
        g.shadowBlur = 14;
        g.strokeStyle = c3; g.lineWidth = 7 * b.w; strokePath(g, b.main);
        g.strokeStyle = '#FFFFFF'; g.lineWidth = 3 * b.w; strokePath(g, b.main);
        g.lineWidth = 2 * b.w; for (const br of b.branches) strokePath(g, br);
        g.restore();
      }
      // мелкие искры вокруг маскота после приземления
      if (t > T.land && Math.random() < 0.35) {
        const a = rnd(0, Math.PI * 2), R = size * rnd(0.5, 0.75);
        parts.push({ kind: 'spark', x: cx + Math.cos(a) * R, y: groundY - size * 0.45 + Math.sin(a) * R * 0.8, vx: Math.cos(a) * 1.5, vy: Math.sin(a) * 1.5 - 1, life: 420, t: 0, r: 2, col: '#fff' });
      }
      if (!closed) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
