import { expect, test } from '@playwright/test'
import { calls, slowBridge } from './fakeBridge'
import { healthy } from './fixtures'
import { launch, shot, VIEW_TITLES } from './helpers'

test('everything works: one sentence, last delivery, summary and one action', async ({ page }) => {
  await launch(page, 'healthy')
  await expect(page.getByTestId('status')).toHaveText('Всё работает')
  await expect(page.getByTestId('delivery-line')).toHaveText('Последняя доставка: 14:02, 3 мин назад')
  await expect(page.getByTestId('problems')).toHaveCount(0)
  await expect(page.getByTestId('screen-time')).toHaveText('5 ч 12 мин')
  await expect(page.getByText('на экране · 47 разблокировок')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'YouTube' }).first()).toContainText('1 ч 12 мин')
  await expect(page.getByRole('listitem').filter({ hasText: 'Сон' })).toContainText('6 ч 10 мин')
  await expect(page.getByRole('listitem').filter({ hasText: 'Сон' })).toContainText(/15 декабря, 02:10\u2060–\u206008:20/)
  await expect(page.getByTestId('measure-now')).toBeVisible()
  for (const row of ['open-permissions', 'open-delivery', 'open-stats', 'open-log', 'open-app']) await expect(page.getByTestId(row)).toBeVisible()
  await shot(page, 'home-healthy')
  await shot(page, 'home-healthy', true)
})

test('measuring now asks the bridge once and shows progress until the cycle really ends', async ({ page }) => {
  await launch(page)
  await slowBridge(page, { cycleMs: 3000 })
  await page.getByTestId('measure-now').click()
  await expect(page.getByTestId('measure-now')).toBeDisabled()
  await expect(page.getByTestId('measure-now')).toContainText('Замеряю')
  await page.waitForTimeout(2000)
  await expect(page.getByTestId('measure-now')).toBeDisabled()
  expect((await calls(page)).filter(([name]) => name === 'sampleNow')).toHaveLength(1)
  await expect(page.getByTestId('measure-now')).toBeEnabled({ timeout: 3000 })
  await expect(page.getByTestId('measure-now')).toHaveText('Замерить сейчас')
})

test('while a measurement runs the rest of the app keeps answering taps', async ({ page }) => {
  await launch(page)
  await slowBridge(page, { cycleMs: 60_000, answerDelayMs: 1500 })
  await page.getByTestId('measure-now').click()
  await expect(page.getByTestId('measure-now')).toBeDisabled()
  const tapped = Date.now()
  await page.getByTestId('open-log').click()
  await expect(page.getByRole('region', { name: VIEW_TITLES.log })).toBeVisible()
  expect(Date.now() - tapped).toBeLessThan(1000)
  await expect(page.getByTestId('log-entry').first()).toBeVisible()
})

test('missing permissions: the sentence counts them and every row has its action', async ({ page }) => {
  await launch(page, 'missingPermissions')
  await expect(page.getByTestId('status')).toHaveText('Нужно внимание: 2 разрешения')
  const rows = page.getByTestId('problems').getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Доступ к истории использования')
  await expect(rows.nth(0).getByRole('button', { name: 'Разрешить' })).toBeVisible()
  await expect(rows.nth(1)).toContainText('Без оптимизации батареи')
  await shot(page, 'home-missing')
  await rows.nth(0).getByRole('button', { name: 'Разрешить' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'usage'])
})

test('many problems: the list is capped and leads to the permissions page', async ({ page }) => {
  await launch(page, 'manyProblems')
  await expect(page.getByTestId('status')).toHaveText('Нужно внимание: 7 разрешений')
  await expect(page.getByTestId('problems').getByRole('button', { name: 'Разрешить' })).toHaveCount(4)
  await shot(page, 'home-many')
  await shot(page, 'home-many', true)
  await page.getByTestId('problems').getByRole('button', { name: 'Ещё 3' }).click()
  await expect(page.getByRole('region', { name: 'Разрешения', exact: true })).toBeVisible()
})

test('delivery error: the problem row leads to the delivery page', async ({ page }) => {
  await launch(page, 'deliveryError')
  await expect(page.getByTestId('status')).toHaveText('Нужно внимание: связь с ботом')
  await expect(page.getByTestId('delivery-line')).toHaveText('Последняя доставка: 10:55, 3 ч 10 мин назад')
  const row = page.getByTestId('problem-server')
  await expect(row).toContainText('Не найден адрес сервера')
  await expect(row).not.toContainText('dial tcp')
  await shot(page, 'home-delivery-error')
  await row.getByRole('button', { name: 'Исправить' }).click()
  await expect(page.getByRole('region', { name: 'Доставка' })).toBeVisible()
})

test('an empty day says so instead of showing zeros', async ({ page }) => {
  await launch(page, 'emptyDay')
  await expect(page.getByText('Данных за сегодня пока нет')).toBeVisible()
  await expect(page.getByTestId('screen-time')).toHaveCount(0)
  await expect(page.getByTestId('delivery-line')).toHaveText('Ничего ещё не доставлено')
  await shot(page, 'home-empty')
})

test('long application names wrap inside the screen', async ({ page }) => {
  await launch(page, 'longApplicationNames')
  await expect(page.getByText('Очень длинное название приложения').first()).toBeVisible()
  await shot(page, 'home-long')
  await shot(page, 'home-long', true)
})

test('opened outside the phone the page says there is no data', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('status')).toHaveText('Открыто вне телефона')
  await expect(page.getByTestId('measure-now')).toBeVisible()
})

test('band data not passed on: the day says the new sleep and workouts are still on the band and opens Mi Fitness', async ({ page }) => {
  const scenario = healthy()
  scenario.checks = [
    ...scenario.checks,
    {
      id: 'band_sync',
      title: 'Передача с браслета',
      state: 'warn',
      detail:
        'Mi Fitness не передавал данные браслета с 13.12 22:00: он передаёт их, только пока открыт, и сон с тренировками после этого ещё на браслете. Открой Mi Fitness, а чтобы он передавал сам, разреши ему в настройках батареи работу в фоне и автозапуск',
      action: 'Открыть',
      required: false,
    },
  ]
  await launch(page, scenario)
  const row = page.getByTestId('band-stale')
  await expect(row).toContainText('Новые данные ещё на браслете')
  await expect(row).toContainText('Mi Fitness не передавал данные браслета с 13 декабря, 22:00: он передаёт их, только пока открыт, и сон с тренировками после этого ещё на браслете.')
  await expect(row).not.toContainText('автозапуск')
  await page.getByRole('button', { name: 'Открыть Mi Fitness' }).scrollIntoViewIfNeeded()
  await shot(page, 'home-band-stale')
  await page.getByRole('button', { name: 'Открыть Mi Fitness' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'band_sync'])
  await expect(page.getByTestId('status')).toHaveText('Всё работает')
  await page.getByTestId('open-permissions').click()
  await expect(page.getByTestId('check-band_sync').getByRole('button', { name: 'Открыть' })).toBeVisible()
})

test('band data passed on recently: nothing about the band on the day', async ({ page }) => {
  const scenario = healthy()
  scenario.checks = [
    ...scenario.checks,
    { id: 'band_sync', title: 'Передача с браслета', state: 'ok', detail: 'Mi Fitness передал данные 15.12 13:40', action: '', required: false },
  ]
  await launch(page, scenario)
  await expect(page.getByTestId('band-stale')).toHaveCount(0)
  await expect(page.getByTestId('status')).toHaveText('Всё работает')
})
