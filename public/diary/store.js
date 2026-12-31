'use strict';
/* 日記的存取層：內容放在一個私人 GitHub 儲存庫，每則一個檔案；手機留一份副本，離線也能看和寫。
   寫入先存在手機的「待送出」清單，連得上時依序送出，再抓對方的更新。同一時間只有一個同步在跑。 */
const Store = (() => {
  const API = 'https://api.github.com', NAME = 'two-diary' + (window.DEMO_DB || ''), POLL = 30000, GRACE = 90000;
  const DOC = /^db\/(members|posts|replies|hearts|settings)\/([\w-]{1,100})\.json$/, MEDIA = /^media\/([0-9a-f]{32})\.(jpg|png|webp|gif|mp4|webm)$/;
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm' };
  const TYPE = Object.fromEntries(Object.entries(EXT).map(([a, b]) => [b, a]));
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const newId = () => Date.now().toString(36) + hex().slice(0, 10);

  /* ---------- 手機裡的資料庫 ---------- */
  let idb = null;
  const open = () => idb || (idb = new Promise((ok, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); d.createObjectStore('docs', { keyPath: 'path' }); d.createObjectStore('out', { keyPath: 'n', autoIncrement: true }); d.createObjectStore('media', { keyPath: 'id' }); };
    r.onsuccess = () => { r.result.onclose = () => { idb = null; }; ok(r.result); };
    r.onerror = () => { idb = null; no({ code: 'storage' }); };
  }));
  async function tx(names, mode, fn, again = true) { // 整筆成功才算數
    let t; try { t = (await open()).transaction(names, mode); }
    catch (e) { idb = null; if (again) return tx(names, mode, fn, false); throw { code: 'storage' }; }
    return new Promise((ok, no) => {
      const out = fn(t);
      t.oncomplete = () => ok(Array.isArray(out) ? out.map(r => r.result) : out?.result);
      t.onabort = t.onerror = () => no({ code: t.error?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'storage' });
    });
  }

  /* ---------- 狀態 ---------- */
  let cfg = null, etag = '', base = new Map(), ops = [], synced = false;
  const recent = new Map(); // 剛寫過的檔案：GitHub 的清單偶爾慢半拍，這段時間不採信舊清單
  const status = { state: 'idle', pending: 0, at: 0, detail: '' }, watchers = new Set(), listeners = new Set();
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel(NAME) : null;
  const say = (p = {}) => { Object.assign(status, p, { pending: ops.filter(o => o.path.startsWith('db/')).length }); for (const f of watchers) f({ ...status }); };

  async function load() {
    const [c, e, docs, out] = await tx(['kv', 'docs', 'out'], 'readonly', t => [t.objectStore('kv').get('cfg'), t.objectStore('kv').get('etag'), t.objectStore('docs').getAll(), t.objectStore('out').getAll()]);
    cfg = c || null; etag = e || ''; base = new Map(docs.map(d => [d.path, d])); ops = out; rebuild();
  }

  /* ---------- 畫面看到的內容 = 已同步的 + 還沒送出的 ---------- */
  let view = new Map(); // path -> 快照；沒變的保持同一個物件，畫面才不會重畫
  const snapOf = (path, id, data) => ({ id, path, exists: true, data: () => data, raw: data, json: JSON.stringify(data) });
  function rebuild() {
    const now = new Map();
    for (const d of base.values()) if (d.data && DOC.test(d.path)) now.set(d.path, d.data);
    for (const o of ops) {
      if (!DOC.test(o.path)) continue;
      if (o.op === 'set') now.set(o.path, o.data); else if (o.op === 'delete') now.delete(o.path);
      else if (now.has(o.path)) now.set(o.path, { ...now.get(o.path), ...o.data });
    }
    const next = new Map();
    for (const [p, data] of now) { const had = view.get(p); next.set(p, had && (had.raw === data || had.json === JSON.stringify(data)) ? had : snapOf(p, p.match(DOC)[2], data)); }
    view = next;
    for (const l of [...listeners]) l();
    say();
  }

  /* ---------- 查詢（只做這個頁面用得到的） ---------- */
  const TEST = { '>=': (a, b) => a >= b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '==': (a, b) => a === b };
  function query(coll, q = { where: [], order: null, desc: false, limit: Infinity }) {
    const run = () => {
      let l = [...view.values()].filter(d => d.path.startsWith(`db/${coll}/`) && q.where.every(([f, o, v]) => TEST[o](d.raw[f], v)));
      if (q.order) l = l.filter(d => d.raw[q.order] !== undefined).sort((a, b) => (a.raw[q.order] < b.raw[q.order] ? -1 : a.raw[q.order] > b.raw[q.order] ? 1 : a.id < b.id ? -1 : 1) * (q.desc ? -1 : 1));
      l = l.slice(0, q.limit); return { docs: l, size: l.length, metadata: { fromCache: !synced } };
    };
    return {
      where: (f, o, v) => query(coll, { ...q, where: [...q.where, [f, o, v]] }), orderBy: (f, d) => query(coll, { ...q, order: f, desc: d === 'desc' }), limit: n => query(coll, { ...q, limit: n }),
      get: async () => run(), onSnapshot: next => watch(run, next, s => s.docs),
      doc: id => ref(`db/${coll}/${id || newId()}.json`),
    };
  }
  function watch(run, next, parts) {
    let had = null, was = null;
    const f = () => { const s = run(), l = parts(s), c = s.metadata.fromCache; if (had && was === c && l.length === had.length && l.every((x, i) => x === had[i])) return; had = l; was = c; next(s); };
    listeners.add(f); queueMicrotask(f); return () => listeners.delete(f);
  }
  function ref(path) {
    const id = path.match(DOC)?.[2]; if (!id) throw { code: 'invalid_path' };
    const none = { id, exists: false, data: () => undefined };
    return {
      id, set: d => enqueue([{ op: 'set', path, data: plain(d) }]), update: d => enqueue([{ op: 'patch', path, data: plain(d) }]), delete: () => enqueue([{ op: 'delete', path }]),
      onSnapshot: next => watch(() => { const s = view.get(path) || none; return { id, exists: s.exists, data: s.data, part: s, metadata: { fromCache: !synced } }; }, next, s => [s.part]),
    };
  }
  const plain = d => JSON.parse(JSON.stringify(d));
  const db = { collection: c => query(c), doc: p => ref(`db/${p}.json`) };

  async function enqueue(list, media) {
    const keys = await tx(['out', 'media'], 'readwrite', t => { if (media) t.objectStore('media').put(media); return list.map(o => t.objectStore('out').add(o)); });
    list.forEach((o, i) => ops.push({ ...o, n: keys[i] })); rebuild(); chan?.postMessage(1); kick();
  }

  /* ---------- 照片與影片 ---------- */
  const urls = new Map();
  const mediaPath = id => { for (const p of base.keys()) if (p.startsWith('media/' + id + '.')) return p; return ops.find(o => o.op === 'media' && o.path.startsWith('media/' + id + '.'))?.path; };
  const assets = {
    async upload(blob, { type }) {
      if (!EXT[type]) throw { code: 'unsupported_type' };
      const id = hex(), buf = await blob.arrayBuffer();
      await enqueue([{ op: 'media', path: `media/${id}.${EXT[type]}` }], { id, buf, type }); return { id };
    },
    async delete(id) { const path = mediaPath(id); if (path) await enqueue([{ op: 'delete', path }]); },
    url(id) { // 先看手機有沒有，沒有才下載，下載過就留著
      if (!urls.has(id)) urls.set(id, (async () => {
        let m = await tx(['media'], 'readonly', t => t.objectStore('media').get(id));
        if (!m) {
          const d = base.get(mediaPath(id)); if (!d) throw { code: 'missing' };
          const r = await http('GET', `/git/blobs/${d.sha}`, { raw: 'buf', ms: 300000 });
          m = { id, buf: r.data, type: TYPE[d.path.split('.').pop()] };
          tx(['media'], 'readwrite', t => { t.objectStore('media').put(m); }).catch(() => {});
        }
        return URL.createObjectURL(new Blob([m.buf], { type: m.type }));
      })().catch(e => { urls.delete(id); throw e; }));
      return urls.get(id);
    },
  };

  /* ---------- GitHub ---------- */
  async function http(method, path, { body, raw, tag, ms = 30000, as = cfg } = {}) {
    let r, data;
    try {
      r = await fetch(`${API}/repos/${as.repo}${path}`, {
        method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(ms), body: body && JSON.stringify(body),
        headers: { Authorization: 'Bearer ' + as.token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(tag ? { 'If-None-Match': tag } : {}) },
      });
      if (r.ok) data = raw === 'buf' ? await r.arrayBuffer() : raw ? await r.text() : await r.json();
    } catch { throw { code: 'offline' }; }
    if (r.ok || r.status === 304) return { status: r.status, data, tag: r.headers.get('etag') || '' };
    const why = await r.text().catch(() => '');
    if (r.status === 401) throw { code: 'auth' };
    if (r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(why)))) throw { code: 'busy' };
    if (r.status === 403) throw { code: 'forbidden' };
    if (r.status >= 500) throw { code: 'offline' };
    throw { code: 'http', status: r.status };
  }
  const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  const pack = data => b64(new TextEncoder().encode(JSON.stringify(data, null, 1)));
  const unpack = c => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(c.replace(/\s/g, '')), x => x.charCodeAt(0))));
  async function remote(path) { // 這個檔案現在在 GitHub 上的樣子；沒有就是 null
    try { const { data } = await http('GET', `/contents/${path}?ref=${encodeURIComponent(cfg.branch)}`); let d = null; if (DOC.test(path)) try { d = unpack(data.content); } catch {} return { sha: data.sha, data: d }; }
    catch (e) { if (e.status === 404) return null; throw e; }
  }

  async function send(op) {
    const { path } = op, had = base.get(path); let cur = had ? { sha: had.sha, data: had.data } : null, media = null;
    if (op.op === 'media') { const id = path.match(MEDIA)[1]; media = await tx(['media'], 'readonly', t => t.objectStore('media').get(id)); if (!media) return finish(op); }
    if (!cur && op.op !== 'set' && op.op !== 'media') { cur = await remote(path); if (!cur) return finish(op); } // 已經被刪掉了
    for (let i = 0; ; i++) {
      try {
        const common = { message: 'diary', branch: cfg.branch, ...(cur ? { sha: cur.sha } : {}) };
        if (op.op === 'delete') { await http('DELETE', `/contents/${path}`, { body: common }); return finish(op, null); }
        const data = op.op === 'media' ? null : op.op === 'set' ? op.data : { ...cur.data, ...op.data };
        const r = await http('PUT', `/contents/${path}`, { body: { ...common, content: media ? b64(media.buf) : pack(data) }, ms: media ? 300000 : 30000 });
        return finish(op, { path, sha: r.data.content.sha, data });
      } catch (e) {
        if (op.op === 'delete' && e.status === 404) return finish(op, null);
        if (e.status === 404) throw { code: 'forbidden' };
        if ((e.status !== 409 && e.status !== 422) || i >= 4) throw e;
        await nap(200 + Math.random() * 600 * (i + 1)); // 對方剛好同時在寫：拿最新的版本再送一次
        cur = await remote(path); if (!cur && (op.op === 'patch' || op.op === 'delete')) return finish(op, null);
      }
    }
  }
  async function finish(op, doc) { // doc：undefined＝不影響已同步內容，null＝已刪除
    await tx(['out', 'docs'], 'readwrite', t => { t.objectStore('out').delete(op.n); if (doc) t.objectStore('docs').put(doc); else if (doc === null) t.objectStore('docs').delete(op.path); });
    if (doc) base.set(op.path, doc); else if (doc === null) base.delete(op.path);
    if (doc !== undefined) recent.set(op.path, { sha: doc?.sha || null, at: Date.now() });
    ops = ops.filter(o => o.n !== op.n); rebuild();
  }
  async function push() {
    while (ops.length) {
      const op = ops[0];
      if (op.op !== 'delete' && !base.has(op.path) && ops.some(o => o !== op && o.path === op.path && o.op === 'delete')) { await finish(op); continue; } // 還沒送出就刪了
      await send(op);
    }
  }
  async function pull() {
    let r; try { r = await http('GET', `/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`, { tag: etag }); }
    catch (e) { if (e.status === 409) r = { status: 200, data: { tree: [] }, tag: '' }; else if (e.status === 404) throw { code: 'forbidden' }; else throw e; } // 409：空的儲存庫
    if (r.status !== 304) {
      if (r.data.truncated) throw { code: 'too_many' };
      const want = new Map(r.data.tree.filter(x => x.type === 'blob' && (DOC.test(x.path) || MEDIA.test(x.path))).map(x => [x.path, x.sha]));
      let skipped = false;
      for (const [p, x] of recent) {
        if (Date.now() - x.at > GRACE || (want.get(p) || null) === x.sha) { recent.delete(p); continue; }
        skipped = true; const b = base.get(p); if (b) want.set(p, b.sha); else want.delete(p);
      }
      const gone = [...base.keys()].filter(p => !want.has(p)), fresh = [...want].filter(([p, sha]) => base.get(p)?.sha !== sha), got = [];
      const save = async (del = []) => {
        const put = got.splice(0); if (!put.length && !del.length) return;
        await tx(['docs', 'media'], 'readwrite', t => { for (const d of put) t.objectStore('docs').put(d); for (const p of del) { t.objectStore('docs').delete(p); const m = p.match(MEDIA); if (m) t.objectStore('media').delete(m[1]); } });
        for (const d of put) base.set(d.path, d); for (const p of del) base.delete(p); rebuild();
      };
      for (const [path, sha] of fresh) if (MEDIA.test(path)) got.push({ path, sha, data: null });
      const todo = fresh.filter(([p]) => DOC.test(p)).sort((a, b) => (a[0] < b[0] ? 1 : -1)); let failed = null; // 新的先抓
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (todo.length && !failed) {
          const [path, sha] = todo.shift();
          try { const x = await http('GET', `/git/blobs/${sha}`, { raw: 'text' }); let data = null; try { data = JSON.parse(x.data); } catch {} got.push({ path, sha, data: data && typeof data === 'object' && !Array.isArray(data) ? data : null }); if (got.length >= 40) await save(); }
          catch (e) { failed = failed || e; }
        }
      }));
      await save(failed ? [] : gone); if (failed) throw failed;
      etag = skipped ? '' : r.tag; await tx(['kv'], 'readwrite', t => { t.objectStore('kv').put(etag, 'etag'); });
    }
    if (!synced) { synced = true; rebuild(); }
  }

  /* ---------- 同步排程 ---------- */
  let running = null, again = false, timer, stopped = false;
  const lock = fn => navigator.locks ? navigator.locks.request(NAME, fn) : fn();
  const TEXT = { offline: '', busy: 'GitHub 要我們慢一點，等一下會自動再試', auth: '金鑰失效或過期了', forbidden: '這把金鑰不能讀寫這個儲存庫', storage: '手機的儲存空間讀寫失敗', quota_exceeded: '手機空間不夠了', too_many: '日記檔案太多，超過 GitHub 一次能列出的數量' };
  function kick() {
    if (!cfg || stopped) return Promise.resolve();
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false; say({ state: 'busy' });
        try { await lock(async () => { await load(); if (!cfg) return; await push(); await pull(); }); say({ state: 'ok', at: Date.now(), detail: '' }); chan?.postMessage(1); }
        catch (e) { again = false; if (!e?.code) console.error(e); say({ state: { offline: 'offline', busy: 'offline', auth: 'auth', forbidden: 'auth' }[e?.code] || 'error', detail: TEXT[e?.code] ?? `同步出了問題（${e?.status || e?.code || '未知'}）` }); }
      } while (again);
    })().finally(() => { running = null; clearTimeout(timer); timer = setTimeout(() => { if (!document.hidden) kick(); }, POLL); });
    return running;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  addEventListener('online', () => kick());
  if (chan) chan.onmessage = () => { if (!running) load().catch(() => {}); };

  /* ---------- 連線設定 ---------- */
  function parse(repo, token) { // 也接受「連線碼」：帳號/名稱 空格 金鑰
    const m = String(token).trim().match(/^([\w.-]+\/[\w.-]+)\s+(\S+)$/); if (m) [, repo, token] = m;
    repo = String(repo).trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''); token = String(token).trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw { msg: '儲存庫要寫成「帳號/名稱」' };
    if (!/^github_pat_\w+$/.test(token)) throw { msg: '請用只能讀寫這一個儲存庫的金鑰，開頭是 github_pat_' };
    return { repo, token };
  }
  async function connect(repo, token) {
    const as = parse(repo, token); let r;
    try { r = (await http('GET', '', { as })).data; }
    catch (e) { throw { msg: { offline: '連不上 GitHub，等一下再試', auth: '金鑰不對，或已經過期', busy: 'GitHub 要我們慢一點，等一下再試' }[e.code] || '找不到這個儲存庫，或金鑰沒有它的權限' }; }
    if (r.private !== true) throw { msg: '這個儲存庫是公開的，日記會被所有人看到。請先改成私人' };
    await load();
    if (cfg && cfg.repo !== r.full_name) { if (ops.length) throw { msg: '這支手機還有沒送出的日記，先連回原本的儲存庫送出' }; stopped = true; await running; await lock(wipe); }
    const next = { repo: r.full_name, branch: r.default_branch || 'main', token: as.token, me: cfg?.me || null };
    await tx(['kv'], 'readwrite', t => { t.objectStore('kv').put(next, 'cfg'); }); cfg = next; stopped = false;
    await kick(); if (status.state !== 'ok') throw { msg: status.detail || '連不上 GitHub，等一下再試' };
  }
  async function wipe() { await tx(['kv', 'docs', 'out', 'media'], 'readwrite', t => { for (const s of ['kv', 'docs', 'out', 'media']) t.objectStore(s).clear(); }); cfg = null; etag = ''; base = new Map(); ops = []; synced = false; recent.clear(); rebuild(); }
  return {
    db, assets, connect, sync: kick, newId,
    ready: () => load(),
    get me() { return cfg?.me || null; }, get repo() { return cfg?.repo || ''; }, get code() { return cfg ? `${cfg.repo} ${cfg.token}` : ''; }, get pending() { return ops.length; }, get synced() { return synced; },
    members: () => [...view.values()].filter(d => d.path.startsWith('db/members/')).map(d => ({ id: d.id, ...d.raw })),
    setMe: async id => { const next = { ...cfg, me: id }; await tx(['kv'], 'readwrite', t => { t.objectStore('kv').put(next, 'cfg'); }); cfg = next; },
    logout: async () => { stopped = true; clearTimeout(timer); await running; await lock(wipe); chan?.postMessage(1); },
    onStatus: f => { watchers.add(f); f({ ...status }); },
  };
})();
