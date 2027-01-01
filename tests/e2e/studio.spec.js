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

async function attach(page, view, width, done = /标定|Calibrated/) {
  await page.locator(`[data-view="${view}"] input[type=file]`).setInputFiles({
    name: `${view}.png`, mimeType: 'image/png', buffer: syntheticPerson(width)
  })
  await expect(page.locator(`[data-view="${view}"] .scan-status`)).toContainText(done, { timeout: 60_000 })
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
  // The photo measurements carry over to the 3D fitting room.
  const chest = Number(await page.locator('#measurement-editor [data-measure="chest"]').inputValue())
  await page.locator('#open-drape').click()
  await expect(page.locator('#drape-app')).toBeVisible()
  await expect(page.locator('#scan-app')).toBeHidden()
  await expect(page.locator('#drape-preset')).toHaveValue('scan')
  await expect(page.locator('#drape-body-height')).toHaveValue('165')
  expect(Math.abs(Number(await page.locator('#drape-body-chest').inputValue()) - Math.min(140, Math.max(70, chest)))).toBeLessThanOrEqual(.5)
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

test('the photo tool speaks the site languages from the local dictionary', async ({ page }) => {
  const outside = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (!['blob:', 'data:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) outside.push(request.url())
  })
  const read = () => page.locator('main').evaluate(main => ['main > h1', '[data-tool="scan"]', '[data-tool="3d"]', '.scan-hero h2', '.scan-hero p', '.privacy-badge', '.scan-steps', '.scan-setup', '.view-grid', '#build-profile', '#pattern-kind', '#generate-pattern']
    .map(selector => main.querySelector(selector).textContent.replace(/\s+/g, ' ').trim()).join('|'))
  await page.goto('/studio.html?lang=en')
  await expect(page.locator('.scan-hero h2')).toHaveText('Local multi-view fitting')
  const english = await read()
  expect(english).toMatch(/Photo measuring & patterns.*No upload.*Measured height.*Front.*Choose photo.*Build measurements and 3D.*Full-circle skirt/)
  const seen = new Set([english])
  for (const code of ['fr', 'de', 'es', 'ja', 'ko', 'ru', 'ar', 'he', 'hi', 'th', 'vi', 'tr', 'sw', 'yue']) {
    await page.goto(`/studio.html?lang=${code}`)
    await expect(page.locator('.scan-hero h2')).not.toHaveText('Local multi-view fitting')
    const words = await read()
    expect(words).not.toMatch(/Photo measuring|No upload|Measured height|Choose photo|Waiting for a photo|Build measurements|Full-circle skirt|Generate|本地|照片/)
    seen.add(words)
  }
  expect(seen.size).toBe(15)
  await page.goto('/studio.html?lang=ar')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('.view-card')).toHaveCount(6)
  // Status lines written later are translated as well.
  await page.goto('/studio.html?lang=fr')
  await page.locator('#scan-consent').check()
  await attach(page, 'front', 152, /Étalonnée/)
  await expect(page.locator('#scan-progress')).toContainText('1 / 3–6')
  expect(errors).toEqual([])
  expect(outside).toEqual([])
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

test('language menu opens above the backdrop and switches language', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  await page.locator('#lang').click()
  await expect(page.locator('#lang-panel')).toBeVisible()
  const option = page.locator('#options button[lang="en"]')
  const onTop = await option.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  })
  expect(onTop).toBe(true)
  await page.locator('#query').fill('fran')
  await expect(page.locator('#options button[lang="fr"]')).toBeVisible()
  await page.locator('#query').fill('')
  await option.click()
  await expect(page).toHaveURL(/lang=en/)
  await expect(page.locator('header nav a').first()).toHaveText('Fitting room')
  await page.locator('#lang').click()
  await page.locator('#lang-close').click()
  await expect(page.locator('#lang-panel')).toBeHidden()
})

test('choosing a dictionary language translates the navigation and home hero', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  await page.locator('#lang').click()
  // Right-to-left names keep the same row layout as every other language.
  const row = page.locator('#options button[lang="ug"]')
  const name = await row.locator('.lang-name bdi').boundingBox()
  const code = await row.locator('.lang-code').boundingBox()
  expect(name.x).toBeLessThan(code.x)
  await page.locator('#options button[lang="fr"]').click()
  await expect(page).toHaveURL(/lang=fr/)
  await expect(page.locator('header nav a')).toHaveText([
    'Essayage', 'Silhouettes', 'Carnet de coupe', 'Tissu', 'Couleur', 'Maisons'
  ])
  await expect(page.locator('.hero h1')).toHaveText('Sur mesure')
  await expect(page.locator('.hero')).not.toContainText('Design from the body')
  await expect(page.locator('.atelier-path b')).toHaveText([
    'Essayage', 'Silhouettes', 'Carnet de coupe', 'Tissu', 'Couleur', 'Maisons'
  ])
  await page.locator('#lang').click()
  await expect(page.locator('.lang-title')).toHaveText('Languages')
  await expect(page.locator('#lang-meta')).toHaveText('50 / 50')
})

test('fabric page offers optional translation of its editorial copy', async ({ page }) => {
  let requests = 0
  await page.route('https://translate.googleapis.com/**', async route => {
    requests++
    const lines = new URL(route.request().url()).searchParams.get('q').split('\n')
    await route.fulfill({ json: [lines.map((line, i) => ['[fr] ' + line + (i < lines.length - 1 ? '\n' : '')])] })
  })
  await page.goto('/textures.html?lang=fr')
  await expect(page.locator('main h1')).toHaveText('Tissu')
  await expect(page.locator('.texture-grid h2').first()).toHaveText('Silk satin')
  await page.locator('details.translate summary').click()
  await page.locator('#online').click()
  await expect(page.locator('.texture-grid h2').first()).toHaveText('[fr] Silk satin')
  await expect(page.locator('.texture-grid p').last()).toContainText('[fr] Unlike woven cloth')
  expect(requests).toBeGreaterThan(0)
})

test('atelier navigation follows the six-step order', async ({ page }) => {
  await page.goto('/index.html?lang=zh')
  await expect(page.locator('header nav a')).toHaveText([
    '试衣工作间', '身型', '制版', '布料材质', '颜色', '品牌比较'
  ])
  await expect(page.locator('.atelier-path a')).toHaveCount(6)
  await page.goto('/textures.html?lang=zh')
  await expect(page.locator('.texture-grid article')).toHaveCount(8)
  await page.goto('/colors.html?lang=zh')
  await expect(page.locator('.palette-strip button')).toHaveCount(30)
})
