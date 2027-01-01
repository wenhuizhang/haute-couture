import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import { PNG } from 'pngjs'

const app = page => page.locator('#drape-app')
const fitRow = (page, n) => page.locator('#drape-fit tr').nth(n)
const tab = (page, name) => page.locator(`[data-drape-tab="${name}"]`).click()
// Each layer (bottom, top, outer) has its own style, fabric and colour.
const wear = async (page, slot, kind) => {
  await tab(page, 'garment')
  await page.locator(`[data-layer="${slot}"]`).click()
  await page.locator('#drape-kind').selectOption(kind)
}
// The simulation only runs while the stage is on screen.
const settled = async page => {
  await page.locator('#drape-stage').scrollIntoViewIfNeeded()
  await expect(app(page)).toHaveAttribute('data-sim', 'paused', { timeout: 60_000 })
}
// Share of canvas pixels that are not blank, read from a screenshot of the element.
const ink = async locator => {
  const png = PNG.sync.read(await locator.screenshot())
  const first = png.data.subarray(0, 3)
  let different = 0
  for (let i = 0; i < png.data.length; i += 4) if (Math.abs(png.data[i] - first[0]) + Math.abs(png.data[i + 1] - first[1]) + Math.abs(png.data[i + 2] - first[2]) > 20) different++
  return different / (png.data.length / 4)
}
const watch = page => {
  const outside = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (!['blob:', 'data:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) outside.push(request.url())
  })
  return { outside, errors }
}
// Where a dot of the flat pattern sits on the page.
const handle = async (page, id) => {
  const entry = (await app(page).getAttribute('data-handles')).split(' ').find(item => item.startsWith(id + ':'))
  const [x, y] = entry.split(':')[1].split(',').map(Number), box = await page.locator('#drape-pattern').boundingBox()
  return [box.x + x * box.width, box.y + y * box.height]
}

test('the fitting room switches between photo measuring and 3D fitting', async ({ page }) => {
  await page.goto('/studio.html?lang=zh')
  await expect(page.locator('#scan-app')).toBeVisible()
  await expect(app(page)).toBeHidden()
  await page.locator('[data-tool="3d"]').click()
  await expect(app(page)).toBeVisible()
  await expect(page.locator('#scan-app')).toBeHidden()
  await expect(page.locator('#drape-stage canvas')).toBeVisible()
  await expect(page.locator('[data-tool="3d"]')).toHaveAttribute('aria-selected', 'true')
  await page.locator('[data-tool="scan"]').click()
  await expect(page.locator('#scan-app')).toBeVisible()
  await expect(app(page)).toBeHidden()
})

