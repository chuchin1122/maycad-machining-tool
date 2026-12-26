/**
 * Offline-capable Service Worker (Network-First strategy with versioned cache).
 * Ensures users get fresh releases immediately when online, while working offline.
 */

const CACHE_NAME = 'maycad-machining-v2.4.0';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './sheet_renderer.js',
  './manual_renderer.js',
  './guide.html',
  './manifest.json',
  './core/constants.js',
  './core/rules.js',
  './core/scene_parser.js',
  './core/joint_detector.js',
  './core/compiler.js',
  './core/assembly_engine.js',
  './core/auto_annotator.js',
  './core/assembly_animator.js',
  './core/gif_encoder.js',
  './core/dimension_bounds.js',
  './core/project_bundle.js',
  './core/guide_catalog.js',
  './core/qrcode_svg.js',
  './vendor/three.module.js',
  './vendor/three.core.js',
  './vendor/OrbitControls.js',
  './vendor/fonts/NotoSansSC-VF-subset.woff2',
  './samples/demo_4040_3x3_rack.mctool',
  './samples/sample-2020.mctool',
  './samples/sample-3030.mctool',
  './samples/sample-4040.mctool',
  './samples/sample-3030-3060-mix.mctool',
  './samples/sample-4040-4080-mix.mctool',
  './samples/sample-2020.scene',
  './samples/sample-3030.scene',
  './samples/sample-4040.scene',
  './samples/sample-3030-3060-mix.scene',
  './samples/sample-4040-4080-mix.scene',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './assets/guides/long-screw.mp4',
  './assets/guides/short-screw.mp4',
  './assets/guides/whistle-single.mp4',
  './assets/guides/whistle-double.mp4',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-First: try fresh network response, update cache, fall back to cache offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => {
        if (cached) return cached;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      }))
  );
});
