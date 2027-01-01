import { test, expect } from '@playwright/test'
import { PNG } from 'pngjs'

// Flat sheets (posters, swatches) turn with a CSS transform.
const angle = locator => locator.evaluate(el => {
  const match = /rotateY\(([-\d.]+)deg\)/.exec(el.style.transform)
  return match ? Number(match[1]) : 0
})
// Figures step through the 8 views of their sprite.
const view = locator => locator.evaluate(el => Number(el.dataset.view || 0))
const shownView = locator => locator.evaluate(el => Math.round(parseFloat(getComputedStyle(el).backgroundPositionX) / 100 * 7))

test('every figure has a sprite with eight views', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  const sizes = await page.evaluate(() => Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(async i => {
    const img = new Image(); img.src = 'turn-' + i + '.webp'; await img.decode()
    return img.naturalWidth + 'x' + img.naturalHeight
  })))
  expect(sizes).toEqual(Array(8).fill('3072x1024'))
  const figure = page.locator('.grid .person').nth(5)
  expect(await figure.evaluate(el => el.style.backgroundImage)).toContain('turn-5.webp')
  expect(await shownView(figure)).toBe(0)
})

test('hovering a figure enlarges the pointer and shows it from every side; clicks hold and resume', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  const figure = page.locator('.grid .person').first()
  await figure.scrollIntoViewIfNeeded()
  const box = await figure.boundingBox()
  const x = box.x + box.width * 0.85, y = box.y + box.height / 2

  await page.mouse.move(x, y)
  await expect(figure).toHaveAttribute('data-spin', 'spinning')
  const ring = page.locator('.spin-cursor')
  await expect(ring).toHaveClass(/on/)
  await expect(ring).toHaveAttribute('data-state', 'spinning')
  await page.waitForTimeout(400)
  const ringBox = await ring.boundingBox()
  expect(ringBox.width).toBeGreaterThan(60)
  expect(Math.abs(ringBox.x + ringBox.width / 2 - x)).toBeLessThan(3)
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.grid .person')).cursor)).toBe('none')

  // A full turn passes through all eight views, the back (view 4) included.
  const seen = new Set()
  for (let i = 0; i < 45; i++) { seen.add(await shownView(figure)); await page.waitForTimeout(90) }
  expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  // The figure itself is never squashed or flipped: it is a set of real views.
  expect(await figure.evaluate(el => el.style.transform)).toBe('')

  await page.mouse.click(x, y)
  await expect(figure).toHaveAttribute('data-spin', 'frozen')
  await expect(ring).toHaveAttribute('data-state', 'frozen')
  await expect(page).toHaveURL(/index\.html/)
  const held = await view(figure)
  await page.waitForTimeout(700)
  expect(await view(figure)).toBe(held)
  expect(await shownView(figure)).toBe(held)

  // A held figure keeps its view when the pointer goes away and comes back.
  await page.mouse.move(5, 5)
  await expect(ring).not.toHaveClass(/on/)
  await page.waitForTimeout(300)
  expect(await view(figure)).toBe(held)
  await page.mouse.move(x, y)
  await expect(figure).toHaveAttribute('data-spin', 'frozen')

  await page.mouse.click(x, y)
  await expect(figure).toHaveAttribute('data-spin', 'spinning')
  await expect.poll(() => view(figure)).not.toBe(held)

  // Leaving a turning figure brings it back to the front.
  await page.mouse.move(5, 5)
  await expect(figure).not.toHaveAttribute('data-spin', /.+/, { timeout: 5000 })
  expect(await shownView(figure)).toBe(0)
})

test('the card title still opens the silhouette page', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  await page.locator('.grid a b').first().click()
  await expect(page).toHaveURL(/shapes\.html/)
})

test('hero and silhouette figures turn through views; swatches and posters turn as sheets', async ({ page }) => {
  for (const [url, selector] of [['/index.html?lang=zh', '.trio .person'], ['/shapes.html?lang=zh', '.art .person']]) {
    await page.goto(url)
    const target = page.locator(selector).first()
    await target.scrollIntoViewIfNeeded()
    await target.hover()
    await expect(target, selector).toHaveAttribute('data-spin', 'spinning')
    await expect.poll(() => view(target), selector).toBeGreaterThan(1)
  }
  for (const [url, selector] of [['/textures.html?lang=zh', '.texture-sample'], ['/notes.html?lang=zh', '.poster img']]) {
    await page.goto(url)
    const target = page.locator(selector).first()
    await target.scrollIntoViewIfNeeded()
    await target.hover()
    await expect(target, selector).toHaveAttribute('data-spin', 'spinning')
    await page.waitForTimeout(250)
    expect(await angle(target), selector).toBeGreaterThan(5)
  }
  // Posters keep a separate download link now that a click holds the picture.
  await expect(page.locator('.poster a[download]')).toHaveCount(9)
})

