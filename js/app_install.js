// ============================================================
//  app_install.js — 安装到桌面 / 离线缓存 / 版本更新
//   1) 注册 Service Worker（仅 http/https；file:// 直接跳过）
//   2) 捕获 beforeinstallprompt，提供「一键安装」
//   3) 无法直接安装时（iOS / 微信 / QQ 内置浏览器）给出对应指引
//   4) 若存在 download/zday.apk 则额外提供 APK 下载入口
//  依赖：无（main.js 的 tst 为可选）
// ============================================================
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const isHttp = /^https?:$/i.test(location.protocol);
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/i.test(ua) && !window.MSStream;
    const isAndroid = /Android/i.test(ua);
    const isWeChat = /MicroMessenger/i.test(ua);
    const isQQ = /\bQQ\//i.test(ua) || /QQBrowser/i.test(ua);
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

    let deferredPrompt = null;
    let swReg = null;
    let apkUrl = '';
    let apkChecked = false;
    let installed = false;

    function toast(msg, type) {
        try {
            if (typeof window.tst === 'function') { window.tst(msg, type || 'info'); return; }
        } catch (_) {}
        console.log('[DZInstall]', msg);
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    // ------------------------------------------------------------
    //  Service Worker
    // ------------------------------------------------------------
    function initSW() {
        if (!isHttp || !('serviceWorker' in navigator)) return;
        navigator.serviceWorker.register('sw.js', { scope: './' }).then((reg) => {
            swReg = reg;
            // 有新版本安装完成时提示
            reg.addEventListener('updatefound', () => {
                const w = reg.installing;
                if (!w) return;
                w.addEventListener('statechange', () => {
                    if (w.state === 'installed' && navigator.serviceWorker.controller) {
                        toast('发现新版本，可在「安装与更新」中刷新');
                        renderStatus();
                    }
                });
            });
            renderStatus();
            // 每次启动静默检查一次更新（不阻塞首屏）
            setTimeout(() => { try { reg.update(); } catch (_) {} }, 12000);
        }).catch((e) => {
            console.warn('[DZInstall] SW 注册失败：', e && e.message);
            renderStatus();
        });
    }

    function waitingWorker() {
        return swReg && (swReg.waiting || (swReg.installing && swReg.installing.state === 'installed' ? swReg.installing : null));
    }

    async function applyUpdate() {
        const w = waitingWorker();
        if (!w) { toast('当前已是最新版本'); return; }
        try {
            w.postMessage({ type: 'SKIP_WAITING' });
            toast('正在切换到新版本…');
            setTimeout(() => { try { location.reload(); } catch (_) {} }, 600);
        } catch (_) {
            location.reload();
        }
    }

    async function clearCaches() {
        try {
            if (navigator.serviceWorker && navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHE' });
            }
            if (window.caches && caches.keys) {
                const keys = await caches.keys();
                await Promise.all(keys.map(k => (k.indexOf('dz-') === 0 ? caches.delete(k) : null)));
            }
            toast('离线缓存已清理，正在重新加载…');
        } catch (_) {
            toast('缓存清理失败，可直接重新加载');
        }
        setTimeout(() => { try { location.reload(); } catch (_) {} }, 900);
    }

    // ------------------------------------------------------------
    //  安装流程
    // ------------------------------------------------------------
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        renderStatus();
    });

    window.addEventListener('appinstalled', () => {
        deferredPrompt = null;
        installed = true;
        dismissBanner(false);
        toast('已安装到桌面，可从桌面图标直接进入');
        renderStatus();
    });

    async function doInstall() {
        if (standalone || installed) { toast('当前已经是安装版'); return; }
        if (deferredPrompt) {
            try {
                deferredPrompt.prompt();
                const choice = await deferredPrompt.userChoice;
                deferredPrompt = null;
                if (choice && choice.outcome === 'accepted') {
                    toast('正在安装…');
                } else {
                    toast('已取消安装，可稍后再试');
                }
                renderStatus();
                return;
            } catch (_) {}
        }
        // 不能直接唤起安装 → 打开引导面板，并尝试 APK 下载
        openPanel();
    }

    // 检测是否存在打包好的 APK（没有就只显示 PWA 安装指引）
    function checkApk() {
        if (apkChecked) return Promise.resolve(apkUrl);
        apkChecked = true;
        if (typeof fetch !== 'function') return Promise.resolve('');
        return fetch('download/zday.apk', { method: 'HEAD' }).then((r) => {
            const len = Number(r.headers.get('content-length') || 0);
            const ct = String(r.headers.get('content-type') || '').toLowerCase();
            if (r.ok && len > 1024 && /android|octet-stream|zip/.test(ct)) apkUrl = 'download/zday.apk';
            return apkUrl;
        }).catch(() => '');
    }

    function statusText() {
        if (standalone || installed) return '✅ 已安装（可从桌面图标独立启动）';
        if (!isHttp) return 'ℹ️ 当前是本地文件打开，无法使用在线安装；可继续正常游玩';
        if (deferredPrompt) return '📲 可一键安装到桌面（离线可启动）';
        if (isWeChat || isQQ) return '⚠️ 当前在微信/QQ 内置浏览器中，请点右上角「在浏览器打开」后再安装';
        if (isIOS) return '📲 iOS：Safari 分享 → 添加到主屏幕';
        if (isAndroid) return '📲 安卓：浏览器菜单 → 安装应用 / 添加到主屏幕';
        return '📲 桌面 Chrome/Edge：地址栏右侧「安装」图标';
    }

    function renderStatus() {
        const line = statusText();
        ['dzInstallStatus', 'dzInstallStatusModal'].forEach((id) => {
            const el = $(id);
            if (el) el.textContent = line;
        });
        const upd = $('dzInstallUpdateRow');
        if (upd) upd.style.display = waitingWorker() ? 'block' : 'none';

        const apkBox = $('dzInstallApkRow');
        if (apkBox) {
            checkApk().then((u) => {
                const link = $('dzInstallApkLink');
                if (link && u) { link.href = u; apkBox.style.display = 'block'; }
                else if (apkBox) apkBox.style.display = 'none';
            });
        }
    }

    // ------------------------------------------------------------
    //  引导面板
    // ------------------------------------------------------------
    function buildPanel() {
        const ov = document.createElement('div');
        ov.className = 'modal-overlay dz-install-overlay';
        ov.id = 'dzInstallModal';
        ov.style.display = 'none';
        ov.innerHTML =
            '<div class="modal-panel dz-install-panel">' +
            '<button class="modal-close" id="dzInstallClose">x</button>' +
            '<h3>📲 下载 App / 离线启动</h3>' +
            '<p class="dz-install-status" id="dzInstallStatusModal">检测中…</p>' +
            '<div class="dz-install-steps" id="dzInstallSteps"></div>' +
            '<div id="dzInstallApkRow" style="display:none;margin-top:8px;">' +
            '<a class="btn-modal primary dz-install-apk" id="dzInstallApkLink" href="download/zday.apk" download>⬇ 下载安卓安装包（APK）</a>' +
            '<p class="field-hint">APK 由项目方打包提供；若链接失效，请直接使用上面的「添加到主屏幕」。</p>' +
            '</div>' +
            '<div id="dzInstallUpdateRow" style="display:none;margin-top:8px;">' +
            '<button type="button" class="btn-modal primary" id="dzInstallUpdate">🔄 有新版本，立即更新</button>' +
            '</div>' +
            '<div class="dz-install-actions">' +
            '<button type="button" class="btn-modal primary" id="dzInstallGo">一键安装</button>' +
            '<button type="button" class="btn-modal" id="dzInstallCopy">复制网址</button>' +
            '<button type="button" class="btn-modal" id="dzInstallClear">清理离线缓存</button>' +
            '</div>' +
            '<p class="dz-install-note">安装后以独立窗口全屏运行，核心页面缓存在本机；AI 对话仍需联网。当前版本 v2026-12-12</p>' +
            '</div>';
        document.body.appendChild(ov);

        ov.addEventListener('click', (e) => { if (e.target === ov) ov.style.display = 'none'; });
        $('dzInstallClose').addEventListener('click', () => { ov.style.display = 'none'; });
        $('dzInstallGo').addEventListener('click', doInstall);
        $('dzInstallUpdate').addEventListener('click', applyUpdate);
        $('dzInstallClear').addEventListener('click', clearCaches);
        $('dzInstallCopy').addEventListener('click', copyUrl);
        return ov;
    }

    function stepsHtml() {
        const steps = [];
        if (standalone || installed) {
            steps.push('你已经用安装版打开，无需再次安装。');
        } else if (deferredPrompt) {
            steps.push('点击下方「一键安装」，浏览器会弹出安装确认。');
        } else if (isWeChat || isQQ) {
            steps.push('1. 点右上角「···」');
            steps.push('2. 选择「在浏览器打开」');
            steps.push('3. 在浏览器菜单里选择「安装应用 / 添加到主屏幕」');
        } else if (isIOS) {
            steps.push('1. 用 Safari 打开本页');
            steps.push('2. 点底部「分享」按钮');
            steps.push('3. 选择「添加到主屏幕」→ 添加');
        } else if (isAndroid) {
            steps.push('1. 打开浏览器菜单（⋮）');
            steps.push('2. 选择「安装应用」或「添加到主屏幕」');
            steps.push('3. 确认后即可从桌面图标进入');
        } else {
            steps.push('1. 使用 Chrome / Edge 打开本页');
            steps.push('2. 点击地址栏右侧的「安装」图标');
            steps.push('3. 确认安装后从桌面或开始菜单启动');
        }
        if (!isHttp) {
            steps.length = 0;
            steps.push('当前是以本地文件（file://）打开的，浏览器不允许注册离线缓存。');
            steps.push('把整个游戏目录放到网站或本地服务器上，再访问即可安装。');
        }
        return '<ol>' + steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>';
    }

    function openPanel() {
        let ov = $('dzInstallModal');
        if (!ov) ov = buildPanel();
        const steps = $('dzInstallSteps');
        if (steps) steps.innerHTML = stepsHtml();
        renderStatus();
        ov.style.display = 'flex';
    }

    function copyUrl() {
        const url = location.href;
        const done = () => toast('网址已复制，可粘贴到浏览器打开');
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done));
            } else fallbackCopy(url, done);
        } catch (_) { fallbackCopy(url, done); }
    }

    function fallbackCopy(txt, done) {
        try {
            const ta = document.createElement('textarea');
            ta.value = txt;
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            done();
        } catch (_) { toast('复制失败，请手动复制地址栏网址'); }
    }

    // ------------------------------------------------------------
    //  首次进入提示条（放在聊天区顶部，确保一眼能看到「下载 App」）
    // ------------------------------------------------------------
    function bannerDismissed() {
        try { return Number(localStorage.getItem('dz_install_hide_until') || 0) > Date.now(); } catch (_) { return false; }
    }

    function dismissBanner(remember) {
        const el = $('dzInstallBanner');
        if (el) { try { el.remove(); } catch (_) {} }
        if (remember) {
            try { localStorage.setItem('dz_install_hide_until', String(Date.now() + 7 * 86400000)); } catch (_) {}
        }
    }

    function mountBanner() {
        if (standalone || installed || bannerDismissed()) return;
        if ($('dzInstallBanner')) return;
        const host = document.querySelector('.dz-chat-col') || document.body;
        const el = document.createElement('div');
        el.id = 'dzInstallBanner';
        el.className = 'dz-install-banner';
        el.innerHTML =
            '<span class="dz-install-banner-icon" aria-hidden="true">📲</span>' +
            '<div class="dz-install-banner-text"><strong>把 ZDay 装到桌面</strong>' +
            '<small>像 App 一样全屏启动，核心页面可离线打开</small></div>' +
            '<button type="button" class="dz-ib-primary" id="dzInstallBannerGo">下载 App</button>' +
            '<button type="button" class="dz-ib-later" id="dzInstallBannerLater">以后再说</button>';
        try {
            host.insertBefore(el, host.firstChild);
        } catch (_) { document.body.appendChild(el); }
        const go = $('dzInstallBannerGo');
        if (go) go.addEventListener('click', () => { doInstall(); });
        const later = $('dzInstallBannerLater');
        if (later) later.addEventListener('click', () => dismissBanner(true));
    }

    // ------------------------------------------------------------
    //  入口按钮绑定
    // ------------------------------------------------------------
    function bindButtons() {
        ['dzBtnInstall', 'dzBtnInstallFoot', 'btnInstall', 'btnInstallSettings'].forEach((id) => {
            const el = $(id);
            if (!el) return;
            el.addEventListener('click', (e) => {
                e.preventDefault();
                // 侧栏/更多菜单点完后顺手收起，避免遮挡
                try {
                    const sp = $('sidePanel');
                    if (sp && sp.classList.contains('open')) {
                        sp.classList.remove('open');
                        const ov = $('sideOverlay');
                        if (ov) ov.classList.remove('show');
                    }
                    const more = $('navMoreMenu');
                    if (more) more.classList.remove('open');
                    if (document.body.classList.contains('dz-sidebar-open')) {
                        document.body.classList.remove('dz-sidebar-open');
                        document.body.classList.add('dz-sidebar-collapsed');
                    }
                } catch (_) {}
                if (deferredPrompt) doInstall();
                else openPanel();
            });
        });
        const upd = $('btnCheckUpdate');
        if (upd) upd.addEventListener('click', async () => {
            if (!swReg) { toast('当前环境不支持离线缓存'); return; }
            try {
                await swReg.update();
                if (waitingWorker()) { applyUpdate(); }
                else toast('已检查，当前是最新版本');
            } catch (_) { toast('检查更新失败，请稍后再试'); }
        });
        const clear = $('btnClearAppCache');
        if (clear) clear.addEventListener('click', clearCaches);
    }

    function boot() {
        bindButtons();
        // 空闲时再注册：避免首屏同时下载 25 个缓存文件，和第一次 AI 请求抢带宽
        const idle = window.requestIdleCallback || function (cb) { setTimeout(cb, 4000); };
        try { idle(initSW, { timeout: 6000 }); } catch (_) { setTimeout(initSW, 4000); }
        renderStatus();
        // 稍等首屏稳定再显示，避免和加载动画/新手教程抢注意力
        setTimeout(mountBanner, 1600);
    }

    window.DZInstall = {
        open: openPanel,
        status: statusText,
        update: applyUpdate,
        clearCache: clearCaches,
        isStandalone: () => standalone
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
