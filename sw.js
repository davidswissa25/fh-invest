// The investments app runs on the phone with no server (docs/investments-roadmap.md, "Phone first").
// This keeps the app's own files so it opens offline. The data is in IndexedDB, never here.
// Server routes (/api/, for the home sync later) are never cached.
const CACHE = "fh-invest-v1";
// Where the app lives: "/" on the home server, "/fh-invest/" on GitHub Pages.
const BASE = new URL(self.registration.scope).pathname;

self.addEventListener("install", () => self.skipWaiting());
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
    // behind it for next time, when the server that serves the app can be reached.
    const network = fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        void caches.open(CACHE).then((c) => c.put(BASE, copy));
      }
      return res;
    });
    event.waitUntil(network.catch(() => undefined));
    event.respondWith(
      caches
        .open(CACHE)
        .then((c) => c.match(BASE))
        .then((kept) => kept ?? network)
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
