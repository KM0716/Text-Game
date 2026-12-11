/* ============================================================
 * 代号：ZDay — 存档索引库（IndexedDB）
 * 作用：把手动存档槽的“完整历史”镜像到 IndexedDB，
 *       localStorage 里只保留最近 200 条预览 + 状态/配置。
 *       这样既避开 5MB 配额，又不会因为裁剪而丢失剧情。
 * 说明：IndexedDB 不可用（隐私模式/老 WebView）时自动降级，
 *       所有方法返回 Promise，绝不抛异常影响游戏主流程。
 * ============================================================ */
(function () {
    'use strict';

    var DB_NAME = 'zday_saves_v1';
    var STORE = 'slots';
    var dbPromise = null;
    var disabled = false;
    var memory = Object.create(null); // 降级时的内存兜底（仅当前会话）

    function hasIDB() {
        try { return !!window.indexedDB; } catch (e) { return false; }
    }

    function openDB() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise(function (resolve, reject) {
            if (!hasIDB()) { reject(new Error('IndexedDB unavailable')); return; }
            var req;
            try { req = window.indexedDB.open(DB_NAME, 1); }
            catch (e) { reject(e); return; }
            req.onupgradeneeded = function () {
                try {
                    var db = req.result;
                    if (!db.objectStoreNames.contains(STORE)) {
                        db.createObjectStore(STORE, { keyPath: 'key' });
                    }
                } catch (e) {}
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
            req.onblocked = function () { reject(new Error('IndexedDB blocked')); };
        }).catch(function (e) {
            disabled = true;
            try { console.warn('[SaveStore] IndexedDB 不可用，已降级：', e && e.message); } catch (_) {}
            throw e;
        });
        return dbPromise;
    }

    function withStore(mode, fn) {
        if (disabled) return Promise.reject(new Error('disabled'));
        return openDB().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx, result;
                try { tx = db.transaction(STORE, mode); }
                catch (e) { reject(e); return; }
                var store = tx.objectStore(STORE);
                var req;
                try { req = fn(store); } catch (e) { reject(e); return; }
                if (req) req.onsuccess = function () { result = req.result; };
                tx.oncomplete = function () { resolve(result); };
                tx.onerror = function () { reject(tx.error || new Error('IndexedDB tx error')); };
                tx.onabort = function () { reject(tx.error || new Error('IndexedDB tx aborted')); };
            });
        });
    }

    function put(key, record) {
        if (!key || !record) return Promise.resolve(false);
        var payload = {
            key: String(key),
            tm: Number(record.tm) || Date.now(),
            hi: Array.isArray(record.hi) ? record.hi.slice(-3000) : []
        };
        memory[payload.key] = payload;
        if (disabled) return Promise.resolve(false);
        return withStore('readwrite', function (s) { return s.put(payload); })
            .then(function () { return true; })
            .catch(function (e) {
                disabled = true;
                try { console.warn('[SaveStore] 写入失败，降级为内存镜像：', e && e.message); } catch (_) {}
                return false;
            });
    }

    function get(key) {
        if (!key) return Promise.resolve(null);
        if (disabled) return Promise.resolve(memory[key] || null);
        return withStore('readonly', function (s) { return s.get(String(key)); })
            .then(function (rec) { return rec || memory[key] || null; })
            .catch(function () { return memory[key] || null; });
    }

    function del(key) {
        if (!key) return Promise.resolve(false);
        delete memory[key];
        if (disabled) return Promise.resolve(true);
        return withStore('readwrite', function (s) { return s.delete(String(key)); })
            .then(function () { return true; })
            .catch(function () { return false; });
    }

    function keys() {
        if (disabled) return Promise.resolve(Object.keys(memory));
        return withStore('readonly', function (s) { return s.getAllKeys(); })
            .then(function (ks) { return ks || []; })
            .catch(function () { return Object.keys(memory); });
    }

    window.DZSaveStore = {
        put: put,
        get: get,
        del: del,
        keys: keys,
        get disabled() { return disabled; }
    };
})();
