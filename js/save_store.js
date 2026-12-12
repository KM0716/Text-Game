// ============================================================
//  save_store.js — 大块存档镜像（IndexedDB）
//  仅用于保存“完整对话历史”这类大字段，避免 localStorage 4.5MB 配额被打爆。
//  暴露：window.DZSaveStore = { put, get, del, keys, disabled }
//  设计原则：
//   1) 任何异常都不能影响游戏主流程 —— 失败即降级（内存 + 返回 false）
//   2) 写入必须等事务 oncomplete 才算成功，调用方据此决定能否裁剪 localStorage
// ============================================================
(function () {
    'use strict';

    const DB_NAME = 'zday_saves_v1';
    const DB_VER = 1;
    const STORE = 'slots';
    const MAX_HI = 3000;

    let _dbp = null;          // Promise<IDBDatabase>
    let _disabled = false;    // IndexedDB 不可用（隐私模式 / WebView 限制）
    const _mem = new Map();   // 内存兜底

    function _setDisabled() {
        _disabled = true;
        window.DZSaveStoreDisabled = true;
    }

    function openDB() {
        if (_dbp) return _dbp;
        _dbp = new Promise((resolve, reject) => {
            let req;
            try {
                if (typeof indexedDB === 'undefined' || !indexedDB) {
                    _setDisabled();
                    reject(new Error('indexedDB unavailable'));
                    return;
                }
                req = indexedDB.open(DB_NAME, DB_VER);
            } catch (e) {
                _setDisabled();
                reject(e);
                return;
            }
            req.onupgradeneeded = () => {
                try {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(STORE)) {
                        db.createObjectStore(STORE, { keyPath: 'key' });
                    }
                } catch (_) {}
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => { _setDisabled(); reject(req.error || new Error('idb open failed')); };
            req.onblocked = () => { /* 等待其它标签页释放旧版本 */ };
        }).catch(err => { _dbp = null; throw err; });
        return _dbp;
    }

    function withStore(mode, fn) {
        if (_disabled) return Promise.reject(new Error('idb disabled'));
        return openDB().then(db => new Promise((resolve, reject) => {
            let tx;
            try { tx = db.transaction(STORE, mode); }
            catch (e) { reject(e); return; }
            let out;
            try { out = fn(tx.objectStore(STORE)); }
            catch (e) { try { tx.abort(); } catch (_) {} reject(e); return; }
            tx.oncomplete = () => resolve(out && out.__req ? out.__req.result : out);
            tx.onerror = () => reject(tx.error || new Error('idb tx error'));
            tx.onabort = () => reject(tx.error || new Error('idb tx abort'));
        }));
    }

    function _trimHi(hi) {
        if (!Array.isArray(hi)) return [];
        return hi.length > MAX_HI ? hi.slice(-MAX_HI) : hi;
    }

    // 写入一条镜像记录：{ key, tm, hi }
    function put(key, data) {
        const tm = (data && data.tm) || Date.now();
        const hi = _trimHi(data && data.hi);
        _mem.set(key, { key: key, tm: tm, hi: hi });
        return withStore('readwrite', store => {
            store.put({ key: key, tm: tm, hi: hi });
        }).then(() => true).catch(() => false);
    }

    // 读取一条镜像记录；失败返回 null（调用方自行降级）
    function get(key) {
        if (_mem.has(key)) return Promise.resolve(_mem.get(key));
        return withStore('readonly', store => ({ __req: store.get(key) }))
            .then(rec => rec || null)
            .catch(() => null);
    }

    function del(key) {
        _mem.delete(key);
        return withStore('readwrite', store => { store.delete(key); })
            .then(() => true).catch(() => false);
    }

    // 列出所有已镜像的 key（迁移/诊断用）
    function keys() {
        return withStore('readonly', store => ({ __req: store.getAllKeys() }))
            .then(ks => (Array.isArray(ks) ? ks : []))
            .catch(() => Array.from(_mem.keys()));
    }

    window.DZSaveStore = {
        put: put,
        get: get,
        del: del,
        keys: keys,
        get disabled() { return _disabled; }
    };
})();
