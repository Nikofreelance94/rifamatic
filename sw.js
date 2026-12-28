const CACHE_NAME = 'rifamatic-static-v1';

const STATIC_ASSETS = [
  '/manifest.json',
  '/styles.css',
  '/assets/icon-192.png',
  '/assets/icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 1. Nunca tocar dominios externos (Supabase, Google, Resend, CDNs)
  if (url.origin !== self.location.origin) return;

  // 2. Nunca cachear funciones serverless ni regresos de Google OAuth (PKCE)
  if (
    url.pathname.startsWith('/api/') ||
    url.searchParams.has('code') ||
    url.searchParams.has('error')
  ) {
    return;
  }

  // 3. Assets estáticos (imágenes, íconos, Lottie JSON): Caché primero para carga instantánea
  const isStaticAsset =
    url.pathname.startsWith('/assets/') ||
    /\.(png|jpg|jpeg|webp|svg|ico|json|woff2)$/i.test(url.pathname);

  if (isStaticAsset && url.pathname !== '/manifest.json') {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // 4. HTML, JS y CSS: Red primero (siempre entrega tu última versión de Vercel)
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
