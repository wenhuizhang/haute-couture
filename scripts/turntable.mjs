// Builds the 360° turntable sprites: assets/images/turn-0.webp … turn-7.webp.
//
// Each sprite is one figure seen from 8 directions, 45° apart, in a single row:
//   0° front · 45° · 90° side · 135° · 180° back · 225° · 270° side · 315°
// The front view is the original artwork (assets/images/a.png, b.png). The other
// views come from the turnaround sheets in assets/turnaround/, cut out, scaled and
// lined up so that head, feet and the body axis stay in place while turning.
//
// Run by hand after changing a sheet:  node scripts/turntable.mjs [preview-dir]
// The image work happens on a canvas in headless Chromium (already a dev dependency).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const previewDir = process.argv[2]

// [sheet, figure counted from the left starting at 0, mirrored]
// Views a sheet lacks are mirrored from the opposite side of the same figure.
const M = true
const VIEWS = [
  [['0', 1], ['0', 2], ['0', 4, M], ['0', 3], ['0', 4], ['0', 5], ['0', 6]],
  [['1', 1], ['1', 2], ['1', 5, M], ['1', 4], ['1', 5], ['1', 6], ['1', 7]],
  [['2', 1], ['2', 2], ['2', 3], ['2', 4], ['2', 3, M], ['2', 2, M], ['2', 1, M]],
  [['3', 1], ['3', 2], ['3', 4, M], ['3', 3], ['3', 4], ['3', 5], ['3', 1, M]],
  [['4', 1], ['4', 2], ['4', 4, M], ['4', 3], ['4', 4], ['4', 2, M], ['4', 1, M]],
  [['5', 1], ['5', 2], ['5', 5], ['5', 4], ['5', 5, M], ['5', 6], ['5', 1, M]],
  [['6', 1], ['6', 2], ['6b', 0], ['6', 3], ['6b', 2], ['6', 4], ['6', 5]],
  [['7', 1], ['7', 2], ['7', 3], ['7', 4], ['7b', 0], ['7b', 1], ['7b', 2]]
]
// Figures per sheet. Two figures whose hems touch are found as one and split apart.
const COUNT = { a: 4, b: 4, 0: 7, 1: 8, 2: 8, 3: 7, 4: 7, 5: 8, 6: 6, '6b': 3, 7: 8, '7b': 3 }
// Left edge of each figure's 384 px cell in a.png / b.png (1536 px wide, 4 figures).
const CELL_X = [0, 32.5, 66.67, 100, 0, 33.33, 66.67, 100].map(p => Math.round(p / 100 * 1152))

const dataUrl = file => 'data:image/' + (file.endsWith('.png') ? 'png' : 'jpeg') + ';base64,' + fs.readFileSync(file).toString('base64')
const sheets = { a: dataUrl(path.join(root, 'assets/images/a.png')), b: dataUrl(path.join(root, 'assets/images/b.png')) }
for (const name of new Set(VIEWS.flat().map(v => v[0]))) sheets[name] = dataUrl(path.join(root, 'assets/turnaround/turn-' + name + '.jpg'))

const browser = await chromium.launch()
const page = await browser.newPage()

