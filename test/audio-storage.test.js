'use strict';
/**
 * audio-storage.test.js —— audio.js 在"存储被禁用的 WebView"中的加载与行为测试
 *
 * 闪退链路：audio.js 顶层原本裸读 localStorage（sfxEnabled/BGM 等），
 * 在禁用 DOM 存储的 App WebView 里抛 SecurityError → 整个 IIFE 中断 →
 * window.$/tst/esc 等工具全部缺失 → 后续脚本连锁挂掉。
 * 本文件把真实 audio.js 完整加载进 Node vm 沙箱，验证：
 *   ① 存储抛异常时模块仍能完整加载（任何遗漏的裸访问都会让加载直接失败）
 *   ② 关键全局函数/对象照常暴露
 *   ③ 默认值兜底正确（音效开、BGM 开、音量回落默认档）
 *   ④ toggleSfx / launchTutorial 中的 setItem 写入被守卫，不阻断正常流程
 *   ⑤ 存储可用时读取真实生效（守卫没有吞掉正常路径）
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {
    makeDocument, makeStorage, makeThrowingStorage,
    runInSandbox, ROOT
} = require('./_env.test.js');

const audioSrc = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');

// ---------- audio.js 专用沙箱工厂 ----------
function audioEnv(cfg = {}) {
    const document = makeDocument({ autoCreate: true });
    const window = { addEventListener() {}, removeEventListener() {} };
    const sandbox = {
        window, document,
        console,
        setTimeout: () => 0,
        clearTimeout: () => {},
        setInterval: () => 0,
        clearInterval: () => {},
        performance: { now: () => 0 },
        // 仅函数内使用；提供安全 stub 防止偶发路径炸掉
        Audio: function Audio() {
            return {
                addEventListener() {}, load() {}, play() { return { catch() {} } }, pause() {},
                set src(_) {}, set volume(_) {}, set preload(_) {}, set loop(_) {}, set crossOrigin(_) {}
            };
        }
    };
    if (cfg.storage === 'throw') {
        sandbox.localStorage = makeThrowingStorage();
        sandbox.sessionStorage = makeThrowingStorage();
    } else {
        sandbox.localStorage = makeStorage(cfg.storage);
        sandbox.sessionStorage = makeStorage();
    }
    return { sandbox, window, document, sandboxStorage: sandbox.localStorage };
}

function loadAudio(cfg) {
    const env = audioEnv(cfg);
    // 核心断言就在这一步：加载本身不得抛异常
    runInSandbox(audioSrc, env.sandbox);
    return env;
}

// ========== ① 存储被禁用：模块完整加载（核心回归） ==========

test('存储抛异常时 audio.js 完整加载不炸（闪退根因回归）', () => {
    const env = loadAudio({ storage: 'throw' });
    assert.ok(env.window.$, '加载完成后 window.$ 应已赋值');
});

test('存储被禁用：关键工具全部照常暴露到 window', () => {
    const { window } = loadAudio({ storage: 'throw' });
    ['$', 'scb', 'esc', 'escAttr', 'tst', 'sketchConfirm', 'sketchPrompt',
     'playTone', 'playSfx', 'playToneSfx', 'ensureAudio', 'toggleSfx',
     'launchTutorial', 'bgmInit', 'bgmPlay', 'bgmStop', 'BGM', 'SE_FILES'
    ].forEach(name => {
        assert.ok(window[name] != null, `window.${name} 应已暴露`);
    });
});

test('存储被禁用：默认值兜底 —— 音效开 / BGM 开 / 音量回落默认档', () => {
    const { window } = loadAudio({ storage: 'throw' });
    assert.strictEqual(window.sfxEnabled, true, '读取失败应回落为默认开启');
    const bgm = window.BGM();
    assert.strictEqual(bgm.enabled, true, 'BGM.enabled 读取失败应默认 true');
    assert.strictEqual(bgm.volume, 0.45, 'BGM.volume 读取失败应回落 0.45');
    assert.ok(Array.isArray(bgm.tracks.title) && bgm.tracks.title.length > 0, '曲目表应完整');
});

test('存储被禁用：toggleSfx 切换不抛错且给出 toast 反馈', () => {
    const { window, document } = loadAudio({ storage: 'throw' });
    assert.doesNotThrow(() => window.toggleSfx());
    assert.ok(
        document.body.children.some(c => c.className === 'toast'),
        '应产生 .toast 反馈元素（音效已关闭提示）'
    );
});

test('存储被禁用：launchTutorial 走完 9 步后写入守卫生效，完成回调仍触发', () => {
    const { window, document } = loadAudio({ storage: 'throw' });
    let completed = 0;
    window.launchTutorial(() => { completed++; });

    // 教程共 9 步：逐步点击 tutNext（mock 元素支持 querySelector('#tutNext') 委托）
    for (let i = 0; i < 9; i++) {
        const next = document.getElementById('tutNext');
        assert.ok(next, `第 ${i + 1} 步应有 tutNext 按钮`);
        assert.strictEqual(typeof next.onclick, 'function', '下一步按钮应已绑定 onclick');
        next.onclick();
    }
    assert.strictEqual(completed, 1, 'setItem 抛异常不应阻断教程完成回调');
});

test('存储被禁用：launchTutorial 的"跳过"路径同样不炸', () => {
    const { window, document } = loadAudio({ storage: 'throw' });
    let completed = 0;
    window.launchTutorial(() => { completed++; });
    const skip = document.getElementById('tutSkip');
    assert.ok(skip && typeof skip.onclick === 'function');
    assert.doesNotThrow(() => skip.onclick());
    assert.strictEqual(completed, 1);
});

// ========== ② 存储可用：守卫不吞掉正常读写 ==========

test('存储可用：真实读取生效（vn_sfx=0 → 音效关、vn_bgm=0 → BGM 关）', () => {
    const { window } = loadAudio({ storage: { vn_sfx: '0', vn_bgm: '0' } });
    assert.strictEqual(window.sfxEnabled, false);
    assert.strictEqual(window.BGM().enabled, false);
});

test('存储可用：音量解析生效', () => {
    const { window } = loadAudio({ storage: { vn_bgm_vol: '0.8' } });
    assert.strictEqual(window.BGM().volume, 0.8);
});

test('存储可用：首次进入写入默认开关值', () => {
    const env = loadAudio({ storage: {} });
    assert.strictEqual(env.sandboxStorage.getItem('vn_sfx'), '1');
    assert.strictEqual(env.sandboxStorage.getItem('vn_bgm'), '1');
});

test('存储可用：toggleSfx 持久化写入', () => {
    const env = loadAudio({ storage: {} });
    env.window.toggleSfx(); // true → false
    assert.strictEqual(env.sandboxStorage.getItem('vn_sfx'), '0');
});
