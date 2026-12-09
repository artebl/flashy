/*
 * Маскоты Flashy: плоские зверята, собранные из одних и тех же деталей.
 * Цвета только из палитры сайта, без обводки, у каждой формы снизу тёмная грань, как у кнопок.
 * Глаза, рты, руки и хвосты отдельные, поэтому герой моргает, машет, говорит и меняет настроение.
 *
 * Дракон (dragon) главный: логотип, карточки, цели, серия. Красная панда (panda) ведёт китайский,
 * птица (bird) и бобёр (beaver) английский, енот (raccoon) и черепаха (turtle) ЕГЭ.
 */

const INK = '#2E1300', CREAM = '#FFF3DC', GOLD = '#F0B232', GOLD_D = '#C9860F', RED = '#C8281C', RED_D = '#8F0500', JADE = '#1F7A4A', JADE_D = '#125231';
const HEAD = 'M60 15C81 15 97 27 97 47C97 66 82 77 60 77C38 77 23 66 23 47C23 27 39 15 60 15Z';
const BODY = 'M60 68C73 68 81 77 82 89C83 100 76 105 60 105C44 105 37 100 38 89C39 77 47 68 60 68Z';

/** Отражение по вертикали: вторая половина лица или тела. */
const flip = (s) => `<g transform="matrix(-1 0 0 1 120 0)">${s}</g>`;
const both = (s) => s + flip(s);
/** Форма с тёмной нижней гранью. */
const slab = (d, c, dark, dy = 3) => `<path d="${d}" fill="${dark}"/><path d="${d}" fill="${c}" transform="translate(0 ${-dy})"/>`;
const ell = (cx, cy, rx, ry, f, x = '') => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${f}"${x}/>`;
const line = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const JOY = new Set(['happy', 'cheer', 'star']);

/** Глаза. c — цвет закрытого глаза (на тёмной маске он светлый). */
function eyes(mood, { x = 16, y = 43, c = INK } = {}) {
  const L = 60 - x, R = 60 + x;
  const arc = (cx, up) => line(up ? `M${cx - 8} ${y + 3}Q${cx} ${y - 10} ${cx + 8} ${y + 3}` : `M${cx - 8} ${y}Q${cx} ${y + 8} ${cx + 8} ${y}`, c, 4);
  if (mood === 'sleep') return arc(L, false) + arc(R, false);
  if (mood === 'happy' || mood === 'cheer') return arc(L, true) + arc(R, true);
  const dx = mood === 'think' ? 2 : 0, dy = mood === 'think' ? -3 : mood === 'sad' ? 2 : 0;
  const eye = (cx, s) => ell(cx, y, 9.5, 11, '#FFFEF8') + ell(cx + dx + s * 1.2, y + dy + 0.5, 6.6, 8, INK)
    + `<circle cx="${cx + dx + s * 1.2 - 2.2}" cy="${y + dy - 3}" r="2.6" fill="#FFFEF8"/><circle cx="${cx + dx + s * 1.2 + 2.6}" cy="${y + dy + 3.6}" r="1.3" fill="#FFFEF8"/>`;
  return `<g class="b-eyes" style="transform-origin:60px ${y}px">${eye(L, 1)}${eye(R, -1)}</g>`;
}
function brows(mood, { x = 16, y = 28, c = INK } = {}) {
  const L = 60 - x, R = 60 + x;
  if (mood === 'sad') return line(`M${L - 7} ${y + 4}L${L + 5} ${y}`, c, 3.4) + line(`M${R + 7} ${y + 4}L${R - 5} ${y}`, c, 3.4);
  if (mood === 'think') return line(`M${L - 6} ${y + 2}Q${L} ${y - 1} ${L + 6} ${y + 2}`, c, 3.4) + line(`M${R - 6} ${y - 1}Q${R} ${y - 5} ${R + 6} ${y - 1}`, c, 3.4);
  return '';
}
/** Рот. Открытый у радостных, у бобра из него видны зубы, у дракона клык. */
function mouth(mood, y, { teeth = false, fang = false } = {}) {
  const open = (w, h) => `<path d="M${60 - w} ${y}Q60 ${y + 3} ${60 + w} ${y}C${60 + w} ${y + h * 1.3} ${60 - w} ${y + h * 1.3} ${60 - w} ${y}Z" fill="#6B140C"/>`
    + ell(60, y + h * 0.78, w * 0.5, h * 0.2, '#EE7563');
  const tooth = `<rect x="55" y="${y + 1}" width="4.7" height="7.5" rx="1.6" fill="#FFFEF8"/><rect x="60.3" y="${y + 1}" width="4.7" height="7.5" rx="1.6" fill="#FFFEF8"/>`;
  const f = fang ? `<path d="M53.5 ${y + 1.6}l2.4 4.4 2.2 -3.8z" fill="#FFFEF8"/>` : '';
  let m;
  if (mood === 'cheer' || mood === 'star') m = open(10, 11) + (teeth ? tooth : f);
  else if (mood === 'happy') m = open(8.5, 9) + (teeth ? tooth : f);
  else if (mood === 'sad') m = line(`M54 ${y + 5}Q60 ${y - 1} 66 ${y + 5}`, INK, 3.2);
  else if (mood === 'think') m = line(`M57 ${y + 3}Q62 ${y + 4} 66 ${y + 1}`, INK, 3.2);
  else if (mood === 'sleep') m = ell(60, y + 3, 3.4, 3.8, '#6B140C');
  else m = (teeth ? tooth : '') + line(`M52 ${y}Q60 ${y + 7} 68 ${y}`, INK, 3.2) + (fang ? `<path d="M54.5 ${y + 2.4}l1.6 4.2 2.6 -2.8z" fill="#FFFEF8"/>` : '');
  return `<g class="b-mouth" style="transform-origin:60px ${y}px">${m}</g>`;
}
const cheeks = (y, x, f) => ell(60 - x, y, 5.5, 3.8, f) + ell(60 + x, y, 5.5, 3.8, f);

