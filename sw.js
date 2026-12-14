"use strict";
var CACHE_NAME = "zb1-offline-v26";
var BASE = /\/assets\/sw\.js$/.test(self.location.pathname)
  ? new URL("../", self.location.href).href
  : new URL("./", self.location.href).href;

function putInCache(request, response) {
  if (!response || (response.status !== 200 && response.type !== "opaque")) return;
  var copy = response.clone();
  caches.open(CACHE_NAME).then(function (cache) {
    return cache.put(request, copy);
  }).catch(function () {});
}

function precachePage(cache, url) {
  return fetch(url, { cache: "reload", credentials: "same-origin" })
    .then(function (res) {
      if (res && res.ok) return cache.put(url, res);
    })
    .catch(function () {});
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all([
        precachePage(cache, BASE),
        precachePage(cache, BASE + "index.html")
      ]);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (name.indexOf("zb1-offline-") === 0 && name !== CACHE_NAME) {
          return caches.delete(name);
        }
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function matchCache(request, ignoreSearchFallback) {
  return caches.match(request).then(function (hit) {
    if (hit || !ignoreSearchFallback) return hit;
    return caches.match(request, { ignoreSearch: true });
  });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req.url, { cache: "no-cache", credentials: "same-origin" })
        .then(function (res) {
          putInCache(req, res);
          putInCache(BASE, res);
          putInCache(BASE + "index.html", res);
          return res;
        })
        .catch(function () {
          return caches.match(req, { ignoreSearch: true }).then(function (hit) {
            return hit || caches.match(BASE, { ignoreSearch: true });
          }).then(function (hit) {
            return hit || caches.match(BASE + "index.html", { ignoreSearch: true });
          }).then(function (hit) {
            if (hit) return hit;
            return new Response(
              "<!doctype html><meta charset=utf-8><title>ZB1 問答抽卡</title>" +
              "<p style='font-family:sans-serif;text-align:center;margin-top:20vh'>" +
              "📴 現在沒有網路，遊戲還沒存到這台裝置。<br>連上網路打開一次，之後就能離線玩了。</p>",
              { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
            );
          });
        })
    );
    return;
  }

  var sameOrigin = url.origin === self.location.origin;
  var isFont = url.hostname === "fonts.googleapis.com" ||
               url.hostname === "fonts.gstatic.com";

  if (sameOrigin || isFont) {
    event.respondWith(
      matchCache(req, sameOrigin).then(function (hit) {
        var network = fetch(req).then(function (res) {
          putInCache(req, res);
          return res;
        }).catch(function () { return hit; });
        return hit || network;
      })
    );
    return;
  }

  if (req.destination === "image") {
    event.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          putInCache(req, res);
          return res;
        });
      })
    );
  }
});
