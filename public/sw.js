/*
 * Сервис-воркер Flashy: офлайн-режим.
 * Всё берётся из сети, а при её отсутствии — из кэша. Поэтому онлайн приложение всегда свежее,
 * а без сети открываются уже посещённые страницы и наборы.
 * Файлы оболочки (HTML, JS, CSS) запрашиваются с проверкой свежести (cache: 'no-cache'),
 * чтобы после деплоя не смешивались новая страница и старые скрипты из HTTP-кэша браузера.
 */
const SHELL = 'flashy-shell-v50';
const HANZI = 'flashy-hanzi'; // порядок черт иероглифов (hanzi-writer-data с jsDelivr) не меняется — кэшируем навсегда
const API = 'flashy-api';
const AUDIO_CACHE = 'flashy-course-audio'; // клипы озвучки курса: имя файла — хэш текста, содержимое не меняется
const SHELL_FILES = ['/', '/style.css', '/js/main.js', '/js/core.js', '/js/pages.js', '/js/study.js', '/js/course.js', '/js/bao.js', '/js/fx.js', '/js/ege.js', '/js/ege-media.js', '/js/ege-map.js', '/js/ege-exam.js', '/js/en.js', '/js/topbar.js', '/js/nav.js', '/js/cards.js', '/js/decks.js', '/js/newyear.js', '/js/placement.js', '/course/en.json', '/course/ege-history.json', '/course/ege-social.json', '/course/sfx/ok.mp3', '/course/sfx/bad.mp3', '/course/sfx/combo.mp3', '/course/sfx/celebrate.mp3', '/course/sfx/win.mp3', '/course/sfx/streak.mp3', '/course/sfx/tap.mp3', '/course/sfx/thunder.mp3', '/course/sfx/impact.mp3', '/course/hsk1.json', '/course/audio.json', '/course/theory.json', '/course/workbook.json', '/fonts/rubik-cyrillic-wght-normal.woff2', '/fonts/rubik-latin-wght-normal.woff2', '/fonts/rubik-latin-ext-wght-normal.woff2', '/manifest.webmanifest', '/icon.svg', '/mascots/logo.webp', '/mascots/dragon-idle.webp', '/mascots/dragon-happy.webp', '/mascots/dragon-think.webp', '/apple-touch-icon.png', '/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('flashy-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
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
  if (url.pathname.startsWith('/api/')) {
    // Импорт и экспорт не кэшируем: это разовые запросы.
    if (url.pathname.startsWith('/api/import') || url.pathname.endsWith('/export')) return;
    e.respondWith(networkFirst(req, API));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(networkFirst(req, SHELL, '/', true));
    return;
  }
  // Маскоты не меняются до следующей версии оболочки.
  if (url.pathname.startsWith('/mascots/')) {
    e.respondWith(cacheFirst(req, SHELL));
    return;
  }
  if (url.pathname.startsWith('/uploads/')) {
    e.respondWith(networkFirst(req, API));
    return;
  }
  const shellFile = /\.(js|css|html|webmanifest|json)$/.test(url.pathname) && !url.pathname.startsWith('/library/');
  e.respondWith(networkFirst(req, SHELL, undefined, shellFile));
});
