# haute-couture

**GitHub Pages:** https://wenhuizhang.github.io/haute-couture/

# FORM / STYLE — 私人订制

A multilingual static tailoring atlas, brand comparator and in-browser fitting studio.  
多语言身形图鉴、二十品牌比较、纸样设计与本地试衣工具。

## Quick start

```bash
npm run build    # generate dist/ from src/
npm test         # geometry, content, and 50-locale checks
npm start        # http://localhost:8080
```

No runtime dependencies beyond Node 18+ (build and tests) and Python 3 (local static server). No analytics, external fonts, API keys, or photo uploads. All page links are relative.

**GitHub Pages (pick one):**

1. **GitHub Actions (recommended)** — [Settings → Pages](https://github.com/wenhuizhang/haute-couture/settings/pages): **Build and deployment → Source → GitHub Actions**. Each push to `main` runs [`.github/workflows/pages.yml`](.github/workflows/pages.yml) (`npm run check`, then publish fresh `dist/`). After enabling, re-run the latest failed workflow or push again.

2. **Branch `/dist`** — Same settings page: **Source → Deploy from branch → Branch `main` → Folder `/dist`**. Uses the `dist/` already in the repo (run `npm run build` locally before you commit if you change sources).

Site URL: **https://wenhuizhang.github.io/haute-couture/** (project pages; relative links work under this path.)

## Repository layout

| Path | Role |
|------|------|
| `src/data/` | Editorial source data (atlas, houses, languages, technical copy) |
| `src/client/` | Application logic and styles (`app.js`, `studio.js`, `i18n.js`, …) |
| `src/template.html` | Shared HTML shell for all pages |
| `assets/images/` | Illustrations and Chinese posters (copied into `dist/` on build) |
| `scripts/build.mjs` | Assembles `dist/content.js`, `dist/languages.js`, HTML, and assets |
| `dist/` | **Build output** — deploy this directory |
| `test.cjs` | Regression tests run against `dist/` |

Edit copy in `src/data/`, UI in `src/client/`, then `npm run check` before committing.

## Studio

Use a single full-length frontal JPEG, PNG or WebP under 20 MB on a plain contrasting backdrop. A row-by-row background difference heuristic proposes three lines. Drag endpoints to refine the lines. Five relative outlines are suggested; petite, tall and full-curve profiles can be selected separately. No biometric identification, height or circumference inference. Clothing, light and posture affect results. Classification thresholds are editorial heuristics without population validation. A language switch clears the photo and transfers form values through sessionStorage for one reload.

输入实测值后绘制松紧腰半圆裙或全圆裙。裙口为腰臀围较大者加穿脱松量。两片净样加腰头，无缝份。打印验证五厘米方框，试做坯布样衣后再裁正式面料。  
The opening equals max(waist, hip) plus pull-on ease. Two 90 or 180 degree sectors give radius opening / π or opening / (2π). SVG at physical scale, no allowances. Check 5 cm calibration square and fit a toile before cutting. Other garments have adjustment diagrams only. Poster originals are Chinese; corresponding editorial entries are bilingual.

## Generated bundles

- `dist/content.js` — profiles, houses, notes (from `src/data/*.json` / `*.txt`)
- `dist/languages.js` — fifty UI locales
- `dist/technical.js` — extended translations (six locales)
- `dist/studio.js` — silhouette estimation, skirt SVG
- `dist/fig.js` — schematic alteration diagrams
- `dist/app.js`, `dist/style.css` — layout and navigation

Independent educational project. No affiliation with featured houses.

## Languages

Use the header menu or pass `?lang=fr`, `ja`, `ru`, `ko`, `ug`, or `yue`. The 50 options include Mandarin Chinese and English. UI labels, eight profiles and studio controls use local dictionaries. The six named locales have additional translated technical summaries. Remaining long-form copy can fall back to English. Original poster images are in Chinese.

Clicking the optional Google detail translation control requests translation of predefined editorial strings only and caches the result locally. Third-party availability and machine translation quality vary. No image or form data is included. The fitting room clears photos on a language switch. Numeric settings transfer via sessionStorage.