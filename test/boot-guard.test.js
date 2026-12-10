'use strict';
/**
 * boot-guard.test.js —— game.html 启动守卫（dzBootGuard）行为测试
 *
 * 守卫职责（对应 App 版"页面加载中闪退"修复）：
 *   ① DOM 存储被 WebView 禁用时：探测 + 安装内存垫片，避免裸访问 localStorage 抛异常
 *   ② 移动端/低内存设备默认进入轻量渲染模式（dz-lite），规避重型 SVG 滤镜导致渲染进程崩溃
 *   ③ script/link 资源加载失败时给出一次性人话横幅（App 打包缺文件不再白屏静默）
 * 本文件在 Node vm 沙箱中以不同宿主环境运行真实守卫代码并断言行为。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {
    makeDocument, makeStorage,
    runInSandbox, extractBootScript, ROOT
} = require('./_env.test.js');

const html = fs.readFileSync(path.join(ROOT, 'game.html'), 'utf8');
const bootCode = extractBootScript(html);

test('前置：game.html 存在启动守卫脚本（dzBootGuard）', () => {
    assert.ok(bootCode, '应能提取到第一个内联 <script>');
    assert.match(bootCode, /dzBootGuard/);
});

// ---------- 沙箱环境工厂 ----------
function bootEnv(cfg = {}) {
    const document = makeDocument({ autoCreate: false });
    if (cfg.noBody) document.body = null;
    const listeners = {};
    const window = {
        addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        removeEventListener() {},
        matchMedia: q => ({ matches: !!(cfg.matchMedia && cfg.matchMedia(q)) }),
        innerWidth: cfg.innerWidth === undefined ? 1280 : cfg.innerWidth,
        innerHeight: cfg.innerHeight === undefined ? 800 : cfg.innerHeight,
        screen: cfg.screen || { width: 1920, height: 1080 }
    };
    const sandbox = {
        window, document,
        navigator: { deviceMemory: cfg.deviceMemory },
        setTimeout: () => 0,
        console
    };
    if (cfg.storage === 'throw') {
        Object.defineProperty(sandbox, 'localStorage', { get() { throw new Error('SecurityError'); } });
        Object.defineProperty(sandbox, 'sessionStorage', { get() { throw new Error('SecurityError'); } });
    } else {
        sandbox.localStorage = cfg.localStorage || makeStorage();
        sandbox.sessionStorage = makeStorage();
    }
    return { sandbox, window, document, listeners };
}

function runBoot(cfg) {
    const env = bootEnv(cfg);
    runInSandbox(bootCode, env.sandbox);
    return env;
}

// ========== ① 存储探测与内存垫片 ==========

test('存储可用：不装垫片、不误报', () => {
    const { window } = runBoot({});
    assert.strictEqual(window.__dzStorageOK, true);
    assert.strictEqual(window.localStorage, undefined, '可用时不应覆盖 window.localStorage');
});

test('存储被禁用：标记失败并安装可用垫片', () => {
    const { window } = runBoot({ storage: 'throw' });
    assert.strictEqual(window.__dzStorageOK, false);
    const shim = window.localStorage;
    assert.ok(shim, '应在 window.localStorage 上安装内存垫片');
    // 垫片具备完整 Storage 接口语义
    assert.strictEqual(shim.getItem('a'), null);
    shim.setItem('a', '1');
    assert.strictEqual(shim.getItem('a'), '1');
    shim.setItem('b', '2');
    assert.strictEqual(shim.length, 2);
    assert.ok(['a', 'b'].includes(shim.key(0)));
    shim.removeItem('a');
    assert.strictEqual(shim.length, 1);
    shim.clear();
    assert.strictEqual(shim.length, 0);
});

test('存储被禁用 + 桌面环境：默认不进轻量模式', () => {
    const { window, document } = runBoot({ storage: 'throw', matchMedia: () => false });
    assert.strictEqual(window.__dzLite, false);
    assert.ok(!document.documentElement.classList.contains('dz-lite'));
});

// ========== ② 轻量渲染模式（dz-lite）判定 ==========

test('偏好 dz_fx=lite：强制轻量并挂类', () => {
    const { window, document } = runBoot({ localStorage: makeStorage({ dz_fx: 'lite' }) });
    assert.strictEqual(window.__dzLite, true);
    assert.ok(document.documentElement.classList.contains('dz-lite'));
});

test('偏好 dz_fx=full：即使手机环境也保持全效', () => {
    const { window, document } = runBoot({
        localStorage: makeStorage({ dz_fx: 'full' }),
        matchMedia: q => q === '(pointer: coarse)',
        innerWidth: 390, innerHeight: 844,
        screen: { width: 390, height: 844 }
    });
    assert.strictEqual(window.__dzLite, false);
    assert.ok(!document.documentElement.classList.contains('dz-lite'));
});

test('自动检测：coarse 指针 + 手机尺寸 → 轻量', () => {
    const { window, document } = runBoot({
        matchMedia: q => q === '(pointer: coarse)',
        innerWidth: 390, innerHeight: 844,
        screen: { width: 390, height: 844 }
    });
    assert.strictEqual(window.__dzLite, true);
    assert.ok(document.documentElement.classList.contains('dz-lite'));
});

test('自动检测：fine 指针 + 桌面大屏 → 全效', () => {
    const { window, document } = runBoot({ matchMedia: () => false });
    assert.strictEqual(window.__dzLite, false);
    assert.ok(!document.documentElement.classList.contains('dz-lite'));
});

test('自动检测：窄视口（≤700px）→ 轻量', () => {
    const { window } = runBoot({ matchMedia: () => false, innerWidth: 500, innerHeight: 900 });
    assert.strictEqual(window.__dzLite, true);
});

test('自动检测：低内存设备（deviceMemory≤2GB）→ 轻量', () => {
    const { window, document } = runBoot({ matchMedia: () => false, deviceMemory: 2 });
    assert.strictEqual(window.__dzLite, true);
    assert.ok(document.documentElement.classList.contains('dz-lite'));
});

test('自动检测：内存充足（deviceMemory≥4）→ 不轻量', () => {
    const { window } = runBoot({ matchMedia: () => false, deviceMemory: 8 });
    assert.strictEqual(window.__dzLite, false);
});

// ========== ③ 资源加载失败横幅 ==========

function fireError(env, target) {
    const handler = env.listeners.error && env.listeners.error[0];
    assert.ok(handler, '守卫应注册 window error 捕获监听');
    handler({ target });
}

test('脚本资源加载失败：显示一次性人话横幅（含文件路径）', () => {
    const env = runBoot({});
    fireError(env, { tagName: 'SCRIPT', src: 'js/main.js' });
    const banners = env.document.body.children.filter(c => c.id === 'dzResFail');
    assert.strictEqual(banners.length, 1);
    assert.ok(banners[0].textContent.includes('js/main.js'), '横幅应包含失败文件路径');
    assert.ok(banners[0].textContent.includes('加载失败'));

    // 重复失败不重复弹横幅；非脚本资源不弹
    fireError(env, { tagName: 'SCRIPT', src: 'js/audio.js' });
    fireError(env, { tagName: 'IMG', src: 'x.png' });
    assert.strictEqual(env.document.body.children.filter(c => c.id === 'dzResFail').length, 1);
});

test('样式资源加载失败：同样显示横幅', () => {
    const env = runBoot({});
    fireError(env, { tagName: 'LINK', href: 'css/style.css' });
    assert.strictEqual(env.document.body.children.filter(c => c.id === 'dzResFail').length, 1);
});

test('body 未就绪时资源失败：安排重试而不抛异常', () => {
    const env = runBoot({ noBody: true });
    assert.doesNotThrow(() => fireError(env, { tagName: 'SCRIPT', src: 'js/data.js' }));
});
