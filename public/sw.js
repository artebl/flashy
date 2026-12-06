/*
 * Сервис-воркер Flashy: офлайн-режим.
 * Всё берётся из сети, а при её отсутствии — из кэша. Поэтому онлайн приложение всегда свежее,
 * а без сети открываются уже посещённые страницы и наборы.
 */
const SHELL = 'flashy-shell-v7';
const HANZI = 'flashy-hanzi'; // порядок черт иероглифов (hanzi-writer-data с jsDelivr) не меняется — кэшируем навсегда
const API = 'flashy-api';
const AUDIO_CACHE = 'flashy-course-audio'; // клипы озвучки курса: имя файла — хэш текста, содержимое не меняется
const SHELL_FILES = ['/', '/style.css', '/js/main.js', '/js/core.js', '/js/pages.js', '/js/study.js', '/js/course.js', '/js/bao.js', '/course/hsk1.json', '/course/audio.json', '/course/theory.json', '/fonts/rubik-cyrillic-wght-normal.woff2', '/fonts/rubik-latin-wght-normal.woff2', '/fonts/rubik-latin-ext-wght-normal.woff2', '/manifest.webmanifest', '/icon.svg'];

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

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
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
  if (url.pathname.startsWith('/course/audio/') && url.pathname.endsWith('.mp3')) {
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
    e.respondWith(networkFirst(req, SHELL, '/'));
    return;
  }
  e.respondWith(networkFirst(req, url.pathname.startsWith('/uploads/') ? API : SHELL));
});
