import { test, expect } from '@playwright/test'

const angle = locator => locator.evaluate(el => {
  const match = /rotateY\(([-\d.]+)deg\)/.exec(el.style.transform)
  return match ? Number(match[1]) : 0
})

test('hovering a picture enlarges the pointer and turns it; clicks hold and resume', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  const figure = page.locator('.grid .person').first()
  await figure.scrollIntoViewIfNeeded()
  const box = await figure.boundingBox()
  // Aim near the edge of the picture: the hit area must survive the edge-on phase.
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

  // Past 90 degrees the picture is edge-on, yet it keeps turning under a still pointer.
  await page.waitForTimeout(1200)
  expect(await angle(figure)).toBeGreaterThan(95)
  await expect(figure).toHaveAttribute('data-spin', 'spinning')

  await page.mouse.click(x, y)
  await expect(figure).toHaveAttribute('data-spin', 'frozen')
  await expect(ring).toHaveAttribute('data-state', 'frozen')
  await expect(page).toHaveURL(/index\.html/)
  const held = await angle(figure)
  await page.waitForTimeout(400)
  expect(await angle(figure)).toBe(held)

  // A held picture keeps its angle when the pointer goes away and comes back.
  await page.mouse.move(5, 5)
  await expect(ring).not.toHaveClass(/on/)
  await page.waitForTimeout(300)
  expect(await angle(figure)).toBe(held)
  await page.mouse.move(x, y)
  await expect(figure).toHaveAttribute('data-spin', 'frozen')

  await page.mouse.click(x, y)
  await expect(figure).toHaveAttribute('data-spin', 'spinning')
  await page.waitForTimeout(300)
  expect(await angle(figure)).toBeGreaterThan(held)

  // Leaving a turning picture eases it back to the front.
  await page.mouse.move(5, 5)
  await expect(figure).not.toHaveAttribute('data-spin', /.+/, { timeout: 5000 })
  expect(await figure.evaluate(el => el.style.transform)).toBe('')
})

test('the card title still opens the silhouette page', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  await page.locator('.grid a b').first().click()
  await expect(page).toHaveURL(/shapes\.html/)
})

test('hero figures, fabric swatches and posters all turn', async ({ page }) => {
  for (const [url, selector] of [
    ['/index.html?lang=zh', '.trio .person'],
    ['/shapes.html?lang=zh', '.art .person'],
    ['/textures.html?lang=zh', '.texture-sample'],
    ['/notes.html?lang=zh', '.poster img']
  ]) {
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

test('touch: first tap turns, second holds, third resumes', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto('/textures.html?lang=zh')
  const swatch = page.locator('.texture-sample').first()
  await swatch.tap()
  await expect(swatch).toHaveAttribute('data-spin', 'spinning')
  await page.waitForTimeout(1300)
  const box = await swatch.boundingBox()
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(swatch).toHaveAttribute('data-spin', 'frozen')
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(swatch).toHaveAttribute('data-spin', 'spinning')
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
