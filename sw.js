// ============================================================
//  sw.js — 离线外壳缓存（代号：ZDay）
//   · HTML 走网络优先，断网时回退缓存，保证 App 端能打开
//   · JS/CSS/图标走“缓存优先 + 后台更新”，加快二次启动
//   · BGM / SE 等大体积媒体与第三方 API 一律不缓存
//   · 修改静态文件后请同步 bump VERSION，旧缓存会在下次激活时清理
// ============================================================
const VERSION = 'dz-v1';
const CACHE_APP = VERSION + '-app';

// 应用外壳（体积可控，约 1.6MB）
const PRECACHE = [
    './',
    './index.html',
    './game.html',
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
    './js/save_store.js',
    './js/main.js',
    './js/dz_features.js',
    './js/app_shell.js',
    './js/app_install.js',
    './assets/icons/icon-192.png',
    './assets/icons/icon-512.png',
    './assets/icons/icon-maskable-512.png',
    './assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_APP);
        // 单个文件失败不阻断整体安装（例如某个资源临时 404）
        await Promise.all(PRECACHE.map(async (url) => {
            try { await cache.add(new Request(url, { cache: 'reload' })); } catch (e) {}
        }));
        try { await self.skipWaiting(); } catch (e) {}
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => (k.startsWith('dz-') && k !== CACHE_APP) ? caches.delete(k) : null));
        try { await self.clients.claim(); } catch (e) {}
    })());
});

self.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'SKIP_WAITING') { try { self.skipWaiting(); } catch (e) {} }
    if (data.type === 'CLEAR_CACHE') {
        event.waitUntil((async () => {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => k.startsWith('dz-') ? caches.delete(k) : null));
        })());
    }
});

function isMedia(url) {
    return /\/(BGM|SE|download)\//i.test(url.pathname) || /\.(mp3|wav|ogg|m4a|mp4|webm|apk)$/i.test(url.pathname);
}

async function networkFirst(request) {
    const cache = await caches.open(CACHE_APP);
    try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
            try { await cache.put(request, fresh.clone()); } catch (e) {}
        }
        return fresh;
    } catch (e) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        const shell = await cache.match('./game.html');
        if (shell) return shell;
        throw e;
    }
}

async function cacheFirst(request) {
    const cache = await caches.open(CACHE_APP);
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
        try { cache.put(request, fresh.clone()); } catch (e) {}
    }
    return fresh;
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (!req || req.method !== 'GET') return;

    let url;
    try { url = new URL(req.url); } catch (e) { return; }
    // 只接管同源静态资源；API / 字体 CDN 等交给浏览器
    if (url.origin !== self.location.origin) return;
    if (isMedia(url)) return;

    if (req.mode === 'navigate') {
        event.respondWith(networkFirst(req));
        return;
    }
    // 图标类走缓存优先；JS/CSS 仍走网络优先，避免更新后 HTML 与脚本版本错位
    if (req.destination === 'image' || /\/assets\//i.test(url.pathname)) {
        event.respondWith(cacheFirst(req));
        return;
    }
    event.respondWith(networkFirst(req));
});
