/*
 * Айдентика курса: маскот Бао (паровая булочка баоцзы) и набор своих SVG-иконок.
 * Иконки нарисованы в одной сетке 24×24, линия 2.25, скруглённые концы. Цвет — currentColor.
 */

/** Новогодний колпак (виден, когда на html класс ny). Аргумент ставит его на голову героя. */
const hat = (t = '') => `<g class="ny-hat"${t ? ` transform="${t}"` : ''}>
      <path d="M36 30 C40 8 60 -8 80 -3 C94 1 101 12 103 25 C96 18 89 16 84 18 C86 22 86 26 85 30 C70 22 51 22 36 30 Z" fill="#B3160E" stroke="#3A1800" stroke-width="3" stroke-linejoin="round"/>
      <path d="M78 6 C86 8 92 12 95 17" fill="none" stroke="#DE5A4B" stroke-width="3" stroke-linecap="round"/>
      <path d="M32 37 C42 24 79 24 89 37 C92 42 88 47 83 44 C71 35 50 35 38 44 C33 47 29 42 32 37 Z" fill="#FFFBE9" stroke="#3A1800" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="103" cy="28" r="7.5" fill="#FFFBE9" stroke="#3A1800" stroke-width="3"/></g>`;

/** Бао. mood: idle | happy | sad | cheer | think | sleep. */
export function bao(mood = 'idle', cls = '') {
  const mouth = {
    idle: '<path d="M53 77 Q60 83 67 77" class="b-line"/>',
    happy: '<path d="M51 75 Q60 88 69 75 Z" class="b-mouth"/><path d="M55.5 81.5 Q60 85 64.5 81.5" fill="#FF8C8C"/>',
    cheer: '<path d="M49 73 Q60 94 71 73 Z" class="b-mouth"/><path d="M54 84 Q60 89.5 66 84" fill="#FF8C8C"/>',
    star: '<path d="M50 74 Q60 92 70 74 Z" class="b-mouth"/><path d="M54.5 83 Q60 88 65.5 83" fill="#FF8C8C"/>',
    sad: '<path d="M53 82 Q60 75 67 82" class="b-line"/>',
    think: '<path d="M55 79 Q60 77 66 79" class="b-line"/>',
    sleep: '<ellipse cx="60" cy="79" rx="3.2" ry="3.8" class="b-mouth"/>',
  }[mood] || '';
  const eyes = mood === 'star' ? starEyes(45, 75, 64)
    : mood === 'sleep'
    ? '<path d="M39 64 Q45 68 51 64" class="b-line"/><path d="M69 64 Q75 68 81 64" class="b-line"/>'
    : mood === 'cheer' || mood === 'happy'
      ? '<path d="M39 66 Q45 58 51 66" class="b-line b-eye-arc"/><path d="M69 66 Q75 58 81 66" class="b-line b-eye-arc"/>'
      : `<g class="b-eyes"><ellipse cx="45" cy="64" rx="5.2" ry="6.6" class="b-ink"/><ellipse cx="75" cy="64" rx="5.2" ry="6.6" class="b-ink"/>
         <circle cx="46.8" cy="61.4" r="1.9" fill="#fff"/><circle cx="76.8" cy="61.4" r="1.9" fill="#fff"/></g>`;
  const brows = mood === 'sad' ? '<path d="M38 57 L49 53" class="b-line"/><path d="M82 57 L71 53" class="b-line"/>'
    : mood === 'think' ? '<path d="M70 53 Q76 50 82 53" class="b-line"/>' : '';
  const arms = mood === 'cheer' || mood === 'star'
    ? '<path d="M16 72 Q6 60 9 46" class="b-arm"/><path d="M104 72 Q114 60 111 46" class="b-arm"/>'
    : mood === 'think' ? '<path d="M98 82 Q92 90 82 86" class="b-arm"/>'
      : '<path d="M15 80 Q8 86 11 93" class="b-arm"/><path d="M105 80 Q112 86 109 93" class="b-arm"/>';
  const extra = mood === 'sad' ? '<path d="M88 50 q4 7 0 9 q-4 -2 0 -9z" fill="#7CC3FF" stroke="#3A1800" stroke-width="2"/>'
    : mood === 'sleep' ? '<text x="88" y="38" class="b-z">z</text><text x="98" y="26" class="b-z small">z</text>' : '';
  return `<svg class="bao ${mood} ${cls}" viewBox="0 0 120 112" aria-hidden="true" focusable="false">
    <ellipse cx="60" cy="106" rx="38" ry="5" class="b-shadow"/>
    <g class="b-body">
      ${arms}
      <path d="M12 82 C10 46 34 22 60 22 C86 22 110 46 108 82 C107 98 90 103 60 103 C30 103 13 98 12 82 Z" class="b-dough"/>
      <path d="M22 90 C30 98 46 100 60 100 C74 100 90 98 98 90" class="b-soft"/>
      <g class="b-pleats">
        <path d="M60 25 C52 30 44 33 35 35"/><path d="M60 25 C56 32 52 37 48 41"/><path d="M60 25 C60 33 60 38 60 42"/>
        <path d="M60 25 C64 32 68 37 72 41"/><path d="M60 25 C68 30 76 33 85 35"/>
      </g>
      <path d="M53 24 C54 15 66 15 67 24 C64 21 56 21 53 24 Z" class="b-knob"/>
      ${brows}${eyes}
      <ellipse cx="34" cy="76" rx="6.5" ry="4" class="b-cheek"/><ellipse cx="86" cy="76" rx="6.5" ry="4" class="b-cheek"/>
      ${mouth}${extra}${hat('translate(0 -3)')}
    </g></svg>`;
}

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
/** Глаза-звёздочки для праздничных моментов. */
function starEyes(lx, rx, y, r = 8) {
  const star = (cx) => {
    const pts = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`); }
    return `<polygon points="${pts.join(' ')}" fill="#FFC21A" stroke="#3A1800" stroke-width="2" stroke-linejoin="round"/>`;
  };
  return `<g class="b-star-eyes">${star(lx)}${star(rx)}</g>`;
}
const MOUTH = {
  idle: '<path d="M54 80 Q60 85 66 80" class="b-line"/>',
  happy: '<path d="M52 78 Q60 90 68 78 Z" class="b-mouth"/>',
  cheer: '<path d="M50 77 Q60 96 70 77 Z" class="b-mouth"/><path d="M54.5 87 Q60 91.5 65.5 87" fill="#FF8C8C"/>',
  star: '<path d="M51 77 Q60 94 69 77 Z" class="b-mouth"/><path d="M55 86 Q60 90 65 86" fill="#FF8C8C"/>',
  sad: '<path d="M54 84 Q60 78 66 84" class="b-line"/>',
  think: '<path d="M55 82 Q60 80 66 82" class="b-line"/>',
};
const ARMS = (mood, col) => (mood === 'cheer' || mood === 'star'
  ? `<path d="M17 74 Q6 62 9 48" class="b-arm" style="stroke:${col}"/><path d="M103 74 Q114 62 111 48" class="b-arm" style="stroke:${col}"/>`
  : `<path d="M16 82 Q9 88 12 95" class="b-arm" style="stroke:${col}"/><path d="M104 82 Q111 88 108 95" class="b-arm" style="stroke:${col}"/>`);

/** Мао — панда-подружка Бао. Отвечает за женские реплики диалогов. */
export function mao(mood = 'idle', cls = '') {
  const happy = mood === 'happy' || mood === 'cheer';
  const eyes = mood === 'star' ? starEyes(44, 76, 63, 7.5)
    : happy ? '<path d="M38 65 Q44 58 50 65" class="b-line" style="stroke:#fff"/><path d="M70 65 Q76 58 82 65" class="b-line" style="stroke:#fff"/>'
      : `<g class="b-eyes"><circle cx="44.5" cy="63" r="5.6" fill="#fff"/><circle cx="75.5" cy="63" r="5.6" fill="#fff"/><circle cx="45.5" cy="63.5" r="3.2" class="b-ink"/><circle cx="76.5" cy="63.5" r="3.2" class="b-ink"/></g>`;
  return `<svg class="bao mascot mao ${mood} ${cls}" viewBox="0 0 120 112" aria-hidden="true" focusable="false">
    <ellipse cx="60" cy="106" rx="38" ry="5" class="b-shadow"/>
    <g class="b-body">
      ${ARMS(mood, '#2B211A')}
      <circle cx="31" cy="31" r="12.5" fill="#2B211A" stroke="#3A1800" stroke-width="3"/><circle cx="89" cy="31" r="12.5" fill="#2B211A" stroke="#3A1800" stroke-width="3"/>
      <path d="M13 70 C13 40 34 23 60 23 C86 23 107 40 107 70 C107 95 88 103 60 103 C32 103 13 95 13 70 Z" fill="#FFFFFF" stroke="#3A1800" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M24 92 C32 99 46 100 60 100 C74 100 88 99 96 92" fill="none" stroke="#E9E4F0" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="44" cy="63" rx="11" ry="14" transform="rotate(28 44 63)" fill="#2B211A"/><ellipse cx="76" cy="63" rx="11" ry="14" transform="rotate(-28 76 63)" fill="#2B211A"/>
      ${eyes}
      <ellipse cx="60" cy="74" rx="4.6" ry="3.2" fill="#2B211A"/>
      <ellipse cx="30" cy="80" rx="6" ry="3.6" class="b-cheek"/><ellipse cx="90" cy="80" rx="6" ry="3.6" class="b-cheek"/>
      ${(MOUTH[mood] || MOUTH.idle).replace(/(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/g, (m, a, b) => `${a} ${Number(b) + 3}`)}${hat('translate(13 4) scale(.78)')}
    </g></svg>`;
}

/** Лун — дракончик (龙 lóng). Отвечает за мужские реплики диалогов. */
export function lun(mood = 'idle', cls = '') {
  const happy = mood === 'happy' || mood === 'cheer';
  const eyes = mood === 'star' ? starEyes(45, 75, 62)
    : happy ? '<path d="M39 64 Q45 56 51 64" class="b-line"/><path d="M69 64 Q75 56 81 64" class="b-line"/>'
      : `<g class="b-eyes"><ellipse cx="45" cy="62" rx="5.4" ry="6.8" class="b-ink"/><ellipse cx="75" cy="62" rx="5.4" ry="6.8" class="b-ink"/>
         <circle cx="46.8" cy="59.4" r="2" fill="#fff"/><circle cx="76.8" cy="59.4" r="2" fill="#fff"/></g>`;
  return `<svg class="bao mascot lun ${mood} ${cls}" viewBox="0 0 120 112" aria-hidden="true" focusable="false">
    <ellipse cx="60" cy="106" rx="38" ry="5" class="b-shadow"/>
    <g class="b-body">
      ${ARMS(mood, '#1F7A52')}
      <path d="M40 30 C36 20 38 12 44 8 C44 16 48 22 52 26 Z" fill="#FFD25C" stroke="#3A1800" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M80 30 C84 20 82 12 76 8 C76 16 72 22 68 26 Z" fill="#FFD25C" stroke="#3A1800" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M14 58 C6 54 4 46 6 40 C12 44 18 46 22 46 Z" fill="#7BD9A8" stroke="#3A1800" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M106 58 C114 54 116 46 114 40 C108 44 102 46 98 46 Z" fill="#7BD9A8" stroke="#3A1800" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M13 72 C12 42 34 24 60 24 C86 24 108 42 107 72 C107 95 88 103 60 103 C32 103 13 95 13 72 Z" fill="#3CC486" stroke="#3A1800" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M33 99 C32 84 44 76 60 76 C76 76 88 84 87 99 C80 102 70 103 60 103 C50 103 40 102 33 99 Z" fill="#E4F8D2"/>
      <path d="M52 27 L56 19 L60 26 L64 19 L68 27" fill="#FFB347" stroke="#3A1800" stroke-width="2.4" stroke-linejoin="round"/>
      ${eyes}
      <circle cx="55.5" cy="71" r="1.6" class="b-ink"/><circle cx="64.5" cy="71" r="1.6" class="b-ink"/>
      <ellipse cx="33" cy="74" rx="6" ry="3.6" class="b-cheek"/><ellipse cx="87" cy="74" rx="6" ry="3.6" class="b-cheek"/>
      ${(MOUTH[mood] || MOUTH.idle).replace(/(\d+) (\d+)/g, (m, a, b) => `${a} ${Number(b) - 2}`)}${hat('translate(20 3) scale(.66)')}
    </g></svg>`;
}

/** Любой из трёх маскотов по имени: bao | mao | lun. */
export function mascot(name, mood = 'idle', cls = '') {
  return name === 'mao' ? mao(mood, cls) : name === 'lun' ? lun(mood, cls) : bao(mood, cls);
}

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
