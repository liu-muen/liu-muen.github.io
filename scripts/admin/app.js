'use strict';
/* Local visual editor for data/en.json + data/zh.json.
 * Idea: each section is a list of items. Item #i in the Chinese file and item #i in the
 * English file are the "same" item, shown side by side. Fields that are identical in both
 * languages (dates, links, which documents it appears in) are edited once and written to both. */

const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

async function api(method, url, body) {
  const r = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch { /* not json */ }
  return { ok: r.ok, data };
}

const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function set(o, p, v) {
  const ks = p.split('.');
  const last = ks.pop();
  let t = o;
  for (const k of ks) { if (t[k] == null || typeof t[k] !== 'object') t[k] = {}; t = t[k]; }
  t[last] = v;
}

/* ---------- field + section definitions ---------- */

const bi = (p, label, o = {}) => ({ t: 'bi', p, label, ...o });       // text that differs per language
const sh = (p, label, ph = '') => ({ t: 'sh', p, label, ph });          // one value, written to both
const end = (p, label) => ({ t: 'end', p, label });                    // date or "ongoing" (null)
const bil = (p, label) => ({ t: 'bil', p, label });                    // list, one line per entry, per language
const shl = (p, label, ph = '') => ({ t: 'shl', p, label, ph });        // shared comma-separated list
const views = () => ({ t: 'views', p: 'views', label: '出現在' });

const VIEWS = [['cv', '學術 CV'], ['resume', '一頁履歷'], ['tutor', '家教履歷']];
const DATE_HINT = '例:2024-09 或 2024';

const S = {
  education: {
    label: '學歷', title: (o) => o.school,
    blank: () => ({ school: '', degree: '', field: '', location: '', start: '', end: '', gpa: '', details: [], views: ['cv'] }),
    fields: [bi('school', '學校'), bi('degree', '學位'), bi('field', '系所 / 主修'), bi('location', '地點'), sh('start', '開始', DATE_HINT), end('end', '結束'), sh('gpa', 'GPA', '例:3.43 / 4.00'), bil('details', '補充說明(一行一條)'), views()],
  },
  research: {
    label: '研究經歷', title: (o) => o.title,
    blank: () => ({ title: '', org: '', advisor: '', start: '', end: '', bullets: [], views: ['cv'] }),
    fields: [bi('title', '職稱 / 計畫'), bi('org', '單位'), bi('advisor', '指導教授'), sh('start', '開始', DATE_HINT), end('end', '結束'), bil('bullets', '重點(一行一條)'), views()],
  },
  experience: {
    label: '工作經歷', title: (o) => o.role,
    blank: () => ({ role: '', org: '', location: '', start: '', end: '', bullets: [], views: ['cv'] }),
    fields: [bi('role', '職稱'), bi('org', '單位'), bi('location', '地點'), sh('start', '開始', DATE_HINT), end('end', '結束'), bil('bullets', '重點(一行一條)'), views()],
  },
  teaching: {
    label: '教學 / 家教', title: (o) => o.course,
    blank: () => ({ course: '', role: '', org: '', term: '', details: '', views: ['tutor'] }),
    fields: [bi('course', '課程 / 項目'), bi('role', '角色'), bi('org', '單位 / 地區'), sh('term', '期間', '例:2022–2025'), bi('details', '說明', { multiline: true, rows: 3 }), views()],
  },
  publications: {
    label: '著作', title: (o) => o.title,
    blank: () => ({ type: '', authors: '', title: '', venue: '', year: '', url: '' }),
    fields: [bi('type', '類型'), sh('authors', '作者', 'Liu, M.-E., Example, A.'), sh('title', '標題'), sh('venue', '發表處'), sh('year', '年份', '2027'), sh('url', '連結', 'https://')],
  },
  presentations: {
    label: '學術報告', title: (o) => o.title,
    blank: () => ({ title: '', event: '', date: '', location: '' }),
    fields: [bi('title', '標題'), bi('event', '場合'), sh('date', '日期', DATE_HINT), bi('location', '地點')],
  },
  projects: {
    label: '專案', title: (o) => o.name,
    blank: () => ({ name: '', description: '', tech: [], url: '', repo: '', views: ['cv'] }),
    fields: [sh('name', '名稱'), bi('description', '說明', { multiline: true, rows: 3 }), shl('tech', '技術(逗號分隔)', 'Python, SQLite'), sh('repo', 'GitHub 連結', 'https://github.com/liu-muen/...'), sh('url', '網站連結', 'https://'), views()],
  },
  awards: {
    label: '獎項 / 榜單', title: (o) => o.title,
    blank: () => ({ title: '', org: '', year: '', views: ['cv'] }),
    fields: [bi('title', '名稱'), bi('org', '單位'), sh('year', '年份', '2027'), views()],
  },
  service: {
    label: '學術服務', title: (o) => o.role,
    blank: () => ({ role: '', org: '', year: '' }),
    fields: [bi('role', '角色'), bi('org', '單位'), sh('year', '年份')],
  },
  news: {
    label: '最新消息', title: (o) => o.text,
    blank: () => ({ date: '', text: '' }),
    fields: [sh('date', '日期', '例:2026-12'), bi('text', '內容', { multiline: true, rows: 2 })],
  },
  skills: {
    label: '技能', title: (o) => o.group,
    blank: () => ({ group: '', items: [], views: ['cv', 'resume'] }),
    fields: [bi('group', '類別'), bil('items', '項目(一行一條)'), views()],
  },
};
const ARRAYS = Object.keys(S);

