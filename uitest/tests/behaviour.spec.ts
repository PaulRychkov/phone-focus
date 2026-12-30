import { expect, test, type Page } from '@playwright/test'
import { calls, installBridge, readCount, slowBridge } from './fakeBridge'
import { NOW, healthy } from './fixtures'
import { launch, visit } from './helpers'

const back = (page: Page) => page.evaluate(() => window.handleBack?.())

declare global {
  interface Window {
    handleBack?: () => boolean
  }
}

test('system back closes the page, then reports that the app may be left', async ({ page }) => {
  await launch(page)
  await visit(page, 'log')
  expect(await back(page)).toBe(true)
  await expect(page.getByRole('region', { name: 'Журнал работы' })).toHaveCount(0)
  await expect(page.getByTestId('status')).toBeVisible()
  expect(await back(page)).toBe(false)
})

test('system back closes the dialog before the page under it', async ({ page }) => {
  await launch(page)
  await visit(page, 'app')
  await page.getByTestId('turn-off').click()
  await expect(page.getByTestId('turn-off-dialog')).toBeVisible()
  expect(await back(page)).toBe(true)
  await expect(page.getByTestId('turn-off-dialog')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Приложение' })).toBeVisible()
  expect(await back(page)).toBe(true)
  await expect(page.getByRole('region', { name: 'Приложение' })).toHaveCount(0)
  expect(await back(page)).toBe(false)
})

test('leaving the app never asks anything and never turns it off', async ({ page }) => {
  await launch(page)
  expect(await back(page)).toBe(false)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await calls(page)).filter(([name]) => name === 'turnOff')).toHaveLength(0)
})

test('pages stack: back from the page opened from another page returns to it', async ({ page }) => {
  await launch(page, 'deliveryError')
  await visit(page, 'permissions')
  await page.getByTestId('check-server').getByRole('button', { name: 'Проверить отправку' }).click()
  await expect(page.getByRole('region', { name: 'Доставка' })).toBeVisible()
  await page.getByTestId('back').last().click()
  await expect(page.getByRole('region', { name: 'Доставка' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Разрешения', exact: true })).toBeVisible()
  await page.getByTestId('back').click()
  await expect(page.getByTestId('status')).toBeVisible()
})

test('the back arrow and Escape work like the system button', async ({ page }) => {
  await launch(page)
  await visit(page, 'stats')
  await page.getByRole('button', { name: 'Назад', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Статистика' })).toHaveCount(0)
  await visit(page, 'permissions')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Разрешения', exact: true })).toHaveCount(0)
})

test('the page below keeps its scroll position and typed values after a sub-page', async ({ page }) => {
  await launch(page, 'manyProblems')
  const scroller = page.getByTestId('home-scroll')
  await visit(page, 'log')
  const before = await scroller.evaluate((element) => element.scrollTop)
  expect(before).toBeGreaterThan(0)
  await back(page)
  await expect(page.getByRole('region', { name: 'Журнал работы' })).toHaveCount(0)
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(before)

  await visit(page, 'delivery')
  await page.getByTestId('field-url').fill('https://bot.example:9001')
  await page.evaluate(() => (window as unknown as { refresh: () => void }).refresh())
  await expect(page.getByTestId('field-url')).toHaveValue('https://bot.example:9001')
})

test('data is read again at once when the shell asks and when the page becomes visible', async ({ page }) => {
  await launch(page)
  const first = await readCount(page, 'status')
  await page.evaluate(() => (window as unknown as { refresh: () => void }).refresh())
  await expect.poll(() => readCount(page, 'status')).toBe(first + 1)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => readCount(page, 'status')).toBe(first + 2)
})

test('the bridge is polled slowly: not within 15 seconds, once within 30, never while hidden', async ({ page }) => {
  await page.clock.install({ time: NOW - 5_000 })
  await installBridge(page, healthy())
  await page.goto('/')
  await page.clock.runFor(100)
  await expect(page.getByTestId('status')).toBeVisible()
  await page.clock.pauseAt(NOW)
  const base = await readCount(page, 'status')
  await page.clock.runFor(14_000)
  expect(await readCount(page, 'status')).toBe(base)
  await page.clock.runFor(16_000)
  const polled = await readCount(page, 'status')
  expect(polled).toBeGreaterThan(base)
  expect(polled - base).toBeLessThanOrEqual(1)

  await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }))
  await page.clock.runFor(120_000)
  expect(await readCount(page, 'status')).toBe(polled)
})

test('a phone core that stops answering never freezes the page', async ({ page }) => {
  await page.clock.install({ time: NOW - 5_000 })
  await installBridge(page, healthy())
  await page.goto('/')
  await page.clock.runFor(100)
  await expect(page.getByTestId('status')).toHaveText('Focus работает')
  await slowBridge(page, { silent: true, cycleMs: 600_000 })

  await page.getByTestId('measure-now').click()
  await expect(page.getByTestId('measure-now')).toBeDisabled()
  await page.evaluate(() => (window as unknown as { refresh: () => void }).refresh())
  await page.clock.runFor(15_100)
  await expect(page.getByTestId('no-answer')).toBeVisible()
  await expect(page.getByTestId('status')).toHaveText('Focus работает')
  await page.clock.runFor(90_000)
  await expect(page.getByTestId('measure-now')).toBeEnabled()

  await page.getByTestId('open-permissions').click()
  await expect(page.getByRole('region', { name: 'Разрешения', exact: true })).toBeVisible()
  expect(await back(page)).toBe(true)
  await expect(page.getByTestId('status')).toBeVisible()

  await slowBridge(page, { silent: false })
  await page.evaluate(() => (window as unknown as { refresh: () => void }).refresh())
  await page.clock.runFor(100)
  await expect(page.getByTestId('no-answer')).toHaveCount(0)
})