test('a garment drapes on the avatar without leaving the browser', async ({ page }) => {
  const { outside, errors } = watch(page)
  await page.goto('/studio.html?lang=zh&tool=3d')
  await expect(app(page)).toHaveAttribute('data-garment', 'dress')
  await expect(app(page)).toHaveAttribute('data-sim', 'running')
  await expect(page.locator('#drape-status')).toHaveText('模拟中…')
  await settled(page)
  await expect(page.locator('#drape-status')).toHaveText('已稳定')
  // The avatar and the dress are actually drawn, and so is the flat pattern.
  expect(await ink(page.locator('#drape-stage canvas'))).toBeGreaterThan(.04)
  expect(await ink(page.locator('#drape-pattern'))).toBeGreaterThan(.1)
  await expect(app(page)).toHaveAttribute('data-pieces', '2')
  await expect(fitRow(page, 1)).toContainText('胸围')
  await expect(fitRow(page, 1)).toHaveAttribute('data-verdict', 'fitted')
  // Lengths as worn are reported next to the girths.
  await expect(page.locator('#drape-fit tr[data-length="hem"]')).toContainText('cm')
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('style, size, ease and fabric change the fit report and the pattern', async ({ page }) => {
  await page.goto('/studio.html?lang=en&tool=3d')
  await wear(page, 'top', '')
  await wear(page, 'bottom', 'pencil')
  await expect(app(page)).toHaveAttribute('data-garment', 'pencil')
  await expect(app(page)).toHaveAttribute('data-layers', 'pencil')
  await expect(fitRow(page, 1)).toContainText('Waist')
  await expect(fitRow(page, 2)).toHaveAttribute('data-verdict', 'fitted')
  const ease = async () => parseFloat(await fitRow(page, 2).locator('td').nth(3).innerText())
  const before = await ease()
  await page.locator('#drape-ease').fill('12')
  await expect.poll(ease).toBeGreaterThan(before + 6)

  // A ready-made XS on a full figure is too tight in wool but wearable in jersey.
  await tab(page, 'avatar')
  await page.locator('#drape-preset').selectOption('7')
  await tab(page, 'garment')
  await page.locator('#drape-size').selectOption('XS')
  await expect(fitRow(page, 2)).toHaveAttribute('data-verdict', 'too-tight')
  await tab(page, 'fabric')
  await page.locator('[data-fabric="jersey"]').click()
  await expect(fitRow(page, 2)).toHaveAttribute('data-verdict', 'stretched')
  await expect(page.locator('output[for="drape-stretch"]')).toHaveText('40 %')

  // Trousers have front and back legs; a jacket adds sleeves and reports their length.
  await wear(page, 'bottom', 'trousers')
  await expect(app(page)).toHaveAttribute('data-pieces', '2')
  await wear(page, 'outer', 'jacket')
  // Front, back and sleeve, plus the collar and the lapel facing.
  await expect(app(page)).toHaveAttribute('data-pieces', '5')
  await expect(page.locator('#drape-fit tr[data-length="sleeve"]')).toBeVisible()
  await expect(page.locator('#drape-fit tr[data-length="shoulder"]')).toBeVisible()
})

test('layers, open fronts, buttons, seams and poses work together', async ({ page }) => {
  const { outside, errors } = watch(page)
  await page.goto('/studio.html?lang=en&tool=3d')
  // Each slot only offers the styles that can be worn there.
  await page.locator('[data-layer="outer"]').click()
  await expect(page.locator('#drape-kind option')).toHaveCount(3)
  await page.locator('#drape-kind').selectOption('coat')
  await expect(app(page)).toHaveAttribute('data-layers', 'dress coat')
  const single = Number(await app(page).getAttribute('data-particles'))
  expect(single).toBeGreaterThan(5000)
  await expect(page.locator('#drape-trims')).toBeHidden()
  await page.locator('#drape-front').selectOption('open')
  await page.locator('#drape-buttons').fill('5')
  await expect(page.locator('output[for="drape-buttons"]')).toHaveText('5')
  await wear(page, 'bottom', 'trousers')
  await expect(app(page)).toHaveAttribute('data-layers', 'trousers dress coat')
  await settled(page)

  // Seam lines in 3D and on the flat pattern.
  await tab(page, 'view')
  await page.locator('#drape-seams').check()
  await expect(app(page)).toHaveAttribute('data-seams', 'true')
  await page.locator('#drape-self').uncheck()
  await page.locator('#drape-self').check()

  // A new pose moves the body and the cloth follows; walking keeps going until stopped.
  await tab(page, 'avatar')
  await page.locator('#drape-pose').selectOption('t')
  await expect(app(page)).toHaveAttribute('data-sim', 'running')
  await settled(page)
  await page.locator('#drape-walk').click()
  await expect(app(page)).toHaveAttribute('data-walking', 'true')
  await expect(app(page)).toHaveAttribute('data-sim', 'running')
  await page.waitForTimeout(1500)
  await expect(app(page)).toHaveAttribute('data-sim', 'running')
  await page.locator('#drape-walk').click()
  await expect(app(page)).toHaveAttribute('data-walking', 'false')
  await settled(page)
  expect(await ink(page.locator('#drape-stage canvas'))).toBeGreaterThan(.04)
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('dragging a point of the flat pattern recuts the garment', async ({ page }) => {
  await page.goto('/studio.html?lang=en&tool=3d')
  await settled(page)
  await expect(app(page)).toHaveAttribute('data-handles', /chest:.* waist:.* hips:.* hem:.* length:/)
  const hips = async () => parseFloat(await fitRow(page, 3).locator('td').nth(2).innerText())
  const before = await hips()
  await page.locator('#drape-pattern').scrollIntoViewIfNeeded()
  const [x, y] = await handle(page, 'hips')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 24, y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(hips).toBeGreaterThan(before + 3)
  await expect(page.locator('#drape-unedit')).toBeVisible()

  // The length dot moves the hem and the length slider with it.
  const length = Number(await page.locator('#drape-length').inputValue())
  const [lx, ly] = await handle(page, 'length')
  await page.mouse.move(lx, ly)
  await page.mouse.down()
  await page.mouse.move(lx, ly - 30, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Number(await page.locator('#drape-length').inputValue())).toBeLessThan(length - 3)

  await page.locator('#drape-unedit').click()
  await expect(page.locator('#drape-unedit')).toBeHidden()
  await expect.poll(hips).toBeLessThan(before + 1)
})

test('free points and the sewing tool edit the flat pattern', async ({ page }) => {
  const { outside, errors } = watch(page)
  await page.goto('/studio.html?lang=en&tool=3d')
  await settled(page)
  const canvas = page.locator('#drape-pattern'), seam = key => page.locator(`#drape-seam-list [data-seam="${key}"]`)
  await canvas.scrollIntoViewIfNeeded()
  await expect(page.locator('#drape-pattern-hint')).toContainText('double-click the outline')

  // Double-clicking the outline adds a point; dragging it recuts the side seam.
  const box = await canvas.boundingBox(), [ex, ey] = (await app(page).getAttribute('data-edge')).split(',').map(Number)
  await page.mouse.dblclick(box.x + ex * box.width, box.y + ey * box.height)
  await expect(app(page)).toHaveAttribute('data-handles', / p0:/)
  const points = () => page.evaluate(() => ScanWorkbench.drape.state.layers.find(layer => layer.points.length)?.points.map(point => point.delta) || [])
  expect(await points()).toEqual([0])
  const [x, y] = await handle(page, 'p0')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 22, y + 6, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await points())[0])).toBeGreaterThan(1)
  await expect(page.locator('#drape-unedit')).toBeVisible()

  // The sewing tool unpicks a seam from the hem and reports how far it is open.
  await page.locator('[data-pattern-tool="sew"]').click()
  await expect(page.locator('#drape-pattern-hint')).toContainText('unpick')
  await expect(seam('slit')).toHaveAttribute('data-open', '0')
  await expect(seam('vent')).toHaveAttribute('data-open', '0')
  for (const key of ['slit', 'vent']) {
    const [sx, sy] = await handle(page, key)
    await page.mouse.move(sx, sy)
    await page.mouse.down()
    await page.mouse.move(sx, sy - 80, { steps: 6 })
    await page.mouse.up()
    await expect(seam(key)).not.toHaveAttribute('data-open', '0')
    await expect(seam(key)).toContainText(/open \d+ cm/)
  }
  await expect(seam('slitRight')).toHaveText(/sewn/)
  await settled(page)

  // Double-clicking a point removes it; the reset button sews everything up again.
  await page.locator('[data-pattern-tool="edit"]').click()
  await canvas.scrollIntoViewIfNeeded()
  const [rx, ry] = await handle(page, 'p0')
  await page.mouse.dblclick(rx, ry)
  await expect.poll(points).toEqual([])
  await page.locator('#drape-unedit').click()
  await page.locator('[data-pattern-tool="sew"]').click()
  await expect(seam('slit')).toHaveAttribute('data-open', '0')
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('a jacket wears its collar and lapels as sewn-on pieces and the avatar bends its knees', async ({ page }) => {
  const { errors } = watch(page)
  await page.goto('/studio.html?lang=en&tool=3d')
  await wear(page, 'outer', 'jacket')
  await expect(app(page)).toHaveAttribute('data-layers', /jacket$/)
  await settled(page)
  const strips = await page.evaluate(() => ScanWorkbench.drape.state.layers.find(layer => layer.kind === 'jacket').cloth.strips.map(strip => strip.name))
  expect(strips).toEqual(['collar', 'lapelR', 'lapelL'])
  // Three layers come to rest well inside the time a single garment used to take.
  const started = Date.now()
  await wear(page, 'bottom', 'trousers')
  await wear(page, 'outer', 'coat')
  await settled(page)
  expect(Date.now() - started).toBeLessThan(20_000)
  await page.locator('#drape-walk').click()
  await expect(app(page)).toHaveAttribute('data-sim', 'running')
  // The swinging leg bends at the knee instead of staying straight.
  await expect.poll(() => page.evaluate(() => Math.max(...(ScanWorkbench.drape.state.pose.knee || [0]))), { timeout: 15_000 }).toBeGreaterThan(25)
  // Two strides later both legs are still inside the trousers.
  await page.waitForTimeout(2600)
  const astray = await page.evaluate(() => {
    const { layers, body } = ScanWorkbench.drape.state, cloth = layers.find(layer => layer.kind === 'trousers').cloth
    let out = 0
    for (const tube of cloth.tubes.filter(tube => /^leg/.test(tube.name))) {
      const leg = body.legs[tube.name === 'legR' ? 0 : 1]
      for (const row of tube.rows.slice(1)) {
        const y = row.reduce((sum, i) => sum + cloth.pos[i * 3 + 1], 0) / row.length, ring = leg.at(Math.max(y, leg.foot.y + .5))
        let inside = false
        for (let a = 0, b = row.length - 1; a < row.length; b = a++) {
          const xa = cloth.pos[row[a] * 3], za = cloth.pos[row[a] * 3 + 2], xb = cloth.pos[row[b] * 3], zb = cloth.pos[row[b] * 3 + 2]
          if ((za > ring.cz) !== (zb > ring.cz) && ring.cx < (xb - xa) * (ring.cz - za) / (zb - za) + xa) inside = !inside
        }
        if (!inside) out++
      }
    }
    return out
  })
  expect(astray).toBe(0)
  expect(errors).toEqual([])
})

test('prints, a local picture, strain map, colorways, snapshot and OBJ export work', async ({ page }) => {
  const { outside, errors } = watch(page)
  await page.goto('/studio.html?lang=en&tool=3d')
  await tab(page, 'view')
  await page.locator('[data-mode="strain"]').click()
  await expect(app(page)).toHaveAttribute('data-mode', 'strain')
  await expect(page.locator('#drape-legend')).toBeVisible()
  await expect(page.locator('#drape-legend')).toContainText('10 %')
  await page.locator('[data-mode="fabric"]').click()
  await expect(page.locator('#drape-legend')).toBeHidden()

  await tab(page, 'color')
  await page.locator('[data-color="#204b7a"]').click()
  await expect(page.locator('#drape-color')).toHaveValue('#204b7a')
  await page.locator('#drape-save-way').click()
  await page.locator('[data-color="#7f9b86"]').click()
  await page.locator('#drape-save-way').click()
  await expect(page.locator('#drape-ways [data-way]')).toHaveCount(2)
  await page.locator('#drape-ways [data-way="0"]').click()
  await expect(page.locator('#drape-color')).toHaveValue('#204b7a')
  await page.locator('#drape-ways [data-remove="1"]').click()
  await expect(page.locator('#drape-ways [data-way]')).toHaveCount(1)

  // Woven-in prints, and a picture that is decoded in this tab only.
  await expect(page.locator('#drape-print-options')).toBeHidden()
  await page.locator('#drape-print').selectOption('stripes')
  await expect(page.locator('#drape-print-options')).toBeVisible()
  await page.locator('#drape-print').selectOption('image')
  const picture = new PNG({ width: 64, height: 64 })
  for (let i = 0; i < picture.data.length; i += 4) { picture.data[i] = i % 256; picture.data[i + 1] = 160; picture.data[i + 2] = 40; picture.data[i + 3] = 255 }
  await page.locator('#drape-print-image').setInputFiles({ name: 'print.png', mimeType: 'image/png', buffer: PNG.sync.write(picture) })
  await expect(app(page)).toHaveAttribute('data-print-image', '1')

  const [image] = await Promise.all([page.waitForEvent('download'), page.locator('#drape-shot').click()])
  expect(image.suggestedFilename()).toBe('haute-couture-3d.png')
  expect(fs.statSync(await image.path()).size).toBeGreaterThan(5000)
  const [model] = await Promise.all([page.waitForEvent('download'), page.locator('#drape-obj').click()])
  expect(model.suggestedFilename()).toBe('haute-couture-dress.obj')
  const obj = fs.readFileSync(await model.path(), 'utf8')
  expect(obj).toContain('o garment-dress')
  expect(obj).toContain('o avatar-torso')
  expect(obj.split('\n').filter(line => line.startsWith('v ')).length).toBeGreaterThan(3000)
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('pulling the cloth restarts the simulation and it settles again', async ({ page }) => {
  await page.goto('/studio.html?lang=en&tool=3d')
  await settled(page)
  const box = await page.locator('#drape-stage canvas').boundingBox()
  // The hem of the dress hangs a little below the middle of the stage.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * .6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height * .55, { steps: 6 })
  await expect(app(page)).toHaveAttribute('data-sim', 'running')
  await page.mouse.up()
  await settled(page)
})

test('the 3D tool speaks every site language from its own local dictionary', async ({ page }) => {
  const { outside, errors } = watch(page)
  const label = '[data-drape-tab="garment"]', english = 'Garment'
  await page.goto('/studio.html?lang=en&tool=3d')
  await expect(page.locator(label)).toHaveText(english)
  const seen = new Set()
  for (const code of ['fr', 'de', 'ja', 'ko', 'ru', 'ar', 'he', 'ug', 'hi', 'th', 'sw', 'fil', 'kk', 'yue']) {
    await page.goto(`/studio.html?lang=${code}&tool=3d`)
    await expect(page.locator(label)).not.toHaveText(english)
    const words = await page.locator('#drape-app').evaluate(host => [
      host.querySelector('[data-drape-tab="garment"]').textContent, host.querySelector('#drape-play').textContent, host.querySelector('#drape-walk').textContent,
      host.querySelector('[data-layer="outer"]').textContent, host.querySelector('#drape-kind option:checked').textContent, host.querySelector('#drape-fit').textContent,
      host.querySelector('#drape-pose').textContent, host.querySelector('.drape-tools').textContent, host.querySelector('#drape-pattern-hint').textContent
    ].join('|'))
    expect(words).not.toMatch(/Garment|Simulate|Walk|Outer|Dress|Chest|Fitted|A-pose|T-pose|Edit points|Sew|Drag/)
    seen.add(words)
  }
  expect(seen.size).toBe(14)
  // Right-to-left languages mirror the panel.
  await page.goto('/studio.html?lang=ar&tool=3d')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('#drape-fit tr').nth(1)).toHaveAttribute('data-verdict', 'fitted')
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('the 3D tool fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/studio.html?lang=ja&tool=3d')
  await expect(page.locator('#drape-stage canvas')).toBeVisible()
  await settled(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  for (const name of ['avatar', 'garment', 'fabric', 'color', 'view']) {
    await tab(page, name)
    await expect(page.locator(`[data-drape-pane="${name}"]`)).toBeVisible()
  }
})