const PROFILE_FIELDS = [
  bi('name', '姓名'),
  bi('headline', '標題 / 一句話介紹'),
  bi('location', '所在地'),
  bi('summary', '自我介紹', { multiline: true, rows: 7 }),
  bil('interests', '研究興趣(一行一條)'),
  sh('photo', '個人照片路徑', '例:images/photo.jpg(檔案放在 public 資料夾;留空則顯示姓名縮寫圖樣)'),
  sh('email', 'Email', '留空代表不在網站公開'),
  sh('authorMark', '著作中粗體的作者名', 'Liu, M.-E.'),
  sh('updated', '最後更新', '2026-12'),
  bi('files.cv', '學術 CV 的 PDF 路徑', { ph: 'files/cv-zh.pdf', phEn: 'files/cv-en.pdf' }),
  bi('files.resume', '一頁履歷的 PDF 路徑', { ph: 'files/resume-zh.pdf', phEn: 'files/resume-en.pdf' }),
  bi('files.tutor', '家教履歷的 PDF 路徑', { ph: 'files/tutor-zh.pdf', phEn: 'files/tutor-en.pdf' }),
  bi('tutor.headline', '家教履歷:標題'),
  bi('tutor.summary', '家教履歷:自我介紹', { multiline: true, rows: 7 }),
];

const PAGE_DEFS = [['index', '首頁', 'home'], ['cv', '學術 CV', 'cv'], ['resume', '一頁履歷', 'resume'], ['tutor', '家教履歷', 'tutor'],
  ['blog', '網誌', 'blog'], ['fiction', '小說', 'fiction'], ['projects', '專案', 'projects'], ['tools', '小工具', 'tools']];
const pagesForTabs = () => PAGE_DEFS.filter(([, , k]) => modeOf(k) !== 'hide').map(([p, label]) => [p, label]);

/* ---------- state ---------- */

let state = null;
let dirty = false;
let current = 'profile';
let notes = [];
let previewPage = 'resume';
let previewLang = 'zh';

function markDirty() {
  dirty = true;
  $('#save').disabled = false;
  setStatus('有尚未儲存的變更', 'dirty');
}
function setStatus(text, kind = '') {
  const el = $('#status');
  el.textContent = text;
  el.className = `status ${kind}`;
}

function normalize() {
  notes = [];
  for (const key of ARRAYS) {
    const a = state.zh[key];
    const b = state.en[key];
    while (a.length < b.length) { a.push(structuredClone(b[a.length])); notes.push(`「${S[key].label}」中文版少了第 ${a.length} 項,已先複製英文內容,請翻譯。`); }
    while (b.length < a.length) { b.push(structuredClone(a[b.length])); notes.push(`「${S[key].label}」英文版少了第 ${b.length} 項,已先複製中文內容,請翻譯。`); }
  }
}

/* ---------- inputs ---------- */

function textInput(value, onInput, { multiline = false, rows = 3, ph = '' } = {}) {
  const el = multiline ? h('textarea', { rows, placeholder: ph }) : h('input', { type: 'text', placeholder: ph });
  el.value = value ?? '';
  el.addEventListener('input', () => { onInput(el.value); markDirty(); });
  return el;
}

const linesToArray = (t) => t.split('\n').map((s) => s.trim()).filter(Boolean);

