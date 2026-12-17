// Mínimo para que el panel se pueda instalar como app. No guarda pedidos en caché: siempre van en vivo.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