/** Руки. Возвращает [позади головы, поверх головы]. */
const ARM = { down: 'M44 80Q35 85 33 94', out: 'M44 81Q33 83 25 75', up: 'M44 82Q27 79 17 62' };
const HAND = { down: [33, 94], out: [25, 75], up: [17, 62] };
function arms(mood, c, hand) {
  const pose = mood === 'cheer' || mood === 'star' ? 'up' : mood === 'happy' ? 'out' : 'down';
  const one = (p) => line(ARM[p], c, 11) + (hand ? `<circle cx="${HAND[p][0]}" cy="${HAND[p][1]}" r="6.2" fill="${hand}"/>` : '');
  const left = `<g class="b-arm l">${one(pose)}</g>`;
  if (mood === 'think') return [left, `<g class="b-arm think">${line('M78 84Q90 86 80 76', c, 10)}<circle cx="78" cy="75" r="6.4" fill="${hand || c}"/></g>`];
  return [`${left}<g transform="matrix(-1 0 0 1 120 0)"><g class="b-arm r">${one(pose)}</g></g>`, ''];
}

/** Золотая звезда в поднятой лапе: настроение star. */
const STAR = '<g class="b-prize" transform="translate(107 47) scale(.82)"><path d="M0 -13 4 -4.4 13.4 -3.4 6.4 2.8 8.4 12 0 7.2 -8.4 12 -6.4 2.8 -13.4 -3.4 -4 -4.4Z" transform="translate(0 2)" fill="#C9860F" stroke="#C9860F" stroke-width="4" stroke-linejoin="round"/><path d="M0 -13 4 -4.4 13.4 -3.4 6.4 2.8 8.4 12 0 7.2 -8.4 12 -6.4 2.8 -13.4 -3.4 -4 -4.4Z" fill="#F0B232" stroke="#F0B232" stroke-width="4" stroke-linejoin="round"/></g>';
const TEAR = '<path class="b-tear" d="M86 53c3.500 5 4.500 7 4.500 9a4.500 4.500 0 0 1-9 0c0-2 1-4 4.500-9z" fill="#8FC7DE"/>';
const ZZZ = '<text x="96" y="24" class="b-z">z</text><text x="106" y="12" class="b-z small">z</text>';

/** Новогодний колпак, виден при классе ny на html. */
const hat = (x, y, k = 1, r = 0) => `<g class="ny-hat" transform="translate(${x} ${y}) rotate(${r}) scale(${k})">
  <path d="M-22 -2C-21 -22 -8 -36 8 -35C22 -34 31 -24 33 -12C28 -17 24 -18 19 -17C21 -12 22 -7 22 -2Z" fill="${RED}"/><path d="M19 -17C24 -18 28 -17 33 -12C31 -24 22 -34 8 -35C17 -31 21 -24 19 -17Z" fill="${RED_D}"/>
  <rect x="-25" y="-7" width="50" height="13" rx="6.5" fill="#E6D3AC"/><rect x="-25" y="-9" width="50" height="13" rx="6.5" fill="#FFFBE9"/><circle cx="33" cy="-8.500" r="7" fill="#E6D3AC"/><circle cx="33" cy="-10" r="7" fill="#FFFBE9"/></g>`;