function fieldRow(f, A, B, onTitleChange) {
  const label = h('label', null, f.label);
  const opts = { multiline: f.multiline, rows: f.rows, ph: f.ph };

  switch (f.t) {
    case 'bi':
      return h('div', { class: 'row' }, label,
        textInput(get(A, f.p), (v) => { set(A, f.p, v); onTitleChange?.(); }, opts),
        textInput(get(B, f.p), (v) => set(B, f.p, v), { ...opts, ph: f.phEn ?? opts.ph }));

    case 'sh':
      return h('div', { class: 'row' }, label,
        h('div', { class: 'span2' }, textInput(get(A, f.p), (v) => { set(A, f.p, v); set(B, f.p, v); if (f.p === 'name' || f.p === 'title') onTitleChange?.(); }, opts)));

    case 'end': {
      const val = get(A, f.p);
      const cb = h('input', { type: 'checkbox' });
      cb.checked = val === null;
      const inp = textInput(val ?? '', (v) => { set(A, f.p, v); set(B, f.p, v); }, { ph: DATE_HINT });
      inp.disabled = cb.checked;
      cb.addEventListener('change', () => {
        if (cb.checked) { set(A, f.p, null); set(B, f.p, null); inp.disabled = true; }
        else { set(A, f.p, inp.value); set(B, f.p, inp.value); inp.disabled = false; inp.focus(); }
        markDirty();
      });
      return h('div', { class: 'row' }, label,
        h('div', { class: 'span2' }, h('div', { class: 'inline' }, h('div', { style: 'flex:1;min-width:10rem' }, inp), h('label', null, cb, '進行中(顯示「至今」)'))));
    }

    case 'bil': {
      const mk = (o) => {
        const lines = get(o, f.p) || [];
        return textInput(lines.join('\n'), (v) => set(o, f.p, linesToArray(v)), { multiline: true, rows: Math.max(3, lines.length + 1) });
      };
      return h('div', { class: 'row' }, label, mk(A), mk(B));
    }

    case 'shl':
      return h('div', { class: 'row' }, label,
        h('div', { class: 'span2' }, textInput((get(A, f.p) || []).join(', '), (v) => {
          const arr = v.split(/[,,]/).map((s) => s.trim()).filter(Boolean);
          set(A, f.p, arr); set(B, f.p, [...arr]);
        }, opts)));

    case 'views': {
      const cur = new Set(get(A, f.p) || ['cv']);
      const boxes = VIEWS.map(([key, text]) => {
        const cb = h('input', { type: 'checkbox' });
        cb.checked = cur.has(key);
        cb.addEventListener('change', () => {
          cb.checked ? cur.add(key) : cur.delete(key);
          const arr = VIEWS.map(([k]) => k).filter((k) => cur.has(k));
          set(A, f.p, arr); set(B, f.p, [...arr]);
          markDirty();
        });
        return h('label', null, cb, text);
      });
      return h('div', { class: 'row' }, label, h('div', { class: 'span2' }, h('div', { class: 'inline' }, boxes)));
    }
  }
  return h('div');
}

/* ---------- rendering ---------- */

function renderNav() {
  const nav = $('#nav');
  nav.replaceChildren(
    h('button', { 'aria-current': current === 'profile', onclick: () => go('profile') }, h('span', null, '個人資料')),
    h('button', { 'aria-current': current === 'console', onclick: () => go('console') }, h('span', null, '頁面總控台')),
    h('button', { 'aria-current': current === 'blog', onclick: () => go('blog') }, h('span', null, '網誌'), h('span', { class: 'count' }, lists.posts.length || '')),
    h('button', { 'aria-current': current === 'fiction', onclick: () => go('fiction') }, h('span', null, '小說'), h('span', { class: 'count' }, lists.fiction.length || '')),
    ...ARRAYS.map((k) => h('button', { 'aria-current': current === k, onclick: () => go(k) },
      h('span', null, S[k].label), h('span', { class: 'count' }, state.zh[k].length || ''))),
  );
}

function go(key) { current = key; renderNav(); renderEditor(); $('#editor').scrollTop = 0; }

function columnHeader() {
  return h('div', { class: 'cols' }, h('div'), h('div', { class: 'colname' }, '中文'), h('div', { class: 'colname' }, 'English'));
}

function renderEditor() {
  const ed = $('#editor');
  ed.replaceChildren();
  if (current === 'console') { renderConsole(ed); return; }
  if (current === 'blog' || current === 'fiction') { renderBlog(ed); return; }
  if (notes.length) ed.append(h('div', { class: 'note' }, notes.map((n) => h('div', null, n))));

  if (current === 'profile') {
    const card = h('div', { class: 'card' }, columnHeader());
    const grid = h('div', { class: 'cols' });
    PROFILE_FIELDS.forEach((f) => grid.append(fieldRow(f, state.zh.profile, state.en.profile)));
    card.append(grid, h('h3', { style: 'margin:1rem 0 .4rem;font-size:.95rem' }, '連結(中英文共用)'), linksEditor());
    ed.append(h('div', { class: 'sec-head' }, h('h2', null, '個人資料')),
      h('p', { class: 'hint' }, '「家教履歷」是不列在選單的獨立頁面,只有知道網址的人看得到。'), card);
    return;
  }

  const sec = S[current];
  const A = state.zh[current];
  const B = state.en[current];
  ed.append(h('div', { class: 'sec-head' }, h('h2', null, sec.label),
    h('button', { class: 'btn', onclick: () => { A.push(sec.blank()); B.push(sec.blank()); markDirty(); renderNav(); renderEditor(); const last = $('#editor').lastElementChild; last?.scrollIntoView({ block: 'center' }); } }, '+ 新增')));
  if (!A.length) ed.append(h('p', { class: 'hint' }, '目前沒有項目。按「+ 新增」加入;有內容後,對應的頁面會自動出現在網站上。'));

  A.forEach((a, i) => {
    const b = B[i];
    const titleEl = h('span', { class: 'title' }, sec.title(a) || sec.title(b) || '(未命名)');
    const refreshTitle = () => { titleEl.textContent = sec.title(a) || sec.title(b) || '(未命名)'; };
    const move = (d) => {
      const j = i + d;
      if (j < 0 || j >= A.length) return;
      [A[i], A[j]] = [A[j], A[i]];
      [B[i], B[j]] = [B[j], B[i]];
      markDirty(); renderEditor();
    };
    const del = () => {
      if (!confirm(`確定刪除「${sec.title(a) || sec.title(b) || '這個項目'}」?(中英文兩邊都會刪除)`)) return;
      A.splice(i, 1); B.splice(i, 1);
      markDirty(); renderNav(); renderEditor();
    };
    const grid = h('div', { class: 'cols' });
    sec.fields.forEach((f) => grid.append(fieldRow(f, a, b, refreshTitle)));
    ed.append(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('span', { class: 'idx' }, `#${i + 1}`), titleEl,
        h('button', { class: 'btn small', title: '上移', disabled: i === 0, onclick: () => move(-1) }, '↑'),
        h('button', { class: 'btn small', title: '下移', disabled: i === A.length - 1, onclick: () => move(1) }, '↓'),
        h('button', { class: 'btn small danger', onclick: del }, '刪除')),
      columnHeader(), grid));
  });
}

