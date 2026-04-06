const CORE_CACHE = "midnight-cinema-core-v2";
const POSTER_CACHE = "midnight-cinema-posters-v1";

const CORE_FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./db.js",
  "./manifest.json",
  "./icons/icon-192.svg",
  "./icons/icon-512.svg",
  "https://cdn.tailwindcss.com",
  "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CORE_CACHE);
      await Promise.allSettled(CORE_FILES.map((file) => cache.add(file)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => ![CORE_CACHE, POSTER_CACHE].includes(name))
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  const isPosterRequest = url.hostname === "image.tmdb.org" && url.pathname.includes("/t/p/");
  if (isPosterRequest) {
    event.respondWith(cachePoster(request));
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isApiRequest = url.pathname.startsWith("/.netlify/functions/") || url.pathname.startsWith("/api/");
  const isUiDependency =
    url.href === "https://cdn.tailwindcss.com" ||
    url.href.startsWith("https://fonts.googleapis.com/");
  const isUiFileRequest =
    request.mode === "navigate" ||
    ["document", "script", "style", "image", "font"].includes(request.destination) ||
    url.pathname.endsWith(".json") ||
    url.pathname.endsWith(".svg");

  if ((isSameOrigin && !isApiRequest && isUiFileRequest) || isUiDependency) {
    event.respondWith(cacheFirstCore(request));
  }
});

async function cachePoster(request) {
  const cache = await caches.open(POSTER_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (error) {
    return (
      cached ||
      new Response("", {
        status: 504,
        statusText: "Poster unavailable offline",
      })
    );
  }
}

async function cacheFirstCore(request) {
  const cache = await caches.open(CORE_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (error) {
    if (request.mode === "navigate") {
      const fallback = await cache.match("./index.html");
      if (fallback) {
        return fallback;
      }
    }

    throw error;
  }
}
