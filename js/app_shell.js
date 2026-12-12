// ============================================================
//  app_shell.js — App / WebView 外壳能力
//   1) 返回键守卫：安卓物理返回键优先关闭弹窗 / 侧栏 / 更多菜单
//   2) 运行诊断面板：环境、存储占用、存档槽、最近错误
//  依赖：无（main.js 暴露的 hook 均为可选）
// ============================================================
(function () {
    'use strict';

    const $ = id => document.getElementById(id);

    // ---------- 环境探测（main.js 已算过则复用） ----------
    const ENV = window.DZ_ENV || (function () {
        const ua = navigator.userAgent || '';
        const android = /Android/i.test(ua);
        const webview = /; wv\)/i.test(ua) || (android && /Version\/[\d.]+/i.test(ua));
        const mem = navigator.deviceMemory || 4;
        const cores = navigator.hardwareConcurrency || 4;
        return {
            android: android,
            webview: webview,
            mobile: android || /iPhone|iPad|iPod|Mobile/i.test(ua),
            mem: mem,
            cores: cores,
            lowfx: android || webview || mem <= 2 || cores <= 2
        };
    })();
    window.DZ_ENV = ENV;

    // ---------- 轻量 toast（优先复用 main.js / audio.js 的实现） ----------
    function toast(msg, type) {
        try {
            if (typeof window.tst === 'function') { window.tst(msg, type || 'info'); return; }
        } catch (_) {}
        console.log('[DZ]', msg);
    }

    // ============================================================
    //  返回键守卫
    // ============================================================
    function isVisible(el) {
        if (!el) return false;
        try {
            const cs = getComputedStyle(el);
            return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
        } catch (_) { return false; }
    }

    function visibleModals() {
        return Array.prototype.slice
            .call(document.querySelectorAll('.modal-overlay'))
            .filter(el => isVisible(el));
    }

    function closeModal(el) {
        if (!el) return false;
        // 优先走各弹窗自己的关闭按钮，保证内部状态被正确清理
        const btn = el.querySelector('.modal-close, [data-dz-close]');
        if (btn) { try { btn.click(); return true; } catch (_) {} }
        try { el.style.display = 'none'; return true; } catch (_) { return false; }
    }

    function closeTopUI() {
        // 1) 最上层弹窗（角色创建首个向导不允许返回关闭，避免卡在空存档）
        const modals = visibleModals();
        if (modals.length) {
            const top = modals[modals.length - 1];
            if (top.id === 'charModal' && top.classList.contains('is-first')) {
                toast('请先完成角色创建');
                return true;
            }
            if (top.id === 'dzDiagModal') { try { top.remove(); return true; } catch (_) {} }
            return closeModal(top);
        }
        // 2) 侧栏
        const sp = $('sidePanel');
        if (sp && sp.classList.contains('open')) {
            sp.classList.remove('open');
            const ov = $('sideOverlay');
            if (ov) ov.classList.remove('show');
            return true;
        }
        // 3) 导航更多菜单
        const more = $('navMoreMenu');
        if (more && more.classList.contains('open')) {
            more.classList.remove('open');
            return true;
        }
        // 4) 侧边导航抽屉（dz_features.js 用 body 类维护开关状态）
        if (document.body.classList.contains('dz-sidebar-open')) {
            document.body.classList.remove('dz-sidebar-open');
            document.body.classList.add('dz-sidebar-collapsed');
            return true;
        }
        return false;
    }

    function nativeExit() {
        try { if (window.AndroidBridge && typeof window.AndroidBridge.exitApp === 'function') { window.AndroidBridge.exitApp(); return true; } } catch (_) {}
        try { if (window.Android && typeof window.Android.exitApp === 'function') { window.Android.exitApp(); return true; } } catch (_) {}
        try {
            const cap = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
            if (cap && typeof cap.exitApp === 'function') { cap.exitApp(); return true; }
        } catch (_) {}
        return false;
    }

    function initBackGuard() {
        if (!(ENV.webview || ENV.android)) return;
        let lastBack = 0;
        try { history.pushState({ dzGuard: 1 }, ''); } catch (_) {}

        const ensureGuard = () => {
            try {
                if (!history.state || !history.state.dzGuard) history.pushState({ dzGuard: 1 }, '');
            } catch (_) {}
        };

        window.addEventListener('popstate', () => {
            // 有界面可关：关掉并重新压入守卫
            if (closeTopUI()) { ensureGuard(); return; }
            const now = Date.now();
            if (now - lastBack < 2200) {
                lastBack = 0;
                if (!nativeExit()) {
                    // 没有原生桥接时，让浏览器自然返回上一条真实历史
                    try { history.go(-2); } catch (_) {}
                }
                return;
            }
            lastBack = now;
            toast('再按一次返回键退出');
            ensureGuard();
        });
    }

    // ============================================================
    //  运行诊断面板
    // ============================================================
    function errList() {
        return Array.isArray(window.__dzErrors) ? window.__dzErrors : [];
    }

    function slotLines() {
        try {
            const svs = (window.gsv && window.gsv()) || {};
            const keys = Object.keys(svs);
            if (!keys.length) return ['（暂无存档槽）'];
            return keys.map(k => {
                const s = svs[k] || {};
                const hi = Array.isArray(s.hi) ? s.hi.length : 0;
                const total = s.hiTotal || hi;
                const state = s.hiFromHis ? 'K.HIS' : (s.hiCapped ? (hi + '/' + total + ' 条（完整在 IndexedDB）') : hi + ' 条');
                return k + ' · ' + (s.tm ? new Date(s.tm).toLocaleString() : '—') + ' · 历史 ' + state;
            });
        } catch (e) {
            return ['读取存档槽失败：' + (e && e.message ? e.message : e)];
        }
    }

    function envLines() {
        let ua = navigator.userAgent || '';
        if (ua.length > 120) ua = ua.slice(0, 120) + '…';
        return [
            '视口：' + window.innerWidth + '×' + window.innerHeight + ' @' + (window.devicePixelRatio || 1) + 'x',
            '设备：' + (ENV.mobile ? '移动端' : '桌面') + (ENV.webview ? ' / WebView' : '') + (ENV.android ? ' / Android' : ''),
            '降级模式（lowfx）：' + (ENV.lowfx ? '开启' : '关闭'),
            '内存提示：' + (navigator.deviceMemory || '未知') + 'GB · CPU：' + (navigator.hardwareConcurrency || '未知') + ' 核',
            'IndexedDB：' + (window.DZSaveStore ? (window.DZSaveStore.disabled ? '不可用（已降级）' : '可用') : '未加载'),
            'UA：' + ua
        ];
    }

    function openDiag() {
        let ov = $('dzDiagModal');
        if (!ov) {
            ov = document.createElement('div');
            ov.className = 'modal-overlay dz-diag-overlay';
            ov.id = 'dzDiagModal';
            ov.style.display = 'none';
            ov.innerHTML = '<div class="modal-panel dz-diag-panel">' +
                '<button class="modal-close" id="dzDiagClose">x</button>' +
                '<h3>🩺 运行诊断</h3>' +
                '<div class="dz-diag-body" id="dzDiagBody"></div>' +
                '<div class="dz-diag-actions">' +
                '<button class="btn-modal" id="dzDiagRefresh">刷新</button>' +
                '<button class="btn-modal" id="dzDiagCopy">复制诊断</button>' +
                '<button class="btn-modal" id="dzDiagClear">清空错误</button>' +
                '</div></div>';
            document.body.appendChild(ov);
            ov.addEventListener('click', e => { if (e.target === ov) ov.style.display = 'none'; });
            ov.querySelector('#dzDiagClose').addEventListener('click', () => { ov.style.display = 'none'; });
            ov.querySelector('#dzDiagRefresh').addEventListener('click', () => renderDiag());
            ov.querySelector('#dzDiagCopy').addEventListener('click', () => {
                const txt = ($('dzDiagBody') || {}).innerText || '';
                const done = () => toast('诊断信息已复制');
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
                    } else fallbackCopy(txt, done);
                } catch (_) { fallbackCopy(txt, done); }
            });
            ov.querySelector('#dzDiagClear').addEventListener('click', () => {
                window.__dzErrors = [];
                renderDiag();
                toast('错误记录已清空');
            });
        }
        renderDiag();
        ov.style.display = 'flex';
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
        } catch (_) { toast('复制失败，请手动选择文本'); }
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    }

    function renderDiag() {
        const body = $('dzDiagBody');
        if (!body) return;
        const storage = (typeof window.storageReportText === 'function') ? (window.storageReportText() || '') : '';
        const errs = errList().slice(-20).reverse();
        body.innerHTML =
            '<div class="dz-diag-sec"><h4>环境</h4><pre>' + esc(envLines().join('\n')) + '</pre></div>' +
            '<div class="dz-diag-sec"><h4>存储</h4><pre>' + esc(storage || '（未获取到存储信息）') + '</pre></div>' +
            '<div class="dz-diag-sec"><h4>存档槽</h4><pre>' + esc(slotLines().join('\n')) + '</pre></div>' +
            '<div class="dz-diag-sec"><h4>最近错误（' + errList().length + '）</h4><pre>' +
            esc(errs.length ? errs.map(e => '[' + e.t + '] ' + e.msg + (e.src ? '\n    ' + e.src + ':' + e.line : '')).join('\n') : '（无）') +
            '</pre></div>';
    }

    function bindDiag() {
        ['dzBtnDiagnostics', 'btnDiagnostics', 'btnDiagnosticsSettings'].forEach(id => {
            const b = $(id);
            if (b && !b.dataset.dzDiagBound) {
                b.dataset.dzDiagBound = '1';
                b.addEventListener('click', openDiag);
            }
        });
    }

    // ============================================================
    //  环境降级 / 极速模式
    // ============================================================
    function applyEnvClasses() {
        const root = document.documentElement;
        try { if (ENV.lowfx || ENV.webview) root.classList.add('dz-lowfx'); } catch (_) {}
        try { if (localStorage.getItem('dz_lite') === '1') root.classList.add('dz-lite'); } catch (_) {}
    }

    function initLiteToggle() {
        const cb = $('setLiteMode');
        if (!cb) return;
        const on = () => {
            try { return document.documentElement.classList.contains('dz-lite'); } catch (_) { return false; }
        };
        cb.checked = on();
        cb.addEventListener('change', () => {
            const open = !!cb.checked;
            try {
                document.documentElement.classList.toggle('dz-lite', open);
                if (open) {
                    localStorage.setItem('dz_lite', '1');
                    localStorage.removeItem('dz_lite_off');
                } else {
                    localStorage.removeItem('dz_lite');
                    localStorage.setItem('dz_lite_off', '1');
                }
            } catch (_) {}
            toast(open ? '极速模式已开启，若仍卡顿可重新加载一次' : '已关闭极速模式，恢复手绘纹理');
        });
    }

    // ============================================================
    //  全屏沉浸（借鉴同类产品的「全屏」入口）
    // ============================================================
    function fsElement() {
        return document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement || null;
    }

    function fsSupported() {
        const el = document.documentElement;
        return !!(el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen);
    }

    function exitFs() {
        try {
            if (document.exitFullscreen) return document.exitFullscreen();
            if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
            if (document.msExitFullscreen) return document.msExitFullscreen();
        } catch (_) {}
    }

    function enterFs() {
        const el = document.documentElement;
        try {
            if (el.requestFullscreen) return el.requestFullscreen({ navigationUI: 'hide' });
            if (el.webkitRequestFullscreen) return el.webkitRequestFullscreen();
            if (el.msRequestFullscreen) return el.msRequestFullscreen();
        } catch (_) {}
    }

    function syncFsLabels() {
        const active = !!fsElement();
        const side = $('dzBtnFullscreen');
        if (side) side.textContent = active ? '⛶ 退出全屏' : '⛶ 全屏';
        const more = $('btnFullscreen');
        if (more) more.textContent = active ? '退出全屏' : '全屏';
    }

    function toggleFullscreen() {
        if (!fsSupported()) {
            toast('当前环境不支持全屏，可把游戏安装到桌面获得沉浸体验');
            return;
        }
        Promise.resolve(fsElement() ? exitFs() : enterFs())
            .then(() => setTimeout(syncFsLabels, 120))
            .catch(() => toast('全屏切换失败，请重试'));
    }

    function initFullscreen() {
        const supported = fsSupported();
        ['dzBtnFullscreen', 'btnFullscreen'].forEach((id) => {
            const btn = $(id);
            if (!btn) return;
            if (!supported) { btn.style.display = 'none'; return; }
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                // 移动端抽屉/菜单顺手收起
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
                toggleFullscreen();
            });
        });
        ['fullscreenchange', 'webkitfullscreenchange', 'msfullscreenchange'].forEach((ev) => {
            document.addEventListener(ev, syncFsLabels);
        });
        syncFsLabels();
    }

    // ============================================================
    //  生命周期守卫：切后台先落盘（App 被系统杀掉也能保住进度）
    // ============================================================
    function initLifecycleGuard() {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                try { if (typeof window.autoSaveAll === 'function') window.autoSaveAll('hide'); } catch (_) {}
            }
            // 回到前台时通知其他模块（挂机 / 音频可据此恢复）
            try { window.dispatchEvent(new Event('dz-visibility')); } catch (_) {}
        });
        window.addEventListener('offline', () => toast('已断网：AI 回复会失败，可先整理本地存档'));
        window.addEventListener('online', () => toast('网络已恢复'));
    }

    let _booted = false;
    function boot() {
        if (_booted) return;
        _booted = true;
        applyEnvClasses();
        initBackGuard();
        bindDiag();
        initLiteToggle();
        initFullscreen();
        initLifecycleGuard();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
        // 兜底：DOMContentLoaded 已被消费/异常时，load 阶段再试一次（boot 内部有幂等保护）
        window.addEventListener('load', boot, { once: true });
    } else {
        boot();
    }

    window.DZShell = { openDiag: openDiag, toggleFullscreen: toggleFullscreen };
})();