const result = await page.evaluate(async ({ sheets, VIEWS, CELL_X, COUNT }) => {
  const W = 384, H = 1024

  // Reads a sheet, paints its background pure white and finds the figures on it.
  async function analyse(src, count) {
    const img = new Image(); img.src = src; await img.decode()
    const w = img.naturalWidth, h = img.naturalHeight
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0)
    const image = ctx.getImageData(0, 0, w, h), px = image.data
    const ink = new Uint8Array(w * h)
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      const lo = Math.min(px[p], px[p + 1], px[p + 2]), hi = Math.max(px[p], px[p + 1], px[p + 2])
      ink[i] = lo < 232 || hi - lo > 18 ? 1 : 0
    }
    // Connected blobs of ink; the large ones are the figures.
    const label = new Int32Array(w * h), blobs = [], stack = []
    let figures
    for (; ;) {
      label.fill(0); blobs.length = 0
      for (let start = 0; start < w * h; start++) {
        if (!ink[start] || label[start]) continue
        const id = blobs.length + 1, blob = { id, area: 0, sumX: 0, x0: w, x1: 0, y0: h, y1: 0 }
        label[start] = id; stack.push(start)
        while (stack.length) {
          const i = stack.pop(), x = i % w, y = (i - x) / w
          blob.area++; blob.sumX += x
          if (x < blob.x0) blob.x0 = x; if (x > blob.x1) blob.x1 = x
          if (y < blob.y0) blob.y0 = y; if (y > blob.y1) blob.y1 = y
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const n = ny * w + nx
            if (ink[n] && !label[n]) { label[n] = id; stack.push(n) }
          }
        }
        blobs.push(blob)
      }
      const biggest = Math.max(...blobs.map(b => b.area))
      figures = blobs.filter(b => b.area > biggest * .25).sort((a, b) => a.x0 - b.x0)
      if (figures.length >= count) break
      // Cut the widest blob in two along its emptiest column near the middle.
      const wide = figures.reduce((a, b) => b.x1 - b.x0 > a.x1 - a.x0 ? b : a), span = wide.x1 - wide.x0
      let cutX = 0, least = Infinity
      for (let x = Math.round(wide.x0 + span * .3); x <= wide.x0 + span * .7; x++) {
        let n = 0
        for (let y = wide.y0; y <= wide.y1; y++) n += label[y * w + x] === wide.id
        if (n < least) { least = n; cutX = x }
      }
      for (let y = wide.y0; y <= wide.y1; y++) for (const x of [cutX, cutX + 1]) if (label[y * w + x] === wide.id) ink[y * w + x] = 0
    }
    // Loose bits (an earring, a strand of hair) join the figure they sit next to.
    const owner = new Int32Array(blobs.length + 1)
    figures.forEach((f, n) => { owner[f.id] = n + 1 })
    for (const b of blobs) {
      if (owner[b.id]) continue
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2
      const near = figures.findIndex(f => cx > f.x0 - 6 && cx < f.x1 + 6 && cy > f.y0 - 6 && cy < f.y1 + 6)
      if (near >= 0 && b.area > 3) {
        const f = figures[near]
        owner[b.id] = near + 1; f.area += b.area; f.sumX += b.sumX
        f.x0 = Math.min(f.x0, b.x0); f.x1 = Math.max(f.x1, b.x1); f.y0 = Math.min(f.y0, b.y0); f.y1 = Math.max(f.y1, b.y1)
      }
    }
    // Background = everything that is not ink and touches the border.
    const outside = new Uint8Array(w * h)
    const seed = i => { if (!ink[i] && !outside[i]) { outside[i] = 1; stack.push(i) } }
    for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x) }
    for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1) }
    while (stack.length) {
      const i = stack.pop(), x = i % w
      if (x > 0) seed(i - 1); if (x < w - 1) seed(i + 1)
      if (i >= w) seed(i - w); if (i < w * (h - 1)) seed(i + w)
    }
    const figureOf = new Uint8Array(w * h)
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      figureOf[i] = label[i] ? owner[label[i]] : 0
      if (outside[i] || (label[i] && !figureOf[i])) px[p] = px[p + 1] = px[p + 2] = 255
      px[p + 3] = 255
    }
    return { w, h, px, figureOf, figures: figures.map(f => ({ x0: f.x0, x1: f.x1 + 1, y0: f.y0, y1: f.y1 + 1, cx: f.sumX / f.area })) }
  }

  // A canvas with the pixels of one region of a sheet; other figures are painted out.
  function cut(sheet, n, x0, y0, w, h) {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const ctx = canvas.getContext('2d'), out = ctx.createImageData(w, h)
    out.data.fill(255)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = x + x0, sy = y + y0
      if (sx < 0 || sy < 0 || sx >= sheet.w || sy >= sheet.h) continue
      const i = sy * sheet.w + sx, other = sheet.figureOf[i] && sheet.figureOf[i] !== n + 1
      if (other) continue
      const p = i * 4, q = (y * w + x) * 4
      out.data[q] = sheet.px[p]; out.data[q + 1] = sheet.px[p + 1]; out.data[q + 2] = sheet.px[p + 2]
    }
    ctx.putImageData(out, 0, 0)
    return canvas
  }

  const ready = {}
  for (const name in sheets) {
    ready[name] = await analyse(sheets[name], COUNT[name])
    if (ready[name].figures.length !== COUNT[name]) throw new Error('sheet ' + name + ': found ' + ready[name].figures.length + ' figures, expected ' + COUNT[name])
  }
  const report = [], sprites = []

  for (let m = 0; m < 8; m++) {
    const original = ready[m < 4 ? 'a' : 'b'], front = original.figures[m % 4]
    const sprite = Object.assign(document.createElement('canvas'), { width: W * 8, height: H })
    const ctx = sprite.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W * 8, H)
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(cut(original, m % 4, CELL_X[m], 0, W, H), 0, 0)
    const axis = front.cx - CELL_X[m], top = front.y0, height = front.y1 - front.y0
    const notes = []
    VIEWS[m].forEach(([name, n, mirrored], k) => {
      const sheet = ready[name], figure = sheet.figures[n]
      if (!figure) throw new Error('sheet ' + name + ' has only ' + sheet.figures.length + ' figures')
      const pad = 2, fw = figure.x1 - figure.x0 + pad * 2, fh = figure.y1 - figure.y0 + pad * 2
      const piece = cut(sheet, n, figure.x0 - pad, figure.y0 - pad, fw, fh)
      const scale = height / (figure.y1 - figure.y0)
      const left = (figure.cx - figure.x0 + pad) * scale, right = fw * scale - left
      if (Math.max(mirrored ? right : left) > axis || Math.max(mirrored ? left : right) > W - axis) notes.push('view ' + (k + 1) + ' is wider than its cell')
      ctx.save()
      ctx.beginPath(); ctx.rect(W * (k + 1), 0, W, H); ctx.clip()
      ctx.translate(W * (k + 1) + axis, top - pad * scale)
      if (mirrored) ctx.scale(-1, 1)
      ctx.drawImage(piece, -left, 0, fw * scale, fh * scale)
      ctx.restore()
    })
    report.push('turn-' + m + ': ' + VIEWS[m].map(v => v[0] + '#' + v[1] + (v[2] ? '↔' : '')).join(' ') + (notes.length ? '  ! ' + notes.join(', ') : ''))
    sprites.push(sprite.toDataURL('image/webp', .9))
  }
  report.unshift(Object.entries(ready).map(([name, s]) => name + ':' + s.figures.length).join(' '))
  return { report, sprites }
}, { sheets, VIEWS, CELL_X, COUNT })

result.sprites.forEach((url, m) => fs.writeFileSync(path.join(root, 'assets/images/turn-' + m + '.webp'), Buffer.from(url.split(',')[1], 'base64')))
console.log(result.report.join('\n'))

if (previewDir) {
  fs.mkdirSync(previewDir, { recursive: true })
  await page.setViewportSize({ width: 1536, height: 512 })
  for (let m = 0; m < 8; m++) {
    await page.setContent('<body style="margin:0;background:#f5f1ea"><img style="width:1536px;display:block;mix-blend-mode:multiply" src="' + result.sprites[m] + '">')
    await page.screenshot({ path: path.join(previewDir, 'turn-' + m + '.png') })
  }
}
await browser.close()
