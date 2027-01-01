import { test, expect } from '@playwright/test'
import { PNG } from 'pngjs'

function syntheticPerson(width = 150) {
  const png = new PNG({ width: 500, height: 900 })
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = png.data[i + 1] = png.data[i + 2] = 178
    png.data[i + 3] = 255
  }
  const paint = (x0, y0, x1, y1, value) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * png.width + x) * 4
      png.data[i] = png.data[i + 1] = png.data[i + 2] = value
    }
  }
  paint(250 - width / 2, 85, 250 + width / 2, 810, 22)
  paint(218, 25, 282, 100, 22)
  paint(80, 620, 125, 684, 250)
  return PNG.sync.write(png)
}

async function attach(page, view, width) {
  await page.locator(`[data-view="${view}"] input[type=file]`).setInputFiles({
    name: `${view}.png`, mimeType: 'image/png', buffer: syntheticPerson(width)
  })
  await expect(page.locator(`[data-view="${view}"] .scan-status`)).toContainText(/标定|Calibrated/, { timeout: 60_000 })
}

test('three local photos produce editable measurements, 3D and a pattern', async ({ page }) => {
  const outside = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (!['blob:', 'data:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) outside.push(request.url())
  })
  await page.goto('/studio.html?lang=zh')
  await page.locator('#scan-consent').check()
  await attach(page, 'front', 152)
  await attach(page, 'right', 108)
  await attach(page, 'back', 148)
  await expect(page.locator('#build-profile')).toBeEnabled()
  await page.locator('#build-profile').click()
  await expect(page.locator('#results-step')).toBeVisible()
  await expect(page.locator('#measurement-editor [data-measure="chest"]')).toHaveValue(/\d/)
  await expect(page.locator('#avatar-view canvas')).toBeVisible()
  await page.locator('#confirm-key').click()
  await expect(page.locator('#generate-pattern')).toBeEnabled()
  await page.locator('#generate-pattern').click()
  await expect(page.locator('#pattern-output svg')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('#print-tiled')).toBeVisible()
  expect(outside).toEqual([])
})

test('workbench remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/studio.html?lang=en')
  await expect(page.locator('.scan-hero')).toBeVisible()
  await expect(page.locator('.view-card')).toHaveCount(6)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
})

test('comparison notes wrap inside their own cells', async ({ page }) => {
  await page.goto('/houses.html?lang=zh&pair=0%2C3%2C19&n=3')
  const cells = page.locator('.compare-text-row').nth(2).locator('td')
  await expect(cells).toHaveCount(3)
  for (const cell of await cells.all()) {
    expect(await cell.evaluate(el => getComputedStyle(el).whiteSpace)).toBe('normal')
    expect(await cell.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  }
})

test('atelier navigation follows the six-step order', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  await expect(page.locator('header nav a')).toHaveText([
    '试衣工作间', '身型', '制版', 'TEXTURES', '颜色', '品牌比较'
  ])
  await expect(page.locator('.atelier-path a')).toHaveCount(6)
  await page.goto('/textures.html?lang=zh')
  await expect(page.locator('.texture-grid article')).toHaveCount(8)
  await page.goto('/colors.html?lang=zh')
  await expect(page.locator('.palette-strip button')).toHaveCount(30)
})
