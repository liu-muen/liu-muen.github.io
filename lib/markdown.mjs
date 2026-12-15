// lib/markdown.mjs — tiny, safe Markdown renderer + post front matter. Zero dependencies.
// Used by BOTH build.mjs (the real site) and scripts/admin.mjs (editor preview), so what you
// see in the editor is what gets published.
//
// Supported: # headings (rendered one level lower, since the post title is the page's h1),
// paragraphs, **bold**, *italic*, ~~strike~~, `code`, ``` fenced code ```, [links](url),
// ![images](url), > quotes, - / 1. lists (nestable), --- rules.
// Raw HTML is NOT allowed: all text is escaped, so a post can never inject markup or scripts.

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Returns an HTML-escaped, safe URL or '' if the URL is not allowed.
function cleanUrl(raw, rootPrefix) {
  const u = unesc(raw).trim();
  if (/^(https?:\/\/|mailto:)/i.test(u)) return escHtml(u);
  if (u.startsWith('//')) return '';
  if (u.startsWith('/')) return escHtml(rootPrefix + u.slice(1)); // "/blog-images/a.png" -> works from any page depth
  if (/^(\.{1,2}\/|#|[\w-]+\/)/.test(u)) return escHtml(u);
  return '';
}

function inline(text, o) {
  const stash = [];
  const keep = (html) => { stash.push(html); return `\u0001${stash.length - 1}\u0001`; };

  let s = text.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${escHtml(c)}</code>`));
  s = escHtml(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;.*?&quot;)?\)/g, (m, alt, url) => {
    const u = cleanUrl(url, o.rootPrefix);
    return u ? keep(`<img src="${u}" alt="${alt}" loading="lazy">`) : m;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;.*?&quot;)?\)/g, (m, label, url) => {
    const u = cleanUrl(url, o.rootPrefix);
    if (!u) return m;
    const ext = /^https?:/i.test(unesc(url)) ? ' rel="noopener" target="_blank"' : '';
    return `${keep(`<a href="${u}"${ext}>`)}${label}</a>`;
  });
  s = s
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w])__(.+?)__(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)(?<!\s)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?!\s)(.+?)(?<!\s)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, n) => stash[Number(n)]);
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE_RE = /^```\s*([\w+-]*)\s*$/;
const HEAD_RE = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const isBlank = (l) => !l.trim();
const leading = (l) => /^ */.exec(l)[0].length;
const startsBlock = (l) => FENCE_RE.test(l) || HEAD_RE.test(l) || HR_RE.test(l) || /^>\s?/.test(l) || LIST_RE.test(l);

function parseList(lines, start, o) {
  const first = LIST_RE.exec(lines[start]);
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = LIST_RE.exec(lines[i]);
    if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) break;
    let head = m[3];
    i++;
    // wrapped continuation lines of the same paragraph
    while (i < lines.length && !isBlank(lines[i]) && leading(lines[i]) > indent && !LIST_RE.test(lines[i])) head += '\n' + lines[i++].trim();
    // nested content: lines indented deeper than this item
    const rest = [];
    while (i < lines.length) {
      const l = lines[i];
      if (isBlank(l)) {
        if (i + 1 < lines.length && !isBlank(lines[i + 1]) && leading(lines[i + 1]) > indent) { rest.push(''); i++; continue; }
        break;
      }
      if (leading(l) <= indent) break;
      rest.push(l.replace(new RegExp(`^ {1,${indent + 2}}`), ''));
      i++;
    }
    items.push(`<li>${inline(head, o)}${rest.length ? blocks(rest, o) : ''}</li>`);
  }
  const tag = ordered ? 'ol' : 'ul';
  return { html: `<${tag}>${items.join('')}</${tag}>`, next: i };
}

function blocks(lines, o) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }

    let m = FENCE_RE.exec(line);
    if (m) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code${m[1] ? ` class="language-${escHtml(m[1])}"` : ''}>${escHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }
    m = HEAD_RE.exec(line);
    if (m) {
      const lvl = Math.min(6, m[1].length + 1);
      out.push(`<h${lvl}>${inline(m[2], o)}</h${lvl}>`);
      i++;
      continue;
    }
    if (HR_RE.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${blocks(buf, o)}</blockquote>`);
      continue;
    }
    if (LIST_RE.test(line)) {
      const r = parseList(lines, i, o);
      out.push(r.html);
      i = r.next;
      continue;
    }
    const buf = [];
    while (i < lines.length && !isBlank(lines[i]) && (buf.length === 0 || !startsBlock(lines[i]))) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join('\n'), o)}</p>`);
  }
  return out.join('\n');
}

export function renderMarkdown(src, { rootPrefix = '' } = {}) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n');
  return blocks(lines, { rootPrefix });
}

// Plain-text excerpt for post lists.
export function excerpt(md, max = 140) {
  const text = String(md ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*+\d.)\s]+/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join('') + '…' : text;
}

/* ---------- post files: "---\nkey: value\n---\nbody" ---------- */

export function parseFrontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(String(text ?? ''));
  if (!m) return { meta: {}, body: String(text ?? '') };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: m[2] };
}

export function serializePost(meta, body) {
  const one = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
  const tags = Array.isArray(meta.tags) ? meta.tags.join(', ') : meta.tags;
  return [
    '---',
    `title: ${one(meta.title)}`,
    `date: ${one(meta.date)}`,
    `tags: ${one(tags)}`,
    `summary: ${one(meta.summary)}`,
    `draft: ${meta.draft ? 'true' : 'false'}`,
    ...(one(meta.series) ? [`series: ${one(meta.series)}`] : []),
    ...(one(meta.chapter) ? [`chapter: ${one(meta.chapter)}`] : []),
    '---',
    '',
    String(body ?? '').replace(/\r\n?/g, '\n').trimEnd(),
    '',
  ].join('\n');
}
