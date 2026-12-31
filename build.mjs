// build.mjs — static site generator, zero dependencies (Node >= 18).
//
// Pipeline:
//   data/<lang>.json   ┐
//   posts/<lang>/*.md  ┴─►  HTML templates (below)  ──►  dist/<lang>/*.html
//
// Concept: your CONTENT lives in data/*.json (profile, CV) and posts/ (blog, Markdown).
// The LOOK lives in src/style.css. This file is the glue; you rarely need to edit it.
//
// Drafts: posts with "draft: true" are skipped unless INCLUDE_DRAFTS=1 (the local editor and
// `npm run dev` set it, so you can preview drafts; the GitHub build never does).

import { readFile, writeFile, mkdir, rm, cp, access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMarkdown, parseFrontMatter, excerpt, SLUG_RE } from './lib/markdown.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const LANGS = ['en', 'zh'];
const DEFAULT_LANG = 'en';
const DRAFTS = process.env.INCLUDE_DRAFTS === '1';
const ALL_PAGES = ['home', 'cv', 'resume', 'tutor', 'blog', 'fiction', 'publications', 'projects', 'tools'];
// Pages actually built (Blog / Publications / Projects appear only once they have content).
let PAGES = ALL_PAGES;
// Per-page visibility from data/site.json: show (in menu) | unlisted (built, not in menu, noindex) | hide (not built)
const DEFAULT_MODE = { tutor: 'unlisted' };
let MODE = {};
let THEME = {};

