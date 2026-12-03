/*! coi-serviceworker.js - Enables Cross-Origin Isolation (COOP/COEP) on static hosts like GitHub Pages */
/* eslint-disable no-restricted-globals */

if (typeof window === 'undefined') {
  self.addEventListener('install', () => {
    self.skipWaiting();
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
  });

  self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
      return;
    }

    const requestUrl = new URL(request.url);
    // Only intercept same-origin requests so cross-origin CDN/PyPI fetches pass straight through.
    if (requestUrl.origin !== self.location.origin) {
      return;
    }

    event.respondWith(
      fetch(request).then((response) => {
        if (response.status === 0) {
          return response;
        }

        const newHeaders = new Headers(response.headers);
        newHeaders.set('Cross-Origin-Embedder-Policy', 'credentialless');
        newHeaders.set('Cross-Origin-Opener-Policy', 'same-origin');
        newHeaders.set('Cross-Origin-Resource-Policy', 'cross-origin');

        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: newHeaders,
        });
      })
    );
  });
} else {
  (() => {
    const RELOAD_KEY = 'coiReloadedBySelf';

    if (window.crossOriginIsolated) {
      try {
        window.sessionStorage.removeItem(RELOAD_KEY);
      } catch {
        // Ignore sessionStorage access errors
      }
      return;
    }

    if (!window.isSecureContext || !('serviceWorker' in navigator)) {
      return;
    }

    let alreadyReloaded = false;
    try {
      alreadyReloaded = window.sessionStorage.getItem(RELOAD_KEY) === 'true';
    } catch {
      alreadyReloaded = false;
    }

    const triggerReloadOnce = () => {
      if (alreadyReloaded || window.crossOriginIsolated) {
        return;
      }
      alreadyReloaded = true;
      try {
        window.sessionStorage.setItem(RELOAD_KEY, 'true');
      } catch {
        // Ignore sessionStorage errors
      }
      window.location.reload();
    };

    const currentScript = document.currentScript;
    const scriptSrc =
      currentScript && 'src' in currentScript && currentScript.src
        ? currentScript.src
        : './coi-serviceworker.js';

    navigator.serviceWorker
      .register(scriptSrc)
      .then((registration) => {
        if (registration.active && !navigator.serviceWorker.controller) {
          triggerReloadOnce();
          return;
        }

        if (registration.waiting) {
          registration.waiting.addEventListener('statechange', (e) => {
            if (e.target && e.target.state === 'activated') {
              triggerReloadOnce();
            }
          });
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'activated') {
              triggerReloadOnce();
            }
          });
        });

        navigator.serviceWorker.addEventListener('controllerchange', () => {
          triggerReloadOnce();
        });
      })
      .catch((err) => {
        console.warn('COI Service Worker registration failed:', err);
      });
  })();
}
