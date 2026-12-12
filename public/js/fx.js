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
/*
 * Голос (слова и реплики) играет через обычный <audio>, а не через AudioContext: на iPhone контекст
 * после звонка или сворачивания приложения может остаться «прерванным», и тогда не звучит ничего.
 * Элемент один на всё приложение: разрешённый первым касанием, он потом играет и без нажатия.
 */
let voice = null, voiceOff = null;
const voiceEl = () => (voice ||= new Audio());
export function stopVoice() { if (voiceOff) voiceOff(); voiceOff = null; }
/** Сыграть запись; from и to вырезают кусок из общего файла. onFail вызывается, если звук не запустился. */
export function playVoice(url, { from = 0, to = 0, rate = 1, onEnd, onFail } = {}) {
  stopVoice();
  const a = voiceEl();
  let over = false, timer = 0;
  const off = () => { over = true; clearInterval(timer); a.onended = a.onerror = a.onloadedmetadata = null; a.pause(); };
  const end = (failed) => {
    if (over) return;
    off();
    voiceOff = null;
    const next = failed ? onFail || onEnd : onEnd;
    if (next) next();
  };
  a.onended = () => end(false);
  a.onerror = () => end(true);
  a.muted = false;
  a.src = url;
  a.defaultPlaybackRate = a.playbackRate = rate;
  a.preservesPitch = a.webkitPreservesPitch = true;
  if (to) {
    a.onloadedmetadata = () => { a.currentTime = from; };
    timer = setInterval(() => { if (a.currentTime >= to) end(false); }, 30);
  }
  voiceOff = off;
  a.play().catch(() => end(true));
}

/** Перед записью с микрофона сессию надо переключить, иначе iOS не даст записывать. */
export function micSession(on) { setSession(on ? 'play-and-record' : 'playback'); }

