/*
 * Айдентика: шесть маскотов (рисунки в /mascots/*.webp) и набор своих SVG-иконок.
 * Иконки нарисованы в одной сетке 24×24, линия 2.25, скруглённые концы. Цвет — currentColor.
 *
 * Дракон (dragon) главный: логотип, карточки, цели, серия. Панда (panda) ведёт китайский,
 * птица (bird) и бобёр (beaver) английский, енот (raccoon) и черепаха (turtle) ЕГЭ.
 */

/** Размеры рисунков: по ним фигура ставится на пол и надевается колпак. */
const SIZE = { 'beaver-big': [428, 493], 'beaver-cheer': [344, 326], 'beaver-happy': [330, 300], 'beaver-idle': [326, 304], 'beaver-sad': [286, 310], 'beaver-star': [318, 332], 'beaver-think': [292, 290], 'bird-big': [452, 438], 'bird-happy': [336, 344], 'bird-idle': [400, 326], 'bird-sad': [286, 356], 'bird-star': [354, 342], 'bird-think': [284, 354], 'dragon-big': [460, 465], 'dragon-cheer': [343, 400], 'dragon-happy': [400, 365], 'dragon-idle': [400, 385], 'dragon-sad': [347, 400], 'dragon-star': [386, 400], 'dragon-think': [345, 400], 'panda-big': [397, 475], 'panda-cheer': [368, 400], 'panda-happy': [400, 387], 'panda-idle': [360, 400], 'panda-sad': [351, 400], 'panda-star': [398, 400], 'panda-think': [323, 400], 'raccoon-big': [446, 513], 'turtle-big': [328, 495], 'turtle-cheer': [314, 352], 'turtle-happy': [360, 352], 'turtle-idle': [332, 378], 'turtle-sad': [290, 358], 'turtle-star': [288, 362], 'turtle-think': [300, 366] };
const POSES = ['idle', 'happy', 'think', 'cheer', 'star', 'sad'];
const PAIR = { bird: ['bird', 'beaver'], beaver: ['bird', 'beaver'], raccoon: ['raccoon', 'turtle'], turtle: ['raccoon', 'turtle'] };

/** Новогодний колпак (виден, когда на html класс ny): [x, y, ширина] в долях рисунка и наклон в градусах. Нет записи — нет колпака. */
const HATS = {
  'dragon-idle': [.44, .12, .3, -8], 'dragon-happy': [.45, .12, .3, -4], 'dragon-think': [.4, .12, .34, -8], 'dragon-cheer': [.42, .12, .34, -6], 'dragon-big': [.36, .16, .36, -14],
  'panda-idle': [.66, .07, .32, 10], 'panda-happy': [.64, .12, .32, -10], 'panda-think': [.62, .08, .36, 10], 'panda-cheer': [.62, .1, .34, -6], 'panda-star': [.48, .09, .32, -6], 'panda-sad': [.46, .06, .32, 0], 'panda-big': [.48, .1, .34, 10],
  'bird-idle': [.5, .2, .28, 4], 'bird-happy': [.42, .15, .42, 0], 'bird-think': [.4, .14, .42, 4], 'bird-big': [.56, .16, .3, 10],
  'beaver-idle': [.42, .07, .34, 0], 'beaver-happy': [.52, .07, .34, 4], 'beaver-think': [.44, .09, .36, -4], 'beaver-cheer': [.5, .06, .34, 4], 'beaver-big': [.36, .07, .32, -4],
  'turtle-idle': [.4, .08, .4, -6], 'turtle-happy': [.52, .07, .38, -4], 'turtle-think': [.42, .08, .42, -6], 'turtle-cheer': [.64, .07, .4, 8], 'turtle-star': [.38, .07, .44, -6], 'turtle-big': [.4, .06, .4, 4],
  'raccoon-big': [.5, .12, .26, 14],
};
function hat(art, x, y, w, h) {
  const t = HATS[art];
  if (!t) return '';
  return `<g class="ny-hat" transform="translate(${(x + t[0] * w).toFixed(1)} ${(y + t[1] * h).toFixed(1)}) rotate(${t[3]}) scale(${((t[2] * w) / 100).toFixed(3)})">
    <path d="M-43 -4 C-42 -44 -18 -76 16 -78 C46 -79 64 -58 67 -30 C58 -42 48 -45 38 -42 C42 -28 43 -16 43 -4 Z" fill="#C8281C"/>
    <path d="M38 -42 C48 -45 58 -42 67 -30 C64 -58 46 -79 16 -78 C34 -70 42 -58 38 -42 Z" fill="#8F0500"/>
    <path d="M-30 -20 C-27 -42 -13 -58 6 -64" fill="none" stroke="#E4584A" stroke-width="7" stroke-linecap="round"/>
    <path d="M-40 -14 C-20 -24 20 -24 40 -14 C54 -10 54 12 40 13 C20 4 -20 4 -40 13 C-54 12 -54 -10 -40 -14 Z" fill="#FFFBE9"/>
    <path d="M-44 8 C-22 -2 22 -2 44 8 C43 11 42 13 40 13 C20 4 -20 4 -40 13 C-42 13 -43 11 -44 8 Z" fill="#E9DCC0"/>
    <circle cx="67" cy="-26" r="14" fill="#FFFBE9"/><path d="M55 -19 A14 14 0 0 0 80 -22 A16 16 0 0 1 55 -19 Z" fill="#E9DCC0"/></g>`;
}

