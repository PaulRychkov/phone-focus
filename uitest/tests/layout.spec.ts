import { expect, test } from '@playwright/test'
import { audit, launch, PAGE_VIEWS, setTextScale, shot, visit, type View } from './helpers'
import { scenarios, type ScenarioName } from './fixtures'

const WIDTHS = [360, 390, 412]
const ALLOWED_SIZES = [12, 14, 16, 20, 28]
const SCENARIOS = Object.keys(scenarios) as ScenarioName[]
const VIEWS: View[] = ['home', ...PAGE_VIEWS]
const LONG_TEST_MS = 150_000
const PAGE_SHOT_SCENARIOS: ScenarioName[] = ['healthy', 'manyProblems', 'deliveryError', 'longApplicationNames']

test.describe.configure({ timeout: LONG_TEST_MS })

for (const name of SCENARIOS) {
  test(`${name}: nothing leaves the screen at 360, 390 and 412 wide`, async ({ page }) => {
    await launch(page, name)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      for (const view of VIEWS) {
        await visit(page, view)
        const result = await audit(page)
        expect(result.overflow, `${name} ${view} ${width}`).toEqual([])
        if (view !== 'home') await page.getByTestId('back').last().click()
      }
    }
  })

  test(`${name}: everything that can be pressed is at least 48 by 48`, async ({ page }) => {
    await launch(page, name)
    for (const view of VIEWS) {
      await visit(page, view)
      const result = await audit(page)
      expect(result.smallTargets, `${name} ${view}`).toEqual([])
      if (view !== 'home') await page.getByTestId('back').last().click()
    }
  })

  test(`${name}: text scaled to 130 percent still fits and stays pressable`, async ({ page }) => {
    await launch(page, name)
    await setTextScale(page, 130)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      for (const view of VIEWS) {
        await visit(page, view)
        const result = await audit(page)
        expect(result.overflow, `${name} ${view} ${width}`).toEqual([])
        expect(result.smallTargets, `${name} ${view} ${width}`).toEqual([])
        if (width === 360 && (name === 'manyProblems' || name === 'longApplicationNames')) {
          await shot(page, `scale130-${name}-${view}`, true)
        }
        if (view !== 'home') await page.getByTestId('back').last().click()
      }
    }
  })

  test(`${name}: colours, type and buttons follow the design system`, async ({ page }) => {
    await launch(page, name)
    for (const view of VIEWS) {
      await visit(page, view)
      const result = await audit(page)
      const label = `${name} ${view}`
      expect(result.foreignColors, label).toEqual([])
      for (const size of result.fontSizes) expect(ALLOWED_SIZES, `${label} font ${size}`).toContain(size)
      for (const weight of result.fontWeights) expect(['400', '500', '600'], `${label} weight`).toContain(weight)
      expect(result.letterSpacings.filter((value) => value !== 'normal' && value !== '0px'), label).toEqual([])
      expect(result.filledButtons, `${label} filled buttons`).toBeLessThanOrEqual(1)
      if (view !== 'home') await page.getByTestId('back').last().click()
    }
  })

  test(`${name}: screenshots of every screen at 360, 390 and 412`, async ({ page }) => {
    await launch(page, name)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 })
      await page.getByTestId('home-scroll').evaluate((element) => element.scrollTo(0, 0))
      await shot(page, `view-${name}-home`)
      await shot(page, `view-${name}-home`, true)
      if (!PAGE_SHOT_SCENARIOS.includes(name)) continue
      for (const view of PAGE_VIEWS) {
        await visit(page, view)
        await shot(page, `view-${name}-${view}`, true)
        await page.getByTestId('back').last().click()
      }
    }
  })
}

test('Inter is bundled and used for Cyrillic and digits', async ({ page }) => {
  await launch(page)
  const loaded = await page.evaluate(() =>
    Array.from(document.fonts)
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replace(/"/g, '')),
  )
  expect(loaded.filter((family) => family === 'Inter').length).toBeGreaterThanOrEqual(2)
  const family = await page.getByTestId('status').evaluate((element) => getComputedStyle(element).fontFamily)
  expect(family).toMatch(/^Inter/)
  const numbers = await page.getByTestId('screen-time').evaluate((element) => getComputedStyle(element).fontVariantNumeric)
  expect(numbers).toContain('tabular-nums')
})
