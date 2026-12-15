const cacheName = "prettyprint-shell-__BUILD__";
const files = [
  "./",
  "./index.html",
  "./PrettyPrint.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("prettyprint-shell-") && name !== cacheName) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

// keep files, drafts and remote requests out of the installation cache
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  url.search = "";
  if (!files.some((file) => new URL(file, self.registration.scope).href === url.href)) return;
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response.ok) return response;
      } catch {
        // use the last complete installation when offline
      }
      const cached = await caches.open(cacheName);
      return (await cached.match(url.href)) || Response.error();
    })(),
  );
});