function linksEditor() {
  const wrap = h('div');
  const sync = () => { state.en.profile.links = structuredClone(state.zh.profile.links); };
  const draw = () => {
    wrap.replaceChildren();
    state.zh.profile.links.forEach((lk, i) => {
      wrap.append(h('div', { class: 'linkrow' },
        textInput(lk.label, (v) => { lk.label = v; sync(); }, { ph: 'GitHub' }),
        textInput(lk.url, (v) => { lk.url = v; sync(); }, { ph: 'https://github.com/liu-muen' }),
        h('button', { class: 'btn small danger', onclick: () => { state.zh.profile.links.splice(i, 1); sync(); markDirty(); draw(); } }, '刪除')));
    });
    wrap.append(h('button', { class: 'btn small', onclick: () => { state.zh.profile.links.push({ label: '', url: '' }); sync(); markDirty(); draw(); } }, '+ 新增連結'));
  };
  state.zh.profile.links ??= [];
  sync();
  draw();
  return wrap;
}

/* ---------- preview ---------- */

function renderPreviewTabs() {
  const tabs = $('#preview-tabs');
  // If the current preview page is hidden (not built), fall back to the first visible one.
  const visible = pagesForTabs();
  if (visible.length && !visible.some(([p]) => p === previewPage)) previewPage = visible[0][0];
  tabs.replaceChildren(
    ...pagesForTabs().map(([p, label]) => h('button', { class: 'btn small', 'aria-pressed': previewPage === p && !previewOverride, onclick: () => { previewPage = p; previewOverride = null; renderPreviewTabs(); loadPreview(); } }, label)),
    h('span', { class: 'sep' }),
    ...[['zh', '中文'], ['en', 'EN']].map(([l, label]) => h('button', { class: 'btn small', 'aria-pressed': previewLang === l, onclick: () => { previewLang = l; renderPreviewTabs(); loadPreview(); } }, label)),
    h('span', { class: 'sep' }),
    h('a', { class: 'btn small', href: previewOverride || `/site/${previewLang}/${previewPage}.html`, target: '_blank', rel: 'noopener' }, '新分頁開啟 / 列印'),
  );
}
let previewOverride = null; // set to a post's URL right after saving that post
function loadPreview() {
  $('#frame').src = `${previewOverride || `/site/${previewLang}/${previewPage}.html`}?t=${Date.now()}`;
}

/* ---------- save / publish ---------- */

async function save() {
  setStatus('儲存中…');
  const { ok, data } = await api('PUT', '/api/data', state);
  if (!ok) {
    setStatus(`儲存失敗:${data?.error || data?.build || '未知錯誤'}`, 'err');
    return false;
  }
  dirty = false;
  refreshSaveBtn();
  const warn = /⚠/.test(data.build || '');
  setStatus(warn ? '已儲存(有警告:' + data.build.split('\n').filter((l) => l.includes('⚠')).join(' ') + ')' : '已儲存並重新建置 ✓', warn ? 'dirty' : 'ok');
  renderNav();
  loadPreview();
  return true;
}

// Saves whatever is unsaved: site data and/or the open blog post.
async function saveAll() {
  if (dirty && !(await save())) return false;
  if (siteDirty && !(await saveSite())) return false;
  if (postDirty && !(await savePost())) return false;
  return true;
}