/* ------------------------------------------------------------------ герои
 * Каждый отдаёт слои: back (хвост, крылья, панцирь), body, arm и hand (цвета), ears (за головой), face (голова с лицом), hat, over (поверх всего). */
const CAST = {
  dragon(m) {
    const c = '#35A06A', d = '#1F7A4A', l = '#8FD3A4';
    const wing = `<g class="b-wing"><path d="M48 90C46 72 31 59 8 62C14 68 15 75 12 82C18 81 23 84 24 90C30 87 35 89 38 95Z" fill="${GOLD}" stroke="${GOLD}" stroke-width="2" stroke-linejoin="round"/>${line('M40 84C34 76 26 72 17 73M41 89C37 84 33 83 28 84', GOLD_D, 2.2)}<path d="M49 88C46 69 30 57 6 60.500C5 62 6 63.500 8 64C29 63 41 73 43 90Z" fill="${d}"/></g>`;
    return {
      back: `<g class="b-tail"><path d="M70 88C86 97 99 92 100 78L109 79C111 99 92 112 68 105Z" fill="${d}"/><path d="M104.500 81 94 77Q102 72 104 62Q108 72 116 76Z" fill="${GOLD}" stroke="${GOLD}" stroke-width="2" stroke-linejoin="round"/></g>${both(wing)}`,
      body: slab(BODY, c, d) + ell(60, 90, 15, 13.5, CREAM) + line('M48.500 86H71.500', '#EBD3A2', 2.4) + line('M48 93H72', '#EBD3A2', 2.4),
      arm: d, foot: d,
      ears: both(`<path d="M33 32C24 27 18 17 20 6C23 3 26 5 28 7C33 12 40 16 46 23Z" fill="${GOLD}"/><path d="M22 17L29 12M26 25L37 18" stroke="${GOLD_D}" stroke-width="2.400" stroke-linecap="round"/><path d="M27 40C20 34 12 34 8 37C11 40 12 43 11 47C16 47 18 48 20 52C23 51 25 51 27 52Z" fill="${d}" stroke="${d}" stroke-width="2" stroke-linejoin="round"/>`)
        + `<path d="M51 18Q55 6 60 4Q65 6 69 18Z" fill="${GOLD}"/>`,
      face: slab(HEAD, c, d) + ell(60, 60, 25, 13.5, l) + both(ell(54, 53.5, 1.9, 2.5, d)) + cheeks(56, 28, '#F0A582') + eyes(m, { y: 40 }) + brows(m, { y: 25, c: JADE_D }) + mouth(m, 60, { fang: true }),
      hat: hat(60, 18, 0.74, 0),
    };
  },
  panda(m) {
    const c = '#DE6B2A', d = '#B34A12', k = '#5A2A10';
    const head = 'M60 15C80 15 93 25 97 41L106 49L99 54L103 62L94 64C87 73 75 78 60 78C45 78 33 73 26 64L17 62L21 54L14 49L23 41C27 25 40 15 60 15Z';
    return {
      back: `<g class="b-tail">${line('M44 98C22 104 10 92 15 72', c, 19)}<path d="M44 98C22 104 10 92 15 72" fill="none" stroke="${d}" stroke-width="19" stroke-dasharray="7 9" stroke-dashoffset="-6"/><circle cx="15" cy="71" r="9.500" fill="${d}"/></g>`,
      body: slab(BODY, c, d) + `<path d="M60 68C71 68 79 75 81.500 86C82 89 82 91 81 93Q60 100 39 93C38 91 38 89 38.500 86C41 75 49 68 60 68Z" fill="${RED_D}"/>` + line('M39.500 93Q60 100 80.500 93', GOLD, 3) + line('M60 78V96', GOLD, 2.6) + line('M54 84H66M54 90H66', GOLD, 3),
      arm: RED_D, hand: k, foot: k,
      ears: both(`<circle cx="29" cy="22" r="14.500" fill="${d}"/><circle cx="29.500" cy="21.500" r="11.500" fill="${CREAM}"/><circle cx="31.500" cy="24" r="7.500" fill="${k}"/>`),
      face: `<g stroke-width="3" stroke-linejoin="round"><path d="${head}" fill="${d}" stroke="${d}"/><path d="${head}" fill="${c}" stroke="${c}" transform="translate(0 -3)"/></g>`
        + both(`<path d="M15.500 46L22 51L18.500 58.500L27 61C33 68 40 72 48 74C49 66 44 60 37 57C31 54 25 51 23 44Z" fill="${CREAM}"/><path d="M37 26Q45 20 50 26Q45 30 37 26Z" fill="${CREAM}" stroke="${CREAM}" stroke-width="3" stroke-linejoin="round"/>`)
        + ell(60, 63, 17, 12, CREAM) + cheeks(60, 31, '#F6B79B') + eyes(m, { y: 42 }) + (m === 'sad' ? brows(m, { y: 26 }) : '') + `<path d="M54 54Q60 51 66 54Q65 59.500 60 60Q55 59.500 54 54Z" fill="${INK}"/>` + mouth(m, 63),
      hat: hat(60, 18, 0.74, 0),
    };
  },
  bird(m) {
    const c = '#4C96BF', d = '#2D6A92';
    const all = 'M60 17C84 17 99 36 99 64C99 92 84 106 60 106C36 106 21 92 21 64C21 36 36 17 60 17Z';
    const turn = m === 'cheer' || m === 'star' ? 118 : m === 'happy' ? 62 : 22;
    const wing = (cls) => `<g transform="rotate(${turn} 26 66)"><g class="b-arm ${cls}"><path d="M27 54C12 60 8 80 17 95C30 92 37 76 35 60Z" fill="${d}"/></g></g>`;
    const b = JOY.has(m)
      ? `<g class="b-mouth" style="transform-origin:60px 54px"><path d="M49 55Q60 82 71 55Z" fill="#6B140C"/>${ell(60, 63, 4, 2.6, '#EE7563')}<path d="M52 61Q60 79 68 61L65.500 60Q60 71 54.500 60Z" fill="${GOLD_D}" stroke="${GOLD_D}" stroke-width="1.500" stroke-linejoin="round"/></g><path d="M47 55Q53 45 60 45Q67 45 73 55Q66 58 60 58Q54 58 47 55Z" fill="${GOLD}" stroke="${GOLD}" stroke-width="2" stroke-linejoin="round"/>`
      : `<path d="M49 55Q60 70 71 55Z" fill="${GOLD_D}" stroke="${GOLD_D}" stroke-width="2" stroke-linejoin="round"/><path d="M48 54Q53 45 60 45Q67 45 72 54Q60 60 48 54Z" fill="${GOLD}" stroke="${GOLD}" stroke-width="2" stroke-linejoin="round"/>`;
    return {
      feet: both(ell(49, 106, 9, 4.5, GOLD_D)),
      back: `<path d="M84 96L108 100Q110 94 104 91L88 84Z" fill="${d}" stroke="${d}" stroke-width="3" stroke-linejoin="round"/>` + wing('l') + (m === 'think' ? '' : flip(wing('r'))),
      body: '', arm: null,
      ears: `<path d="M57 22C44 18 42 8 47 2C51 8 55 9 57 9C56 3 60 -1 66 -2C65 4 67 7 69 9C72 7 76 8 79 11C73 13 70 18 66 22Z" fill="${d}"/>`,
      face: slab(all, c, d) + `<path d="M60 66C75 66 85 76 85 88C80 98 71 103 60 103C49 103 40 98 35 88C35 76 45 66 60 66Z" fill="#FFD98A"/>`
        + both(`<path d="M24 60C24 50 32 46 41 49C49 53 50 62 44 68C37 72 25 70 24 60Z" fill="#E4F0F2"/>`)
        + cheeks(60, 27, '#F2A79A') + eyes(m, { y: 42 }) + brows(m, { y: 26 }) + b
        + `<path d="M76 80L90 77L94 96Q87 101 81 99Z" fill="${RED_D}"/><path d="M23 66Q60 86 97 66Q100 73 97 79Q60 99 23 79Q20 73 23 66Z" fill="${RED_D}"/><path d="M23 65Q60 85 97 65Q99 71 97 76Q60 96 23 76Q21 71 23 65Z" fill="${RED}"/>`,
      over: m === 'think' ? `<path d="M96 66C100 84 90 92 76 84C72 80 74 74 80 72C88 74 92 70 96 66Z" fill="${d}"/>` : '',
      hat: hat(60, 20, 0.74, 0),
    };
  },
  beaver(m) {
    const c = '#B06A2C', d = '#7F4716', l = '#F2D3A0', k = '#5A2F10';
    const book = `<g transform="rotate(-8 60 94)"><rect x="45" y="83" width="30" height="23" rx="3.500" fill="${JADE_D}"/><rect x="45" y="81" width="30" height="22.500" rx="3.500" fill="${JADE}"/><rect x="48.500" y="81" width="3" height="22.500" fill="${JADE_D}"/><circle cx="63" cy="92" r="5" fill="none" stroke="${GOLD}" stroke-width="2.200"/></g>`;
    const hold = !(m === 'think' || m === 'cheer' || m === 'star');
    return {
      back: `<g class="b-tail"><g transform="rotate(32 94 86)">${ell(94, 88, 14, 24, k)}${ell(94, 86, 14, 24, '#6E3C18')}${line('M84 78L104 92M82 88L101 102M104 78L84 92M106 88L87 102M90 68L104 80M98 68L84 80', k, 2)}</g></g>`,
      body: slab(BODY, c, d) + ell(60, 90, 14, 13, l) + (hold ? book : ''),
      arm: d, foot: k, pose: hold ? 'book' : '',
      ears: both(`<circle cx="30" cy="25" r="9.500" fill="${d}"/><circle cx="30" cy="24" r="5" fill="${k}"/>`) + `<path d="M50 20C48 11 52 8 56 10C56 5 62 3 64 8C68 6 72 11 70 20Z" fill="${d}"/>`,
      face: slab(HEAD, c, d) + both(ell(49, 61, 14.5, 12, l)) + cheeks(56, 31, '#DE8558') + eyes(m, { y: 41 }) + brows(m, { y: 25 }) + mouth(m, 63, { teeth: m !== 'sad' }) + ell(60, 54, 8.5, 5.8, INK) + ell(57.5, 52.3, 2.4, 1.3, '#8A5A3A'),
      hat: hat(60, 18, 0.74, 0),
    };
  },
  raccoon(m) {
    const c = '#A89A8C', d = '#7D6E60', k = '#43342A';
    const head = 'M60 15C80 15 93 25 97 41L106 50L98 55L101 63L92 65C85 73 74 78 60 78C46 78 35 73 28 65L19 63L22 55L14 50L23 41C27 25 40 15 60 15Z';
    const pencil = `<g transform="translate(2 8) rotate(20 97 72)"><rect x="93.500" y="62" width="7" height="28" fill="${GOLD}"/><rect x="97" y="62" width="3.500" height="28" fill="${GOLD_D}"/><path d="M93.500 62L97 52L100.500 62Z" fill="#F2D3A0"/><path d="M95.600 56L97 52L98.400 56Z" fill="${INK}"/><rect x="93.500" y="88" width="7" height="5" rx="2" fill="${RED}"/></g>`;
    return {
      back: `<g class="b-tail">${line('M76 98C98 104 110 92 105 72', c, 18)}<path d="M76 98C98 104 110 92 105 72" fill="none" stroke="${k}" stroke-width="18" stroke-dasharray="7 9" stroke-dashoffset="-6"/><circle cx="105" cy="71" r="9" fill="${k}"/></g>`,
      body: slab(BODY, c, d) + ell(60, 90, 14, 13, CREAM) + line('M47 74Q45 84 46 94', RED, 6) + line('M73 74Q75 84 74 94', RED, 6),
      arm: d, hand: k, foot: k,
      ears: both(`<path d="M25 37L20 13Q21 7 27 9L49 20Z" fill="${d}" stroke="${d}" stroke-width="4" stroke-linejoin="round"/><path d="M28 30L26 16L40 22Z" fill="${k}" stroke="${k}" stroke-width="3" stroke-linejoin="round"/>`),
      face: `<g stroke-width="3" stroke-linejoin="round"><path d="${head}" fill="${d}" stroke="${d}"/><path d="${head}" fill="${c}" stroke="${c}" transform="translate(0 -3)"/></g>`
        + both(`<path d="M16 47L22 52L19 59.500L28 62C33 68 40 73 50 74.500L46 60L23 43Z" fill="${CREAM}" stroke="${CREAM}" stroke-width="1" stroke-linejoin="round"/>`) + ell(60, 63, 18, 12, CREAM)
        + both(`<path d="M22 45C24 32 45 26 57 38C60 50 52 58 41 59C30 60 22 55 22 45Z" fill="${k}"/><path d="M27 31Q39 22 54 30" fill="none" stroke="${CREAM}" stroke-width="4.500" stroke-linecap="round"/>`)
        + `<path d="M57 13L63 13L62 34Q60 37 58 34Z" fill="${d}"/>` + cheeks(63, 28, '#F6B79B') + eyes(m, { y: 43, c: CREAM }) + (m === 'sad' ? brows(m, { y: 25 }) : '') + `<path d="M54 54Q60 51 66 54Q65 59.500 60 60Q55 59.500 54 54Z" fill="${INK}"/>` + mouth(m, 63),
      held: m === 'idle' || m === 'happy' ? pencil : '',
      hat: hat(60, 18, 0.74, 0),
    };
  },
  turtle(m) {
    const c = '#9DBB52', d = '#6F8C2F', s = '#8A5426', sd = '#5C3412';
    const shut = m === 'happy' || m === 'cheer' || m === 'sleep';
    const lens = `<circle cx="43.500" cy="42" r="13.500" fill="#FFFEF8" fill-opacity="${shut ? 0.35 : 0}" stroke="${sd}" stroke-width="3"/>`;
    return {
      back: `<path d="M60 60C86 60 98 76 98 92C98 100 86 104 60 104C34 104 22 100 22 92C22 76 34 60 60 60Z" fill="${sd}"/><path d="M60 57C86 57 96 74 96 88C96 96 84 100 60 100C36 100 24 96 24 88C24 74 34 57 60 57Z" fill="${s}"/>` + both(line('M28 78L40 82M33 96L41 90', sd, 2.6)),
      body: slab(BODY, c, d) + ell(60, 89, 16, 14.5, '#FFE7B5') + line('M60 76V103M45 86H75M46 95H74', '#E2BE78', 2.2),
      arm: d, foot: d,
      ears: '',
      face: slab(HEAD, c, d) + both(ell(57, 55, 1.4, 1.8, d)) + `<path d="M74 19Q84 21 88 30Q78 30 74 19Z" fill="${d}" opacity=".55"/><path d="M84 35Q90 37 92 43Q85 42 84 35Z" fill="${d}" opacity=".55"/>` + cheeks(58, 29, '#EDA57C') + both(lens) + line('M57 41Q60 39 63 41', sd, 3) + both(line('M30 40L24 38', sd, 3)) + eyes(m, { x: 16.5, y: 42 }) + brows(m, { y: 24, c: '#4E6420' }) + mouth(m, 62),
      hat: hat(60, 18, 0.74, 0),
    };
  },
};

