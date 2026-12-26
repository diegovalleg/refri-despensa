/* Refri y despensa: permite instalar la app y abrirla sin internet.
   Sube el número de VERSION cuando cambies index.html para forzar la actualización. */
const VERSION = 'refri-v4';
const BASE = ['./', './index.html', './recetas.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('refri-v') && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;            // los datos (POST a Google) nunca se guardan aquí
  const url = new URL(req.url);

  // Archivos de la app: primero internet (para tener la última versión), si no hay, la copia guardada.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req, { cache: 'no-store' })   // siempre la última versión, sin copias viejas del navegador
        .then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then(k => k.put(req, c)); } return r; })
        .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  // Tipografías de Google: la copia guardada primero.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(r => {
        const c = r.clone(); caches.open(VERSION).then(k => k.put(req, c)); return r;
      }))
    );
  }
});

/* ===== Notificaciones (Web Push) =====
   El script de Google manda un aviso vacío; aquí se pide el texto y se muestra.
   La URL del script la deja guardada la app en este aparato (IndexedDB "refri"). */
const leerUrl = () => new Promise((ok, no) => {
  const r = indexedDB.open('refri', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('cfg');
  r.onerror = no;
  r.onsuccess = () => { const g = r.result.transaction('cfg').objectStore('cfg').get('url'); g.onsuccess = () => ok(g.result); g.onerror = no; };
});
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let titulo = 'Refri y despensa', cuerpo = 'Hay alimentos por revisar. Toca para abrir la app.';
    try {
      if (e.data) {
        try { const d = e.data.json(); titulo = d.title || titulo; cuerpo = d.body || cuerpo; } catch (x) { cuerpo = e.data.text() || cuerpo; }
      } else {
        const sub = await self.registration.pushManager.getSubscription();
        const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
        const api = await leerUrl();
        const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ op: 'paviso', endpoint: sub ? sub.endpoint : '' }), signal: ac.signal });
        clearTimeout(t);
        const j = await r.json();
        if (j.title) { titulo = j.title; cuerpo = j.body || cuerpo; }
      }
    } catch (err) { /* sin conexión: se muestra el aviso genérico */ }
    await self.registration.showNotification(titulo, {
      body: cuerpo, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'refri', data: { url: './' }
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if (c.url.startsWith(self.registration.scope) && 'focus' in c) { if (c.navigate) c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