async function openPublish() {
  if (dirty || postDirty || siteDirty) {
    if (!confirm('還有未儲存的變更,要先儲存再繼續嗎?')) return;
    if (!(await saveAll())) return;
  }
  const dlg = $('#publish');
  const { data: g } = await api('GET', '/api/git');
  dlg.replaceChildren();
  if (!g?.repo) {
    dlg.append(h('h3', null, '無法發布'), h('p', null, '這個資料夾不是 git 專案。'), h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => dlg.close() }, '關閉')));
    dlg.showModal();
    return;
  }
  const msg = h('input', { type: 'text', value: '更新履歷內容' });
  const out = h('div');
  const go = h('button', { class: 'btn primary' }, '確認 commit 並推送');
  go.addEventListener('click', async () => {
    go.disabled = true;
    out.replaceChildren(h('p', null, '推送中…'));
    const { ok, data } = await api('POST', '/api/git/publish', { message: msg.value });
    const actions = /github\.com[/:]([^/]+\/[^/.]+)/.exec(g.remote);
    out.replaceChildren(
      h('p', { class: ok ? 'status ok' : 'status err' }, data?.nothing ? '沒有需要發布的變更。' : ok ? '已推送!約 1–2 分鐘後網站會自動更新。' : '推送失敗,請看下方訊息。'),
      data?.log ? h('pre', null, data.log) : null,
      ok && actions ? h('a', { href: `https://github.com/${actions[1]}/actions`, target: '_blank', rel: 'noopener' }, '查看部署進度') : null);
  });
  dlg.append(
    h('h3', null, '發布到 GitHub'),
    h('p', null, `分支:${g.branch} → ${g.remote || '(尚未設定遠端)'}`),
    g.files.length
      ? h('div', null, h('p', null, `將上傳 ${g.files.length} 個變更的檔案:`), h('ul', null, g.files.map((f) => h('li', null, f))))
      : h('p', null, '目前沒有未提交的變更。'),
    h('div', { class: 'warnbox' }, '這會讓網站對所有人公開更新(包含知道網址的人可開啟的家教履歷)。請確認內容後再繼續。'),
    h('label', null, 'Commit 說明', msg),
    out,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => dlg.close() }, '關閉'), go));
  dlg.showModal();
}

/* ---------- boot ---------- */

async function boot() {
  const { ok, data } = await api('GET', '/api/data');
  if (!ok) { setStatus('無法載入資料', 'err'); return; }
  state = data;
  for (const l of ['zh', 'en']) state[l].news ??= [];
  normalize();
  await loadPosts();
  await loadSite();
  renderNav(); renderEditor(); renderPreviewTabs(); loadPreview();
  if (notes.length) markDirty();
  else setStatus('已載入');

  $('#save').addEventListener('click', saveAll);
  $('#publish-btn').addEventListener('click', openPublish);
  $('#toggle-preview').addEventListener('click', (e) => {
    const off = $('#layout').classList.toggle('no-preview');
    e.target.textContent = off ? '顯示預覽' : '隱藏預覽';
  });
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty || postDirty || siteDirty) saveAll(); }
  });
  window.addEventListener('beforeunload', (e) => { if (dirty || postDirty || siteDirty) { e.preventDefault(); e.returnValue = ''; } });
}

/* ---------- site console (page visibility) ---------- */

let site = { pages: {}, theme: {} };
let siteDirty = false;
const refreshSaveBtn = () => { $('#save').disabled = !(dirty || postDirty || siteDirty); };
const modeOf = (k) => site.pages[k] || (k === 'tutor' ? 'unlisted' : 'show');

async function loadSite() {
  const { ok, data } = await api('GET', '/api/site');
  if (ok) site = { pages: data.pages || {}, theme: data.theme || {} };
}

async function saveSite() {
  setStatus('儲存頁面設定中…');
  const { ok, data } = await api('PUT', '/api/site', site);
  if (!ok) { setStatus(`儲存失敗:${data?.error || data?.build || '未知錯誤'}`, 'err'); return false; }
  siteDirty = false;
  refreshSaveBtn();
  renderNav(); renderPreviewTabs(); loadPreview();
  setStatus('頁面設定已儲存並重新建置 ✓', 'ok');
  return true;
}

const CONSOLE_ROWS = [
  ['home', '首頁', '網站入口,固定顯示。', () => 1, true],
  ['cv', '學術履歷', '完整學術 CV。', () => 1],
  ['resume', '一頁履歷', '一頁式履歷,可列印成 PDF。', () => 1],
  ['tutor', '家教履歷', '家教專用履歷。預設是「不列入選單」,所以選單上看不到,只有知道網址的人能開。', () => 1],
  ['blog', '網誌', '文章列表與文章頁。', () => lists.posts.filter((p) => !p.draft).length, false, '已發布文章'],
  ['fiction', '小說', '小說與連載。', () => lists.fiction.filter((p) => !p.draft).length, false, '已發布作品'],
  ['projects', '專案', '專案列表(內容在「專案」區塊編輯)。', () => state.zh.projects.length, false, '項專案'],
  ['tools', '小工具', '小工具列表(內容在 data/tools.json,檔案在 public/tools/)。', () => 1],
  ['publications', '著作', '論文與出版品(內容在「著作」區塊編輯)。', () => state.zh.publications.length, false, '項著作'],
];

