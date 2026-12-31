// scripts/admin.mjs — local visual editor for data/*.json. Zero dependencies.
//
// Run:  npm run admin      (opens http://localhost:4174)
//
// Safety model:
//  - Listens on 127.0.0.1 only (not reachable from other computers).
//  - Rejects requests whose Host header is not localhost (blocks DNS-rebinding).
//  - Changing requests must be JSON with a custom header (blocks cross-site forms).
//  - Only writes data/en.json and data/zh.json, after validating the shape.
//  - Keeps timestamped backups in .admin-backups/ (git-ignored).
//  - "Publish" commits and pushes only when you confirm in the UI.

import http from 'node:http';
import { readFile, writeFile, rename, mkdir, copyFile, readdir, unlink } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMarkdown, parseFrontMatter, serializePost, SLUG_RE } from '../lib/markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const UI = path.join(ROOT, 'scripts', 'admin');
const DATA = path.join(ROOT, 'data');
const COLLS = { posts: path.join(ROOT, 'posts'), fiction: path.join(ROOT, 'fiction') };
const SITE_FILE = path.join(ROOT, 'data', 'site.json');
const SITE_PAGES = ['home', 'cv', 'resume', 'tutor', 'blog', 'fiction', 'publications', 'projects', 'tools'];
const SITE_MODES = ['show', 'unlisted', 'hide'];
const PUBLIC = path.join(ROOT, 'public');
const BACKUPS = path.join(ROOT, '.admin-backups');
const PORT = Number(process.env.PORT) || 4174;
const HOST = '127.0.0.1';
const LANGS = ['en', 'zh'];
const ARRAY_KEYS = ['education', 'research', 'publications', 'presentations', 'teaching', 'experience', 'projects', 'awards', 'service', 'skills'];
const OPTIONAL_ARRAY_KEYS = ['news'];
const OBJECT_KEYS = ['ui', 'profile'];
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

/* ---------- helpers ---------- */

const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });

function build() {
  // INCLUDE_DRAFTS: the local preview shows draft posts; the real (GitHub) build never does.
  const r = spawnSync(process.execPath, [path.join(ROOT, 'build.mjs')], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, INCLUDE_DRAFTS: '1' } });
  return { ok: r.status === 0, output: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

const readBody = (req, limit = 2_000_000) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Request too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

function validate(data) {
  if (!data || typeof data !== 'object') return 'Body must be an object';
  for (const lang of LANGS) {
    const d = data[lang];
    if (!d || typeof d !== 'object') return `Missing "${lang}" data`;
    for (const k of OBJECT_KEYS) if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) return `${lang}.${k} must be an object`;
    for (const k of ARRAY_KEYS) if (!Array.isArray(d[k])) return `${lang}.${k} must be an array`;
    for (const k of OPTIONAL_ARRAY_KEYS) if (d[k] !== undefined && !Array.isArray(d[k])) return `${lang}.${k} must be an array`;
    for (const k of [...ARRAY_KEYS, ...OPTIONAL_ARRAY_KEYS]) for (const item of d[k] || []) if (!item || typeof item !== 'object' || Array.isArray(item)) return `${lang}.${k} contains an invalid item`;
  }
  return null;
}

