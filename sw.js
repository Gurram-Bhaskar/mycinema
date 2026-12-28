// Cache the UI and local artwork, never the private API or review data.
const current = "my-cinema-v3";
const shell = ["/", "/index.html", "/style.css", "/app.js", "/db.js", "/icons.js", "/catalog.json",
  "/assets/dm-sans.woff2", "/assets/scenes/313369.jpg", "/manifest.json", "/icons/icon-192.svg", "/icons/icon-512.svg"];
self.addEventListener("install", event => event.waitUntil((async () => {
  await (await caches.open(current)).addAll(shell);
  await self.skipWaiting();
})()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name !== current && /^(midnight-cinema-|my-cinema-)/.test(name)) await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin ||
      !(shell.includes(url.pathname) || url.pathname.startsWith("/assets/"))) return;
  event.respondWith((async () => {
    const cache = await caches.open(current);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch {
      return (await cache.match(request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
