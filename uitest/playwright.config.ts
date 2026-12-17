import { defineConfig } from '@playwright/test'

const port = Number(process.env.UITEST_PORT ?? 18197)
const baseURL = `http://127.0.0.1:${port}`
const web = process.env.UITEST_WEB ?? '../android/app/src/main/assets'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  fullyParallel: false,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  reporter: [['list']],
  use: {
    baseURL,
    timezoneId: 'Asia/Qyzylorda',
    locale: 'ru-RU',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.UITEST_CHROMIUM ? { executablePath: process.env.UITEST_CHROMIUM } : {},
  },
  projects: [
    {
      name: 'phone',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    },
  ],
  webServer: {
    command: 'node serve.mjs',
    env: { UITEST_PORT: String(port), UITEST_WEB: web },
    url: `${baseURL}/`,
    reuseExistingServer: true,
    timeout: 30_000,
  },
})
