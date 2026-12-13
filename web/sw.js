/* YANA sin señal (RNF-06). Siempre pide primero la versión nueva; la copia guardada solo se usa si no hay conexión.
   Nunca guarda respuestas de /api: ahí van códigos y estados que deben estar al día. */
const CACHE = "yana-paginas-v11";
const PAGINAS = ["/", "/index.html", "/apoyos.html", "/tablero.html", "/chat.html", "/registro.html", "/estilos.css", "/fondo-portada.jpg", "/api.js",
  "/inicio.js", "/mapa.js", "/apoyos.js", "/tablero.js", "/reporte.js", "/graficos.html", "/graficos.js", "/chat.js", "/registro.js",
  "/cuenta.html", "/cuenta.js", "/privacidad.html", "/terminos.html"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(PAGINAS.map((p) => c.add(p).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("/index.html"))));
});