if (typeof window !== 'undefined') {
  setSession('playback');
  const unlock = () => {
    setSession('playback');
    const a = voiceEl();
    if (!a.src) { a.muted = true; a.src = '/course/sfx/tap.mp3'; a.play().catch(() => {}); }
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
/*
 * Три сцены, как у больших языковых приложений, но в наших цветах и с нашими маскотами:
 * 1) comboStrike — серия ответов: плоская толстая молния бьёт прямо в выбранный ответ,
 *    вспыхивает плашка «Серия ×N», у кнопки трещат искры. Экран не перекрывается.
 * 2) flyBy — между заданиями: маскот прилетает по дуге с фонариком опыта, цифра набегает, фонарик лопается.
 * 3) lessonIntro — конец урока: маскот выпрыгивает на фоне лучей, приземляется со сжатием, вспышка с искрами,
 *    буквы заголовка по одной; затем фон стягивается в круг и маскот перелетает на своё место на экране итогов.
 * Движение — WAAPI с пружинистыми кривыми; при «уменьшить движение» сцены короткие и без тряски.
 */
const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const rnd = (a, b) => a + Math.random() * (b - a);
const SPRING = 'cubic-bezier(.22, 1.6, .36, 1)';
const OUT = 'cubic-bezier(.16, 1, .3, 1)';
const IN = 'cubic-bezier(.6, 0, .8, .4)';
const SVGNS = 'http://www.w3.org/2000/svg';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const BOLT = { edge: '#8A4B00', fill: '#FFB948', core: '#FFF1DA' };

function layer(cls) {
  const el = document.createElement('div');
  el.className = `fx-layer ${cls || ''}`;
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  return el;
}
function svgEl(tag, attrs) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
/** Зигзаг молнии сверху вниз: крупные, «нарисованные» изломы. */
function zigzag(x0, y0, x1, y1, n = 6) {
  const pts = [[x0, y0]];
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const side = i % 2 ? 1 : -1;
    pts.push([x0 + (x1 - x0) * k + side * rnd(26, 46), y0 + (y1 - y0) * k + rnd(-10, 10)]);
  }
  pts.push([x1, y1]);
  return pts;
}
const ptsAttr = (pts) => pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
const polyLen = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

/** Маленькие искры-зигзаги вокруг точки. */
function sparks(svg, x, y, n, r0, r1) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd(-0.3, 0.3), r = rnd(r0, r1);
    const cx = x + Math.cos(a) * r, cy = y + Math.sin(a) * r;
    const L = rnd(10, 18), dx = Math.cos(a) * L, dy = Math.sin(a) * L, nx = -Math.sin(a) * 5, ny = Math.cos(a) * 5;
    const d = `${cx},${cy} ${cx + dx * 0.4 + nx},${cy + dy * 0.4 + ny} ${cx + dx * 0.6 - nx},${cy + dy * 0.6 - ny} ${cx + dx},${cy + dy}`;
    const g = svgEl('g', {});
    g.append(svgEl('polyline', { points: d, fill: 'none', stroke: BOLT.edge, 'stroke-width': 6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    g.append(svgEl('polyline', { points: d, fill: 'none', stroke: BOLT.fill, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    svg.append(g);
    const delay = rnd(0, 120);
    g.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1.1)', offset: 0.25 }, { opacity: 1, offset: 0.45 }, { opacity: 0.2, offset: 0.6 }, { opacity: 1, offset: 0.7 }, { opacity: 0, transform: 'scale(.9)' }],
      { duration: 520, delay, easing: 'linear', fill: 'both' }).ready.catch(() => {});
    g.style.transformOrigin = `${cx}px ${cy}px`;
  }
}

/**
 * Серия: молния в цель (кнопка ответа или область задания), плашка, искры у кнопки «Дальше».
 * Не блокирует: ученик может сразу нажать «Дальше».
 */
export function comboStrike({ target, button, shakeEl, n }) {
  sfx('thunder');
  haptic('thunder');
  const W = window.innerWidth, H = window.innerHeight;
  const tr = (target || document.body).getBoundingClientRect();
  const x1 = tr.left + tr.width / 2, y1 = tr.top + Math.min(tr.height / 2, 60);
  const el = layer('fx-strike');
  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  el.append(svg);
  const fast = reduced();
  if (!fast) {
    const pts = zigzag(x1 + rnd(-60, 60), -30, x1, y1);
    const L = polyLen(pts);
    const g = svgEl('g', {});
    const mk = (stroke, w) => {
      const pl = svgEl('polyline', { points: ptsAttr(pts), fill: 'none', stroke, 'stroke-width': w, 'stroke-linejoin': 'miter', 'stroke-miterlimit': 6, 'stroke-linecap': 'butt' });
      pl.style.strokeDasharray = `${L} ${L}`;
      g.append(pl);
      return pl;
    };
    const lines = [mk(BOLT.edge, 30), mk(BOLT.fill, 21), mk(BOLT.core, 7)];
    svg.append(g);
    // удар: молния «прорастает» сверху вниз, держится с мерцанием и уходит в цель
    lines.forEach((pl) => pl.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0, offset: 0.16 }, { strokeDashoffset: 0, offset: 0.72 }, { strokeDashoffset: -L }],
      { duration: 620, easing: 'cubic-bezier(.5,0,.5,1)', fill: 'both' }));
    g.animate([{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0.45, offset: 0.36 }, { opacity: 1, offset: 0.42 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], { duration: 620, fill: 'both' });
    // вспышка экрана в момент касания
    const fl = document.createElement('div');
    fl.className = 'fx-strike-flash';
    el.append(fl);
    fl.animate([{ opacity: 0 }, { opacity: 0.55, offset: 0.12 }, { opacity: 0 }], { duration: 380, delay: 70, fill: 'both' });
    setTimeout(() => sparks(svg, x1, y1, 7, 26, Math.max(40, tr.width * 0.42)), 100);
    if (shakeEl) shakeEl.animate([{ transform: 'none' }, { transform: 'translate(-5px, 3px)' }, { transform: 'translate(4px, -3px)' }, { transform: 'translate(-3px, 1px)' }, { transform: 'translate(2px, 0)' }, { transform: 'none' }],
      { duration: 300, delay: 90, easing: 'linear' });
  }
  if (target) target.animate([{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.07)', filter: 'brightness(1.25)', offset: 0.3 }, { transform: 'scale(1)', filter: 'brightness(1)' }],
    { duration: 480, delay: fast ? 0 : 90, easing: OUT });
  // плашка «Серия ×N»
  const badge = document.createElement('div');
  badge.className = 'fx-combo';
  badge.innerHTML = `<b>Серия</b><i>×${n}</i>`;
  el.append(badge);
  const bw = 240;
  badge.style.left = `${Math.max(10, Math.min(W - bw - 10, x1 - bw / 2))}px`;
  badge.style.top = `${Math.max(70, tr.top - 22)}px`;
  badge.animate([{ transform: 'scale(.2) rotate(-10deg)', opacity: 0 }, { transform: 'scale(1.16) rotate(2deg)', opacity: 1, offset: 0.55 }, { transform: 'scale(1) rotate(-3deg)', opacity: 1 }],
    { duration: 420, delay: fast ? 0 : 110, easing: SPRING, fill: 'both' });
  badge.animate([{ opacity: 1, transform: 'rotate(-3deg)' }, { opacity: 0, transform: 'translateY(-18px) rotate(-3deg) scale(.9)' }], { duration: 260, delay: 1500, easing: IN, fill: 'forwards' });
  // искры и вспышка на кнопке «Дальше»
  if (button) {
    const br = button.getBoundingClientRect();
    if (!fast) setTimeout(() => { sparks(svg, br.left + 18, br.top + br.height / 2, 4, 4, 18); sparks(svg, br.right - 18, br.top + br.height / 2, 4, 4, 18); }, 260);
    button.animate([{ filter: 'none' }, { filter: 'brightness(1.3) saturate(1.3)', offset: 0.3 }, { filter: 'none' }], { duration: 600, delay: 200 });
  }
  setTimeout(() => el.remove(), 1900);
}

/** Фонарик опыта: красный китайский фонарь с числом. */
function lanternSvg() {
  return `<svg class="fx-lantern-svg" viewBox="0 0 120 150" aria-hidden="true">
    <path d="M60 0 V14" stroke="#7A1C1A" stroke-width="3.5"/>
    <rect x="38" y="12" width="44" height="12" rx="4" fill="#FFB948" stroke="#7A1C1A" stroke-width="3.2"/>
    <path d="M14 76 C14 40 36 24 60 24 C84 24 106 40 106 76 C106 112 84 128 60 128 C36 128 14 112 14 76 Z" fill="#D72101" stroke="#7A1C1A" stroke-width="3.4"/>
    <path d="M42 28 C30 46 30 106 42 124 M78 28 C90 46 90 106 78 124 M60 24 V128" fill="none" stroke="#9C1600" stroke-width="3"/>
    <path d="M24 56 C30 40 44 32 56 31" fill="none" stroke="#F0785F" stroke-width="5" stroke-linecap="round" opacity=".8"/>
    <rect x="38" y="126" width="44" height="12" rx="4" fill="#FFB948" stroke="#7A1C1A" stroke-width="3.2"/>
    <path d="M52 138 L50 150 M60 138 V150 M68 138 L70 150" stroke="#FFB948" stroke-width="3.5" stroke-linecap="round"/>
  </svg>`;
}

/** Перелёт маскота между заданиями после серии. bonus — сколько опыта набегает на фонарике. */
export function flyBy({ who = 'dragon', bonus = 2, host } = {}) {
  return new Promise((resolve) => {
    const el = layer('fx-fly');
    if (host) { const r = host.getBoundingClientRect(); el.style.top = `${Math.max(0, r.top)}px`; }
    el.innerHTML = `<div class="fx-fly-bg"></div><div class="fx-fly-m">${mascot(who, 'cheer', 'fx-fly-mascot')}</div>
      <div class="fx-fly-l"><span class="fx-fly-string"></span>${lanternSvg()}<b>+0</b></div>`;
    const bg = el.querySelector('.fx-fly-bg'), m = el.querySelector('.fx-fly-m'), lan = el.querySelector('.fx-fly-l'), num = lan.querySelector('b');
    let done = false;
    const finish = () => { if (done) return; done = true; el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished.then(() => { el.remove(); resolve(); }); };
    el.addEventListener('pointerdown', finish);
    if (reduced()) {
      bg.style.opacity = 1; num.textContent = `+${bonus}`;
      sfx('combo'); haptic('combo');
      setTimeout(finish, 900);
      return;
    }
    const W = window.innerWidth;
    bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, fill: 'forwards' });
    // прилёт по дуге слева снизу, с наклоном и сплющиванием на остановке
    m.animate([
      { transform: `translate(${-W * 0.7}px, 220px) rotate(-35deg) scale(.7)` },
      { transform: `translate(${-W * 0.25}px, -60px) rotate(-12deg) scale(.95)`, offset: 0.45 },
      { transform: 'translate(0, 10px) rotate(6deg) scale(1.04, .94)', offset: 0.8 },
      { transform: 'translate(0, 0) rotate(0) scale(1)' }], { duration: 560, easing: 'cubic-bezier(.3, .7, .4, 1)', fill: 'both' });
    sfx('tap');
    // зависание: мягкое покачивание
    const hover = m.animate([{ translate: '0 0' }, { translate: '0 -8px' }, { translate: '0 0' }], { duration: 700, delay: 560, iterations: 3, easing: 'ease-in-out' });
    lan.animate([{ transform: 'scale(0) rotate(-20deg)', opacity: 0 }, { transform: 'scale(1.15) rotate(6deg)', opacity: 1, offset: 0.6 }, { transform: 'scale(1) rotate(0)', opacity: 1 }],
      { duration: 420, delay: 420, easing: SPRING, fill: 'both' });
    const sw = lan.animate([{ rotate: '-4deg' }, { rotate: '4deg' }, { rotate: '-4deg' }], { duration: 900, delay: 840, iterations: 2, easing: 'ease-in-out' });
    // счёт: каждая единица — толчок фонаря, щелчок и лёгкая вибрация
    let k = 0;
    const tick = () => {
      if (done) return;
      k++;
      num.textContent = `+${k}`;
      sfx('tap'); haptic('tap');
      lan.querySelector('svg').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14, .9)' }, { transform: 'scale(.96, 1.05)' }, { transform: 'scale(1)' }], { duration: 260, easing: OUT });
      num.animate([{ transform: 'translateY(6px) scale(.7)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: SPRING });
      if (k < bonus) setTimeout(tick, 210);
      else setTimeout(pop, 380);
    };
    setTimeout(tick, 860);
    const pop = () => {
      if (done) return;
      sfx('combo'); haptic('combo');
      sw.cancel(); hover.cancel();
      const r = lan.getBoundingClientRect();
      const svg = svgEl('svg', { width: window.innerWidth, height: window.innerHeight, class: 'fx-fly-burst' });
      el.append(svg);
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2, d = rnd(60, 110), s = rnd(6, 11);
        const q = svgEl('rect', { x: -s / 2, y: -s / 2, width: s, height: s, rx: 2, fill: i % 3 ? '#FFB948' : '#D72101' });
        const g = svgEl('g', { transform: `translate(${r.left + r.width / 2} ${r.top + r.height / 2})` });
        g.append(q); svg.append(g);
        q.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${rnd(90, 300)}deg)`, opacity: 0 }], { duration: 520, easing: OUT, fill: 'forwards' });
      }
      lan.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)', opacity: 1, offset: 0.4 }, { transform: 'scale(.2)', opacity: 0 }], { duration: 320, easing: IN, fill: 'forwards' });
      m.animate([{ transform: 'none' }, { transform: 'translate(0, 14px) scale(1.06, .92)', offset: 0.2 }, { transform: `translate(${W * 0.75}px, -360px) rotate(28deg) scale(.7)` }],
        { duration: 560, delay: 120, easing: 'cubic-bezier(.5, 0, .7, .3)', fill: 'forwards' });
      bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 480, fill: 'forwards' });
      setTimeout(finish, 720);
    };
    setTimeout(finish, 4500); // страховка
  });
}

/**
 * Конец урока. Сначала крупный план в полосах скорости, затем фон стягивается в круг к target
 * (герой экрана итогов), а маскот переезжает в его рамку. После этого слой убирается.
 */
export function lessonIntro({ who = 'dragon', title = 'Урок пройден!', perfect = false, target } = {}) {
  return new Promise((resolve) => {
    const el = layer(`fx-intro${perfect ? ' perfect' : ''}`);
    const safe = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    let n = 0;
    // Буквы по одной, слова не рвутся при переносе.
    const letters = title.split(' ').map((w) => `<span class="fx-w">${[...w].map((ch) => `<span class="fx-ch" data-i="${n++}">${safe(ch)}</span>`).join('')}</span>`).join(' ');
    const rays = Array.from({ length: 14 }, (_, i) => {
      const a = (i * 2 * Math.PI) / 14, b = a + Math.PI / 14, R = 160;
      return `<polygon points="0,0 ${(R * Math.cos(a)).toFixed(1)},${(R * Math.sin(a)).toFixed(1)} ${(R * Math.cos(b)).toFixed(1)},${(R * Math.sin(b)).toFixed(1)}"/>`;
    }).join('');
    el.innerHTML = `<div class="fx-intro-bg"><svg class="fx-intro-rays" viewBox="-100 -100 200 200" aria-hidden="true">${rays}</svg></div>
      <div class="fx-intro-ring"></div><div class="fx-intro-glow"></div>
      <div class="fx-intro-m">${mascot(who, 'star', 'fx-intro-mascot')}</div>
      <div class="fx-intro-t">${letters}</div>`;
    const bg = el.querySelector('.fx-intro-bg'), raysEl = el.querySelector('.fx-intro-rays'), ring = el.querySelector('.fx-intro-ring'),
      glow = el.querySelector('.fx-intro-glow'), m = el.querySelector('.fx-intro-m'), t = el.querySelector('.fx-intro-t'), chars = [...el.querySelectorAll('.fx-ch')];
    let done = false;
    const end = () => { if (done) return; done = true; el.remove(); resolve(); };
    sfx('celebrate'); haptic('celebrate');
    if (reduced()) {
      el.classList.add('live');
      setTimeout(() => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished.then(end), 1000);
      el.onclick = end;
      return;
    }
    const timers = [];
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));

    // 1. Фон раскрывается кругом снизу, откуда пришло последнее нажатие; лучи разворачиваются и медленно крутятся.
    bg.animate([{ clipPath: 'circle(0% at 50% 100%)' }, { clipPath: 'circle(150% at 50% 100%)' }], { duration: 460, easing: OUT, fill: 'both' });
    raysEl.animate([{ transform: 'scale(.2) rotate(-40deg)', opacity: 0 }, { transform: 'scale(1) rotate(0deg)', opacity: 1 }], { duration: 700, delay: 120, easing: OUT, fill: 'both' });
    const spin = raysEl.animate([{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 30000, iterations: Infinity });

    // 2. Маскот выпрыгивает снизу: растягивается в полёте, зависает в верхней точке, падает, сжимается при приземлении, отскакивает.
    m.animate([
      { transform: 'translateY(60vh) scale(.55, .55) rotate(-10deg)', opacity: 0, easing: 'cubic-bezier(.15,.75,.35,1)' },
      { transform: 'translateY(-9vh) scale(.9, 1.14) rotate(4deg)', opacity: 1, offset: 0.34, easing: 'cubic-bezier(.3,0,.6,1)' },
      { transform: 'translateY(-12vh) scale(1.02, .99) rotate(0deg)', opacity: 1, offset: 0.5, easing: 'cubic-bezier(.6,0,.9,.5)' },
      { transform: 'translateY(0) scale(1.2, .8)', opacity: 1, offset: 0.68, easing: 'cubic-bezier(.2,.8,.4,1)' },
      { transform: 'translateY(-2.6vh) scale(.94, 1.07)', opacity: 1, offset: 0.82, easing: 'cubic-bezier(.4,0,.6,1)' },
      { transform: 'translateY(0) scale(1.04, .97)', opacity: 1, offset: 0.92 },
      { transform: 'none', opacity: 1 },
    ], { duration: 820, delay: 80, fill: 'both' });
    const LAND = 80 + 820 * 0.68;

    // 3. Приземление: ударная волна, искры по дугам, вспышка за спиной; маскот машет руками.
    later(LAND, () => {
      haptic('impact');
      el.classList.add('live');
      ring.animate([{ transform: 'translate(-50%, -50%) scale(.3)', opacity: 0.9 }, { transform: 'translate(-50%, -50%) scale(2.6)', opacity: 0 }], { duration: 560, easing: OUT, fill: 'both' });
      glow.animate([{ transform: 'translate(-50%, -50%) scale(.4)', opacity: 0 }, { transform: 'translate(-50%, -50%) scale(1.15)', opacity: 1, offset: 0.35 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 0.85 }],
        { duration: 500, easing: OUT, fill: 'both' });
      raysEl.animate([{ scale: '1' }, { scale: '1.12' }, { scale: '1' }], { duration: 380, easing: 'ease-out' });
      const mr = m.getBoundingClientRect(), cx = mr.left + mr.width / 2, cy = mr.top + mr.height * 0.55;
      const colors = perfect ? ['#FFFFFF', '#FFF1DA', '#FFD999'] : ['#FFFFFF', '#FFB948', '#B0E0FF'];
      for (let i = 0; i < 16; i++) {
        const s = document.createElement('i');
        s.className = `fx-spark${i % 3 === 0 ? ' dot' : ''}`;
        s.style.left = `${cx}px`; s.style.top = `${cy}px`; s.style.color = colors[i % colors.length];
        el.append(s);
        const a = (i / 16) * Math.PI * 2 + rnd(-0.15, 0.15), r = mr.width * rnd(0.55, 0.85), sz = rnd(0.9, 1.5);
        const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.8;
        s.animate([
          { transform: 'translate(-50%, -50%) scale(0) rotate(0deg)', opacity: 1 },
          { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${sz}) rotate(90deg)`, opacity: 1, offset: 0.45 },
          { transform: `translate(calc(-50% + ${x * 1.15}px), calc(-50% + ${y * 1.15 + 46}px)) scale(0) rotate(180deg)`, opacity: 0 },
        ], { duration: rnd(640, 820), easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'both' });
      }
    });

    // 4. Заголовок: буквы выскакивают по одной с перелётом и лёгким поворотом, в конце всё слово «вдыхает».
    const T0 = LAND + 40;
    chars.forEach((c, i) => {
      const rot = (i % 2 ? 1 : -1) * rnd(8, 16);
      c.animate([
        { transform: `translateY(.7em) scale(.2) rotate(${rot}deg)`, opacity: 0, easing: 'cubic-bezier(.2,.9,.3,1.1)' },
        { transform: `translateY(-.14em) scale(1.16) rotate(${-rot / 4}deg)`, opacity: 1, offset: 0.55, easing: 'ease-in-out' },
        { transform: 'translateY(.03em) scale(.97)', opacity: 1, offset: 0.8 },
        { transform: 'none', opacity: 1 },
      ], { duration: 440, delay: T0 + i * 32, fill: 'both' });
    });
    later(T0 + chars.length * 32 + 380, () => t.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-in-out' }));

    // 5. Уход: буквы осыпаются, маскот приседает и перелетает на своё место, фон стягивается к нему.
    let leaving = false;
    const leave = () => {
      if (leaving) return;
      leaving = true;
      timers.forEach(clearTimeout);
      el.classList.remove('live');
      [...chars].reverse().forEach((c, i) => c.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(.5em) scale(.6)' }], { duration: 180, delay: i * 12, easing: IN, fill: 'forwards' }));
      glow.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
      raysEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
      const tr = target && target.getBoundingClientRect();
      const mr = m.getBoundingClientRect();
      if (!tr || !tr.width) { el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }).finished.then(() => { spin.cancel(); end(); }); return; }
      const cx = tr.left + tr.width / 2, cy = tr.top + tr.height / 2;
      const s = tr.width / mr.width;
      const dx = cx - (mr.left + mr.width / 2), dy = cy - (mr.top + mr.height / 2);
      m.getAnimations().forEach((a) => a.cancel());
      m.animate([
        { transform: 'none' },
        { transform: 'translateY(2%) scale(1.08, .9)', offset: 0.16, easing: 'cubic-bezier(.3,0,.2,1)' },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 40}px) scale(${(1 + s) / 2 * 0.96}, ${(1 + s) / 2 * 1.05})`, offset: 0.58, easing: 'cubic-bezier(.4,0,.5,1)' },
        { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
      ], { duration: 620, fill: 'forwards' });
      const r = Math.max(tr.width, tr.height) * 0.62;
      bg.animate([{ clipPath: `circle(150% at ${cx}px ${cy}px)` }, { clipPath: `circle(${r}px at ${cx}px ${cy}px)`, opacity: 1, offset: 0.85 }, { clipPath: `circle(${r}px at ${cx}px ${cy}px)`, opacity: 0 }],
        { duration: 640, delay: 60, easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'forwards' });
      setTimeout(() => { spin.cancel(); end(); }, 700);
    };
    el.addEventListener('pointerdown', () => { if (performance.now() - started > 600) leave(); });
    const started = performance.now();
    later(2300, leave);
  });
}

/* ================================================================ камера: плавный подлёт */
/** Кривая Безье как функция времени (для анимаций на requestAnimationFrame). */
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    let t = x;
    for (let i = 0; i < 6; i++) { const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - x) / d; }
    return Y(Math.min(1, Math.max(0, t)));
  };
}
const glideEase = bezier(0.45, 0, 0.12, 1);
let glideStop = null;
/**
 * Прокрутка «камерой»: мягкий разгон, длинное торможение на подлёте, в конце цель слегка подпрыгивает.
 * Палец или колесо прерывают полёт сразу.
 */
export function glideTo(el, { offset = 0, land } = {}) {
  if (glideStop) glideStop();
  const r = el.getBoundingClientRect();
  const from = window.scrollY;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const to = Math.max(0, Math.min(max, from + r.top + r.height / 2 - window.innerHeight / 2 + offset));
  const dist = Math.abs(to - from);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const done = () => { if (land) land(); };
  if (dist < 2 || reduce) { window.scrollTo(0, to); done(); return; }
  const dur = Math.min(1150, 420 + Math.sqrt(dist) * 14);
  const t0 = performance.now();
  let raf = 0;
  const stop = () => { cancelAnimationFrame(raf); off(); glideStop = null; };
  const off = () => { removeEventListener('wheel', stop); removeEventListener('touchstart', stop); removeEventListener('keydown', stop); };
  addEventListener('wheel', stop, { passive: true }); addEventListener('touchstart', stop, { passive: true }); addEventListener('keydown', stop);
  glideStop = stop;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    window.scrollTo(0, from + (to - from) * glideEase(k));
    if (k < 1) raf = requestAnimationFrame(step);
    else { off(); glideStop = null; done(); }
  };
  raf = requestAnimationFrame(step);
}
/** Цель «приземлилась»: короткое сжатие и отскок. */
export function landBounce(el) {
  if (!el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.animate([
    { transform: 'scale(1)' }, { transform: 'scale(1.12, .9)', offset: 0.3 }, { transform: 'scale(.95, 1.06)', offset: 0.6 }, { transform: 'scale(1)' },
  ], { duration: 460, easing: 'cubic-bezier(.3,.7,.4,1)' });
}

/* ================================================================ банк слов и полоса прогресса */
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/**
 * Банк слов. Нажатие отправляет плитку в конец строки ответа (в банке остаётся пустое место её размера), нажатие
 * в ответе возвращает. Плитку можно и перетащить: из банка в любое место строки, внутри строки на другое место,
 * из строки обратно в банк. Соседние плитки плавно расступаются (FLIP). onChange получает ключи по порядку.
 */
const DRAG_HOLD = 160, DRAG_SLOP = 6; // удержание в миллисекундах; сдвиг в пикселях, после которого это уже не нажатие
export function wireBank(host, { onPick, onChange }) {
  const answer = host.querySelector('[data-answer]'), bank = host.querySelector('[data-bank]');
  answer.dataset.noswipe = ''; bank.dataset.noswipe = '';
  const tiles = () => [...answer.children].filter((t) => !t.classList.contains('gone'));
  const inBank = (k) => bank.querySelector(`[data-k="${k}"]`);
  let sent = '';
  const emit = () => {
    const keys = tiles().map((t) => t.dataset.a);
    if (keys.join() !== sent) { sent = keys.join(); onChange(keys); }
  };
  // Движение плиток. Летит сама плитка, а не копия: на месте нечего подменять, поэтому посадка без рывка.
  const GLIDE = { duration: 240, easing: 'cubic-bezier(.3, .3, .1, 1)' };
  const runs = new Map(), holes = new Map();
  const stop = (el) => { const a = runs.get(el); if (a) { runs.delete(el); a.cancel(); el.classList.remove('flying'); } };
  /** Плитка (или весь банк) приезжает на своё место со сдвига x, y. */
  const glide = (el, x, y, done) => {
    stop(el);
    if (!el.animate || still() || Math.abs(x) + Math.abs(y) < 1) { if (done) done(); return; }
    const a = el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], GLIDE);
    runs.set(el, a);
    a.onfinish = () => { if (runs.get(el) !== a) return; runs.delete(el); el.classList.remove('flying'); if (done) done(); };
  };
  /** Меняем раскладку: соседние плитки и банк плавно переезжают с того места, где их сейчас видно. */
  const reflow = (change, not) => {
    const before = new Map(tiles().map((t) => [t, t.getBoundingClientRect()])), top = bank.getBoundingClientRect().top;
    change();
    const moved = tiles().filter((t) => before.has(t) && t !== not);
    // Прежнее движение снимаем до замера, иначе новое место посчиталось бы вместе с ним.
    const flying = new Set(moved.filter((t) => t.classList.contains('flying')));
    moved.forEach(stop);
    stop(bank);
    const to = moved.map((t) => t.getBoundingClientRect());
    glide(bank, 0, top - bank.getBoundingClientRect().top);
    moved.forEach((t, n) => { const f = before.get(t); glide(t, f.left - to[n].left, f.top - to[n].top); if (flying.has(t) && runs.has(t)) t.classList.add('flying'); });
  };
  /** Смена вида без перехода: под плиткой, которая уже на месте, ничего не мигает. */
  const quietly = (el, change) => { el.style.transition = 'none'; change(); void el.offsetWidth; el.style.transition = ''; };
  const front = (box) => { answer.style.zIndex = box === answer ? 2 : 1; bank.style.zIndex = box === bank ? 2 : 1; };
  const fly = (el, from, box, done) => {
    const r = el.getBoundingClientRect();
    front(box);
    glide(el, from.left - r.left, from.top - r.top, done);
    if (runs.has(el)) el.classList.add('flying');
  };
  /** Серое место в банке, пока плитка летит обратно. */
  const dig = (b) => {
    fill(b);
    const h = b.cloneNode(true);
    h.removeAttribute('data-k'); h.removeAttribute('style'); h.setAttribute('aria-hidden', 'true'); h.tabIndex = -1;
    Object.assign(h.style, { position: 'absolute', margin: '0', left: `${b.offsetLeft}px`, top: `${b.offsetTop}px`, width: `${b.offsetWidth}px`, height: `${b.offsetHeight}px` });
    bank.prepend(h);
    holes.set(b, h);
  };
  const fill = (b) => { const h = holes.get(b); if (h) { holes.delete(b); h.remove(); } };
  const makeTile = (b) => {
    const t = document.createElement('button');
    t.type = 'button'; t.className = 'cz-tile'; t.dataset.a = b.dataset.k; t.innerHTML = b.innerHTML;
    t.onclick = () => { if (!justDropped() && !t.disabled) back(t); };
    t.onpointerdown = (e) => press(e, t);
    return t;
  };
  // Нажатие: из банка в конец строки и обратно.
  const pick = (b) => {
    if (b.classList.contains('used') || b.disabled) return;
    haptic('tap');
    const t = makeTile(b), from = b.getBoundingClientRect();
    stop(b);
    fill(b);
    reflow(() => { answer.append(t); b.classList.add('used'); });
    fly(t, from, answer);
    if (onPick) onPick(b.dataset.k);
    emit();
  };
  const back = (t) => {
    haptic('tap');
    const b = inBank(t.dataset.a), from = t.getBoundingClientRect();
    stop(t);
    reflow(() => answer.removeChild(t));
    dig(b);
    quietly(b, () => b.classList.remove('used'));
    fly(b, from, bank, () => fill(b));
    emit();
  };

  // Перетаскивание: плитка-копия идёт за пальцем, в строке ответа её место держит пустая плитка (slot).
  let d = null, droppedAt = 0;
  const justDropped = () => performance.now() - droppedAt < 350;
  function press(e, el) {
    if (d || e.button || el.disabled || (el.dataset.k && el.classList.contains('used'))) return;
    d = { el, id: e.pointerId, x: e.clientX, y: e.clientY, nx: e.clientX, ny: e.clientY, on: false, moved: false };
    d.hold = setTimeout(lift, DRAG_HOLD);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', abort);
  }
  function lift() {
    const { el } = d;
    clearTimeout(d.hold);
    if (el.disabled || !el.isConnected) return done();
    const r = el.getBoundingClientRect();
    stop(el);
    fill(el);
    const g = el.cloneNode(true);
    g.removeAttribute('data-k'); g.removeAttribute('data-a');
    g.classList.add('fx-tile-drag');
    g.setAttribute('aria-hidden', 'true'); g.tabIndex = -1;
    Object.assign(g.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, font: getComputedStyle(el).font });
    document.body.append(g);
    document.body.classList.add('cz-dragging');
    d.on = true; d.ghost = g; d.rect = r;
    d.fromBank = !!el.dataset.k;
    d.slot = d.fromBank ? makeTile(el) : el;
    d.home = d.fromBank ? null : tiles().indexOf(el);
    d.slot.classList.add('slot');
    if (d.fromBank) { el.classList.add('used'); d.slot.classList.add('gone'); answer.append(d.slot); }
    requestAnimationFrame(() => g.classList.add('lift'));
    haptic('tap');
    follow();
  }
  function move(e) {
    if (!d || e.pointerId !== d.id) return;
    d.nx = e.clientX; d.ny = e.clientY;
    if (Math.hypot(d.nx - d.x, d.ny - d.y) > DRAG_SLOP) { d.moved = true; if (!d.on) lift(); }
    if (d && d.on) { e.preventDefault(); follow(); }
  }
  /** Плитка под пальцем; в строке ответа освобождаем то место, над которым она сейчас. */
  function follow() {
    const { ghost, slot, rect } = d, dx = d.nx - d.x, dy = d.ny - d.y;
    ghost.style.translate = `${dx}px ${dy}px`;
    if (!d.moved) return;
    const a = answer.getBoundingClientRect(), cx = rect.left + rect.width / 2 + dx, cy = rect.top + rect.height / 2 + dy;
    const over = cy > a.top - 28 && cy < a.bottom + 22 && cx > a.left - 30 && cx < a.right + 30;
    if (!over) {
      if (!slot.classList.contains('gone')) reflow(() => slot.classList.add('gone'), slot);
      return;
    }
    // Место по разметке, а не по нарисованному положению: плитки ещё едут, и по ним место бы дрожало.
    const px = cx - a.left - answer.clientLeft, py = cy - a.top - answer.clientTop;
    const others = tiles().filter((t) => t !== slot);
    let before = null;
    for (const t of others) {
      const top = t.offsetTop - 4, bottom = t.offsetTop + t.offsetHeight + 4;
      if (py > bottom) continue;
      if (py < top || px < t.offsetLeft + t.offsetWidth / 2) { before = t; break; }
    }
    const now = slot.classList.contains('gone') ? undefined : others[others.indexOf(nextTile(slot))] || null;
    if (now === before) return;
    reflow(() => { slot.classList.remove('gone'); answer.insertBefore(slot, before); }, slot);
    haptic('tap');
  }
  const nextTile = (t) => { let n = t.nextElementSibling; while (n && n.classList.contains('gone')) n = n.nextElementSibling; return n; };
  function done() {
    if (d) clearTimeout(d.hold);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', drop);
    window.removeEventListener('pointercancel', abort);
    document.body.classList.remove('cz-dragging');
    d = null;
  }
  /** Плитка-копия долетает до места и исчезает. */
  function settle(ghost, to, then) {
    const end = () => { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); then(); };
    const f = ghost.getBoundingClientRect(), t = to.getBoundingClientRect(), [x = 0, y = 0] = (ghost.style.translate || '0px 0px').split(' ').map(parseFloat);
    // Банк может ещё ехать: летим туда, где место окажется.
    const ride = bank.contains(to) && runs.has(bank) ? new DOMMatrix(getComputedStyle(bank).transform).m42 : 0;
    ghost.classList.remove('lift');
    if (still() || !ghost.animate || !t.width) return end();
    const a = ghost.animate([{ translate: `${x}px ${y}px` }, { translate: `${x + t.left + t.width / 2 - f.left - f.width / 2}px ${y + t.top - ride + t.height / 2 - f.top - f.height / 2}px` }], { ...GLIDE, fill: 'forwards' });
    a.onfinish = end; a.oncancel = end;
  }
  function drop(e) {
    if (!d || (e && e.pointerId !== d.id)) return;
    const { on, moved, ghost, slot, el, fromBank } = d;
    if (!on) return done();
    droppedAt = performance.now();
    const k = slot.dataset.a, b = inBank(k);
    // Подержали и отпустили на месте — это нажатие.
    if (!moved) {
      ghost.parentNode.removeChild(ghost);
      slot.classList.remove('slot');
      if (fromBank) { answer.removeChild(slot); el.classList.remove('used'); done(); if (host.isConnected) pick(el); } else { done(); back(el); }
      return;
    }
    const placed = !slot.classList.contains('gone') && host.isConnected;
    done();
    if (placed) {
      settle(ghost, slot, () => quietly(slot, () => slot.classList.remove('slot')));
      if (fromBank && onPick) onPick(k);
    } else {
      if (slot.parentNode) slot.parentNode.removeChild(slot);
      settle(ghost, b, () => quietly(b, () => b.classList.remove('used')));
    }
    emit();
  }
  /** Жест отобрала система: всё возвращается как было. */
  function abort(e) {
    if (!d || e.pointerId !== d.id) return;
    const { on, ghost, slot, el, fromBank, home } = d;
    if (on) {
      ghost.parentNode.removeChild(ghost);
      if (fromBank) { answer.removeChild(slot); el.classList.remove('used'); } else { slot.classList.remove('slot', 'gone'); answer.insertBefore(slot, tiles().filter((t) => t !== slot)[home] || null); }
    }
    done();
  }
  bank.querySelectorAll('[data-k]').forEach((b) => {
    b.onclick = () => { if (!justDropped()) pick(b); };
    b.onpointerdown = (e) => press(e, b);
  });
}
/** Полоса прогресса: заполняется плавно, при росте по ней пробегает блик; серия от 3 верных красит её в хурму. */
export function fillBar(bar, pct, combo = 0) {
  const span = bar && bar.querySelector('span');
  if (!span) return;
  const w = Math.max(3, Math.min(100, pct));
  const prev = parseFloat(span.style.width) || 0;
  span.style.width = `${w}%`;
  bar.classList.toggle('streak', combo >= 3);
  if (w > prev + 0.5 && prev > 0 && !still()) { bar.classList.remove('grow'); void bar.offsetWidth; bar.classList.add('grow'); }
}
