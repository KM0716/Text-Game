/* ============================================================
 * 代号：ZDay — Service Worker
 * 只缓存“应用外壳”（HTML / CSS / JS / 图标），不缓存 BGM 与音效。
 * 目标：弱网或断网时也能完成启动，减少 App WebView 因网络
 * 资源加载失败而卡在加载屏的情况。
 * ============================================================ */
const VERSION = 'zday-v1-2026-12-11-2';
const CORE_CACHE = 'zday-core-' + VERSION;

const CORE_ASSETS = [
  './',
  './index.html',
  './game.html',
  './404.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/items_data.js',
  './js/data.js',
  './js/npc_data.js',
  './js/ai_framework.js',
  './js/writing_guidelines.js',
  './js/memory_system.js',
  './js/state_validator.js',
  './js/achievements.js',
  './js/events.js',
  './js/audio.js',
  './js/gamesystems.js',
  './js/main.js',
  './js/dz_features.js',
  './js/app_install.js',
  './js/app_shell.js',
  './js/save_store.js',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './assets/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CORE_CACHE);
    // 单个资源失败（例如尚未放置的图标）不影响整体安装
    await Promise.allSettled(CORE_ASSETS.map((url) =>
      cache.add(new Request(url, { cache: 'reload' }))
    ));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => {
      if (key === CORE_CACHE) return null;
      if (/^zday-/.test(key)) return caches.delete(key);
      return null;
    }));
    await self.clients.claim();
  })());
});

function isStaticAsset(url) {
  return /\.(?:css|js|png|jpe?g|webp|svg|ico|woff2?|ttf|otf|json|webmanifest)$/i.test(url.pathname);
}
function isMedia(url) {
  return /\.(?:mp3|ogg|wav|m4a|mp4|webm)$/i.test(url.pathname) ||
    /\/BGM\//.test(url.pathname) || /\/SE\//.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // AI / CDN 请求不拦截
  if (isMedia(url)) return;                        // 音频体积大，交给浏览器缓存
  if (req.headers.has('range')) return;
  if (/\/api\//.test(url.pathname) || /\/proxy\//.test(url.pathname)) return;
  if (String(req.headers.get('accept') || '').indexOf('text/event-stream') >= 0) return;

  // 页面导航：网络优先，失败时回落到缓存
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          try {
            const cache = await caches.open(CORE_CACHE);
            cache.put(req, fresh.clone());
          } catch (e) {}
        }
        return fresh;
      } catch (e) {
        const cache = await caches.open(CORE_CACHE);
        return (await cache.match(req)) ||
          (await cache.match('./game.html')) ||
          (await cache.match('./index.html')) ||
          new Response('<h1>当前离线</h1><p>请联网后重新打开游戏。</p>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
      }
    })());
    return;
  }

  // 静态资源：网络优先（确保更新及时），离线时回落到缓存
  if (isStaticAsset(url)) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          try {
            const cache = await caches.open(CORE_CACHE);
            cache.put(req, fresh.clone());
          } catch (e) {}
        }
        return fresh;
      } catch (e) {
        const cache = await caches.open(CORE_CACHE);
        const cached = await cache.match(req);
        return cached || new Response('', { status: 504, statusText: 'Offline' });
      }
    })());
  }
});
