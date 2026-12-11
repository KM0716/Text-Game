'use strict';
/**
 * regression-pins.test.js —— 闪退修复相关的源码回归钉（防止修复被无意回退）
 *
 * 行为层面的验证由 boot-guard / audio-storage 两个测试文件承担；
 * 这里对 game.html / css/style.css / js/main.js / js/audio.js 做结构性断言：
 * 守卫代码的位置、关键 CSS 规则、启动链的 try 包裹、UI 人性化改动的存在性。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./_env.test.js');

const html = fs.readFileSync(path.join(ROOT, 'game.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
const main = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
const audio = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');

// ========== game.html：启动守卫 ==========

test('game.html：启动守卫必须位于样式表之前（首帧渲染前生效，防闪退窗口期）', () => {
    const bootIdx = html.indexOf('dzBootGuard');
    const cssIdx = html.indexOf('<link rel="stylesheet"');
    assert.ok(bootIdx > -1, '应存在 dzBootGuard 启动守卫');
    assert.ok(cssIdx > -1);
    assert.ok(bootIdx < cssIdx, '守卫脚本必须在 <link rel="stylesheet"> 之前执行');
});

test('game.html：存储垫片与资源失败提示都在守卫中', () => {
    assert.match(html, /installMemShim/);
    assert.match(html, /__dzStorageOK/);
    assert.match(html, /dzResFail/);
    assert.match(html, /__dzLite/);
});

test('game.html：加载屏轻量模式覆盖规则存在（关闭滤镜/噪点）', () => {
    assert.match(html, /html\.dz-lite #dzLoading::before\s*{\s*display:\s*none;?/);
    assert.match(html, /html\.dz-lite #dzLoading \.ld-title/);
    assert.match(html, /filter:\s*none\s*!important/);
});

// ========== game.html：弹窗关闭按钮统一化 ==========

test('game.html：所有 modal-close 均带 aria-label 且字形统一为 ×', () => {
    const closes = (html.match(/class="modal-close"/g) || []).length;
    const glyphs = (html.match(/aria-label="关闭">×<\/button>/g) || []).length;
    assert.ok(closes > 0);
    assert.strictEqual(glyphs, closes, '每个关闭按钮都应有 aria-label="关闭" 且显示 ×');
    assert.ok(!/>x<\/button>/.test(html), '不应残留小写 x 字形的关闭按钮');
});

// ========== game.html：人性化交互入口 ==========

test('game.html：聊天空态示例行动 / 向导分步导航 / 轻量开关均已接线', () => {
    assert.match(html, /id="emptyGuide"/);
    assert.ok((html.match(/class="empty-example"/g) || []).length >= 3, '至少 3 个示例行动按钮');
    assert.match(html, /id="btnWzPrev"/);
    assert.match(html, /id="btnWzNext"/);
    assert.match(html, /id="wzStepNow"/);
    assert.match(html, /id="setFxLite"/);
});

// ========== css/style.css：轻量渲染模式 ==========

test('style.css：dz-lite 全站禁用滤镜/背景模糊/混合模式的总开关存在', () => {
    assert.match(css, /html\.dz-lite \*,\s*html\.dz-lite \*::before,\s*html\.dz-lite \*::after/);
    assert.match(css, /filter:\s*none\s*!important/);
    assert.match(css, /backdrop-filter:\s*none\s*!important/);
    assert.match(css, /mix-blend-mode:\s*normal\s*!important/);
});

test('style.css：轻量模式保留的功能性滤镜（锁定/禁用态灰度）', () => {
    assert.match(css, /html\.dz-lite \.achievement-item\.locked\s*{\s*filter:\s*grayscale\(1\)\s*!important/);
    assert.match(css, /html\.dz-lite \.map-item\.locked\s*{\s*filter:\s*grayscale\(0\.5\)\s*!important/);
});

test('style.css：轻量模式停掉系统便签滤镜抖动动画', () => {
    assert.match(css, /html\.dz-lite \.vn-system\s*{\s*animation:\s*vn-system-enter 0\.4s ease\s*!important/);
});

test('style.css：系统便签抖动动画不再是 infinite（防长时间游玩 60fps 重滤镜）', () => {
    assert.match(css, /vn-system-wobble 6s ease-in-out 0\.4s 4;/);
    assert.doesNotMatch(css, /vn-system-wobble 6s ease-in-out 0\.4s infinite/);
});

// ========== css/style.css：触控与可达性 ==========

test('style.css：移动端按钮触摸目标 ≥44px（两处断点）', () => {
    assert.ok((css.match(/\.btn-quick\s*\{[^}]*min-height:\s*44px/g) || []).length >= 2,
        '两档移动断点的 .btn-quick 都应保证 44px 触摸目标');
});

test('style.css：键盘焦点可见 / 空输入抖动 / 悬停回旋关闭按钮', () => {
    assert.match(css, /:focus-visible\s*{/);
    assert.match(css, /@keyframes dzShake/);
    assert.match(css, /\.input-row \.input-text\.dz-shake/);
    assert.match(css, /\.modal-close:hover[\s\S]{0,120}rotate\(90deg\)/);
});

// ========== js/audio.js：存储守卫 ==========

test('audio.js：顶层 sfxEnabled/sfxVolume 读取带守卫', () => {
    assert.match(audio, /try \{ sfxEnabled = localStorage\.getItem\('vn_sfx'\) !== '0'; \} catch\(_\) \{\}/);
    assert.match(audio, /try \{ const _vol = parseFloat\(localStorage\.getItem\('vn_sfx_vol'\)/);
});

test('audio.js：BGM 默认对象改为守卫式惰性读取', () => {
    assert.match(audio, /enabled: \(function\(\) \{ try \{ return localStorage\.getItem\('vn_bgm'\) !== '0'; \} catch\(_\) \{ return true; \} \}\)\(\)/);
    assert.match(audio, /volume: \(function\(\) \{ try \{ const v = parseFloat\(localStorage\.getItem\('vn_bgm_vol'\) \|\| '0\.45'\)/);
});

test('audio.js：playTone/playSfx/playToneSfx 的开关读取全部守卫（≥3 处 let enabled 兜底）', () => {
    const guarded = audio.match(/let enabled = '1';\s*\n\s*try \{ enabled = localStorage\.getItem\('vn_sfx'\); \} catch/g) || [];
    assert.ok(guarded.length >= 3, `实际守卫数：${guarded.length}`);
});

test('audio.js：教程完成与音效开关的写入守卫', () => {
    assert.match(audio, /try \{ localStorage\.setItem\('vn_tutorial', 'done'\); \} catch\(_\) \{\}/);
    assert.match(audio, /try \{ localStorage\.setItem\('vn_sfx', sfxEnabled \? '1' : '0'\); \} catch\(_\) \{\}/);
});

// ========== js/main.js：启动链与人性化交互 ==========

test('main.js：启动链两处裸 localStorage 读取已加守卫', () => {
    assert.match(main, /let _savedCfgRaw = '';\s*\n\s*try \{ _savedCfgRaw = localStorage\.getItem\(K\.CFG\); \} catch\(_\) \{\}/);
    assert.match(main, /let tutDone = 'done';\s*\n\s*try \{ tutDone = localStorage\.getItem\('vn_tutorial'\); \} catch\(_\) \{\}/);
});

test('main.js：空输入轻推 / 无密钥指路已接线', () => {
    assert.match(main, /function dzNudgeInput\(\)/);
    assert.match(main, /if \(!v\) \{ dzNudgeInput\(\); return; \}/);
    assert.match(main, /还没有配置 AI 密钥/);
});

test('main.js：轻量模式偏好持久化与设置面板开关接线', () => {
    assert.match(main, /localStorage\.setItem\('dz_fx', lite \? 'lite' : 'full'\)/);
    assert.match(main, /document\.documentElement\.classList\.toggle\('dz-lite', lite\)/);
    assert.match(main, /\$\('setFxLite'\)/);
});

test('main.js：加载屏点击跳过已接线', () => {
    assert.match(main, /root\.addEventListener\('click', \(\) => \{ try \{ if \(window\._dzLoading\) window\._dzLoading\.skip\(\); \} catch\(_\) \{\} \}\)/);
});

test('main.js：向导分步导航与聊天空态示例接线', () => {
    assert.match(main, /function syncWzStepNow\(/);
    assert.match(main, /\$\('btnWzPrev'\)/);
    assert.match(main, /\$\('btnWzNext'\)/);
    assert.match(main, /\$\('emptyGuide'\)/);
    assert.match(main, /data-placeholder/, '无密钥时的输入框占位文案指路');
});
