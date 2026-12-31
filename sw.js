/* 瘋狂抽卡吧，歐皇！ — 離線快取 service worker
   部署方式：GitHub Pages 版把這份檔案原封不動放到 repo 根目錄、命名 sw.js
   （跟 index.html 同一層，scope 是整個遊戲目錄，離線點連結就能由快取開頁），
   assets/ 資料夾（展示照、聖誕素材）一起上傳到 repo；圖庫 6,365 張照片
   是餅乾「帥哥們」資料夾的 Drive 原圖即時載入，不進 repo。
   Muse 版則放在 assets/ 底下，頁面端會依序嘗試註冊（見 index.html 尾端）。
   每次改版都要把 CACHE_NAME 的版本號 +1（index.html 裡的 OFFLINE_CACHE 也要一起改），
   新版安裝時會清掉舊快取，玩家不會卡在舊版。
   快取策略：
   - 安裝時先預快取遊戲頁面本身（./ 與 ./index.html），啟用後立刻接管，
     再於背景分批預快取 assets/ 素材（每批 6 張、單張失敗不拖垮整批），
     離線也能玩。圖庫照片不預抓，看過的才進 runtime 快取。
   - 打開遊戲（navigation）有網路先抓最新版並更新快取，離線才回快取頁面。
   - 圖片（含圖庫 Drive thumbnail）看過的存進 runtime 快取，離線可看；
     沒看過的離線抓不到，頁面端會顯示佔位圖提示需要網路。
   - 雲端存檔等非圖片的跨站請求一律不快取，直接走網路，避免讀到舊存檔。 */
"use strict";
var CACHE_NAME = "zb1-offline-v51";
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
  /* cache:"reload" 繞過瀏覽器 HTTP 快取，確保存進去的是剛發布的新版頁面，
     不會把舊版 index.html 存成離線版。單一網址失敗不拖垮另一份。 */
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

/* 背景預快取：assets/ 素材。先探測素材在不在（沒上傳 assets/
   的部署就跳過，不逐張發 404）；分批抓、已在快取的跳過、單張失敗不拖垮。 */
var ASSET_FILES = [
  "assets/hero-jiwoong.jpg", "assets/hero-zhanghao-left.jpg",
  "assets/hero-zhanghao-right.jpg", 
  "assets/pack-rose-light.webp", "assets/pack-rose-deep.webp",
  "assets/xmas-sleigh.webp",
  "assets/xmas-boot.webp"
];
function precacheAssetsInBackground() {
  return fetch(BASE + ASSET_FILES[0], { method: "HEAD", cache: "no-store" })
    .then(function (res) {
      if (!res.ok) return;
      var urls = ASSET_FILES.map(function (f) { return BASE + f; });
      return caches.open(CACHE_NAME).then(function (cache) {
        var i = 0;
        function batch() {
          var jobs = [];
          for (var k = 0; k < 6 && i < urls.length; k++, i++) {
            (function (url) {
              jobs.push(cache.match(url, { ignoreSearch: true })
                .then(function (hit) {
                  if (!hit) return cache.add(url).catch(function () {});
                }).catch(function () {}));
            })(urls[i]);
          }
          if (!jobs.length) return Promise.resolve();
          return Promise.all(jobs).then(batch);
        }
        return batch();
      });
    })
    .catch(function () {});
}

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (name.indexOf("zb1-offline-") === 0 && name !== CACHE_NAME) {
          return caches.delete(name);
        }
      }));
    }).then(function () { return self.clients.claim(); })
    /* 先接管頁面，素材與照片在背景慢慢抓，不擋啟用；
       waitUntil 讓 worker 活著把背景預快取做完。 */
    .then(function () { return precacheAssetsInBackground(); })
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

  /* 打開遊戲（導航）：有網路先抓最新版並更新快取，沒網路才用快取的那份。
     no-cache 會向主機確認有沒有新版（GitHub Pages 的 HTTP 快取不會讓玩家
     卡在舊版）；改版後下次有網路打開就是新版。 */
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
              "<!doctype html><meta charset=utf-8><title>瘋狂抽卡吧，歐皇！</title>" +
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
    /* 遊戲素材與字體：先給快取（離線也能開），背景再抓新版更新快取。
       同站素材的路徑就能分辨檔案，查不到時容許忽略查詢字串；
       字體 CSS 的查詢字串決定字型，只做精確比對。 */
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
    /* 跨站圖片（圖庫的 Drive thumbnail）：看過的存進快取，離線還能看。
       只做精確比對——Drive thumbnail 用查詢字串 id 分辨照片，
       忽略查詢字串會把別張照片誤認成同一張。
       Drive thumbnail 會轉址到 lh3 且轉址回應沒有 CORS 標頭，
       直接用 no-cors 抓會變 opaque 回應（快取佔位膨脹、很快塞爆），
       所以改抓同圖的 lh3 網址（有 CORS）再以原請求網址存進快取；
       抓不到就退回原本的請求，照片照常顯示、只是不快取。 */
    event.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (url.hostname === "drive.google.com" && url.pathname === "/thumbnail") {
          var id = url.searchParams.get("id");
          var sz = url.searchParams.get("sz") || "w400";
          if (id) {
            var lh3 = "https://lh3.googleusercontent.com/d/" +
              encodeURIComponent(id) + "=" + encodeURIComponent(sz);
            return fetch(lh3, { mode: "cors", credentials: "omit" }).then(function (res) {
              if (res && res.ok) {
                putInCache(req, res);
                return res;
              }
              return fetch(req);
            }).catch(function () { return fetch(req); });
          }
        }
        return fetch(req).then(function (res) {
          putInCache(req, res);
          return res;
        });
      })
    );
  }
  /* 其他跨站請求（雲端存檔等）不攔截、不快取，直接走網路。 */
});
