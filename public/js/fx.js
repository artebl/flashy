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

const SFX = ['ok', 'bad', 'combo', 'celebrate', 'win', 'streak', 'tap'];
const VOL = { ok: 0.75, bad: 0.7, combo: 0.8, celebrate: 0.85, win: 0.85, streak: 0.8, tap: 0.35 };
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
  bao: ['#FF7A1A', '#FFC36B'],
  mao: ['#7B5BE6', '#BBA6FF'],
  lun: ['#0FA56C', '#7FE6B8'],
  sky: ['#2B8FF0', '#9CD3FF'],
};
const SPARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C13 7 17 11 24 12C17 13 13 17 12 24C11 17 7 13 0 12C7 11 11 7 12 0Z" fill="currentColor"/></svg>';
const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Полноэкранный праздник: лучи, сияние, маскот с глазами-звёздами, искры и надпись.
 * Закрывается сам через ~1,9 с или по нажатию. Возвращает Promise, который выполняется после закрытия.
 */
export function celebrate({ who = 'bao', title = '', sub = '', theme, sound = 'celebrate', ms = 1900 } = {}) {
  return new Promise((resolve) => {
    const [c1, c2] = THEMES[theme || who] || THEMES.bao;
    const el = document.createElement('div');
    el.className = 'fx-cel';
    el.setAttribute('role', 'status');
    el.style.setProperty('--fc', c1);
    el.style.setProperty('--fc2', c2);
    el.innerHTML = `<div class="fx-rays"></div><div class="fx-glow"></div><div class="fx-cloud"><i></i><i></i><i></i><i></i></div>
      <div class="fx-hero">${mascot(who, 'star', 'fx-mascot')}</div>
      ${Array.from({ length: 7 }, (_, i) => `<span class="fx-spark s${i}">${SPARK}</span>`).join('')}
      <div class="fx-text"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
    document.body.append(el);
    if (sound) sfx(sound);
    haptic('celebrate');
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      el.classList.add('out');
      setTimeout(() => { el.remove(); resolve(); }, reduced() ? 10 : 220);
    };
    el.addEventListener('pointerdown', close);
    const onKey = (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); document.removeEventListener('keydown', onKey, true); close(); } };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => { document.removeEventListener('keydown', onKey, true); close(); }, ms);
  });
}
