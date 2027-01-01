# haute-couture

# Haute Couture — 私人订制

**正式访问地址（无自定义 DNS，仅用 GitHub Pages 项目页）：**  
https://wenhuizhang.github.io/haute-couture/

A multilingual static tailoring atlas, in-browser fitting studio, textile library, color atelier and brand comparator.
多语言身形图鉴、二十品牌比较、纸样设计与本地试衣工具。

## Quick start

```bash
npm run build    # generate dist/ from src/
npm test         # geometry, content, and 50-locale checks
npm start        # http://localhost:8080
```

Build dependencies are installed with `npm install`; Python 3 is used only for the local static server. The deployed app has no backend, analytics, external fonts, API keys, or photo upload endpoint. MediaPipe, Three.js, FreeSewing, WASM and model assets are bundled and served from the same GitHub Pages origin.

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
| `src/client/scan-core.js` | Pure silhouette, calibration, measurement and classification functions |
| `src/client/drape-core.js` | Pure 3D fitting engine: parametric body, garments, cloth solver, fit report, flat pattern, OBJ export |
| `src/scan/` | Bundled local MediaPipe, Three.js and FreeSewing workbench; `drape-studio.js` is the 3D fitting interface |
| `assets/models/` | Self-hosted pose model; MediaPipe WASM is copied from npm |
| `src/template.html` | Shared HTML shell for all pages |
| `assets/images/` | Illustrations, Chinese posters and the `turn-N.webp` turntable sprites (copied into `dist/` on build) |
| `assets/turnaround/` | Source sheets showing each figure from the side and back |
| `scripts/turntable.mjs` | Cuts and aligns the sheets into 8-view sprites; run by hand after changing a sheet |
| `scripts/build.mjs` | Assembles `dist/content.js`, `dist/languages.js`, HTML, and assets |
| `dist/` | **Build output**（`npm run build`，仅本地或 CI；GitHub Actions 发布） |
| `test.cjs` | Regression tests run against `dist/` |

Edit copy in `src/data/`, UI in `src/client/`, then `npm run check` before committing.

## Studio

The local workbench accepts 3–6 full-length JPEG, PNG or WebP photos: front, right side and back are required; left and 45° views are optional. Enter measured height and include A4 paper at the same depth as the body. MediaPipe checks framing and pose; a worker extracts silhouettes, combines front width and side depth, and estimates measurements with confidence ranges. A Three.js parametric avatar visualises the result. Photos stay in memory, EXIF is discarded by Canvas decoding, and nothing is uploaded or persisted.

这是 **Beta 估算工具，不是专业人体扫描仪**。衣物、镜头、姿势和标定会造成数厘米误差。胸、腰、臀、肩宽和后腰节长必须由用户确认，所有纸样都应先制作坯布样衣。

The pattern interface provides circle/A-line/pencil skirts, a bodice block, basic dress, trouser block, unlined jacket and basic coat. FreeSewing powers the circle skirt, pencil skirt, bodice and trouser adapters; additional base blocks use local geometry. Output includes 1:1 SVG, A4/Letter tiled printing and measurement JSON.

### 3D virtual fitting · 3D 虚拟试衣

The second tab of the fitting room (`studio.html?tool=3d`) is a small cloth-simulation studio in the spirit of 3D garment software. Everything runs in the browser; nothing is uploaded or stored.

- **Avatar 人台** — eight body presets or sliders for height, bust, underbust, waist, hips and shoulder width; photo measurements can be sent over with “Try garments on in 3D”.
- **Garment 服装** — full and half circle, A-line and pencil skirts, bodice, dress, trousers, jacket and coat; made to measure or a ready-made size XS–XXL; ease, length and flare.
- **Simulation 模拟** — the garment is cut in 3D, then falls under gravity and collides with the avatar (XPBD particles with stretch, shear, bending and tether constraints). Drag the cloth to pull it; the wind button keeps it moving.
- **Fabric 面料** — nine presets (silk, wool, tweed, linen, velvet, organza, denim, leather, jersey) with weight, stiffness and stretch sliders.
- **Fit 合体度** — strain map (how far the cloth is stretched around the body), fit map (distance from cloth to body) and a table of body girth, garment girth and ease at bust, waist and hips.
- **2D pattern 纸样** — the flat pieces follow every change and are tinted by the 3D strain.
- **Colorways 配色**, PNG snapshot and OBJ export of garment and avatar (units: cm).

这是示意性的近似模拟：没有布料自碰撞、缝纫与纸样点编辑、多层服装、辅料和印花，人台只有 A 字站姿。合体判断只比较围度，裁剪前仍需制作坯布样衣。

## Generated bundles

- `dist/content.js` — profiles, houses, notes (from `src/data/*.json` / `*.txt`)
- `dist/languages.js` — fifty UI locales
- `dist/technical.js` — extended translations (six locales)
- `dist/scan-workbench.js` — bundled local vision, 3D and pattern workbench
- `dist/scan-core.js`, `dist/scan-worker.js` — local measurement engine and worker
- `dist/drape-core.js` — 3D fitting engine (body, garments, cloth solver, fit report, flat pattern)
- `dist/models/` — same-origin MediaPipe WASM and pose model
- `dist/studio.js` — studio entry plus backwards-compatible geometry functions
- `dist/fig.js` — schematic alteration diagrams
- `dist/app.js`, `dist/style.css` — layout and navigation
- `dist/spin.js` — turntable: figures show front, sides and back from an 8-view sprite; posters and swatches turn as flat sheets (hover turns, click holds or resumes)
- `dist/turn-0.webp` … `turn-7.webp` — the eight figures, each from 8 directions 45° apart

Independent educational project. No affiliation with featured houses.

## Languages

Use the header menu or pass `?lang=fr`, `ja`, `ru`, `ko`, `ug`, or `yue`. The 50 options include Mandarin Chinese and English. UI labels, eight profiles and studio controls use local dictionaries. The six named locales have additional translated technical summaries. Remaining long-form copy can fall back to English. Original poster images are in Chinese.

Clicking the optional Google detail translation control requests translation of predefined editorial strings only and caches the result locally. Third-party availability and machine translation quality vary. No image or form data is included. The fitting room clears photos on a language switch. Numeric settings transfer via sessionStorage.