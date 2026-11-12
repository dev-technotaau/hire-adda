/*
 * Retired 11 Nov 2026. Browsers get notifications by standard Web Push
 * (public/sw.js); Firebase Cloud Messaging is for a native app only.
 *
 * This worker was registered by the old FCM fallback, but it never received
 * Firebase's config (the page posted it to sw.js), so its pushes showed as
 * Chrome's generic "updated in the background" notice. A browser that still
 * has it picks up this version on its next update check and removes itself;
 * the app also unregisters it (services/push.service.ts removeLegacyFcm).
 */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(self.registration.unregister());
});
