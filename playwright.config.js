import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:8080',
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 900 }
  },
  webServer: {
    command: 'python3 -m http.server 8080 --directory dist --bind 127.0.0.1',
    url: 'http://127.0.0.1:8080/studio.html',
    reuseExistingServer: true,
    timeout: 15_000
  }
})
