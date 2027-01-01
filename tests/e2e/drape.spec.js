import { test, expect } from '@playwright/test'
import fs from 'node:fs'

const app = page => page.locator('#drape-app')
const fitRow = (page, n) => page.locator('#drape-fit tr').nth(n)
// The simulation only runs while the stage is on screen.
const settled = async page => {
  await page.locator('#drape-stage').scrollIntoViewIfNeeded()
  await expect(app(page)).toHaveAttribute('data-sim', 'paused', { timeout: 45_000 })
}
// Share of canvas pixels that are not blank, read from a screenshot of the element.
const ink = async locator => {
  const { PNG } = await import('pngjs')
  const png = PNG.sync.read(await locator.screenshot())
  const first = png.data.subarray(0, 3)
  let different = 0
  for (let i = 0; i < png.data.length; i += 4) if (Math.abs(png.data[i] - first[0]) + Math.abs(png.data[i + 1] - first[1]) + Math.abs(png.data[i + 2] - first[2]) > 20) different++
  return different / (png.data.length / 4)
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
  const outside = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (!['blob:', 'data:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) outside.push(request.url())
  })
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
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('style, size, ease and fabric change the fit report and the pattern', async ({ page }) => {
  await page.goto('/studio.html?lang=en&tool=3d')
  await page.locator('#drape-kind').selectOption('pencil')
  await expect(app(page)).toHaveAttribute('data-garment', 'pencil')
  await expect(fitRow(page, 1)).toContainText('Waist')
  await expect(fitRow(page, 2)).toHaveAttribute('data-verdict', 'fitted')
  const ease = async () => parseFloat(await fitRow(page, 2).locator('td').nth(3).innerText())
  const before = await ease()
  await page.locator('#drape-ease').fill('12')
  await expect.poll(ease).toBeGreaterThan(before + 6)

  // A ready-made XS on a full figure is too tight in wool but wearable in jersey.
  await page.locator('[data-drape-tab="avatar"]').click()
  await page.locator('#drape-preset').selectOption('7')
  await page.locator('[data-drape-tab="garment"]').click()
  await page.locator('#drape-size').selectOption('XS')
  await expect(fitRow(page, 2)).toHaveAttribute('data-verdict', 'too-tight')
  await page.locator('[data-drape-tab="fabric"]').click()
  await page.locator('[data-fabric="jersey"]').click()
  await expect(fitRow(page, 2)).toHaveAttribute('data-verdict', 'stretched')
  await expect(page.locator('output[for="drape-stretch"]')).toHaveText('40 %')

  // Jackets add sleeves to the pattern; trousers have front and back legs.
  await page.locator('[data-drape-tab="garment"]').click()
  await page.locator('#drape-kind').selectOption('jacket')
  await expect(app(page)).toHaveAttribute('data-pieces', '3')
  await page.locator('#drape-kind').selectOption('trousers')
  await expect(app(page)).toHaveAttribute('data-pieces', '2')
})

test('strain map, colorways, snapshot and OBJ export work', async ({ page }) => {
  await page.goto('/studio.html?lang=en&tool=3d')
  await page.locator('[data-drape-tab="view"]').click()
  await page.locator('[data-mode="strain"]').click()
  await expect(app(page)).toHaveAttribute('data-mode', 'strain')
  await expect(page.locator('#drape-legend')).toBeVisible()
  await expect(page.locator('#drape-legend')).toContainText('10 %')
  await page.locator('[data-mode="fabric"]').click()
  await expect(page.locator('#drape-legend')).toBeHidden()

  await page.locator('[data-drape-tab="color"]').click()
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

  const [image] = await Promise.all([page.waitForEvent('download'), page.locator('#drape-shot').click()])
  expect(image.suggestedFilename()).toBe('haute-couture-3d.png')
  expect(fs.statSync(await image.path()).size).toBeGreaterThan(5000)
  const [model] = await Promise.all([page.waitForEvent('download'), page.locator('#drape-obj').click()])
  expect(model.suggestedFilename()).toBe('haute-couture-dress.obj')
  const obj = fs.readFileSync(await model.path(), 'utf8')
  expect(obj).toContain('o garment-dress')
  expect(obj).toContain('o avatar-torso')
  expect(obj.split('\n').filter(line => line.startsWith('v ')).length).toBeGreaterThan(3000)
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