function renderConsole(ed) {
  ed.append(
    h('div', { class: 'sec-head' }, h('h2', null, '頁面總控台')),
    h('p', { class: 'hint' }, '決定每一頁怎麼出現在網站上。「不列入選單」的頁面仍然存在,知道網址的人可以開啟,但不會被搜尋引擎收錄;「隱藏」則完全不會產生這個頁面。'));
  for (const [key, label, desc, count, fixed, unit] of CONSOLE_ROWS) {
    const n = count();
    const sel = h('select', null,
      h('option', { value: 'show' }, '顯示在選單'),
      h('option', { value: 'unlisted' }, '不列入選單(知道網址才能開)'),
      h('option', { value: 'hide' }, '隱藏(不發布)'));
    sel.value = modeOf(key);
    sel.disabled = !!fixed;
    sel.addEventListener('change', () => { site.pages[key] = sel.value; siteDirty = true; refreshSaveBtn(); setStatus('頁面設定有尚未儲存的變更', 'dirty'); renderEditor(); });
    const mode = modeOf(key);
    const notes = [];
    if (unit && !n) notes.push(`目前沒有${unit.replace(/^項/, '')}內容,這一頁暫時不會產生。`);
    else if (unit) notes.push(`${n} ${unit}`);
    if (mode === 'unlisted' && !fixed) notes.push(`網址:/zh/${key}.html · /en/${key}.html`);
    ed.append(h('div', { class: 'card conrow' },
      h('div', { class: 'cinfo' }, h('strong', null, label), h('div', { class: 'hint' }, desc), notes.length ? h('div', { class: 'hint' }, notes.join(' · ')) : null),
      sel));
  }
  renderTheme(ed);
}

const FONT_OPTS = [['', '預設'], ['sans', '黑體(無襯線)'], ['serif', '明體(襯線)'], ['kai', '楷體']];
// [key, label, kind, min, max, step, hint]
const THEME_FIELDS = [
  ['font', '內文字體', 'font'], ['headingFont', '標題字體', 'font'], ['fictionFont', '小說字體', 'font'],
  ['size', '內文字級(px)', 'num', 13, 22, 1, '預設 16'],
  ['lineHeight', '內文行距', 'num', 1.3, 2.4, 0.05, '預設 1.65'],
  ['width', '內容寬度(px)', 'num', 640, 1280, 20, '預設 880'],
  ['fictionSize', '小說字級(倍數)', 'num', 0.9, 1.7, 0.02, '預設 1.12'],
  ['fictionLineHeight', '小說行距', 'num', 1.4, 2.8, 0.05, '預設 2.05'],
  ['accent', '主題色', 'color', '', '', '', '預設酒紅 #9b1c31'], ['accent2', '輔助色', 'color', '', '', '', '預設深藍 #24406b'],
];

function renderTheme(ed) {
  const t = (site.theme ||= {});
  const touch = () => { siteDirty = true; refreshSaveBtn(); setStatus('外觀設定有尚未儲存的變更', 'dirty'); };
  const rows = THEME_FIELDS.map(([key, label, kind, min, max, step, hint]) => {
    let input;
    if (kind === 'font') {
      input = h('select', null, ...FONT_OPTS.map(([v, l]) => h('option', { value: v }, l)));
      input.value = t[key] || '';
      input.addEventListener('change', () => { if (input.value) t[key] = input.value; else delete t[key]; touch(); });
    } else if (kind === 'num') {
      input = h('input', { type: 'number', min, max, step, placeholder: hint });
      input.value = t[key] ?? '';
      input.addEventListener('input', () => { if (input.value === '') delete t[key]; else t[key] = Number(input.value); touch(); });
    } else {
      input = h('input', { type: 'text', placeholder: hint });
      input.value = t[key] || '';
      input.addEventListener('input', () => { if (input.value.trim()) t[key] = input.value.trim(); else delete t[key]; touch(); });
    }
    return h('div', { class: 'prow' }, h('label', null, label), input);
  });
  const reset = h('button', { class: 'btn small', onclick: () => { site.theme = {}; touch(); renderEditor(); } }, '全部恢復預設');
  ed.append(h('div', { class: 'sec-head', style: 'margin-top:2rem' }, h('h2', null, '外觀'), reset),
    h('p', { class: 'hint' }, '只影響螢幕上看到的網站,不影響列印 / PDF。字體使用各裝置內建字型(不下載任何字型檔),所以在不同裝置上看起來可能略有差異。留空代表使用預設值。儲存後看右側預覽。'),
    h('div', { class: 'card' }, ...rows));
}

/* ---------- blog + fiction (Markdown collections) ---------- */

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const LANG_LABEL = { zh: '中文', en: 'English' };
const COLL_OF = { blog: 'posts', fiction: 'fiction' };
const COLL_NAME = { posts: '文章', fiction: '作品' };
let lists = { posts: [], fiction: [] };  // [{lang, slug, title, date, draft, series, chapter}]
let openPost = null;   // {coll, lang, slug, isNew, slugTouched, meta:{...}, body}
let postDirty = false;

function markPostDirty() {
  postDirty = true;
  refreshSaveBtn();
  setStatus('文章有尚未儲存的變更', 'dirty');
}

