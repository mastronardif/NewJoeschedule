// Keeps shared schedules (s/<code>) working offline, for a phone that saved one to its home
// screen, at school or in the car. Registered by client/share.ts with scope s/, so it never
// sees the signed-in app. Plain JavaScript, because a service worker has to sit at the top of
// the folder it serves, not in build/.
//
// Everything is network first: with a connection the phone always gets the newest schedule,
// and the saved copy is used only when the network fails. A link that was turned off (404) is
// removed from the phone the next time it's opened online.
const CACHE = "joeschedule-offline-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("joeschedule-") && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// The page sends the files it used (itself, styles, script, pictures), so even the first
// visit, before this worker was running, is saved.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "keep" || !Array.isArray(event.data.urls)) return;
  event.waitUntil(keep(event.data.urls.filter((url) => typeof url === "string").slice(0, 300)));
});

async function keep(urls) {
  const cache = await caches.open(CACHE);
  await Promise.all(urls.map(async (url) => {
    try {
      const sameSite = new URL(url).origin === self.location.origin;
      const response = await fetch(url, sameSite ? {} : { mode: "no-cors", referrerPolicy: "no-referrer" });
      if (response.ok || response.type === "opaque") await cache.put(url, response);
    } catch {
      // Offline or blocked: it's saved next time.
    }
  }));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Only the shared pages and what they show: never the API or the signed-in app's pages.
  const sameSite = url.origin === self.location.origin;
  if (sameSite && (url.pathname.includes("/api/") || url.pathname.includes("/v/"))) return;
  event.respondWith(networkFirst(request));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      await cache.put(request, response.clone());
    } else if (response.status === 404 || response.status === 410) {
      await cache.delete(request);
    }
    return response;
  } catch (err) {
    const saved = await cache.match(request);
    if (saved) return saved;
    if (request.mode === "navigate") {
      return new Response(
        "<!doctype html><meta name=viewport content='width=device-width'><title>Offline</title>" +
        "<p style='font:20px system-ui;padding:24px'>You're offline, and this schedule isn't saved on this phone yet. " +
        "Open it once with a connection, and it will work offline after that.</p>",
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    throw err;
  }
}
