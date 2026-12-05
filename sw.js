// The investments app runs on the phone with no server (docs/investments-roadmap.md, "Phone first").
// This keeps the app's own files so it opens offline. The data is in IndexedDB, never here.
// Server routes (/api/, for the home sync later) are never cached.
const CACHE = "fh-invest-v1";
// Where the app lives: "/" on the home server, "/fh-invest/" on GitHub Pages.
const BASE = new URL(self.registration.scope).pathname;

/** A newer page is kept and waiting for the app to reload */
let updateReady = false;

self.addEventListener("install", () => self.skipWaiting());
// The app asks once it is listening, in case the news came before it was; and asks for a
// fresh look when it comes back to the front (a phone resumes a home-screen app without
// opening its page again, so the check below would otherwise wait for a full restart).
self.addEventListener("message", (event) => {
  if (event.data?.type === "check" && updateReady) event.source?.postMessage({ type: "update-ready" });
  if (event.data?.type === "refresh") event.waitUntil(lookForUpdate(fetch(BASE, { cache: "no-store" })));
});

/** The files a page loads from assets/, so a kept page always has them, even after a later publish removes them */
const assetsOf = (html) => [...new Set([...html.matchAll(/(?:src|href)="([^"]*assets\/[^"]+)"/g)].map((m) => new URL(m[1], self.registration.scope).href))];

/**
 * Compares a freshly fetched page with the kept one. A new page is kept only once every file
 * it loads is in the cache too, and then the app is told, and offers to load it.
 */
async function lookForUpdate(network) {
  try {
    const res = await network;
    if (!res.ok) return;
    const cache = await caches.open(CACHE);
    const kept = await cache.match(BASE);
    const fresh = await res.clone().text();
    if (kept && (await kept.text()) === fresh) return;
    for (const url of assetsOf(fresh)) {
      if (await cache.match(url)) continue;
      const file = await fetch(url, { cache: "no-store" });
      if (!file.ok) return;
      await cache.put(url, file);
    }
    await cache.put(BASE, res.clone());
    if (kept) {
      updateReady = true;
      for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ type: "update-ready" });
    }
  } catch {
    // Offline, or the server that serves the app can't be reached: the kept page stays
  }
}
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

const isAppFile = (url) => {
  if (!url.pathname.startsWith(BASE)) return false;
  const path = url.pathname.slice(BASE.length);
  return path.startsWith("assets/") || /^(icon[^/]*|apple-touch-icon\.png|manifest\.webmanifest)$/.test(path);
};

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith(`${BASE}api/`)) return;

  if (req.mode === "navigate") {
    // The kept page at once, so the app opens instantly anywhere; a fresh one fetched
    // behind it for next time (asked of the server itself: GitHub Pages lets a browser
    // reuse a page for ten minutes, which would hide a new version that long).
    updateReady = false;
    const network = fetch(req.url, { cache: "no-cache" });
    event.waitUntil(lookForUpdate(network.then((res) => res.clone())));
    event.respondWith(
      caches
        .open(CACHE)
        .then((c) => c.match(BASE))
        .then((kept) => kept ?? network.then((res) => res.clone()))
        .catch(() => Response.error()),
    );
    return;
  }
  if (isAppFile(url)) {
    // Hashed files never change: kept the first time they're loaded.
    event.respondWith(
      caches.open(CACHE).then((c) =>
        c.match(req).then(
          (hit) =>
            hit ??
            fetch(req).then((res) => {
              if (res.ok) void c.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
  }
});
