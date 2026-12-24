# haute-couture

[FORM / STYLE · Live website](https://form-style-atelier.halvedmalt256.chatgpt.site)

# FORM / STYLE — 私人订制

A multilingual static tailoring atlas, brand comparator and in-browser fitting studio.
多语言身形图鉴、二十品牌比较、纸样设计与本地试衣工具。

Run with `python3 -m http.server 8080 --directory dist`, then visit http://localhost:8080. No build, analytics, external fonts, API keys or photo uploads. Run `node test.cjs` for geometry and content checks. Deploy the contents of dist at any static host. All page links are relative.

## Studio
Use a single full-length frontal JPEG, PNG or WebP under 20 MB on a plain contrasting backdrop. A row-by-row background difference heuristic proposes three lines. Drag endpoints to refine the lines. Five relative outlines are suggested; petite, tall and full-curve profiles can be selected separately. No biometric identification, height or circumference inference. Clothing, light and posture affect results. Classification thresholds are editorial heuristics without population validation. A language switch clears the photo and transfers form values through sessionStorage for one reload.

输入实测值后绘制松紧腰半圆裙或全圆裙。裙口为腰臀围较大者加穿脱松量。两片净样加腰头，无缝份。打印验证五厘米方框，试做坯布样衣后再裁正式面料。
The opening equals max(waist, hip) plus pull-on ease. Two 90 or 180 degree sectors give radius opening / π or opening / (2π). SVG at physical scale, no allowances. Check 5 cm calibration square and fit a toile before cutting. Other garments have adjustment diagrams only. Poster originals are Chinese; corresponding editorial entries are bilingual.

## Files
- dist/content.js — editorial data, translations, representative historical designers and subjective scores
- dist/studio.js — silhouette estimation, manual adjustment, parametric skirt and SVG
- dist/fig.js — schematic alteration diagrams
- dist/app.js and dist/style.css — layout and navigation
- dist/*.png — original generated illustrations and Chinese posters

Independent educational project. No affiliation with featured houses.

## Languages
Use the header menu or pass ?lang=fr, ja, ru, ko, ug or yue. The 50 options include Mandarin Chinese and English. UI labels, eight profiles and studio controls use local dictionaries. The six named locales have additional translated technical summaries. Remaining long-form copy can fall back to English. Original poster images are in Chinese.

Clicking the optional Google detail translation control requests translation of predefined editorial strings only and caches the result locally. Third-party availability and machine translation quality vary. No image or form data is included. The fitting room clears photos on a language switch. Numeric settings transfer via sessionStorage.

Run node test.cjs to check locale coverage and pattern geometry.
