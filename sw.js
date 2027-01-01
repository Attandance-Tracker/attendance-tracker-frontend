// Cache static same-origin files network-first; never intercept authenticated API traffic.
const staticCacheName = "attendance-static-v21";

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
    if (request.method !== "GET" || request.mode === "navigate" || request.headers.has("Authorization")) return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || /(^|\/)api(?:\/|$)/i.test(url.pathname)) return;

    event.respondWith((async () => {
        try {
            const response = await fetch(request);
            const noStore = response.headers.get("Cache-Control")?.toLowerCase().includes("no-store");
            if (response.ok && response.type === "basic" && !noStore) {
                // Cache writes are best-effort: a quota or storage error must not
                // turn a successful page response into a failed navigation.
                try {
                    const cache = await caches.open(staticCacheName);
                    await cache.put(request, response.clone());
                } catch (cacheError) {
                    console.warn("[SW] Could not cache static response:", cacheError);
                }
            }
            return response;
        } catch (networkError) {
            try {
                const cached = await caches.match(request);
                if (cached) return cached;
            } catch (cacheError) {
                console.warn("[SW] Could not read the static cache:", cacheError);
            }

            // Always resolve respondWith. A rejected promise here creates the
            // browser's “FetchEvent ... promise was rejected” console error.
            return new Response(
                request.mode === "navigate"
                    ? "This page could not be loaded. Check that the local web server is running, then refresh."
                    : "This file could not be loaded. Check the local web server and refresh.",
                {
                    status: 503,
                    statusText: "Service Unavailable",
                    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
                }
            );
        }
    })());
});