/** Какой рисунок показать. У енота одна поза, поэтому задумывается и огорчается за него черепаха. */
function artOf(name, mood, big) {
  if (mood === 'sleep') mood = 'happy';
  if (name === 'raccoon') {
    if (mood !== 'think' && mood !== 'sad') return 'raccoon-big';
    name = 'turtle';
  }
  const joy = mood !== 'think' && mood !== 'sad';
  if (big && SIZE[`${name}-big`] && joy === (name !== 'turtle')) return `${name}-big`;
  return SIZE[`${name}-${mood}`] ? `${name}-${mood}` : `${name}-idle`;
}

/** Позы ведущих подгружаются заранее, чтобы реакция на ответ появлялась сразу. */
const warmed = new Set();
function warm(name) {
  if (warmed.has(name)) return;
  for (const n of PAIR[name] || [name]) {
    warmed.add(n);
    (window.requestIdleCallback || ((f) => setTimeout(f, 600)))(() => POSES.forEach((m) => { new Image().src = `/mascots/${artOf(n, m)}.webp`; }));
  }
}

/** Маскот. name: dragon | panda | bird | beaver | raccoon | turtle; mood: idle | happy | sad | cheer | star | think | sleep. */
export function mascot(name = 'dragon', mood = 'idle', cls = '') {
  warm(name);
  const art = artOf(name, mood, cls.includes('fx-'));
  const [iw, ih] = SIZE[art], k = Math.min(116 / iw, 104 / ih);
  const w = iw * k, h = ih * k, x = 60 - w / 2, y = 107 - h;
  return `<svg class="bao mascot ${name} ${mood} ${cls}" viewBox="0 0 120 112" aria-hidden="true" focusable="false">
    <ellipse cx="60" cy="106.5" rx="${(w * 0.36).toFixed(1)}" ry="4" class="b-shadow"/>
    <g class="b-body"><image href="/mascots/${art}.webp" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>${hat(art, x, y, w, h)}</g></svg>`;
}

/** Главный маскот. */
export const dragon = (mood, cls) => mascot('dragon', mood, cls);