test('working canvases in the fitting room are left alone', async ({ page }) => {
  await page.goto('/studio.html?lang=zh')
  const canvas = page.locator('.view-card canvas').first()
  await canvas.hover()
  await page.waitForTimeout(200)
  await expect(canvas).not.toHaveAttribute('data-spin', /.+/)
  await expect(page.locator('.spin-cursor.on')).toHaveCount(0)
})

test('the colour page wears its colours in 3D: the figures turn, hold and follow the key colour', async ({ page }) => {
  const outside = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (!['blob:', 'data:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) outside.push(request.url())
  })
  await page.goto('/colors.html?lang=en')
  const stage = page.locator('#color-stage'), canvas = stage.locator('canvas')
  // The dress is draped in the browser, then shown on one figure per colour.
  await expect(stage).toHaveAttribute('data-stage', 'ready', { timeout: 30_000 })
  await expect(stage).toHaveAttribute('data-figures', '4')
  await expect(stage).toHaveAttribute('data-colors', /^#64172c #[0-9a-f]{6} #[0-9a-f]{6} #[0-9a-f]{6}$/)
  await expect(stage.locator('figcaption b')).toHaveText(['Key', 'Soft', 'Deep', 'Contrast'])
  await expect(stage.locator('figcaption i').first()).toHaveText('#64172C')
  // Something is drawn: the canvas is not one flat colour.
  const png = PNG.sync.read(await canvas.screenshot())
  const seen = new Set()
  for (let i = 0; i < png.data.length; i += 4 * 97) seen.add(png.data[i] >> 4 << 8 | png.data[i + 1] >> 4 << 4 | png.data[i + 2] >> 4)
  expect(seen.size).toBeGreaterThan(20)

  const turned = () => stage.evaluate(el => Number(el.dataset.angle || 0))
  const box = await canvas.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await expect(stage).toHaveAttribute('data-spin', 'spinning')
  await expect(page.locator('.spin-cursor.on')).toHaveCount(1)
  await expect.poll(turned).toBeGreaterThan(30)
  await page.mouse.click(x, y)
  await expect(stage).toHaveAttribute('data-spin', 'frozen')
  const held = await turned()
  await page.waitForTimeout(400)
  expect(await turned()).toBe(held)

  // A palette colour becomes the key colour of the figures.
  await page.locator('.palette-strip button[data-color="#204b7a"]').click()
  await expect(stage).toHaveAttribute('data-colors', /^#204b7a /)
  await expect(stage.locator('figcaption i').first()).toHaveText('#204B7A')
  // The page may have scrolled to the palette; a second click on the figures lets them turn again.
  await canvas.scrollIntoViewIfNeeded()
  const again = await canvas.boundingBox()
  await page.mouse.click(again.x + again.width / 2, again.y + again.height / 2)
  await expect(stage).toHaveAttribute('data-spin', 'spinning')
  await page.mouse.move(5, 5)
  await expect(stage).not.toHaveAttribute('data-spin', /.+/, { timeout: 10_000 })
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('touch: first tap turns, second holds, third resumes', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto('/shapes.html?lang=zh')
  const figure = page.locator('.art .person').first()
  await figure.tap()
  await expect(figure).toHaveAttribute('data-spin', 'spinning')
  await expect.poll(() => view(figure)).toBeGreaterThan(1)
  await figure.tap()
  await expect(figure).toHaveAttribute('data-spin', 'frozen')
  const held = await view(figure)
  await page.waitForTimeout(600)
  expect(await view(figure)).toBe(held)
  await figure.tap()
  await expect(figure).toHaveAttribute('data-spin', 'spinning')
  await context.close()
})

test('reduced motion turns the effect off and keeps picture links working', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/index.html?lang=zh')
  const figure = page.locator('.grid .person').first()
  await figure.hover()
  await page.waitForTimeout(200)
  await expect(figure).not.toHaveAttribute('data-spin', /.+/)
  await figure.click()
  await expect(page).toHaveURL(/shapes\.html/)
})
