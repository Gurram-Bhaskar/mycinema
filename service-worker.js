const APP_SHELL_CACHE = "midnight-cinema-shell-v1";
const POSTER_CACHE = "midnight-cinema-posters-v1";

const APP_SHELL_URLS = [
  "./",
  "./index.html",
  "./manifest.json",
  "https://cdn.tailwindcss.com",
  "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_SHELL_CACHE);
      await Promise.allSettled(APP_SHELL_URLS.map((url) => cache.add(url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => ![APP_SHELL_CACHE, POSTER_CACHE].includes(key))
          .map((key) => caches.delete(key))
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

  const isTmdbPoster = url.hostname === "image.tmdb.org" && url.pathname.includes("/t/p/");
  if (isTmdbPoster) {
    event.respondWith(cacheFirstPoster(request));
    return;
  }

  const isAppShellAsset =
    url.origin === self.location.origin ||
    url.href === "https://cdn.tailwindcss.com" ||
    url.href.startsWith("https://fonts.googleapis.com/");

  if (isAppShellAsset) {
    event.respondWith(networkThenCache(request));
  }
});

async function cacheFirstPoster(request) {
  const cache = await caches.open(POSTER_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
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

async function networkThenCache(request) {
  const cache = await caches.open(APP_SHELL_CACHE);

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }

    if (request.mode === "navigate") {
      const fallback = await cache.match("./index.html");
      if (fallback) {
        return fallback;
      }
    }

    throw error;
  }
}
