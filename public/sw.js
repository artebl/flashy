/*
 * Сервис-воркер Flashy: офлайн-режим.
 * Всё берётся из сети, а при её отсутствии — из кэша. Поэтому онлайн приложение всегда свежее,
 * а без сети открываются уже посещённые страницы и наборы.
 * Файлы оболочки (HTML, JS, CSS) запрашиваются с проверкой свежести (cache: 'no-cache'),
 * чтобы после деплоя не смешивались новая страница и старые скрипты из HTTP-кэша браузера.
 */
const SHELL = 'flashy-shell-v3';
const API = 'flashy-api';
const SHELL_FILES = ['/', '/style.css', '/js/main.js', '/js/core.js', '/js/pages.js', '/js/study.js', '/manifest.webmanifest', '/icon.svg', '/apple-touch-icon.png', '/icon-192.png'];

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
  if (url.origin !== location.origin) return;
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
  if (url.pathname.startsWith('/uploads/')) {
    e.respondWith(networkFirst(req, API));
    return;
  }
  const shellFile = /\.(js|css|html|webmanifest)$/.test(url.pathname) && !url.pathname.startsWith('/library/');
  e.respondWith(networkFirst(req, SHELL, undefined, shellFile));
});
