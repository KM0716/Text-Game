'use strict';
/**
 * _env.test.js —— 浏览器环境 mock 工厂 + 自身健全性测试
 *
 * 背景：本项目的闪退修复涉及两类"宿主环境不可用"的防御
 *   ① App WebView 禁用 DOM 存储（localStorage 抛 SecurityError）
 *   ② 低端设备上重型 SVG 滤镜导致的渲染崩溃（用 dz-lite 轻量模式规避）
 * 这里提供可在 Node vm 沙箱中复用的 window/document/storage mock，
 * 供 boot-guard.test.js / audio-storage.test.js 加载真实源码做行为验证。
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

// ---------- classList ----------
function makeClassList() {
    const set = new Set();
    return {
        add(...cs) { cs.forEach(c => set.add(c)); },
        remove(...cs) { cs.forEach(c => set.delete(c)); },
        contains: c => set.has(c),
        toggle(c, force) {
            const want = force === undefined ? !set.has(c) : !!force;
            if (want) set.add(c); else set.delete(c);
            return want;
        }
    };
}

// ---------- Element ----------
function makeElement(tag, env) {
    const el = {
        tagName: String(tag || 'DIV').toUpperCase(),
        id: '',
        className: '',
        style: {},
        textContent: '',
        innerHTML: '',
        children: [],
        parentNode: null,
        onclick: null,
        listeners: {},
        classList: makeClassList(),
        setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
        appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
        removeChild(c) { const i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); },
        remove() { if (el.parentNode) { try { el.parentNode.removeChild(el); } catch (_) {} } el._removed = true; },
        addEventListener(t, f) { (el.listeners[t] = el.listeners[t] || []).push(f); },
        removeEventListener() {},
        // 支持 "#id" 形式：走共享注册表（showTutorialStep 用 d.querySelector('#tutNext') 拿按钮）
        querySelector(sel) {
            if (env && /^#[\w-]+$/.test(sel)) return env.getElementById(sel.slice(1));
            return null;
        },
        querySelectorAll() { return []; },
        focus() {}, select() {}
    };
    return el;
}

// ---------- Document ----------
// autoCreate=true（默认）：getElementById 未命中时自动造元素（宽松，适合教程驱动）
// autoCreate=false：只返回已注册元素（严格，适合"失败横幅只出现一次"这类去重断言）
function makeDocument(opts = {}) {
    const autoCreate = opts.autoCreate !== false;
    const byId = new Map();
    const doc = {
        readyState: opts.readyState || 'loading',
        _byId: byId,
        createElement(tag) { return makeElement(tag, doc); },
        getElementById(id) {
            if (byId.has(id)) return byId.get(id);
            if (autoCreate) {
                const e = makeElement('div', doc);
                e.id = String(id);
                byId.set(String(id), e);
                return e;
            }
            return null;
        },
        addEventListener() {}, removeEventListener() {},
        querySelector() { return null; }, querySelectorAll() { return []; }
    };
    doc.body = makeElement('body', doc);
    doc.head = makeElement('head', doc);
    doc.documentElement = makeElement('html', doc);
    // body.appendChild 时登记 id，供严格模式的 getElementById 命中
    doc.body.appendChild = c => {
        c.parentNode = doc.body;
        if (c && c.id) byId.set(c.id, c);
        doc.body.children.push(c);
        return c;
    };
    return doc;
}

// ---------- Storage ----------
function makeStorage(initial) {
    const mem = new Map(Object.entries(initial || {}));
    return {
        getItem: k => (mem.has(String(k)) ? mem.get(String(k)) : null),
        setItem: (k, v) => { mem.set(String(k), String(v)); },
        removeItem: k => { mem.delete(String(k)); },
        key: i => Array.from(mem.keys())[i] || null,
        get length() { return mem.size; },
        clear() { mem.clear(); }
    };
}

// 抛异常存储（模拟 WebView 禁用 DOM 存储时的 SecurityError），带调用计数便于断言
function makeThrowingStorage() {
    const stats = { reads: 0, writes: 0 };
    const boom = () => { throw new Error('SecurityError: storage blocked'); };
    return {
        stats,
        getItem: () => { stats.reads++; return boom(); },
        setItem: () => { stats.writes++; return boom(); },
        removeItem: boom,
        key: () => null,
        get length() { return boom(); },
        clear: boom
    };
}

// ---------- vm 运行器 ----------
function runInSandbox(code, sandbox) {
    const ctx = vm.createContext(sandbox);
    vm.runInContext(code, ctx, { timeout: 5000 });
    return ctx;
}

// 提取 game.html 头部第一个内联 <script>（即启动守卫 dzBootGuard）
function extractBootScript(html) {
    const m = html.match(/<script>([\s\S]*?)<\/script>/);
    return m ? m[1] : null;
}

// ---------- mock 自身健全性 ----------
test('mock: classList 增删含判断', () => {
    const cl = makeClassList();
    cl.add('dz-lite');
    assert.ok(cl.contains('dz-lite'));
    cl.remove('dz-lite');
    assert.ok(!cl.contains('dz-lite'));
    cl.toggle('a'); cl.toggle('a');
    assert.ok(!cl.contains('a'));
});

test('mock: 内存存储完整读写往返', () => {
    const ls = makeStorage({ seed: '1' });
    assert.strictEqual(ls.getItem('seed'), '1');
    assert.strictEqual(ls.getItem('nope'), null);
    ls.setItem('k', 'v');
    assert.strictEqual(ls.getItem('k'), 'v');
    assert.strictEqual(ls.length, 2);
    assert.ok(['k', 'seed'].includes(ls.key(0)));
    ls.removeItem('k');
    assert.strictEqual(ls.length, 1);
    ls.clear();
    assert.strictEqual(ls.length, 0);
});

test('mock: 抛异常存储确实抛错并计数', () => {
    const ls = makeThrowingStorage();
    assert.throws(() => ls.getItem('x'), /SecurityError/);
    assert.throws(() => ls.setItem('x', '1'), /SecurityError/);
    assert.strictEqual(ls.stats.reads, 1);
    assert.strictEqual(ls.stats.writes, 1);
});

test('mock: 严格模式文档只认已挂载元素，宽松模式自动创建', () => {
    const strict = makeDocument({ autoCreate: false });
    assert.strictEqual(strict.getElementById('dzResFail'), null);
    const d = strict.createElement('div');
    d.id = 'dzResFail';
    strict.body.appendChild(d);
    assert.strictEqual(strict.getElementById('dzResFail'), d);

    const loose = makeDocument({ autoCreate: true });
    const e = loose.getElementById('anything');
    assert.ok(e && e.id === 'anything');
    assert.strictEqual(loose.getElementById('anything'), e); // 同 id 稳定复用
});

test('mock: 元素 querySelector 支持 #id 委托到文档注册表', () => {
    const doc = makeDocument({ autoCreate: true });
    const d = doc.createElement('div');
    const btn = d.querySelector('#tutNext');
    assert.ok(btn);
    assert.strictEqual(doc.getElementById('tutNext'), btn);
});

module.exports = {
    makeClassList, makeElement, makeDocument,
    makeStorage, makeThrowingStorage,
    runInSandbox, extractBootScript, ROOT
};
