# Academic CV Website · 學術個人網站

Bilingual (English / 繁體中文) personal website + academic CV + one-page resume.
Content lives in JSON; a zero-dependency Node script builds static HTML. Works on GitHub Pages.

雙語個人網站,內含學術履歷(CV)與一頁履歷(Resume)。內容放在 JSON,由無外部套件的 Node 腳本產生靜態網頁,可直接部署到 GitHub Pages。

> **完整教學請讀 [GUIDE.zh.md](GUIDE.zh.md)**(觀念、流程、部署、維護)。

## Quick start

Requires [Node.js](https://nodejs.org) 18+ (no `npm install` needed).

```bash
npm run dev      # build + preview at http://localhost:4173 (rebuilds on save)
npm run build    # build once into dist/
npm run admin    # visual editor for data/*.json at http://localhost:4174
                 # (macOS: or just double-click 開啟編輯器.command)
```

## Where things are

| Path | What it is | Edit it? |
|---|---|---|
| `data/en.json`, `data/zh.json` | **Your content** (sample data now) | ✅ yes, always |
| `src/style.css` | Colors, fonts, print layout | sometimes |
| `public/` | Files copied as-is (PDFs, photo) → create it when needed | ✅ |
| `posts/<lang>/*.md` | **Blog posts** (Markdown, `draft: true` = not published) | ✅ |
| `build.mjs` | Turns data into pages | rarely |
| `.github/workflows/deploy.yml` | Auto-deploy to GitHub Pages | no |
| `dist/` | Generated output | never (git-ignored) |

## Pages produced

`/en/` and `/zh/`, each with: Home, CV, Resume, Blog, Publications, Projects (Blog / Publications / Projects appear once you add content). An unlisted Tutoring Resume lives at `tutor.html`. The language button on every page jumps to the same page in the other language.
