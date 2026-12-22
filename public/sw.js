/*
 * Сервис-воркер Flashy: мгновенный запуск и офлайн-режим.
 * Оболочка (HTML, JS, CSS, данные курсов) открывается из кэша, не дожидаясь сети. Новую версию браузер замечает сам:
 * номер в SHELL другой, значит, скачать все файлы заново и показать их (перезагрузку делает main.js).
 * Поэтому после любой правки в public/ номер и сумму ниже обновляет `node scripts/shell.js`, за этим следит тест.
 * Данные (/api/) берутся из сети, а без неё из кэша.
 */
const SHELL = 'flashy-shell-v102'; // сумма файлов: 28cd5258f572
const HANZI = 'flashy-hanzi'; // порядок черт иероглифов (hanzi-writer-data с jsDelivr) не меняется — кэшируем навсегда
const API = 'flashy-api';
const AUDIO_CACHE = 'flashy-course-audio'; // клипы озвучки курса: имя файла — хэш текста, содержимое не меняется
const ART = 'flashy-art'; // картинки шкафа: новая картинка получает новый адрес, старая не меняется
const DATA = 'flashy-data'; // тексты курсов: храним только те, что человек открывал, а не все сразу
const SHELL_FILES = ['/', '/style.css', '/js/main.js', '/js/acc.js', '/js/core.js', '/js/pages.js', '/js/study.js', '/js/hanzi.js', '/js/dict.js', '/js/course.js', '/js/bao.js', '/js/cabinet.js', '/art/1/luna-calm.webp', '/art/1/luna-happy.webp', '/art/1/luna-oops.webp', '/js/fx.js', '/js/ege.js', '/js/ege-media.js', '/js/ege-map.js', '/js/ege-exam.js', '/js/en.js', '/js/topbar.js', '/js/nav.js', '/js/cards.js', '/js/swipe.js', '/js/decks.js', '/js/newyear.js', '/js/placement.js', '/course/sfx/ok.mp3', '/course/sfx/bad.mp3', '/course/sfx/combo.mp3', '/course/sfx/celebrate.mp3', '/course/sfx/win.mp3', '/course/sfx/streak.mp3', '/course/sfx/tap.mp3', '/course/sfx/thunder.mp3', '/course/sfx/impact.mp3', '/fonts/onest-cyrillic-wght-normal.woff2', '/fonts/onest-latin-wght-normal.woff2', '/fonts/onest-latin-ext-wght-normal.woff2', '/manifest.webmanifest', '/icon-96.png', '/apple-touch-icon.png', '/icon-192.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload' — мимо HTTP-кэша браузера, иначе в новую версию попали бы старые файлы.
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((u) => new Request(u, { cache: 'reload' })))).then(freshData).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('flashy-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/** Новая версия: обновляем тексты уже открытых курсов. Не скачалось — остаётся прежний текст, установку это не срывает. */
async function freshData() {
  const c = await caches.open(DATA);
  await Promise.all((await c.keys()).map((r) => fetch(r.url, { cache: 'no-cache' }).then((res) => res.ok && c.put(r.url, res)).catch(() => {})));
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

/** На своём компьютере файлы меняются на ходу: там оболочка всегда из сети. */
const DEV = self.location.hostname === 'localhost';
/** Оболочка: сразу из кэша этой версии, чего в нём нет, из сети. */
async function shellFirst(req, key) {
  const hit = !DEV && await (await caches.open(SHELL)).match(key || req, { ignoreVary: true });
  return hit || networkFirst(req, SHELL, key, true);
}

async function networkFirst(req, cacheName, fallbackUrl, revalidate) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req, revalidate ? { cache: 'no-cache' } : undefined);
    if (res.ok && res.type === 'basic') cache.put(fallbackUrl || req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(fallbackUrl || req, { ignoreVary: true });
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set('X-Flashy-Offline', '1');
      return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
    }
    if (req.url.includes('/api/')) {
      return new Response(JSON.stringify({ error: 'Нет подключения к интернету. Эта страница ещё не открывалась на этом устройстве.' }), {
        status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Flashy-Offline': '1' },
      });
    }
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/hanzi-writer-data@')) {
    e.respondWith(cacheFirst(req, HANZI));
    return;
  }
  if (url.origin !== location.origin) return;
  // Клипы озвучки курса не меняются (имя — хэш текста): из кэша, а в кэш — целиком, без Range.
  if ((url.pathname.startsWith('/course/audio/') || url.pathname.startsWith('/course/en-audio/')) && url.pathname.endsWith('.mp3')) {
    if (req.headers.get('range')) return; // <audio> с Range-запросом — пусть идёт в сеть напрямую
    e.respondWith(cacheFirst(new Request(url.pathname), AUDIO_CACHE));
    return;
  }
  if (url.pathname.startsWith('/art/')) {
    e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || cacheFirst(req, ART)));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    // Импорт и экспорт не кэшируем: это разовые запросы.
    if (url.pathname.startsWith('/api/import') || url.pathname.endsWith('/export')) return;
    e.respondWith(networkFirst(req, API));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(shellFirst(req, '/'));
    return;
  }
  if (url.pathname.startsWith('/uploads/')) {
    e.respondWith(networkFirst(req, API));
    return;
  }
  if (url.pathname.startsWith('/course/') && url.pathname.endsWith('.json')) {
    e.respondWith(DEV ? networkFirst(req, DATA, url.pathname, true) : cacheFirst(new Request(url.pathname), DATA));
    return;
  }
  if (req.headers.get('range')) return; // звук кусками: пусть идёт в сеть напрямую
  if (url.pathname.startsWith('/library/')) { e.respondWith(networkFirst(req, SHELL)); return; }
  e.respondWith(shellFirst(req));
});
