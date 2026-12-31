// Cache static same-origin files network-first; never intercept authenticated API traffic.
const staticCacheName = "attendance-static-v10";

self.addEventListener("install", (event) => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys
                .filter((key) => key.startsWith("attendance-static-") && key !== staticCacheName)
                .map((key) => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET" || request.headers.has("Authorization")) return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || /(^|\/)api(?:\/|$)/i.test(url.pathname)) return;

    event.respondWith(fetch(request).then(async (response) => {
        const noStore = response.headers.get("Cache-Control")?.toLowerCase().includes("no-store");
        if (response.ok && response.type === "basic" && !noStore) {
            await caches.open(staticCacheName).then((cache) => cache.put(request, response.clone()));
        }
        return response;
    }).catch(async (error) => {
        const cached = await caches.match(request);
        if (cached) return cached;
        throw error;
    }));
});
