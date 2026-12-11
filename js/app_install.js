/* ============================================================
 * 代号：ZDay — App 安装 / 下载入口
 * ------------------------------------------------------------
 * 能力：
 *  1) Android Chrome/Edge：捕获 beforeinstallprompt，一键安装 PWA
 *  2) iOS Safari：展示「分享 → 添加到主屏幕」步骤
 *  3) 桌面 Chrome/Edge：展示地址栏安装入口
 *  4) Android APK：把安装包放到 download/zday.apk（或在
 *     window.ZDAY_APP_CONFIG.apkUrl 填写直链）后自动出现下载按钮
 *  5) 注册 Service Worker，弱网/断网仍可完成启动
 * ============================================================ */
(function () {
  'use strict';

  var CONFIG = Object.assign({
    // 默认约定路径：把 APK 放这里即可自动显示下载按钮；填完整 URL 也可
    apkUrl: 'download/zday.apk',
    apkVersion: '',
    apkSize: '',
    // 可选：安装说明页 / 应用官网
    guideUrl: ''
  }, window.ZDAY_APP_CONFIG || {});

  var deferredPrompt = null;
  var apkState = { checked: false, ready: false };
  var modal = null;

  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isHttp() { return /^https?:$/.test(location.protocol); }
  function isStandalone() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        navigator.standalone === true ||
        (window.DZ_ENV && window.DZ_ENV.webview) === true;
    } catch (e) { return false; }
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '') && !window.MSStream;
  }
  function isAndroid() {
    return /Android/i.test(navigator.userAgent || '');
  }
  function inWebView() {
    try { return !!(window.DZ_ENV && window.DZ_ENV.webview); } catch (e) { return false; }
  }
  function toast(msg) {
    try {
      if (typeof window.snotify === 'function') window.snotify('add', '安装', msg);
      else if (typeof window.tst === 'function') window.tst(msg);
    } catch (e) {}
  }

  function platformSteps() {
    if (isIOS()) {
      return '<ol class="dz-install-steps">' +
        '<li>用 <b>Safari</b> 打开本页（微信 / QQ 内请先点右上角「在浏览器打开」）。</li>' +
        '<li>点击底部 <b>分享</b> 按钮。</li>' +
        '<li>选择 <b>添加到主屏幕</b>，名称保持「ZDay」后确认。</li>' +
        '</ol>';
    }
    if (isAndroid()) {
      return '<ol class="dz-install-steps">' +
        '<li>在 <b>Chrome / Edge</b> 中打开本页。</li>' +
        '<li>点右上角 <b>⋮</b> 菜单。</li>' +
        '<li>选择 <b>安装应用</b> 或 <b>添加到主屏幕</b>。</li>' +
        (inWebView()
          ? (apkState.ready
            ? '<li>当前在 App 内：可直接点上方按钮下载 Android 安装包。</li>'
            : '<li>当前已在 App 内运行；如需分享给他人，可复制本页链接。</li>')
          : '') +
        '</ol>';
    }
    return '<ol class="dz-install-steps">' +
      '<li>在 <b>Chrome / Edge</b> 中打开本页。</li>' +
      '<li>点击地址栏右侧的 <b>安装</b> 图标。</li>' +
      '<li>或打开右上角菜单，选择 <b>安装 ZDay</b>。</li>' +
      '</ol>';
  }

  function stateHtml() {
    if (isStandalone()) {
      return '<div class="dz-install-badge ok"><span class="dz-install-dot"></span>已作为 App 运行' +
        (inWebView() ? '（App 内 WebView）' : '') + '</div>';
    }
    if (deferredPrompt) {
      return '<div class="dz-install-badge ready"><span class="dz-install-dot"></span>当前浏览器支持一键安装</div>';
    }
    return '<div class="dz-install-badge"><span class="dz-install-dot"></span>可安装到桌面 / 主屏幕</div>';
  }

  function apkMeta() {
    var parts = [];
    if (CONFIG.apkVersion) parts.push('v' + CONFIG.apkVersion);
    if (CONFIG.apkSize) parts.push(CONFIG.apkSize);
    return parts.length ? '<span class="dz-install-apk-meta">' + esc(parts.join(' · ')) + '</span>' : '';
  }

  function actionsHtml() {
    var html = '';
    if (apkState.ready && CONFIG.apkUrl) {
      html += '<a class="btn-modal dz-install-btn dz-install-apk" href="' + esc(CONFIG.apkUrl) +
        '" download rel="noopener">下载 Android 安装包' + apkMeta() + '</a>';
    }
    if (deferredPrompt && !isStandalone()) {
      html += '<button type="button" class="btn-modal ' + (apkState.ready ? '' : 'primary ') +
        'dz-install-btn" id="dzInstallGo">一键安装到桌面</button>';
    }
    html += '<button type="button" class="btn-modal dz-install-btn" id="dzInstallCopy">复制本页链接</button>';
    return html;
  }

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'modal-overlay dz-install-overlay';
    modal.id = 'dzInstallModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'dzInstallTitle');
    modal.style.display = 'none';
    modal.innerHTML =
      '<div class="modal-panel dz-install-panel">' +
        '<button type="button" class="modal-close" id="dzInstallClose" aria-label="关闭">×</button>' +
        '<h3 id="dzInstallTitle">安装 / 下载 App</h3>' +
        '<p class="dz-install-lead">把《代号：ZDay》安装到桌面，像原生 App 一样全屏启动；存档仍保存在本机。</p>' +
        '<div id="dzInstallState"></div>' +
        '<div class="dz-install-actions" id="dzInstallActions"></div>' +
        '<div class="dz-install-guide-title">手动安装步骤</div>' +
        '<div id="dzInstallGuide"></div>' +
        '<p class="dz-install-note">卸载浏览器或清除站点数据会删除本地存档，重要进度请先在「存档」中导出备份。若 App 内无法下载安装包，请复制本页链接到浏览器打开。</p>' +
      '</div>';
    (document.body || document.documentElement).appendChild(modal);
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) close();
    });
    var closeBtn = byId('dzInstallClose');
    if (closeBtn) closeBtn.addEventListener('click', close);
    return modal;
  }

  function render() {
    if (!modal) return;
    var st = byId('dzInstallState');
    var ac = byId('dzInstallActions');
    var gd = byId('dzInstallGuide');
    var lead = modal.querySelector('.dz-install-lead');
    if (lead) {
      lead.textContent = isStandalone()
        ? '当前已作为 App 运行。你可以复制链接分享给其他设备，或下载 Android 安装包。'
        : '把《代号：ZDay》安装到桌面，像原生 App 一样全屏启动；存档仍保存在本机。';
    }
    if (st) st.innerHTML = stateHtml();
    if (gd) gd.innerHTML = platformSteps();
    if (ac) {
      ac.innerHTML = actionsHtml();
      var go = byId('dzInstallGo');
      if (go) go.addEventListener('click', promptInstall);
      var cp = byId('dzInstallCopy');
      if (cp) cp.addEventListener('click', function () {
        copyText(location.href).then(function (ok) {
          cp.textContent = ok ? '已复制链接' : '复制失败，请手动复制';
        });
      });
    }
  }

  function probeApk() {
    if (apkState.checked) return;
    apkState.checked = true;
    if (!CONFIG.apkUrl) { render(); return; }
    // file://（App 直接打包网页）无法用 fetch 探测，直接按“已内置”展示
    if (location.protocol === 'file:') {
      apkState.ready = true;
      render();
      return;
    }
    var sameOrigin = true;
    try {
      var a = document.createElement('a');
      a.href = CONFIG.apkUrl;
      sameOrigin = a.origin === location.origin;
    } catch (e) {}
    // 跨域直链无法 HEAD 探测时，直接按“可用”展示
    if (!sameOrigin) {
      apkState.ready = true;
      render();
      return;
    }
    fetch(CONFIG.apkUrl, { method: 'HEAD', cache: 'no-store' }).then(function (res) {
      apkState.ready = !!(res && (res.ok || res.status === 405));
      render();
    }).catch(function () {
      apkState.ready = false;
      render();
    });
  }

  function promptInstall() {
    if (!deferredPrompt) return;
    var p = deferredPrompt;
    deferredPrompt = null;
    try {
      p.prompt();
      var choice = p.userChoice;
      if (choice && typeof choice.then === 'function') {
        choice.then(function (res) {
          if (res && res.outcome === 'accepted') {
            toast('已开始安装到桌面');
          } else {
            toast('已取消安装，可稍后重试');
          }
          render();
        });
      }
    } catch (e) {
      toast('当前浏览器不支持一键安装，请按下方步骤手动添加');
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }

  function open() {
    ensureModal();
    render();
    probeApk();
    modal.style.display = 'flex';
    document.body.classList.add('dz-install-open');
    try { document.body.style.overflow = 'hidden'; } catch (e) {}
  }

  function close() {
    if (!modal) return;
    modal.style.display = 'none';
    document.body.classList.remove('dz-install-open');
    try { document.body.style.overflow = ''; } catch (e) {}
  }

  function markInstallable() {
    ['dzBtnInstallApp', 'btnInstallApp'].forEach(function (id) {
      var el = byId(id);
      if (el) el.classList.add('is-installable');
    });
  }

  function bind() {
    ['dzBtnInstallApp', 'btnInstallApp'].forEach(function (id) {
      var el = byId(id);
      if (!el) return;
      el.addEventListener('click', function (ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        open();
      });
    });
    document.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Escape' && modal && modal.style.display !== 'none') close();
    });
  }

  function registerSW() {
    if (!('serviceWorker' in navigator) || !isHttp()) return;
    // App WebView / 低性能设备不注册 SW：避免启动后再下载整套外壳资源
    try { if (window.DZ_ENV && window.DZ_ENV.lowfx) return; } catch (e) {}
    window.addEventListener('load', function () {
      // 延后注册，避免与首屏初始化、BGM 预加载争抢资源
      setTimeout(function () {
        navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {});
      }, 4000);
    }, { once: true });
  }

  window.addEventListener('beforeinstallprompt', function (ev) {
    try { ev.preventDefault(); } catch (e) {}
    deferredPrompt = ev;
    markInstallable();
    if (modal && modal.style.display !== 'none') render();
  });
  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    toast('已安装到桌面');
    if (modal) render();
  });

  function init() {
    bind();
    registerSW();
    if (deferredPrompt) markInstallable();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }

  window.ZDAY_INSTALL = { open: open, close: close, isStandalone: isStandalone };
})();
