import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope;

importScripts('push-sw.js');
self.skipWaiting();
clientsClaim();
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }),
);

// Match the path even when an auth request carries query parameters.
// Workbox uses the first matching route, so keep these above the API fallback.
registerRoute(
  ({ sameOrigin, url }) => sameOrigin && /^\/api\/(login|logout|auth-check)$/.test(url.pathname),
  new NetworkOnly(),
);
registerRoute(
  /\/api\/(today|all-articles|starred)$/,
  new StaleWhileRevalidate({
    cacheName: 'api-articles',
    plugins: [
      new ExpirationPlugin({ maxEntries: 5, maxAgeSeconds: 300 }),
      new CacheableResponsePlugin({ statuses: [200] }),
    ],
  }),
);
registerRoute(
  /\/api\//,
  new NetworkFirst({
    cacheName: 'api-cache',
    networkTimeoutSeconds: 10,
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  }),
);
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\//i,
  new StaleWhileRevalidate({
    cacheName: 'google-fonts-stylesheets',
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  }),
);
registerRoute(
  /^https:\/\/fonts\.gstatic\.com\//i,
  new CacheFirst({
    cacheName: 'google-fonts-webfonts',
    plugins: [
      // Noto Serif SC uses roughly 100 unicode-range subsets per weight.
      new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 365 * 24 * 60 * 60 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);
