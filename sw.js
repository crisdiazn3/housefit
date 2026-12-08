// HouseFit - service worker (modo sin conexion)
// Guarda el app y las librerias de Firebase en el celular para que abra sin señal
// o cuando una red bloquee github.io. Los datos NO pasan por aqui.
var VER = 'hft-2026-12-08-series';
var SCOPE = self.registration.scope;

function esApp(texto) { return texto.indexOf('name="hft-app"') >= 0; }

async function cacheModulo(cache, url, vistos) {
  if (vistos[url]) return; vistos[url] = 1;
  try {
    var res = await fetch(url);
    if (!res || !res.ok) return;
    await cache.put(url, res.clone());
    var txt = await res.text();
    var re = /(?:from|import)\s*["']([^"']+\.js)["']/g, m;
    while ((m = re.exec(txt))) { await cacheModulo(cache, new URL(m[1], url).href, vistos); }
  } catch (e) {}
}

self.addEventListener('install', function(e) {
  e.waitUntil((async function() {
    var cache = await caches.open(VER);
    try {
      var r = await fetch(SCOPE, { cache: 'no-store' });
      if (r.ok && esApp(await r.clone().text())) await cache.put(new Request(SCOPE), r);
    } catch (err) {}
    var vistos = {};
    await cacheModulo(cache, 'https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js', vistos);
    await cacheModulo(cache, 'https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js', vistos);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function(e) {
  e.waitUntil((async function() {
    var names = await caches.keys();
    await Promise.all(names.filter(function(n) { return n !== VER; }).map(function(n) { return caches.delete(n); }));
    await self.clients.claim();
  })());
});

async function cacheFirst(req) {
  var cache = await caches.open(VER);
  var hit = await cache.match(req);
  if (hit) return hit;
  var res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req) {
  var cache = await caches.open(VER);
  var hit = await cache.match(req);
  var net = fetch(req).then(function(res) { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(function() { return null; });
  return hit || (await net) || Response.error();
}

// Red primero (para que las actualizaciones lleguen); si no hay red, esta lenta o
// devuelve otra cosa (por ejemplo la pantalla de bloqueo de un firewall), usa la copia guardada.
async function networkFirst(req) {
  var cache = await caches.open(VER);
  var nav = req.mode === 'navigate';
  var key = nav ? new Request(SCOPE) : req;
  var net = fetch(req.url, { cache: 'no-store', credentials: 'same-origin' }).then(async function(res) {
    if (!res || !res.ok) throw new Error('respuesta no valida');
    if (nav && !esApp(await res.clone().text())) throw new Error('no es el app');
    cache.put(key, res.clone());
    return res;
  });
  var primero = await Promise.race([net.catch(function() { return null; }), new Promise(function(r) { setTimeout(function() { r(null); }, 4000); })]);
  if (primero) return primero;
  var hit = await cache.match(key);
  if (hit) return hit;
  return (await net.catch(function() { return null; })) || Response.error();
}

self.addEventListener('fetch', function(e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.searchParams.has('v')) return; // chequeo de version: directo a la red
  if (url.pathname.indexOf('/firebasejs/') >= 0) { e.respondWith(cacheFirst(req)); return; }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { e.respondWith(staleWhileRevalidate(req)); return; }
  if (url.origin === self.location.origin && url.pathname.indexOf('sw.js') < 0) { e.respondWith(networkFirst(req)); return; }
});