const I = {
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3.5" y="14" width="4.5" height="6.5" rx="1.8"/><rect x="16" y="14" width="4.5" height="6.5" rx="1.8"/>',
  speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  slow: '<path d="M3 16.5c0-4.5 3.5-8 8-8s7.5 3.5 7.5 8"/><path d="M3 16.5h17.5a2.5 2.5 0 0 0 0-5h-2"/><path d="M6.5 16.5l-1 3M15 16.5l1 3"/><path d="M8 12.5l3 4 3-4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  flame: '<path d="M12 21c-4 0-6.5-2.7-6.5-6.3 0-3.5 2.6-5.6 3.7-8.7.4 2 1.6 3.2 2.8 3.6.4-2.6 1.7-4.8 3.6-6.6.1 3.4 3.9 6.3 3.9 11.4 0 3.9-3 6.6-7.5 6.6z"/>',
  bolt: '<path d="M13 3L5.5 13.5H11L10 21l7.5-10.5H12z"/>',
  book: '<path d="M4 5.5C6.5 4 9.5 4 12 5.5v14c-2.5-1.5-5.5-1.5-8 0z"/><path d="M20 5.5C17.5 4 14.5 4 12 5.5v14c2.5-1.5 5.5-1.5 8 0z"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="10" rx="2.5" fill="currentColor" stroke="none"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  ice: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6"/><path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5M4 10.5l3.3-.9-.9-3.3M20 13.5l-3.3.9.9 3.3M4 13.5l3.3.9-.9 3.3M20 10.5l-3.3-.9.9-3.3"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  gear: '<path d="M10.3 3.2h3.4l.5 2.4 1.7 1 2.3-.8 1.7 2.9-1.8 1.6v2l1.8 1.6-1.7 2.9-2.3-.8-1.7 1-.5 2.4h-3.4l-.5-2.4-1.7-1-2.3.8-1.7-2.9 1.8-1.6v-2L3.9 8.7l1.7-2.9 2.3.8 1.7-1z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  dots: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  brush: '<path d="M14.5 4.5l5 5-7.5 7.5-5-5z"/><path d="M7 12l-2.3 2.3c-1.3 1.3-1.2 3.7-.2 5.2 1.5 1 3.9 1.1 5.2-.2L12 17"/>',
  chat: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 9h7M8.5 12h4"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H4.5c0 3 1.5 4.5 3.7 4.7M16 6h3.5c0 3-1.5 4.5-3.7 4.7"/><path d="M12 13v4M8.5 20.5h7M9.5 17h5v3.5h-5z"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4.5c4-2 7 2 11 0l2.5-1v9.5l-2.5 1c-4 2-7-2-11 0"/>',
  cards: '<rect x="3.5" y="7" width="12" height="13" rx="2.5"/><path d="M8.5 7V5.5A2.5 2.5 0 0 1 11 3h7a2.5 2.5 0 0 1 2.5 2.5v10A2.5 2.5 0 0 1 18 18h-2.5"/>',
  dumbbell: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  replay: '<path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4.5V9h4.5"/>',
  hint: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  shrug: '<circle cx="12" cy="12" r="8.5"/><path d="M9 15.5h6"/><path d="M9 10h.01M15 10h.01"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  wave: '<path d="M3 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/>',
  path: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  sparkle: '<path d="M12 4v4M12 16v4M4 12h4M16 12h4"/>',
  tone: '<path d="M3 17c3 0 4-10 9-10s6 10 9 10"/>',
  mic: '<rect x="8.5" y="3" width="7" height="12" rx="3.5"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5V21"/>',
  mute: '<rect x="8.5" y="3" width="7" height="12" rx="3.5"/><path d="M5 11.5a7 7 0 0 0 11.3 5.5M19 11.5c0 .9-.2 1.8-.5 2.6M12 18.5V21M4 4l16 16"/>',
  cap: '<path d="M2.5 9.5L12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5v4.5c3 2.3 8 2.3 11 0v-4.5M21.5 9.5v5"/>',
  folder: '<path d="M3.5 7A2.5 2.5 0 0 1 6 4.5h3.5l2 2.5H18A2.5 2.5 0 0 1 20.5 9.5v8A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5z"/>',
  user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6"/>',
  repeat: '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19M16 3l3 3-3 3"/><path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5M8 21l-3-3 3-3"/>',
  brain: '<path d="M12 5.5a3.5 3.5 0 0 0-6.5 1.3A3.5 3.5 0 0 0 4 13a3.5 3.5 0 0 0 3.5 5.5A3 3 0 0 0 12 19.5z"/><path d="M12 5.5a3.5 3.5 0 0 1 6.5 1.3A3.5 3.5 0 0 1 20 13a3.5 3.5 0 0 1-3.5 5.5A3 3 0 0 1 12 19.5"/><path d="M12 5.5v14"/>',
  pencil: '<path d="M15.5 4.5l4 4L8.5 19.5H4.5v-4z"/><path d="M13 7l4 4"/>',
  note: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  puzzle: '<path d="M5 8h3.5a2 2 0 1 1 4 0H16v3.5a2 2 0 1 1 0 4V19H5v-3.5a2 2 0 1 0 0-4z"/>',
  comet: '<circle cx="15.5" cy="15.5" r="4.5"/><path d="M12.3 12.3L4 4M15 11l-6-7.5M11 15L3.5 9"/>',
  map: '<path d="M3.5 6.5l5.5-2.5 6 2.5 5.5-2.5v13.5L15 20l-6-2.5-5.5 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  print: '<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5"/><path d="M10 10.5v6M14 10.5v6"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M4 17.5l5-4.5 4 3.5 3-2.5 4 3.5"/>',
  clipboard: '<rect x="5" y="5" width="14" height="16" rx="2.5"/><path d="M9 5V3.5h6V5M8.5 11h7M8.5 14.5h7"/>',
  bookmark: '<path d="M6.5 3.5h11v17L12 16.5l-5.5 4z"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M10.5 18.5h3"/>',
  chart: '<path d="M4 20.5h16"/><path d="M6.5 16.5v-5M11 16.5V6.5M15.5 16.5V10M20 16.5V4"/>',
  shuffle: '<path d="M3.5 7H7c4.5 0 5.5 10 10 10h3.5M18 14.5l2.5 2.5-2.5 2.5"/><path d="M3.5 17H7c1.4 0 2.4-.9 3.2-2.1M13.8 9.1C14.6 7.9 15.6 7 17 7h3.5M18 4.5L20.5 7 18 9.5"/>',
  file: '<path d="M6 3.5h8l4.5 4.5v12.5H6z"/><path d="M13.5 3.5V8.5H18.5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
};

