// build.mjs — static site generator, zero dependencies (Node >= 18).
//
// Pipeline:  data/<lang>.json  ──►  HTML templates (below)  ──►  dist/<lang>/*.html
//
// Concept: your CONTENT lives in data/*.json. The LOOK lives in src/style.css.
// This file is the glue that turns content into pages. You rarely need to edit it.

import { readFile, writeFile, mkdir, rm, cp, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const LANGS = ['en', 'zh'];
const DEFAULT_LANG = 'en';
const ALL_PAGES = ['home', 'cv', 'resume', 'publications', 'projects'];
// Pages actually built. Publications / Projects are skipped while both languages have no items.
let PAGES = ALL_PAGES;
const FILE = { home: 'index.html', cv: 'cv.html', resume: 'resume.html', publications: 'publications.html', projects: 'projects.html' };

/* ---------- small helpers ---------- */

// Escape text so content can never break the HTML (or inject markup).
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only allow safe link schemes.
const safeUrl = (u) => (/^(https?:|mailto:|\.{0,2}\/|[\w-]+(\/|\.))/i.test(u || '') && !/^javascript:/i.test(u) ? esc(u) : '');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(v, lang) {
  if (!v) return '';
  const m = /^(\d{4})(?:-(\d{2}))?$/.exec(v);
  if (!m) return esc(v);
  const [, y, mo] = m;
  if (!mo) return y;
  return lang === 'zh' ? `${y}年${Number(mo)}月` : `${MONTHS[Number(mo) - 1]} ${y}`;
}
function fmtRange(start, end, d) {
  const a = fmtDate(start, d.lang);
  const b = end === null || end === undefined || end === '' ? esc(d.ui.present) : fmtDate(end, d.lang);
  return a ? `${a} – ${b}` : b;
}

const list = (items) => (items?.length ? `<ul>${items.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');
const link = (url, label) => (safeUrl(url) ? `<a href="${safeUrl(url)}" rel="noopener">${esc(label)}</a>` : '');
const pick = (items, onlyResume) => (onlyResume ? (items || []).filter((i) => i.resume) : items || []);

/* ---------- building blocks (args are raw data; output is safe HTML) ---------- */

const section = (id, title, body) => (body ? `<section id="${id}"><h2>${esc(title)}</h2>${body}</section>` : '');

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

function layout(d, page, title, main, { printable = false } = {}) {
  const other = LANGS.find((l) => l !== d.lang);
  const nav = PAGES.map(
    (k) => `<a href="${FILE[k]}"${k === page ? ' aria-current="page"' : ''}>${esc(d.ui.nav[k])}</a>`
  ).join('');
  const alternates = LANGS.map((l) => `<link rel="alternate" hreflang="${l === 'zh' ? 'zh-Hant' : l}" href="../${l}/${FILE[page]}">`).join('\n  ');
  return `<!doctype html>
<html lang="${esc(d.htmlLang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} · ${esc(d.profile.name)}</title>
  <meta name="description" content="${esc(d.profile.headline)}">
  ${alternates}
  <link rel="stylesheet" href="../assets/style.css">
</head>
<body class="page-${page}">
  <header class="site-header no-print">
    <a class="brand" href="index.html">${esc(d.profile.name)}</a>
    <nav>${nav}</nav>
    <a class="lang" href="../${other}/${FILE[page]}" hreflang="${other === 'zh' ? 'zh-Hant' : other}" lang="${other === 'zh' ? 'zh-Hant' : other}">${esc(d.ui.switchLang)}</a>
  </header>
  <main class="${printable ? 'paper' : ''}">
    ${main}
  </main>
  <footer class="site-footer no-print">
    <span>${esc(d.ui.updated)}: ${fmtDate(d.profile.updated, d.lang)}</span>
    <span>${esc(d.ui.footer)}</span>
  </footer>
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

function pageHome(d) {
  const projects = pick(d.projects, true);
  const pubs = (d.publications || []).slice(0, 3);
  const main = `
    <section class="hero">
      <h1>${esc(d.profile.name)}</h1>
      <p class="headline">${esc(d.profile.headline)}</p>
      <p>${esc(d.profile.summary)}</p>
      <p class="contact">${contactLine(d)}</p>
      <p class="cta"><a class="btn primary" href="cv.html">${esc(d.ui.viewCv)}</a> <a class="btn" href="resume.html">${esc(d.ui.viewResume)}</a></p>
    </section>
    ${pubs.length ? section('recent', d.ui.sections.recentPublications, renderPublications(pubs, d) + `<p><a href="publications.html">${esc(d.ui.allPublications)} →</a></p>`) : ''}
    ${projects.length ? section('selected', d.ui.sections.selectedProjects, renderProjects(projects, d) + `<p><a href="projects.html">${esc(d.ui.allProjects)} →</a></p>`) : ''}`;
  return layout(d, 'home', d.ui.nav.home, main);
}

function pageCv(d) {
  const s = d.ui.sections;
  const main = `
    ${printBar(d, 'cv')}
    ${docHeader(d)}
    ${section('education', s.education, renderEducation(d.education || [], d))}
    ${section('research', s.research, renderResearch(d.research || [], d))}
    ${section('publications', s.publications, renderPublications(d.publications || [], d))}
    ${section('presentations', s.presentations, renderPresentations(d.presentations || [], d))}
    ${section('teaching', s.teaching, renderTeaching(d.teaching || []))}
    ${section('experience', s.experience, renderExperience(d.experience || [], d))}
    ${section('projects', s.projects, renderProjects(d.projects || [], d))}
    ${section('awards', s.awards, d.awards?.length ? renderAwards(d.awards) : '')}
    ${section('service', s.service, d.service?.length ? renderService(d.service) : '')}
    ${section('skills', s.skills, d.skills?.length ? renderSkills(d.skills) : '')}`;
  return layout(d, 'cv', d.ui.nav.cv, main, { printable: true });
}

// One-page resume = same data, filtered to items marked "resume": true.
function pageResume(d) {
  const s = d.ui.sections;
  const awards = pick(d.awards, true);
  const main = `
    ${printBar(d, 'resume')}
    ${docHeader(d)}
    ${section('education', s.education, renderEducation(pick(d.education, true), d))}
    ${section('research', s.research, renderResearch(pick(d.research, true), d))}
    ${section('experience', s.experience, renderExperience(pick(d.experience, true), d))}
    ${section('projects', s.projects, renderProjects(pick(d.projects, true), d))}
    ${section('awards', s.awards, awards.length ? renderAwards(awards) : '')}
    ${section('skills', s.skills, d.skills?.length ? renderSkills(d.skills) : '')}`;
  return layout(d, 'resume', d.ui.nav.resume, main, { printable: true });
}

const pagePublications = (d) =>
  layout(d, 'publications', d.ui.nav.publications, `<h1>${esc(d.ui.sections.publications)}</h1>${renderPublications(d.publications || [], d)}`);

const pageProjects = (d) =>
  layout(d, 'projects', d.ui.nav.projects, `<h1>${esc(d.ui.sections.projects)}</h1>${renderProjects(d.projects || [], d)}`);

const BUILDERS = { home: pageHome, cv: pageCv, resume: pageResume, publications: pagePublications, projects: pageProjects };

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

/* ---------- sanity check: both languages should have the same shape ---------- */

function checkParity(data) {
  const [a, b] = LANGS;
  const warnings = [];
  for (const key of Object.keys(data[a])) {
    if (key.startsWith('_')) continue;
    if (!(key in data[b])) warnings.push(`"${key}" exists in ${a}.json but not in ${b}.json`);
    else if (Array.isArray(data[a][key]) && data[a][key].length !== data[b][key].length)
      warnings.push(`"${key}" has ${data[a][key].length} items in ${a}.json but ${data[b][key].length} in ${b}.json`);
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

  const hasItems = (key) => LANGS.some((l) => data[l][key]?.length);
  PAGES = ALL_PAGES.filter((p) => !['publications', 'projects'].includes(p) || hasItems(p));

  await rm(DIST, { recursive: true, force: true });
  await mkdir(path.join(DIST, 'assets'), { recursive: true });
  await cp(path.join(ROOT, 'src', 'style.css'), path.join(DIST, 'assets', 'style.css'));
  if (await exists(path.join(ROOT, 'public'))) await cp(path.join(ROOT, 'public'), DIST, { recursive: true });

  for (const lang of LANGS) {
    await mkdir(path.join(DIST, lang), { recursive: true });
    for (const page of PAGES) {
      await writeFile(path.join(DIST, lang, FILE[page]), BUILDERS[page](data[lang]));
    }
  }
  await writeFile(path.join(DIST, 'index.html'), rootRedirect({ en: data.en.ui.siteTitle }));
  await writeFile(path.join(DIST, '.nojekyll'), ''); // tell GitHub Pages: serve files as-is

  const warnings = checkParity(data);
  warnings.forEach((w) => console.warn(`⚠ ${w}`));
  console.log(`✔ Built ${LANGS.length * PAGES.length} pages into dist/` + (warnings.length ? ` (${warnings.length} warning(s))` : ''));
}

main();