async function loadPosts() {
  for (const c of ['posts', 'fiction']) {
    const { ok, data } = await api('GET', `/api/${c}`);
    lists[c] = ok ? data.posts : [];
  }
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// URL name for a new post: date + the English letters/digits of the title ("2026-12-15-my-notes").
function slugify(date, title) {
  const ascii = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `${date || today()}-${ascii || 'post'}`;
}

function newPost(coll, lang) {
  openPost = { coll, lang, slug: '', isNew: true, slugTouched: false, meta: { title: '', date: today(), tags: '', summary: '', series: '', chapter: '', draft: true }, body: '' };
  openPost.slug = slugify(openPost.meta.date, '');
  postDirty = false;
  renderEditor();
}

async function editPost(coll, lang, slug) {
  const { ok, data } = await api('GET', `/api/${coll}/${lang}/${slug}`);
  if (!ok) { setStatus('無法載入文章', 'err'); return; }
  openPost = { coll, lang, slug, isNew: false, slugTouched: true, meta: { series: '', chapter: '', ...data.meta }, body: data.body };
  postDirty = false;
  renderEditor();
}

async function removePost(coll, p) {
  if (!confirm(`確定刪除「${p.title}」(${LANG_LABEL[p.lang]})?\n舊版會保留在 .admin-backups/ 資料夾。`)) return;
  const { ok, data } = await api('DELETE', `/api/${coll}/${p.lang}/${p.slug}`);
  if (!ok) { setStatus(`刪除失敗:${data?.error || '未知錯誤'}`, 'err'); return; }
  if (openPost && openPost.coll === coll && openPost.lang === p.lang && openPost.slug === p.slug) { openPost = null; postDirty = false; refreshSaveBtn(); }
  await loadPosts();
  renderNav(); renderEditor(); loadPreview();
  setStatus('已刪除', 'ok');
}

function renderBlog(ed) {
  const coll = COLL_OF[current];
  if (openPost && openPost.coll === coll) { renderPostEditor(ed); return; }
  const isFic = coll === 'fiction';
  const list = lists[coll];
  ed.append(
    h('div', { class: 'sec-head' }, h('h2', null, isFic ? '小說' : '網誌'),
      h('div', null,
        h('button', { class: 'btn', onclick: () => newPost(coll, 'zh') }, isFic ? '+ 新作品(中文)' : '+ 新文章(中文)'), ' ',
        h('button', { class: 'btn', onclick: () => newPost(coll, 'en') }, isFic ? '+ New story (English)' : '+ New post (English)'))),
    h('p', { class: 'hint' }, isFic
      ? '每個檔案是一篇短篇或長篇的一章,存在 fiction/ 資料夾。想寫長篇:每一章填相同的「系列名稱」與不同的「章節編號」,網站會自動合成一部作品並加上上一章/下一章。文字檔很小,十萬字也只有幾百 KB。「草稿」不會公開。'
      : '文章是 Markdown 檔案,存在 posts/ 資料夾。「草稿」只會在這個編輯器的預覽中出現,不會公開。中英文文章各自獨立,不必一一對應。'));
  if (!list.length) ed.append(h('p', { class: 'hint' }, '還沒有內容。'));
  for (const p of list) {
    ed.append(h('div', { class: 'card postrow' },
      h('span', { class: 'lbadge' }, LANG_LABEL[p.lang]),
      h('span', { class: 'title' }, (p.series ? `【${p.series}${p.chapter ? ` ${p.chapter}` : ''}】` : '') + p.title),
      p.draft ? h('span', { class: 'lbadge draft' }, '草稿') : null,
      h('span', { class: 'idx' }, p.date),
      h('button', { class: 'btn small', onclick: () => editPost(coll, p.lang, p.slug) }, '編輯'),
      h('button', { class: 'btn small danger', onclick: () => removePost(coll, p) }, '刪除')));
  }
}

function renderPostEditor(ed) {
  const p = openPost;
  const isFic = p.coll === 'fiction';
  const row = (label, el) => h('div', { class: 'prow' }, h('label', null, label), el);
  const bind = (el, get, set) => { el.value = get(); el.addEventListener('input', () => { set(el.value); markPostDirty(); }); return el; };

  const slugInput = h('input', { type: 'text', placeholder: '2026-12-15-my-notes' });
  slugInput.value = p.slug;
  slugInput.disabled = !p.isNew;
  slugInput.addEventListener('input', () => { p.slug = slugInput.value; p.slugTouched = true; markPostDirty(); });
  const autoSlug = () => { if (p.isNew && !p.slugTouched) { p.slug = slugify(p.meta.date, p.meta.title); slugInput.value = p.slug; } };

  const title = bind(h('input', { type: 'text', placeholder: isFic ? '標題(例:第一章 起霧的碼頭)' : '文章標題' }), () => p.meta.title, (v) => { p.meta.title = v; autoSlug(); });
  const date = bind(h('input', { type: 'date' }), () => p.meta.date, (v) => { p.meta.date = v; autoSlug(); });
  const tags = bind(h('input', { type: 'text', placeholder: '用逗號分隔' }), () => p.meta.tags, (v) => { p.meta.tags = v; });
  const summary = bind(h('input', { type: 'text', placeholder: '一句話摘要,顯示在列表(可留空,會自動取開頭)' }), () => p.meta.summary, (v) => { p.meta.summary = v; });
  const series = bind(h('input', { type: 'text', placeholder: '長篇的書名;短篇留空' }), () => p.meta.series, (v) => { p.meta.series = v; });
  const chapter = bind(h('input', { type: 'number', min: 0, max: 9999, placeholder: '1' }), () => p.meta.chapter, (v) => { p.meta.chapter = v; });
  const draft = h('input', { type: 'checkbox' });
  draft.checked = !!p.meta.draft;
  draft.addEventListener('change', () => { p.meta.draft = draft.checked; markPostDirty(); });

  const preview = h('div', { class: `md-preview${isFic ? ' fiction' : ''}` });
  let timer;
  const refreshPreview = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const { ok, data } = await api('POST', '/api/markdown', { text: p.body });
      if (ok) preview.innerHTML = data.html; // server output is escaped Markdown HTML
    }, 250);
  };
  const body = h('textarea', { class: 'md', rows: isFic ? 28 : 18, placeholder: '用 Markdown 寫…空一行是新段落;--- 是場景分隔線' });
  body.value = p.body;
  const counter = h('span', { class: 'hint' });
  const count = () => { counter.textContent = `${p.body.replace(/\s/g, '').length.toLocaleString()} 字元`; };
  body.addEventListener('input', () => { p.body = body.value; markPostDirty(); refreshPreview(); count(); });
  count();

  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    if (f.size > 5_000_000) { setStatus('圖片必須小於 5 MB', 'err'); return; }
    setStatus('上傳圖片中…');
    const data64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
    const { ok, data } = await api('POST', '/api/upload', { name: f.name, data: data64 });
    file.value = '';
    if (!ok) { setStatus(`上傳失敗:${data?.error || '未知錯誤'}`, 'err'); return; }
    const alt = f.name.replace(/\.[^.]+$/, '');
    const md = `![${alt}](${data.path})`;
    const at = body.selectionStart ?? body.value.length;
    body.value = body.value.slice(0, at) + md + body.value.slice(body.selectionEnd ?? at);
    p.body = body.value;
    markPostDirty(); refreshPreview(); count();
    setStatus('圖片已上傳並插入', 'ok');
  });

  const leave = () => {
    if (postDirty && !confirm('還沒儲存,確定要離開嗎?')) return;
    openPost = null; postDirty = false; refreshSaveBtn();
    renderEditor();
  };

  ed.append(
    h('div', { class: 'sec-head' }, h('h2', null, `${p.isNew ? '新增' : '編輯'}${COLL_NAME[p.coll]}(${LANG_LABEL[p.lang]})`),
      h('div', null, h('button', { class: 'btn', onclick: leave }, '← 返回列表'), ' ', h('button', { class: 'btn primary', onclick: savePost }, '儲存'))),
    h('div', { class: 'card' },
      row('標題', title), row('日期', date),
      isFic ? row('系列名稱', series) : null, isFic ? row('章節編號', chapter) : null,
      row('標籤', tags), row('摘要', summary),
      row('網址代稱', slugInput),
      row('狀態', h('label', { class: 'inline-check' }, draft, '草稿(不公開)')),
      h('div', { class: 'prow' }, h('label', null, '內文'),
        h('div', null,
          h('div', { class: 'mdbar' }, h('button', { class: 'btn small', type: 'button', onclick: () => file.click() }, '插入圖片'), counter, file),
          body)),
      h('div', { class: 'prow' }, h('label', null, '即時預覽'), preview)));
  refreshPreview();
}

