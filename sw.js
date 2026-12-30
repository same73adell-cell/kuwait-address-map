/* IW MAP FINDER — service worker (v3.15)
   Caches the app shell and the page's own data so the page opens and answers
   on a weak or missing connection. Nothing is sent anywhere: the cache lives
   on the phone. Bump CACHE_VERSION whenever index.html or the data changes. */

const CACHE_VERSION = 'v3.15-1';
const SHELL_CACHE = 'iwmap-shell-' + CACHE_VERSION;
const DATA_CACHE = 'iwmap-data-' + CACHE_VERSION;
const TILE_CACHE = 'iwmap-tiles-' + CACHE_VERSION;

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './pwa.css',
  './pwa.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

/* the page's own data files: precached in the background after the shell is ready */
const CORE = [
  './areas.geojson',
  './data/address-index.json',
  './data/block-table.json',
  './data/block-polygons-derived.geojson',
  './data/block-polygon-index-derived.json',
  './data/coverage.json',
  './data/delivery-schedule.json',
  './data/street-names.json',
  './buildings/index.json',
  './places/index.json'
];

const TILE_HOSTS = ['server.arcgisonline.com', 'services.arcgisonline.com', 'tile.openstreetmap.org', 'a.tile.openstreetmap.org', 'b.tile.openstreetmap.org', 'c.tile.openstreetmap.org'];
const TILE_MAX = 700;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(async url => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res);
      } catch (e) { /* one missing shell file must not fail the whole install */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, DATA_CACHE, TILE_CACHE];
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.indexOf('iwmap-') === 0 && keep.indexOf(n) < 0).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'iw-prefetch') {
    event.waitUntil(prefetchCore());
  }
});

async function prefetchCore() {
  const cache = await caches.open(DATA_CACHE);
  const out = { saved: 0, failed: 0 };
  for (const url of CORE) {
    try {
      const hit = await cache.match(url, { ignoreSearch: true });
      if (hit) { out.saved++; continue; }
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (res && res.ok) { await cache.put(url, res); out.saved++; } else out.failed++;
    } catch (e) { out.failed++; }
  }
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  clients.forEach(c => c.postMessage({ type: 'iw-prefetch-done', result: out, version: CACHE_VERSION }));
  return out;
}

function isTile(url) {
  return TILE_HOSTS.indexOf(url.hostname) >= 0;
}

function offlinePage() {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>IW MAP FINDER — offline</title>'
    + '<style>body{margin:0;font:16px/1.6 "Cairo","Segoe UI",system-ui,sans-serif;background:#eef1f5;color:#111721;display:grid;place-items:center;min-height:100vh;padding:24px}'
    + 'div{max-width:420px;background:#fff;border:1px solid #e2e7ee;border-radius:14px;padding:20px}'
    + 'b{display:block;font-size:18px;margin-bottom:8px}p{margin:0 0 10px}.ar{direction:rtl;text-align:right;color:#3b4654;font-size:14px}</style></head><body><div>'
    + '<b>This page is not saved on this phone yet</b>'
    + '<p>Open IW MAP FINDER once with a connection, then it opens offline.</p>'
    + '<p class="ar">الصفحة دي مش محفوظة على الموبايل لسه. افتح IW MAP FINDER مرة واحدة وانت متصل، وبعدها هتفتح أوفلاين.</p>'
    + '</div></body></html>';
}

async function navStrategy(event) {
  const req = event.request;
  const cache = await caches.open(SHELL_CACHE);
  try {
    const net = await withTimeout(fetch(req), 6000);
    if (net && net.ok) {
      try { await cache.put('./index.html', net.clone()); } catch (e) {}
      return net;
    }
    if (net) return net;
  } catch (e) { /* offline or slow: fall through to the cache */ }
  const hit = await cache.match(req, { ignoreSearch: true }) || await cache.match('./index.html');
  if (hit) return hit;
  return new Response(offlinePage(), { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function sameOrigin(event) {
  const req = event.request;
  const url = new URL(req.url);
  const forceNet = req.cache === 'no-cache' || req.cache === 'no-store' || req.cache === 'reload';
  const cache = await caches.open(DATA_CACHE);
  const cached = await cache.match(req, { ignoreSearch: false }) || await cache.match(url.pathname, { ignoreSearch: true });

  if (forceNet) {
    try {
      const res = await fetch(req);
      if (res && res.ok) { try { await cache.put(req, res.clone()); } catch (e) {} }
      return res;
    } catch (e) {
      if (cached) return cached;
      return new Response(JSON.stringify({ error: 'offline', url: url.pathname }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
  }

  const netPromise = fetch(req).then(async res => {
    if (res && res.ok) { try { await cache.put(req, res.clone()); } catch (e) {} }
    return res;
  });

  if (cached) {
    event.waitUntil(netPromise.catch(() => {}));
    return cached;
  }
  try {
    return await netPromise;
  } catch (e) {
    return new Response(JSON.stringify({ error: 'offline', url: url.pathname }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  }
}

async function tileStrategy(event) {
  const req = event.request;
  const cache = await caches.open(TILE_CACHE);
  const cached = await cache.match(req);
  const netPromise = fetch(req).then(async res => {
    if (res && (res.ok || res.type === 'opaque')) {
      try { await cache.put(req, res.clone()); trimTiles(cache); } catch (e) {}
    }
    return res;
  });
  if (cached) {
    event.waitUntil(netPromise.catch(() => {}));
    return cached;
  }
  try { return await netPromise; } catch (e) { return Response.error(); }
}

let trimming = false;
async function trimTiles(cache) {
  if (trimming) return;
  trimming = true;
  try {
    const keys = await cache.keys();
    if (keys.length > TILE_MAX) {
      const drop = keys.slice(0, keys.length - TILE_MAX);
      for (const k of drop) await cache.delete(k);
    }
  } catch (e) {} finally { trimming = false; }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') { event.respondWith(navStrategy(event)); return; }
  if (url.origin === self.location.origin) { event.respondWith(sameOrigin(event)); return; }
  if (isTile(url)) { event.respondWith(tileStrategy(event)); return; }
  /* the free public APIs (Nominatim, Overpass, Photon) stay network-only: their answers change */
});