// Appearance settings (data/site.json -> "theme"), turned into CSS variables. Screen only: printing is unaffected.
const FONT_STACKS = {
  sans: 'system-ui, -apple-system, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, "Songti TC", "Noto Serif TC", "Source Han Serif TC", Georgia, serif',
  kai: '"Kaiti TC", "BiauKai", "STKaiti", "DFKai-SB", "Noto Serif TC", serif',
};
const clamp = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Number(v))) : null);
function themeCss(t = {}) {
  const v = [];
  const dark = [];
  if (FONT_STACKS[t.font]) v.push(`--font: ${FONT_STACKS[t.font]}`);
  if (FONT_STACKS[t.headingFont]) v.push(`--serif: ${FONT_STACKS[t.headingFont]}`);
  if (FONT_STACKS[t.fictionFont]) v.push(`--fiction-font: ${FONT_STACKS[t.fictionFont]}`);
  const w = clamp(t.width, 640, 1280); if (w) v.push(`--max: ${w}px`);
  const lh = clamp(t.lineHeight, 1.3, 2.4); if (lh) v.push(`--lh: ${lh}`);
  const fs = clamp(t.fictionSize, 0.9, 1.7); if (fs) v.push(`--fiction-size: ${fs}rem`);
  const fl = clamp(t.fictionLineHeight, 1.4, 2.8); if (fl) v.push(`--fiction-lh: ${fl}`);
  const light = [...v];
  if (/^#[0-9a-f]{6}$/i.test(t.accent || '')) { light.push(`--accent: ${t.accent}`, `--accent-soft: color-mix(in srgb, ${t.accent} 10%, #fff)`); }
  if (/^#[0-9a-f]{6}$/i.test(t.accent2 || '')) light.push(`--accent-2: ${t.accent2}`);
  const size = clamp(t.size, 13, 22);
  return `/* generated from data/site.json "theme" — do not edit by hand */\n@media screen {\n  :root { ${light.join('; ')} }\n  ${size ? `html { font-size: ${size}px; }` : ''}\n}\n`;
}
const isShown = (k) => PAGES.includes(k) && MODE[k] === 'show';
const FILE = { home: 'index.html', cv: 'cv.html', resume: 'resume.html', tutor: 'tutor.html', blog: 'blog.html', fiction: 'fiction.html', publications: 'publications.html', projects: 'projects.html', tools: 'tools.html' };

/* ---------- small helpers ---------- */

// Escape text so content can never break the HTML (or inject markup).
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only allow safe link schemes.
const safeUrl = (u) => (/^(https?:|mailto:|\.{0,2}\/|[\w-]+(\/|\.))/i.test(u || '') && !/^javascript:/i.test(u) ? esc(u) : '');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(v, lang) {
  if (!v) return '';
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(v);
  if (!m) return esc(v);
  const [, y, mo, day] = m;
  if (!mo) return y;
  if (lang === 'zh') return day ? `${y}年${Number(mo)}月${Number(day)}日` : `${y}年${Number(mo)}月`;
  return day ? `${MONTHS[Number(mo) - 1]} ${Number(day)}, ${y}` : `${MONTHS[Number(mo) - 1]} ${y}`;
}
function fmtRange(start, end, d) {
  const a = fmtDate(start, d.lang);
  const b = end === null || end === undefined || end === '' ? esc(d.ui.present) : fmtDate(end, d.lang);
  return a ? `${a} – ${b}` : b;
}

const list = (items) => (items?.length ? `<ul>${items.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');
const link = (url, label) => (safeUrl(url) ? `<a href="${safeUrl(url)}" rel="noopener">${esc(label)}</a>` : '');
// Each item may carry "views": ["cv", "resume", "tutor"] = which documents it appears in.
// No "views" means: full academic CV only.
const pick = (items, view) => (items || []).filter((i) => (i.views || ['cv']).includes(view));

function monogram(name = '') {
  const n = String(name).trim();
  if (!n) return '·';
  if (/[㐀-鿿]/.test(n)) return [...n][0];
  const parts = n.split(/[\s-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/* ---------- building blocks (args are raw data; output is safe HTML) ---------- */

const section = (id, title, body) => (body ? `<section id="${id}" class="reveal"><h2>${esc(title)}</h2>${body}</section>` : '');

const entry = ({ title, sub, when, body = '' }) => `
  <article class="entry">
    <div class="entry-head"><h3>${title}</h3><span class="when">${when || ''}</span></div>
    ${sub ? `<p class="entry-sub">${sub}</p>` : ''}
    ${body}
  </article>`;

const renderEducation = (items, d) =>
  items.map((e) =>
    entry({
      title: esc(e.school),
      sub: [esc([e.degree, e.field].filter(Boolean).join(', ')), e.gpa ? `${esc(d.ui.gpa)} ${esc(e.gpa)}` : '', esc(e.location)]
        .filter(Boolean)
        .join(' · '),
      when: fmtRange(e.start, e.end, d),
      body: list(e.details),
    })
  ).join('');

const renderResearch = (items, d) =>
  items.map((e) =>
    entry({
      title: esc(e.title),
      sub: [esc(e.org), e.advisor ? esc(e.advisor) : ''].filter(Boolean).join(' · '),
      when: fmtRange(e.start, e.end, d),
      body: list(e.bullets),
    })
  ).join('');

const renderExperience = (items, d) =>
  items.map((e) =>
    entry({
      title: esc(e.role),
      sub: [esc(e.org), esc(e.location)].filter(Boolean).join(' · '),
      when: fmtRange(e.start, e.end, d),
      body: list(e.bullets),
    })
  ).join('');

function renderPublications(items, d) {
  if (!items.length) return '';
  const mark = d.profile.authorMark;
  const bold = (authors) => {
    const safe = esc(authors);
    return mark ? safe.split(esc(mark)).join(`<strong>${esc(mark)}</strong>`) : safe;
  };
  return `<ol class="pubs">${items
    .map(
      (p) => `<li>
      <span class="pub-authors">${bold(p.authors)}</span>
      <span class="pub-title">${esc(p.title)}.</span>
      <em>${esc(p.venue)}</em>, ${esc(p.year)}.
      ${p.type ? `<span class="tag">${esc(p.type)}</span>` : ''}
      ${link(p.url, d.ui.link)}
    </li>`
    )
    .join('')}</ol>`;
}

const renderPresentations = (items, d) =>
  items.map((p) =>
    entry({
      title: esc(p.title),
      sub: [esc(p.event), esc(p.location)].filter(Boolean).join(' · '),
      when: fmtDate(p.date, d.lang),
    })
  ).join('');

const renderTeaching = (items) =>
  items.map((t) =>
    entry({
      title: esc(t.course),
      sub: [esc(t.role), esc(t.org)].filter(Boolean).join(' · '),
      when: esc(t.term),
      body: t.details ? `<p>${esc(t.details)}</p>` : '',
    })
  ).join('');

const renderProjects = (items, d) =>
  items.map((p) =>
    entry({
      title: esc(p.name),
      sub: p.tech?.length ? p.tech.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ') : '',
      when: [link(p.repo, d.ui.code), link(p.url, d.ui.link)].filter(Boolean).join(' · '),
      body: `<p>${esc(p.description)}</p>`,
    })
  ).join('');

const renderAwards = (items) =>
  `<ul class="plain">${items.map((a) => `<li><span>${esc(a.title)}${a.org ? ` — ${esc(a.org)}` : ''}</span><span class="when">${esc(a.year)}</span></li>`).join('')}</ul>`;

const renderService = (items) =>
  `<ul class="plain">${items.map((a) => `<li><span>${esc(a.role)} — ${esc(a.org)}</span><span class="when">${esc(a.year)}</span></li>`).join('')}</ul>`;

const renderSkills = (items) =>
  `<dl class="skills">${items.map((s) => `<dt>${esc(s.group)}</dt><dd>${s.items.map(esc).join(', ')}</dd>`).join('')}</dl>`;

const renderInterests = (items) =>
  `<ol class="interests">${items.map((i, k) => `<li><span class="n">${String(k + 1).padStart(2, '0')}</span><span class="t">${esc(i)}</span></li>`).join('')}</ol>`;

const renderNews = (items, d) =>
  `<ul class="news">${items.map((n) => `<li><time>${fmtDate(n.date, d.lang)}</time><span>${esc(n.text)}</span></li>`).join('')}</ul>`;

const tagList = (tags) => (tags?.length ? `<span class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ')}</span>` : '');

/* ---------- page shell ---------- */

function contactLine(d) {
  const p = d.profile;
  return [
    p.location ? esc(p.location) : '',
    p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '',
    ...(p.links || []).map((l) => link(l.url, l.label)),
  ]
    .filter(Boolean)
    .join(' · ');
}

function pdfLink(d, kind) {
  const f = d.profile.files?.[kind];
  return f ? `<a class="btn" href="../${safeUrl(f)}" download>${esc(d.ui.downloadPdf)}</a>` : '';
}

// depth = how many folders below the language folder (blog posts are 1: en/blog/x.html)
function layout(d, page, title, main, { printable = false, unlisted = false, depth = 0, otherFile, noAlternates = false, description } = {}) {
  const other = LANGS.find((l) => l !== d.lang);
  const up = '../'.repeat(depth);
  unlisted = unlisted || MODE[page] === 'unlisted';
  const nav = PAGES.filter((k) => MODE[k] === 'show')
    .map((k) => `<a href="${up}${FILE[k]}"${k === page ? ' aria-current="page"' : ''}>${esc(d.ui.nav[k])}</a>`)
    .join('');
  const alternates = noAlternates
    ? ''
    : LANGS.map((l) => `<link rel="alternate" hreflang="${l === 'zh' ? 'zh-Hant' : l}" href="${up}../${l}/${FILE[page]}">`).join('\n  ');
  const desc = description || d.profile.headline;
  const fullTitle = `${title} · ${d.profile.name}`;
  return `<!doctype html>
<html lang="${esc(d.htmlLang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <script>document.documentElement.classList.add('js')</script>
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta property="og:title" content="${esc(fullTitle)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:type" content="${depth ? 'article' : 'website'}">
  ${unlisted ? '<meta name="robots" content="noindex">' : ''}
  ${alternates}
  <link rel="stylesheet" href="${up}../assets/style.css">
  <link rel="stylesheet" href="${up}../assets/theme.css">
</head>
<body class="page-${page}">
  <header class="site-header no-print">
    <div class="header-inner">
      <a class="brand" href="${up}index.html"><span class="mono" aria-hidden="true">${esc(monogram(d.profile.name))}</span><span class="brand-name">${esc(d.profile.name)}</span></a>
      <nav aria-label="Main">${nav}</nav>
      <a class="lang" href="${up}../${other}/${otherFile ?? FILE[page]}" hreflang="${other === 'zh' ? 'zh-Hant' : other}" lang="${other === 'zh' ? 'zh-Hant' : other}">${esc(d.ui.switchLang)}</a>
    </div>
  </header>
  <main class="${printable ? 'paper' : 'page'}">
    ${main}
  </main>
  <footer class="site-footer no-print">
    <div class="footer-top">
      <div><p class="footer-name">${esc(d.profile.name)}</p><p class="footer-sub">${esc(d.profile.headline)}</p></div>
      <nav class="footer-links" aria-label="Links">${(d.profile.links || []).map((l) => link(l.url, l.label)).filter(Boolean).join('')}</nav>
    </div>
    <div class="footer-bottom">
      <span>${esc(d.ui.updated)}: ${fmtDate(d.profile.updated, d.lang)}</span>
      <span>${esc(d.ui.footer)}</span>
    </div>
  </footer>
  <script>
    (function () {
      var els = document.querySelectorAll('.page .reveal');
      if (!('IntersectionObserver' in window)) { els.forEach(function (e) { e.classList.add('in'); }); }
      else {
        var io = new IntersectionObserver(function (es) {
          es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
        }, { threshold: 0.1 });
        els.forEach(function (e) { io.observe(e); });
      }
      var bar = document.querySelector('.progress');
      if (bar) addEventListener('scroll', function () {
        var h = document.documentElement;
        bar.style.transform = 'scaleX(' + Math.min(1, Math.max(0, h.scrollTop / ((h.scrollHeight - h.clientHeight) || 1))) + ')';
      }, { passive: true });
    })();
  </script>
</body>
</html>
`;
}

const docHeader = (d, extra = '') => `
  <div class="doc-header">
    <h1>${esc(d.profile.name)}</h1>
    <p class="contact">${contactLine(d)}</p>
    ${extra}
  </div>`;

const printBar = (d, kind) =>
  `<div class="toolbar no-print"><button class="btn" onclick="window.print()">${esc(d.ui.print)}</button> ${pdfLink(d, kind)}</div>`;

/* ---------- pages ---------- */

function heroArt(d) {
  const photo = d.profile.photo;
  return photo && safeUrl(photo)
    ? `<img class="avatar" src="../${safeUrl(photo)}" alt="${esc(d.profile.name)}">`
    : `<div class="avatar mono-art" aria-hidden="true">${esc(monogram(d.profile.name))}</div>`;
}

function postCards(posts, d, dir = 'blog') {
  return `<div class="post-list">${posts
    .map(
      (p) => `<article class="post-card">
      <time class="pc-date">${p.date ? fmtDate(p.date, d.lang) : ''}</time>
      <div class="pc-body">
        <h3><a href="${dir}/${p.slug}.html">${esc(p.title)}</a>${p.draft ? ` <span class="badge">${esc(d.ui.draft)}</span>` : ''}</h3>
        <p class="pc-sum">${esc(p.summary || excerpt(p.body))}</p>
        ${p.tags?.length ? `<p class="post-meta">${tagList(p.tags)}</p>` : ''}
      </div>
    </article>`
    )
    .join('')}</div>`;
}

function pageHome(d, posts, stories) {
  const projects = isShown('projects') ? pick(d.projects, 'resume') : [];
  const pubs = isShown('publications') ? (d.publications || []).slice(0, 3) : [];
  const p = d.profile;
  const pills = [
    p.location ? `<span class="pill plain">${esc(p.location)}</span>` : '',
    p.email ? `<a class="pill" href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '',
    ...(p.links || []).map((l) => (safeUrl(l.url) ? `<a class="pill" href="${safeUrl(l.url)}" rel="noopener">${esc(l.label)}</a>` : '')),
  ].filter(Boolean).join('');
  const s = d.ui.sections;
  const news = d.news || [];
  const latest = isShown('blog') ? posts.slice(0, 3) : [];
  const latestStories = isShown('fiction') ? stories.slice(0, 2) : [];
  const main = `
    <section class="hero">
      <div class="hero-text">
        <p class="eyebrow">${esc(p.headline)}</p>
        <h1>${esc(p.name)}</h1>
        <p class="lead">${esc(p.summary)}</p>
        ${pills ? `<p class="pills">${pills}</p>` : ''}
        ${isShown('cv') || isShown('resume') ? `<p class="cta">${isShown('cv') ? `<a class="btn primary" href="cv.html">${esc(d.ui.viewCv)}</a> ` : ''}${isShown('resume') ? `<a class="btn${isShown('cv') ? '' : ' primary'}" href="resume.html">${esc(d.ui.viewResume)}</a>` : ''}</p>` : ''}
      </div>
      <div class="hero-art"><div class="avatar-wrap">${heroArt(d)}</div></div>
    </section>
    ${p.interests?.length ? section('interests', s.interests, renderInterests(p.interests)) : ''}
    ${news.length ? section('news', s.news, renderNews(news, d)) : ''}
    ${latest.length ? section('latest', s.latestPosts, postCards(latest, d) + `<p class="more"><a href="blog.html">${esc(d.ui.allPosts)} →</a></p>`) : ''}
    ${latestStories.length ? section('latestFiction', s.fiction, postCards(latestStories, d, 'fiction') + `<p class="more"><a href="fiction.html">${esc(d.ui.sections.fiction)} →</a></p>`) : ''}
    ${pubs.length ? section('recent', s.recentPublications, renderPublications(pubs, d) + `<p class="more"><a href="publications.html">${esc(d.ui.allPublications)} →</a></p>`) : ''}
    ${projects.length ? section('selected', s.selectedProjects, renderProjects(projects, d) + `<p class="more"><a href="projects.html">${esc(d.ui.allProjects)} →</a></p>`) : ''}`;
  return layout(d, 'home', d.ui.nav.home, main);
}

// Academic CV = every item whose "views" includes "cv" (or has no "views").
function pageCv(d) {
  const s = d.ui.sections;
  const v = (items) => pick(items, 'cv');
  const awards = v(d.awards), service = v(d.service), skills = v(d.skills);
  const main = `
    ${printBar(d, 'cv')}
    ${docHeader(d)}
    ${section('education', s.education, renderEducation(v(d.education), d))}
    ${section('research', s.research, renderResearch(v(d.research), d))}
    ${section('publications', s.publications, renderPublications(v(d.publications), d))}
    ${section('presentations', s.presentations, renderPresentations(v(d.presentations), d))}
    ${section('teaching', s.teaching, renderTeaching(v(d.teaching)))}
    ${section('experience', s.experience, renderExperience(v(d.experience), d))}
    ${section('projects', s.projects, renderProjects(v(d.projects), d))}
    ${section('awards', s.awards, awards.length ? renderAwards(awards) : '')}
    ${section('service', s.service, service.length ? renderService(service) : '')}
    ${section('skills', s.skills, skills.length ? renderSkills(skills) : '')}`;
  return layout(d, 'cv', d.ui.nav.cv, main, { printable: true });
}

// One-page academic resume = items whose "views" includes "resume".
function pageResume(d) {
  const s = d.ui.sections;
  const v = (items) => pick(items, 'resume');
  const awards = v(d.awards), skills = v(d.skills);
  const main = `
    ${printBar(d, 'resume')}
    ${docHeader(d)}
    ${section('education', s.education, renderEducation(v(d.education), d))}
    ${section('research', s.research, renderResearch(v(d.research), d))}
    ${section('experience', s.experience, renderExperience(v(d.experience), d))}
    ${section('projects', s.projects, renderProjects(v(d.projects), d))}
    ${section('awards', s.awards, awards.length ? renderAwards(awards) : '')}
    ${section('skills', s.skills, skills.length ? renderSkills(skills) : '')}`;
  return layout(d, 'resume', d.ui.nav.resume, main, { printable: true });
}

// Tutoring resume: its own headline + summary (profile.tutor) and items whose "views" includes "tutor".
function pageTutor(d) {
  const s = d.ui.sections;
  const t = d.profile.tutor || {};
  const v = (items) => pick(items, 'tutor');
  const awards = v(d.awards), skills = v(d.skills);
  const main = `
    ${printBar(d, 'tutor')}
    <div class="doc-header">
      <h1>${esc(d.profile.name)}</h1>
      ${t.headline ? `<p class="headline">${esc(t.headline)}</p>` : ''}
      <p class="contact">${contactLine(d)}</p>
    </div>
    ${t.summary ? section('about', s.about, `<p>${esc(t.summary)}</p>`) : ''}
    ${section('skills', s.skills, skills.length ? renderSkills(skills) : '')}
    ${section('teaching', s.tutoring, renderTeaching(v(d.teaching)))}
    ${section('education', s.education, renderEducation(v(d.education).map((e) => ({ ...e, details: [], gpa: '', location: '', field: e.field.split(';')[0] })), d))}
    ${section('awards', s.academicRecord, awards.length ? renderAwards(awards) : '')}`;
  return layout(d, 'tutor', d.ui.nav.tutor, main, { printable: true, unlisted: true });
}

const pagePublications = (d) =>
  layout(d, 'publications', d.ui.nav.publications, `<h1 class="page-title">${esc(d.ui.sections.publications)}</h1>${renderPublications(d.publications || [], d)}`);

const pageProjects = (d) =>
  layout(d, 'projects', d.ui.nav.projects, `<h1 class="page-title">${esc(d.ui.sections.projects)}</h1>${renderProjects(d.projects || [], d)}`);

const pageTools = (d) =>
  layout(d, 'tools', d.tools.title, `<h1 class="page-title">${esc(d.tools.title)}</h1>${renderProjects(d.tools.items || [], d)}`);

function pageBlog(d, posts) {
  const main = `
    <h1 class="page-title">${esc(d.ui.sections.blog)}</h1>
    <p class="lead muted">${esc(d.ui.blogIntro)}</p>
    ${posts.length ? postCards(posts, d) : `<p class="muted">${esc(d.ui.noPosts)}</p>`}`;
  return layout(d, 'blog', d.ui.nav.blog, main, { description: d.ui.blogIntro });
}

const COLL = {
  blog: { page: 'blog', back: 'backToBlog', file: 'blog.html' },
  fiction: { page: 'fiction', back: 'backToFiction', file: 'fiction.html' },
};

function readMinutes(body, lang) {
  const text = String(body || '').replace(/\s+/g, ' ');
  const n = lang === 'zh' ? Math.ceil(text.replace(/\s/g, '').length / 450) : Math.ceil(text.split(' ').length / 220);
  return Math.max(1, n);
}
const chapterLabel = (d, n) => d.ui.chapterFmt.replace('{n}', n);

function pageFiction(d, stories) {
  const blocks = [];
  const bySeries = new Map();
  for (const st of stories) {
    if (!st.series) { blocks.push({ date: st.date, solo: st }); continue; }
    if (!bySeries.has(st.series)) { const b = { date: st.date, series: st.series, items: [] }; bySeries.set(st.series, b); blocks.push(b); }
    const b = bySeries.get(st.series);
    b.items.push(st);
    if (st.date > b.date) b.date = st.date;
  }
  blocks.sort((a, b) => b.date.localeCompare(a.date));
  const solos = blocks.filter((b) => b.solo).map((b) => b.solo);
  const series = blocks.filter((b) => b.series).map((b) => {
    const items = [...b.items].sort((x, y) => (x.chapter || 0) - (y.chapter || 0) || x.date.localeCompare(y.date));
    const total = items.reduce((n, x) => n + readMinutes(x.body, d.lang), 0);
    return `<section class="work reveal">
      <h2>${esc(b.series)}</h2>
      <p class="muted">${items.length} · ${esc(d.ui.readMin.replace('{n}', total))}</p>
      <ol class="chapters">${items.map((x) => `<li><span class="ch-n">${x.chapter ? esc(chapterLabel(d, x.chapter)) : ''}</span>
        <div><a href="fiction/${x.slug}.html">${esc(x.title)}</a>${x.draft ? ` <span class="badge">${esc(d.ui.draft)}</span>` : ''}
        ${x.summary ? `<p class="muted">${esc(x.summary)}</p>` : ''}</div></li>`).join('')}</ol>
    </section>`;
  }).join('');
  const main = `
    <h1 class="page-title">${esc(d.ui.sections.fiction)}</h1>
    <p class="lead muted">${esc(d.ui.fictionIntro)}</p>
    ${stories.length ? '' : `<p class="muted">${esc(d.ui.noStories)}</p>`}
    ${series}
    ${solos.length ? `<section class="reveal"><h2>${esc(d.ui.standalone)}</h2>${postCards(solos, d, 'fiction')}</section>` : ''}`;
  return layout(d, 'fiction', d.ui.nav.fiction, main, { description: d.ui.fictionIntro });
}

function pagePost(d, post, coll = 'blog', siblings = []) {
  const c = COLL[coll];
  const html = renderMarkdown(post.body, { rootPrefix: '../../' }); // "/x.png" in a post -> ../../x.png
  const back = `<a href="../${c.file}">${esc(d.ui[c.back])}</a>`;
  let chapterNav = '';
  if (coll === 'fiction' && post.series) {
    const chain = siblings.filter((x) => x.series === post.series).sort((x, y) => (x.chapter || 0) - (y.chapter || 0) || x.date.localeCompare(y.date));
    const i = chain.findIndex((x) => x.slug === post.slug);
    const prev = chain[i - 1], next = chain[i + 1];
    chapterNav = `<nav class="chapter-nav no-print">${prev ? `<a href="${prev.slug}.html">${esc(d.ui.prevChapter)}<small>${esc(prev.title)}</small></a>` : '<span></span>'}${next ? `<a class="next" href="${next.slug}.html">${esc(d.ui.nextChapter)}<small>${esc(next.title)}</small></a>` : '<span></span>'}</nav>`;
  }
  const kicker = coll === 'fiction' && post.series ? `<p class="kicker">${esc(post.series)}${post.chapter ? ` · ${esc(chapterLabel(d, post.chapter))}` : ''}</p>` : '';
  const main = `
    <div class="progress no-print" aria-hidden="true"></div>
    <article class="post">
      <p class="back">${back}</p>
      ${kicker}
      <h1 class="post-title">${esc(post.title)}${post.draft ? ` <span class="badge">${esc(d.ui.draft)}</span>` : ''}</h1>
      <p class="post-meta">${post.date ? `<time>${fmtDate(post.date, d.lang)}</time>` : ''}${coll === 'fiction' ? `<span>${esc(d.ui.readMin.replace('{n}', readMinutes(post.body, d.lang)))}</span>` : ''} ${tagList(post.tags)}</p>
      <div class="prose${coll === 'fiction' ? ' fiction' : ''}">${html}</div>
      ${chapterNav}
      <p class="back end">${back}</p>
    </article>`;
  return layout(d, c.page, post.title, main, {
    depth: 1, otherFile: c.file, noAlternates: true, unlisted: post.draft,
    description: post.summary || excerpt(post.body, 150),
  });
}

const BUILDERS = { cv: pageCv, resume: pageResume, tutor: pageTutor, publications: pagePublications, projects: pageProjects, tools: pageTools };

// Site root: send visitors to the language that matches their browser.
const rootRedirect = (names) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(names.en)}</title>
  <link rel="alternate" hreflang="en" href="en/index.html">
  <link rel="alternate" hreflang="zh-Hant" href="zh/index.html">
  <script>
    var zh = (navigator.language || '').toLowerCase().indexOf('zh') === 0;
    location.replace((zh ? 'zh' : '${DEFAULT_LANG}') + '/index.html');
  </script>
  <style>body{font-family:system-ui,sans-serif;max-width:30rem;margin:4rem auto;padding:0 1rem}</style>
</head>
<body>
  <p><a href="en/index.html">English</a> · <a href="zh/index.html">繁體中文</a></p>
</body>
</html>
`;

/* ---------- blog posts: posts/<lang>/<slug>.md ---------- */

async function loadPosts(lang, warnings, coll = 'posts') {
  const dir = path.join(ROOT, coll, lang);
  let files = [];
  try { files = (await readdir(dir)).filter((f) => f.endsWith('.md')); } catch { /* no posts folder yet */ }
  const posts = [];
  for (const f of files) {
    const slug = f.slice(0, -3);
    if (!SLUG_RE.test(slug)) { warnings.push(`${coll}/${lang}/${f}: file name must be lowercase letters, digits and "-" only; skipped`); continue; }
    const { meta, body } = parseFrontMatter(await readFile(path.join(dir, f), 'utf8'));
    const draft = String(meta.draft).toLowerCase() === 'true';
    if (draft && !DRAFTS) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(meta.date || '') ? meta.date : '';
    if (!date) warnings.push(`${coll}/${lang}/${f}: "date" should look like 2026-12-31`);
    posts.push({
      slug, draft, date, body,
      title: meta.title || slug,
      summary: meta.summary || '',
      series: meta.series || '',
      chapter: Number(meta.chapter) || 0,
      tags: (meta.tags || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean),
    });
  }
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
  return posts;
}

/* ---------- sanity check: both languages should have the same shape ---------- */

function checkParity(data) {
  const [a, b] = LANGS;
  const warnings = [];
  const keys = [...Object.keys(data[a]), ...Object.keys(data[a].profile || {}).map((k) => `profile.${k}`)];
  for (const key of keys) {
    if (key.startsWith('_')) continue;
    const get = (o) => key.split('.').reduce((x, k) => x?.[k], o);
    const A = get(data[a]), B = get(data[b]);
    if (B === undefined) warnings.push(`"${key}" exists in ${a}.json but not in ${b}.json`);
    else if (Array.isArray(A) && A.length !== B.length) warnings.push(`"${key}" has ${A.length} items in ${a}.json but ${B.length} in ${b}.json`);
  }
  return warnings;
}

/* ---------- main ---------- */

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function main() {
  const data = {};
  for (const lang of LANGS) {
    const file = path.join(ROOT, 'data', `${lang}.json`);
    try {
      data[lang] = JSON.parse(await readFile(file, 'utf8'));
    } catch (err) {
      console.error(`✖ Could not read data/${lang}.json: ${err.message}`);
      process.exit(1);
    }
  }

  // data/tools.json = small web tools shown on their own page (files live in public/tools/)
  try {
    const tools = JSON.parse(await readFile(path.join(ROOT, 'data', 'tools.json'), 'utf8'));
    for (const lang of LANGS) {
      data[lang].tools = tools[lang];
      data[lang].ui.nav.tools = tools[lang].title;
    }
  } catch { /* optional */ }

  const warnings = [];
  const posts = {}, fiction = {};
  for (const lang of LANGS) { posts[lang] = await loadPosts(lang, warnings); fiction[lang] = await loadPosts(lang, warnings, 'fiction'); }

  let site = {};
  try { site = JSON.parse(await readFile(path.join(ROOT, 'data', 'site.json'), 'utf8')); } catch { /* optional */ }
  MODE = {};
  for (const k of ALL_PAGES) {
    const v = site.pages?.[k];
    MODE[k] = ['show', 'unlisted', 'hide'].includes(v) ? v : DEFAULT_MODE[k] || 'show';
  }
  MODE.home = 'show'; // the home page can't be hidden
  THEME = site.theme || {};

  const hasItems = (key) => LANGS.some((l) => data[l][key]?.length);
  const hasPosts = LANGS.some((l) => posts[l].length);
  const hasStories = LANGS.some((l) => fiction[l].length);
  PAGES = ALL_PAGES.filter((p) => MODE[p] !== 'hide' && (p === 'blog' ? hasPosts : p === 'fiction' ? hasStories : p === 'tools' ? LANGS.every((l) => data[l].tools?.items?.length) : ['publications', 'projects'].includes(p) ? hasItems(p) : true));

  await rm(DIST, { recursive: true, force: true });
  await mkdir(path.join(DIST, 'assets'), { recursive: true });
  await cp(path.join(ROOT, 'src', 'style.css'), path.join(DIST, 'assets', 'style.css'));
  await writeFile(path.join(DIST, 'assets', 'theme.css'), themeCss(THEME));
  if (await exists(path.join(ROOT, 'public'))) await cp(path.join(ROOT, 'public'), DIST, { recursive: true });

  let count = 0;
  for (const lang of LANGS) {
    const d = data[lang];
    await mkdir(path.join(DIST, lang), { recursive: true });
    for (const page of PAGES) {
      const html = page === 'home' ? pageHome(d, posts[lang], fiction[lang]) : page === 'blog' ? pageBlog(d, posts[lang]) : page === 'fiction' ? pageFiction(d, fiction[lang]) : BUILDERS[page](d);
      await writeFile(path.join(DIST, lang, FILE[page]), html);
      count++;
    }
    for (const [coll, items] of [['blog', posts[lang]], ['fiction', fiction[lang]]]) {
      if (!PAGES.includes(coll) || !items.length) continue;
      await mkdir(path.join(DIST, lang, coll), { recursive: true });
      for (const post of items) {
        await writeFile(path.join(DIST, lang, coll, `${post.slug}.html`), pagePost(d, post, coll, items));
        count++;
      }
    }
  }
  await writeFile(path.join(DIST, 'index.html'), rootRedirect({ en: data.en.ui.siteTitle }));
  await writeFile(path.join(DIST, '.nojekyll'), ''); // tell GitHub Pages: serve files as-is

  warnings.push(...checkParity(data));
  warnings.forEach((w) => console.warn(`⚠ ${w}`));
  const draftCount = LANGS.reduce((n, l) => n + [...posts[l], ...fiction[l]].filter((p) => p.draft).length, 0);
  console.log(`✔ Built ${count} pages into dist/` + (draftCount ? ` (incl. ${draftCount} draft post(s))` : '') + (warnings.length ? ` (${warnings.length} warning(s))` : ''));
}

main();