async function savePost() {
  const p = openPost;
  if (!p) return true;
  if (!p.meta.title.trim()) { setStatus('請先填寫標題', 'err'); return false; }
  if (!SLUG_RE.test(p.slug)) { setStatus('網址代稱只能用小寫英文、數字與「-」', 'err'); return false; }
  if (p.isNew && lists[p.coll].some((x) => x.lang === p.lang && x.slug === p.slug)) { setStatus('已有相同網址代稱的內容,請修改網址代稱', 'err'); return false; }
  setStatus('儲存中…');
  const { ok, data } = await api('PUT', `/api/${p.coll}/${p.lang}/${p.slug}`, { meta: p.meta, body: p.body });
  if (!ok) { setStatus(`儲存失敗:${data?.error || data?.build || '未知錯誤'}`, 'err'); return false; }
  p.isNew = false;
  postDirty = false;
  refreshSaveBtn();
  await loadPosts();
  previewOverride = `/site/${p.lang}/${p.coll === 'posts' ? 'blog' : 'fiction'}/${p.slug}.html`;
  previewLang = p.lang;
  renderNav(); renderPreviewTabs(); loadPreview();
  renderEditor();
  setStatus(p.meta.draft ? '已儲存(草稿,尚不會公開)✓' : '已儲存 ✓', 'ok');
  return true;
}

boot();