/** Маскот. name: dragon | panda | bird | beaver | raccoon | turtle; mood: idle | happy | sad | cheer | star | think | sleep. */
export function mascot(name = 'dragon', mood = 'idle', cls = '') {
  const who = CAST[name] ? name : 'dragon', h = CAST[who](mood);
  let [under, above] = h.arm ? arms(mood, h.arm, h.hand) : ['', ''];
  if (h.pose === 'book') {
    const p = `${line('M43 80Q36 92 47 96', h.arm, 10)}`;
    under = `<g class="b-arm l">${p}</g><g transform="matrix(-1 0 0 1 120 0)"><g class="b-arm r">${p}</g></g>`;
  }
  const feet = h.feet || both(ell(48.5, 103.5, 9.5, 5, h.foot));
  const tilt = mood === 'think' ? 4 : mood === 'sad' ? -3 : 0;
  return `<svg class="bao mascot ${who} ${mood} ${cls}" viewBox="0 0 120 112" aria-hidden="true" focusable="false">
    <ellipse cx="60" cy="107" rx="34" ry="4" class="b-shadow"/>
    <g class="b-body">${h.back}${feet}${h.body}${under}${h.held || ''}<g class="b-head"${tilt ? ` transform="rotate(${tilt} 60 76)"` : ''}>${h.ears}${h.face}${h.hat}</g>${above}${h.over || ''}${mood === 'star' ? STAR : mood === 'sad' ? TEAR : mood === 'sleep' ? ZZZ : ''}</g></svg>`;
}

/** Главный маскот. */
export const dragon = (mood, cls) => mascot('dragon', mood, cls);