async function backup(lang) {
  await mkdir(BACKUPS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try { await copyFile(path.join(DATA, `${lang}.json`), path.join(BACKUPS, `${stamp}-${lang}.json`)); } catch { /* first write */ }
  const files = (await readdir(BACKUPS)).filter((f) => f.endsWith(`-${lang}.json`)).sort();
  for (const old of files.slice(0, Math.max(0, files.length - 30))) await unlink(path.join(BACKUPS, old)).catch(() => {});
}

async function backupFile(file, label) {
  await mkdir(BACKUPS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try { await copyFile(file, path.join(BACKUPS, `${stamp}-${label}`)); } catch { /* new file: nothing to back up */ }
}

async function listPosts(coll) {
  const POSTS = COLLS[coll];
  const out = [];
  for (const lang of LANGS) {
    let files = [];
    try { files = (await readdir(path.join(POSTS, lang))).filter((f) => f.endsWith('.md')); } catch { /* none yet */ }
    for (const f of files) {
      const slug = f.slice(0, -3);
      if (!SLUG_RE.test(slug)) continue;
      const { meta } = parseFrontMatter(await readFile(path.join(POSTS, lang, f), 'utf8'));
      out.push({ lang, slug, title: meta.title || slug, date: meta.date || '', series: meta.series || '', chapter: Number(meta.chapter) || 0, draft: String(meta.draft).toLowerCase() === 'true' });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

async function writeData(data) {
  for (const lang of LANGS) {
    await backup(lang);
    const tmp = path.join(DATA, `.${lang}.json.tmp`);
    await writeFile(tmp, JSON.stringify(data[lang], null, 2) + '\n');
    await rename(tmp, path.join(DATA, `${lang}.json`));
  }
}

async function serveFile(res, file, extraHeaders = {}) {
  try {
    const body = await readFile(file);
    send(res, 200, body, TYPES[path.extname(file)] || 'application/octet-stream', extraHeaders);
  } catch {
    send(res, 404, 'Not found', 'text/plain; charset=utf-8');
  }
}

const inside = (base, target) => target === base || target.startsWith(base + path.sep);

/* ---------- server ---------- */

const ADMIN_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; frame-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
  'X-Frame-Options': 'DENY',
};

const server = http.createServer(async (req, res) => {
  try {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return send(res, 403, { error: 'Forbidden host' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = decodeURIComponent(url.pathname);
    const changing = req.method !== 'GET' && req.method !== 'HEAD';

    if (changing) {
      if (req.headers['x-admin-request'] !== '1' || !String(req.headers['content-type'] || '').startsWith('application/json'))
        return send(res, 403, { error: 'Missing admin headers' });
    }

    /* ----- API ----- */
    if (p === '/api/data' && req.method === 'GET') {
      const out = {};
      for (const lang of LANGS) out[lang] = JSON.parse(await readFile(path.join(DATA, `${lang}.json`), 'utf8'));
      return send(res, 200, out);
    }

    if (p === '/api/data' && req.method === 'PUT') {
      let data;
      try { data = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
      const problem = validate(data);
      if (problem) return send(res, 400, { error: problem });
      await writeData(data);
      const b = build();
      return send(res, b.ok ? 200 : 500, { ok: b.ok, build: b.output });
    }

    if (p === '/api/git' && req.method === 'GET') {
      const inRepo = git(['rev-parse', '--is-inside-work-tree']);
      if (inRepo.status !== 0) return send(res, 200, { repo: false });
      const status = git(['status', '--porcelain']).stdout.split('\n').filter(Boolean);
      return send(res, 200, {
        repo: true,
        branch: git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim(),
        remote: git(['remote', 'get-url', 'origin']).stdout.trim(),
        files: status,
      });
    }

    if (p === '/api/git/publish' && req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
      const message = String(body.message || '').trim();
      if (!message || message.length > 200 || message.startsWith('-')) return send(res, 400, { error: 'Invalid commit message' });
      const log = [];
      const run = (args) => { const r = git(args); log.push(`$ git ${args[0]}\n${(r.stdout + r.stderr).trim()}`); return r; };
      run(['add', '-A']);
      const pending = git(['diff', '--cached', '--quiet']);
      if (pending.status === 0) return send(res, 200, { ok: true, nothing: true, log: log.join('\n\n') });
      const c = run(['commit', '-m', message]);
      if (c.status !== 0) return send(res, 500, { ok: false, log: log.join('\n\n') });
      const pu = run(['push']);
      return send(res, pu.status === 0 ? 200 : 500, { ok: pu.status === 0, log: log.join('\n\n') });
    }

    /* ----- blog posts: posts/<lang>/<slug>.md ----- */
        if (p === '/api/site' && req.method === 'GET') {
      let site = {};
      try { site = JSON.parse(await readFile(SITE_FILE, 'utf8')); } catch { /* defaults */ }
      return send(res, 200, { pages: site.pages || {}, theme: site.theme || {} });
    }
    if (p === '/api/site' && req.method === 'PUT') {
      let b;
      try { b = JSON.parse(await readBody(req, 100_000)); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
      const pages = b?.pages;
      if (!pages || typeof pages !== 'object' || Array.isArray(pages)) return send(res, 400, { error: 'pages must be an object' });
      const clean = {};
      for (const k of SITE_PAGES) {
        if (pages[k] === undefined) continue;
        if (!SITE_MODES.includes(pages[k])) return send(res, 400, { error: `Invalid mode for ${k}` });
        clean[k] = k === 'home' ? 'show' : pages[k];
      }
      const FONTS = ['sans', 'serif', 'kai'];
      const num = { size: [13, 22], lineHeight: [1.3, 2.4], width: [640, 1280], fictionSize: [0.9, 1.7], fictionLineHeight: [1.4, 2.8] };
      const th = {};
      const t = b.theme && typeof b.theme === 'object' && !Array.isArray(b.theme) ? b.theme : {};
      for (const k of ['font', 'headingFont', 'fictionFont']) if (t[k] !== undefined && t[k] !== '') { if (!FONTS.includes(t[k])) return send(res, 400, { error: `Invalid ${k}` }); th[k] = t[k]; }
      for (const [k, [lo, hi]] of Object.entries(num)) if (t[k] !== undefined && t[k] !== '' && t[k] !== null) { const n = Number(t[k]); if (!Number.isFinite(n) || n < lo || n > hi) return send(res, 400, { error: `${k} must be ${lo}–${hi}` }); th[k] = n; }
      for (const k of ['accent', 'accent2']) if (t[k]) { if (!/^#[0-9a-fA-F]{6}$/.test(t[k])) return send(res, 400, { error: `${k} must be like #9b1c31` }); th[k] = t[k]; }
      await backupFile(SITE_FILE, 'site.json');
      await writeFile(SITE_FILE, JSON.stringify({ _note: '頁面總控台:show=顯示在選單;unlisted=不列入選單、知道網址才看得到;hide=完全不建置', pages: clean, theme: th }, null, 2) + '\n');
      const r = build();
      return send(res, r.ok ? 200 : 500, { ok: r.ok, build: r.output });
    }

    const pm = /^\/api\/(posts|fiction)(?:\/(en|zh)\/([a-z0-9][a-z0-9-]{0,80}))?$/.exec(p);
    if (pm) {
      const [, coll, lang, slug] = pm;
      const POSTS = COLLS[coll];
      const file = lang ? path.join(POSTS, lang, `${slug}.md`) : null;

      if (!lang && req.method === 'GET') return send(res, 200, { posts: await listPosts(coll) });

      if (lang && req.method === 'GET') {
        let text;
        try { text = await readFile(file, 'utf8'); } catch { return send(res, 404, { error: 'No such post' }); }
        const { meta, body } = parseFrontMatter(text);
        return send(res, 200, {
          meta: { title: meta.title || '', date: meta.date || '', tags: meta.tags || '', summary: meta.summary || '', series: meta.series || '', chapter: meta.chapter || '', draft: String(meta.draft).toLowerCase() === 'true' },
          body,
        });
      }

      if (lang && req.method === 'PUT') {
        let b;
        try { b = JSON.parse(await readBody(req, 4_000_000)); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
        const m = b?.meta || {};
        const str = (v, max) => typeof v === 'string' && v.length <= max;
        if (!str(m.title, 300) || !m.title.trim()) return send(res, 400, { error: '標題不能是空的' });
        if (!str(m.date ?? '', 10) || (m.date && !/^\d{4}-\d{2}-\d{2}$/.test(m.date))) return send(res, 400, { error: '日期格式必須是 2026-12-31' });
        if (!str(m.tags ?? '', 300) || !str(m.summary ?? '', 500) || !str(m.series ?? '', 100) || !/^\d{0,4}$/.test(String(m.chapter ?? '')) || typeof b.body !== 'string' || b.body.length > 2_000_000) return send(res, 400, { error: '內容太長或格式不正確' });
        await mkdir(path.join(POSTS, lang), { recursive: true });
        await backupFile(file, `${coll}-${lang}-${slug}.md`);
        const tmp = path.join(POSTS, lang, `.${slug}.md.tmp`);
        await writeFile(tmp, serializePost({ title: m.title, date: m.date, tags: m.tags, summary: m.summary, series: m.series, chapter: m.chapter, draft: !!m.draft }, b.body));
        await rename(tmp, file);
        const r = build();
        return send(res, r.ok ? 200 : 500, { ok: r.ok, build: r.output });
      }

      if (lang && req.method === 'DELETE') {
        try { await readFile(file); } catch { return send(res, 404, { error: 'No such post' }); }
        await backupFile(file, `${coll}-${lang}-${slug}.md`);
        await unlink(file);
        const r = build();
        return send(res, r.ok ? 200 : 500, { ok: r.ok, build: r.output });
      }
      return send(res, 405, { error: 'Method not allowed' });
    }

    // Markdown -> HTML for the live preview (same renderer the real site uses).
    if (p === '/api/markdown' && req.method === 'POST') {
      let b;
      try { b = JSON.parse(await readBody(req, 1_000_000)); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
      return send(res, 200, { html: renderMarkdown(String(b.text ?? ''), { rootPrefix: '/site/' }) });
    }

    // Image upload for posts -> public/blog-images/
    if (p === '/api/upload' && req.method === 'POST') {
      let b;
      try { b = JSON.parse(await readBody(req, 8_000_000)); } catch { return send(res, 400, { error: 'Invalid JSON or file too large' }); }
      const nm = /^(.*?)(\.(?:png|jpe?g|gif|webp))$/i.exec(String(b.name || ''));
      if (!nm) return send(res, 400, { error: '只支援 png、jpg、gif、webp 圖片' });
      const buf = Buffer.from(String(b.data || ''), 'base64');
      if (!buf.length || buf.length > 5_000_000) return send(res, 400, { error: '圖片必須小於 5 MB' });
      const ext = nm[2].toLowerCase();
      const sig = (hex, at = 0) => buf.subarray(at, at + hex.length / 2).toString('hex') === hex;
      const okMagic = ext === '.png' ? sig('89504e47') : ext === '.gif' ? sig('47494638') : ext === '.webp' ? sig('52494646') && sig('57454250', 8) : sig('ffd8ff');
      if (!okMagic) return send(res, 400, { error: '檔案內容與副檔名不符' });
      const base = nm[1].toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'image';
      const dir = path.join(PUBLIC, 'blog-images');
      await mkdir(dir, { recursive: true });
      let name = `${base}${ext}`;
      try { await readFile(path.join(dir, name)); name = `${base}-${Date.now().toString(36)}${ext}`; } catch { /* name is free */ }
      await writeFile(path.join(dir, name), buf);
      const r = build();
      return send(res, 200, { ok: r.ok, path: `/blog-images/${name}` });
    }

    if (p.startsWith('/api/')) return send(res, 404, { error: 'Unknown API' });

    /* ----- preview of the built site, under /site/ ----- */
    if (p === '/site' || p.startsWith('/site/')) {
      let rel = p.slice('/site'.length) || '/';
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.normalize(path.join(DIST, rel));
      if (!inside(DIST, file)) return send(res, 403, 'Forbidden', 'text/plain');
      return serveFile(res, file, { 'X-Frame-Options': 'SAMEORIGIN' });
    }

    /* ----- the editor UI ----- */
    const name = p === '/' ? 'index.html' : p.slice(1);
    const file = path.normalize(path.join(UI, name));
    if (!inside(UI, file)) return send(res, 403, 'Forbidden', 'text/plain');
    return serveFile(res, file, ADMIN_HEADERS);
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'Server error' });
  }
});

const first = build();
console.log(first.output);
server.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\nEditor running at ${url}  (Ctrl+C to stop)`);
  if (!process.env.NO_OPEN) {
    const cmd = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
    spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
});
