# haute-couture

# FORM / STYLE — 私人订制

**正式访问地址（无自定义 DNS，仅用 GitHub Pages 项目页）：**  
https://wenhuizhang.github.io/haute-couture/

A multilingual static tailoring atlas, brand comparator and in-browser fitting studio.  
多语言身形图鉴、二十品牌比较、纸样设计与本地试衣工具。

## Quick start

```bash
npm run build    # generate dist/ from src/
npm test         # geometry, content, and 50-locale checks
npm start        # http://localhost:8080
```

No runtime dependencies beyond Node 18+ (build and tests) and Python 3 (local static server). No analytics, external fonts, API keys, or photo uploads. All page links are relative.

## Deploy (GitHub Pages · 方案一)

- **线上 URL：** https://wenhuizhang.github.io/haute-couture/（未绑定独立域名，不配置 CNAME / DNS）
- **Source：** [Settings → Pages](https://github.com/wenhuizhang/haute-couture/settings/pages) → **Build and deployment → GitHub Actions**（已启用）
- **流程：** 推送到 `main` 触发 [`.github/workflows/pages.yml`](.github/workflows/pages.yml)：`npm run check`（`build` + `test`）→ 上传并发布 **`dist/`**
- **本地：** `dist/` 不纳入版本库，改 `src/` 后先 `npm run check`，再 push；PR 由 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 跑同样检查

站内为相对链接，路径前缀 `/haute-couture/` 由 GitHub 项目页自动提供，无需 `<base>`。

### 若打开 `haute-couture.com` 出现 Cloudflare Error 1001

本仓库**没有**配置该域名，也没有 `CNAME` 文件。站点只在 **https://wenhuizhang.github.io/haute-couture/** 发布。  
`haute-couture.com` 若在 Cloudflare 开户但未添加有效 DNS（或未把 NS 指到注册商要求的地址），会出现 **DNS resolution error**。请改用上面的 GitHub 链接；若暂时不用自有域名，可在 Cloudflare 暂停站点或补全 DNS 后再在 [Pages 设置](https://github.com/wenhuizhang/haute-couture/settings/pages) 里填 Custom domain。

## Repository layout

| Path | Role |
|------|------|
| `src/data/` | Editorial source data (atlas, houses, languages, technical copy) |
| `src/client/` | Application logic and styles (`app.js`, `studio.js`, `i18n.js`, …) |
| `src/template.html` | Shared HTML shell for all pages |
| `assets/images/` | Illustrations and Chinese posters (copied into `dist/` on build) |
| `scripts/build.mjs` | Assembles `dist/content.js`, `dist/languages.js`, HTML, and assets |
| `dist/` | **Build output**（`npm run build`，仅本地或 CI；GitHub Actions 发布） |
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