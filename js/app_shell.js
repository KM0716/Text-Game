/* ============================================================
 * 代号：ZDay — App 外壳增强
 *  1) 安卓返回键：优先关闭弹窗 / 侧栏，无界面时二次返回退出
 *  2) 运行诊断：环境、存储占用、存档槽、错误日志一键复制
 * 说明：只在需要时启用，桌面浏览器不改变前进/后退行为。
 * ============================================================ */
(function () {
    'use strict';

    var $ = function (id) { return document.getElementById(id); };

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function isVisible(el) {
        if (!el) return false;
        try {
            var cs = window.getComputedStyle(el);
            if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
            return true;
        } catch (e) {
            return el.style.display === 'flex' || el.style.display === 'block';
        }
    }

    /* ---------------- 1. 安卓返回键 ---------------- */
    function initBackGuard() {
        if (window.__dzBackGuardReady) return;
        var env = window.DZ_ENV || {};
        if (!env.webview && !env.android) return;
        window.__dzBackGuardReady = true;

        var exitArmedAt = 0;

        function pushGuard() {
            try { history.pushState({ dzGuard: 1, t: Date.now() }, ''); } catch (e) {}
        }

        if (!(history.state && history.state.dzGuard)) pushGuard();

        window.addEventListener('popstate', function () {
            try {
                // 1) 关闭最上层弹窗
                var modals = Array.prototype.slice.call(document.querySelectorAll('.modal-overlay')).filter(isVisible);
                if (modals.length) {
                    var top = modals[modals.length - 1];
                    // 首次创建向导没有返回路径，不允许用返回键退出
                    if (top.id === 'charModal' && top.classList.contains('is-first')) {
                        pushGuard();
                        if (typeof window.tst === 'function') window.tst('请先完成角色创建');
                        return;
                    }
                    var close = top.querySelector('.modal-close');
                    if (close) {
                        try { close.click(); } catch (e) {}
                    } else {
                        top.style.display = 'none';
                    }
                    pushGuard();
                    return;
                }
                // 2) 关闭侧边面板
                var sp = $('sidePanel');
                if (sp && sp.classList.contains('open')) {
                    sp.classList.remove('open');
                    var so = $('sideOverlay'); if (so) so.classList.remove('show');
                    pushGuard();
                    return;
                }
                // 3) 关闭更多菜单
                var nm = $('navMoreMenu');
                if (nm && isVisible(nm)) {
                    nm.classList.remove('show');
                    nm.style.display = 'none';
                    pushGuard();
                    return;
                }
                // 4) 无界面：二次返回退出
                var now = Date.now();
                if (now - exitArmedAt > 2200) {
                    exitArmedAt = now;
                    if (typeof window.tst === 'function') window.tst('再按一次返回键退出游戏');
                    pushGuard();
                    return;
                }
                // 不重新压栈，让 WebView / 浏览器执行真正的返回
                try {
                    if (window.AndroidBridge && typeof window.AndroidBridge.exitApp === 'function') {
                        window.AndroidBridge.exitApp(); return;
                    }
                    if (window.Android && typeof window.Android.exitApp === 'function') {
                        window.Android.exitApp(); return;
                    }
                    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
                        window.Capacitor.Plugins.App.exitApp(); return;
                    }
                } catch (e) {}
                try { history.back(); } catch (e) {}
            } catch (e) {}
        }, false);
    }

    /* ---------------- 2. 运行诊断 ---------------- */
    var diagModal = null;

    function collect() {
        var env = window.DZ_ENV || {};
        var snap = {};
        try {
            if (typeof window.__dzDiagSnapshot === 'function') snap = window.__dzDiagSnapshot() || {};
        } catch (e) { snap = { error: String(e && e.message || e) }; }
        var errors = [];
        try { errors = (window.__dzErrors || []).slice(-20); } catch (e) {}
        var vv = window.visualViewport || {};
        return {
            env: [
                'UA: ' + (navigator.userAgent || ''),
                '环境: ' + (env.webview ? 'App WebView' : (env.android ? 'Android 浏览器' : '桌面/其他')) +
                    (env.lowfx ? ' · 低性能模式' : '') + (env.safeMode ? ' · 安全模式' : ''),
                'Chrome: ' + (env.chrome || '未知') + ' · 协议: ' + location.protocol,
                '屏幕: ' + (screen.width || 0) + '×' + (screen.height || 0) +
                    ' · 视口: ' + (vv.width || window.innerWidth || 0) + '×' + (vv.height || window.innerHeight || 0),
                'DPR: ' + (window.devicePixelRatio || 1) + ' · 内存: ' + (navigator.deviceMemory || '未知') + 'GB',
                '网络: ' + (navigator.onLine ? '在线' : '离线') + ' · 语言: ' + (navigator.language || ''),
                '启动: ' + (window.__dzBootOk ? '成功' : '未完成') +
                    (window.__dzBootTime ? ' · ' + new Date(window.__dzBootTime).toLocaleString() : '')
            ],
            storage: snap.storage || '（不可用）',
            hist: snap.hist == null ? '未知' : snap.hist,
            slots: snap.slots || [],
            cfg: snap.cfg || {},
            errors: errors.map(function (e) {
                return new Date(e.t || Date.now()).toLocaleString() + ' · ' + (e.msg || '') + (e.src ? '（' + e.src + '）' : '');
            }),
            snapError: snap.error || ''
        };
    }

    function buildDiagText(d) {
        var lines = [];
        lines.push('==== 代号：ZDay 运行诊断 ====');
        lines.push('时间: ' + new Date().toLocaleString());
        lines.push('');
        lines.push('【环境】');
        d.env.forEach(function (x) { lines.push(x); });
        lines.push('');
        lines.push('【存储】');
        lines.push(d.storage);
        lines.push('当前历史: ' + d.hist + ' 条');
        if (d.slots.length) {
            lines.push('存档槽:');
            d.slots.forEach(function (s) {
                lines.push('- ' + s.key + ' · ' + (s.tm ? new Date(s.tm).toLocaleString() : '无时间') +
                    ' · 本地 ' + s.hi + ' 条' + (s.total && s.total !== s.hi ? '（共 ' + s.total + '）' : '') +
                    (s.capped ? ' · 已镜像' : ''));
            });
        }
        if (d.cfg && Object.keys(d.cfg).length) {
            lines.push('配置: 模型=' + (d.cfg.model || '未设置') + ' · API Key=' + (d.cfg.hasKey ? '已填写' : '未填写') + ' · 主题=' + (d.cfg.theme || ''));
        }
        if (d.snapError) lines.push('诊断快照错误: ' + d.snapError);
        lines.push('');
        lines.push('【错误日志（最近 ' + d.errors.length + ' 条）】');
        if (d.errors.length) d.errors.forEach(function (x) { lines.push(x); });
        else lines.push('（无）');
        return lines.join('\n');
    }

    function closeDiag() {
        if (!diagModal) return;
        diagModal.style.display = 'none';
    }

    function openDiag() {
        var d = collect();
        if (!diagModal) {
            diagModal = document.createElement('div');
            diagModal.className = 'modal-overlay dz-diag-overlay';
            diagModal.id = 'dzDiagModal';
            diagModal.setAttribute('role', 'dialog');
            diagModal.setAttribute('aria-modal', 'true');
            diagModal.setAttribute('aria-label', '运行诊断');
            diagModal.innerHTML =
                '<div class="modal-panel dz-diag-panel">' +
                '<button class="modal-close" type="button" aria-label="关闭">×</button>' +
                '<h3>🩺 运行诊断</h3>' +
                '<div class="dz-diag-body" id="dzDiagBody"></div>' +
                '<div class="dz-diag-actions">' +
                '<button class="btn-modal primary" type="button" id="dzDiagCopy">复制诊断信息</button>' +
                '<button class="btn-modal" type="button" id="dzDiagReload">重新加载</button>' +
                '<button class="btn-modal" type="button" id="dzDiagClear">清空错误</button>' +
                '</div>' +
                '</div>';
            document.body.appendChild(diagModal);
            diagModal.querySelector('.modal-close').addEventListener('click', closeDiag);
            diagModal.addEventListener('click', function (e) {
                if (e.target === diagModal) closeDiag();
            });
            var copyBtn = diagModal.querySelector('#dzDiagCopy');
            copyBtn.addEventListener('click', function () {
                var text = buildDiagText(collect());
                function done(ok) {
                    copyBtn.textContent = ok ? '已复制' : '复制失败';
                    setTimeout(function () { copyBtn.textContent = '复制诊断信息'; }, 1600);
                }
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(text).then(function () { done(true); }).catch(function () { done(false); });
                    } else {
                        var ta = document.createElement('textarea');
                        ta.value = text;
                        ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
                        document.body.appendChild(ta);
                        ta.select();
                        var ok = false;
                        try { ok = document.execCommand('copy'); } catch (e) {}
                        ta.remove();
                        done(ok);
                    }
                } catch (e) { done(false); }
            });
            diagModal.querySelector('#dzDiagReload').addEventListener('click', function () {
                try { location.reload(); } catch (e) {}
            });
            diagModal.querySelector('#dzDiagClear').addEventListener('click', function () {
                try { (window.__dzErrors || []).length = 0; } catch (e) {}
                renderDiag();
                if (typeof window.tst === 'function') window.tst('错误日志已清空');
            });
        }
        renderDiag();
        diagModal.style.display = 'flex';
    }

    function renderDiag() {
        var body = $('dzDiagBody');
        if (!body) return;
        var d = collect();
        var slotsHtml = '';
        if (d.slots.length) {
            slotsHtml = '<div class="dz-diag-slots">' + d.slots.map(function (s) {
                return '<div class="dz-diag-slot"><b>' + esc(s.key) + '</b>' +
                    '<span>' + esc(s.tm ? new Date(s.tm).toLocaleString() : '无时间') + '</span>' +
                    '<span>本地 ' + esc(s.hi) + ' 条' + (s.total && s.total !== s.hi ? ' / 共 ' + esc(s.total) + ' 条' : '') +
                    (s.capped ? ' · 已镜像' : '') + '</span></div>';
            }).join('') + '</div>';
        }
        var errHtml = d.errors.length
            ? '<pre class="dz-diag-pre">' + esc(d.errors.join('\n')) + '</pre>'
            : '<div class="dz-diag-empty">暂无错误记录</div>';
        body.innerHTML =
            '<div class="dz-diag-sec"><h4>环境</h4><pre class="dz-diag-pre">' + esc(d.env.join('\n')) + '</pre></div>' +
            '<div class="dz-diag-sec"><h4>存储</h4><pre class="dz-diag-pre">' + esc(d.storage) + '\n当前历史：' + esc(d.hist) + ' 条</pre>' +
            (slotsHtml ? '<div class="dz-diag-sub">存档槽</div>' + slotsHtml : '') + '</div>' +
            '<div class="dz-diag-sec"><h4>错误日志</h4>' + errHtml + '</div>';
    }

    function initDiagnostics() {
        ['dzBtnDiagnostics', 'btnDiagnostics'].forEach(function (id) {
            var b = $(id);
            if (!b) return;
            b.addEventListener('click', function (e) {
                try { e.preventDefault(); e.stopPropagation(); } catch (_) {}
                openDiag();
            });
        });
    }

    function boot() {
        initBackGuard();
        initDiagnostics();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