/** Иконка из набора курса. */
export function ic(name, cls = '') {
  const filled = name === 'play' || name === 'bolt' || name === 'flame' || name === 'star' || (name === 'heart' && cls.includes('on'));
  return `<svg class="ic ic-${name} ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${I[name] || ''}</svg>`;
}

/** Конфетти: короткий взрыв частиц из точки (x, y). Уважает prefers-reduced-motion. */
export function confetti(x = window.innerWidth / 2, y = window.innerHeight / 3, n = 80) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas');
  cv.className = 'cz-confetti';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = window.innerWidth * dpr; cv.height = window.innerHeight * dpr;
  document.body.append(cv);
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const colors = ['#8F0500', '#C8281C', '#0B6B45', '#E0A01B', '#FFECC5', '#562400'];
  const parts = Array.from({ length: n }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1, v = 7 + Math.random() * 9;
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
      w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, c: colors[(Math.random() * colors.length) | 0], round: Math.random() < 0.3 };
  });
  const t0 = performance.now();
  (function frame(t) {
    const k = (t - t0) / 1600;
    g.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.globalAlpha = Math.max(0, 1 - k * k); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c;
      if (p.round) { g.beginPath(); g.arc(0, 0, p.w / 2.4, 0, Math.PI * 2); g.fill(); } else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
      g.restore();
    }
    if (k < 1) requestAnimationFrame(frame); else cv.remove();
  })(t0);
}
