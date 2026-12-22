import { expect, test } from '@playwright/test'
import { launch, shot, visit, type View } from './helpers'
import type { ScenarioName } from './fixtures'

const PHONES = [
  { width: 393, height: 852 },
  { width: 360, height: 800 },
]

const HOME_STATES: ScenarioName[] = [
  'healthy',
  'unverified',
  'autostartOff',
  'nightOff',
  'collectionStopped',
  'missingPermissions',
  'manyProblems',
  'deliveryError',
  'noAddress',
  'emptyDay',
  'longApplicationNames',
]

const PAGE_STATES: Array<[View, ScenarioName[]]> = [
  ['permissions', ['healthy', 'unverified', 'autostartOff', 'nightOff', 'collectionStopped', 'missingPermissions', 'manyProblems', 'longApplicationNames']],
  ['delivery', ['healthy', 'deliveryError', 'noAddress']],
  ['log', ['healthy', 'emptyDay']],
  ['stats', ['healthy', 'emptyDay', 'longApplicationNames']],
  ['app', ['healthy']],
]

test.describe.configure({ timeout: 180_000 })

for (const phone of PHONES) {
  test.describe(`${phone.width}x${phone.height}`, () => {
    test.use({ viewport: phone })

    for (const name of HOME_STATES) {
      test(`${name}: home`, async ({ page }) => {
        await launch(page, name)
        await shot(page, `state-${name}-home`)
        await shot(page, `state-${name}-home`, true)
      })
    }

    for (const [view, names] of PAGE_STATES) {
      for (const name of names) {
        test(`${name}: ${view}`, async ({ page }) => {
          await launch(page, name)
          await visit(page, view)
          await shot(page, `state-${name}-${view}`, true)
        })
      }
    }

    test('log: problems only', async ({ page }) => {
      await launch(page, 'healthy')
      await visit(page, 'log')
      await page.getByRole('radio', { name: 'Проблемы' }).click()
      await expect(page.getByRole('radio', { name: 'Проблемы' })).toHaveAttribute('aria-checked', 'true')
      await shot(page, 'state-healthy-log-problems', true)
    })

    test('dialogs: autostart check and turning off', async ({ page }) => {
      await launch(page, 'autostartOff')
      await visit(page, 'permissions')
      await page.getByTestId('autostart-test').first().scrollIntoViewIfNeeded()
      await page.getByTestId('autostart-test').first().click()
      await expect(page.getByTestId('autostart-dialog')).toBeVisible()
      await shot(page, 'state-dialog-autostart')
      await page.getByTestId('autostart-cancel').click()
      await page.getByTestId('back').last().click()
      await visit(page, 'app')
      await page.getByTestId('turn-off').click()
      await expect(page.getByTestId('turn-off-dialog')).toBeVisible()
      await shot(page, 'state-dialog-turn-off')
      await page.getByTestId('turn-off-confirm').click()
      await expect(page.getByTestId('turn-off-progress')).toBeVisible()
      await shot(page, 'state-dialog-turn-off-progress')
    })
  })
}
