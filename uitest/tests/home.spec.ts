import { expect, test } from '@playwright/test'
import { calls, slowBridge } from './fakeBridge'
import { healthy } from './fixtures'
import { launch, redMarks, shot, VIEW_TITLES } from './helpers'

test('everything works: one sentence, three facts with times, nothing to fix', async ({ page }) => {
  await launch(page, 'healthy')
  await expect(page.getByTestId('status')).toHaveText('Всё работает')
  await expect(page.getByTestId('fix')).toHaveCount(0)
  await expect(page.getByTestId('fact-collect')).toContainText('Сбор на телефоне')
  await expect(page.getByTestId('fact-collect-word')).toHaveText('Идёт')
  await expect(page.getByTestId('fact-collect')).toContainText('Последний замер 5 мин назад')
  await expect(page.getByTestId('fact-bot-word')).toHaveText('Получает')
  await expect(page.getByTestId('fact-bot')).toContainText('Последние данные: 14:02, 3 мин назад')
  await expect(page.getByTestId('fact-background-word')).toHaveText('Работает')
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

test('the first screen shows the status, the three facts and the measure button without scrolling', async ({ page }) => {
  await launch(page, 'healthy')
  const height = page.viewportSize()?.height ?? 0
  for (const id of ['status', 'fact-collect', 'fact-bot', 'fact-background', 'measure-now']) {
    const box = await page.getByTestId(id).boundingBox()
    expect(box, id).not.toBeNull()
    expect((box?.y ?? 0) + (box?.height ?? 0), id).toBeLessThan(height)
  }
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

test('the settings were opened after the last stop: nothing is red, nothing to fix, the screen says when the answer comes', async ({ page }) => {
  await launch(page, 'settingsSeen')
  await expect(page.getByTestId('status')).toHaveText('Сбор идёт')
  await expect(page.getByTestId('summary')).toHaveText('Исправлять нечего. Работу в фоне Focus проверяет сам.')
  await expect(page.getByTestId('fix')).toHaveCount(0)
  await expect(page.getByTestId('more-fixes')).toHaveCount(0)
  await expect(page.getByTestId('fact-background-word')).toHaveText('Проверяется')
  await expect(page.getByTestId('fact-background')).toContainText('С 15 декабря, 13:40 сбор идёт без остановок, ответ будет к 15 декабря, 19:40')
  await expect(page.getByTestId('open-permissions')).toContainText('Проверяется')
  expect(await redMarks(page)).toBe(0)
  await shot(page, 'home-settings-seen')
})

test('autostart and night not checked yet: the screen does not say everything works and leads to the phone page of Focus', async ({ page }) => {
  await launch(page, 'unverified')
  await expect(page.getByTestId('status')).toHaveText('Разрешите Focus работать в фоне')
  await expect(page.getByTestId('status')).not.toHaveText('Всё работает')
  await expect(page.getByTestId('fact-collect-word')).toHaveText('Идёт')
  await expect(page.getByTestId('fact-background-word')).toHaveText('Не проверена')
  await expect(page.getByTestId('fact-background')).toContainText('Не проверено: работа без остановок, работа ночью')
  await expect(page.getByTestId('fix-steps')).toContainText('Приложения → Focus → Использование батареи')
  await expect(page.getByTestId('fix-steps')).toContainText('Включите «Автозапуск» и «Разрешить фоновую активность»')
  await expect(page.getByTestId('more-fixes')).toContainText('Ещё 1 пункт')
  await shot(page, 'home-unverified')
  await page.getByTestId('fix-action').click()
  expect(await calls(page)).toContainEqual(['openCheck', 'background'])
})

test('autostart that the phone stopped: one sentence about what happened, one button to the page where it is switched on', async ({ page }) => {
  await launch(page, 'autostartOff')
  await expect(page.getByTestId('status')).toHaveText('Телефон останавливал Focus')
  await expect(page.getByTestId('summary')).toContainText('15 декабря, 11:06 телефон остановил Focus, сбор стоял до 15 декабря, 13:30')
  await expect(page.getByTestId('fact-background-word')).toHaveText('Прерывалась')
  await expect(page.getByTestId('fix-action')).toHaveText('Открыть настройки Focus')
  await shot(page, 'home-autostart-off')
  await page.getByTestId('fix-action').click()
  expect(await calls(page)).toContainEqual(['openCheck', 'background'])
})

test('a stop by clearing the recent apps: the settings are not blamed, the steps name the lock and the answer is one tap', async ({ page }) => {
  await launch(page, 'cleanedUp')
  await expect(page.getByTestId('status')).toHaveText('Телефон останавливал Focus')
  await expect(page.getByTestId('summary')).toContainText('похоже, при очистке недавних приложений')
  await expect(page.getByTestId('fix')).not.toContainText('Автозапуск')
  await expect(page.getByTestId('fix-steps')).toContainText('В меню карточки выберите замок')
  await shot(page, 'home-cleaned-up')
  await page.getByTestId('fix-action').click()
  expect(await calls(page)).toContainEqual(['openCheck', 'recents_lock'])
})

test('night optimization that stopped collection: the button leads to the battery settings', async ({ page }) => {
  await launch(page, 'nightOff')
  await expect(page.getByTestId('status')).toHaveText('Ночью сбор прерывался')
  await expect(page.getByTestId('summary')).toContainText('15 декабря, 03:10 телефон остановил сбор')
  await expect(page.getByTestId('fix-steps')).toContainText('Оптимизация в режиме сна')
  await expect(page.getByTestId('fix-action')).toHaveText('Открыть настройки батареи')
  await shot(page, 'home-night-off')
  await page.getByTestId('fix-action').click()
  expect(await calls(page)).toContainEqual(['openCheck', 'night'])
})

test('collection stopped by the system: says so, when it last ran, that the bot is behind, and restarts it', async ({ page }) => {
  await launch(page, 'collectionStopped')
  await expect(page.getByTestId('status')).toHaveText('Сбор остановлен')
  await expect(page.getByTestId('summary')).toContainText('Последний замер 15 декабря, 10:25')
  await expect(page.getByTestId('fact-collect-word')).toHaveText('Остановлен')
  await expect(page.getByTestId('fact-collect')).toContainText('Последний замер 10:25')
  await expect(page.getByTestId('fact-bot-word')).toHaveText('Давно не было')
  await expect(page.getByTestId('fact-bot')).toContainText('Последние данные: 10:25, 3 ч 40 мин назад')
  await expect(page.getByTestId('more-fixes')).toContainText('Ещё 2 пункта')
  await shot(page, 'home-collection-stopped')
  await page.getByTestId('fix-action').click()
  expect(await calls(page)).toContainEqual(['openCheck', 'service'])
})

test('missing permission: the sentence names it and the button leads to its system page', async ({ page }) => {
  await launch(page, 'missingPermissions')
  await expect(page.getByTestId('status')).toHaveText('Нет доступа к истории использования')
  await expect(page.getByTestId('summary')).toContainText('Без него Focus не видит экран')
  await expect(page.getByTestId('fix-action')).toHaveText('Выдать доступ')
  await expect(page.getByTestId('more-fixes')).toContainText('Ещё 3 пункта')
  await shot(page, 'home-missing')
  await page.getByTestId('fix-action').click()
  expect(await calls(page)).toContainEqual(['openCheck', 'usage'])
})

test('many problems: one at a time, the rest behind one row that leads to the permissions page', async ({ page }) => {
  await launch(page, 'manyProblems')
  await expect(page.getByTestId('status')).toHaveText('Нет доступа к истории использования')
  await expect(page.getByTestId('fix-action')).toHaveCount(1)
  await expect(page.getByTestId('more-fixes')).toContainText('Ещё 8 пунктов')
  await shot(page, 'home-many')
  await shot(page, 'home-many', true)
  await page.getByTestId('more-fixes').click()
  await expect(page.getByRole('region', { name: 'Разрешения', exact: true })).toBeVisible()
})

test('one missing setting is named on the screen exactly once', async ({ page }) => {
  await launch(page, 'batteryOnly')
  await expect(page.getByTestId('status')).toHaveText('Батарея оптимизирует Focus')
  await expect(page.getByText('Батарея оптимизирует Focus')).toHaveCount(1)
  await expect(page.getByTestId('fact-background-word')).toHaveText('Прерывалась')
  await expect(page.getByTestId('fact-background')).toContainText('Что сделать, сказано выше')
  await expect(page.getByTestId('fix-action')).toHaveText('Отключить оптимизацию')
  await expect(page.getByTestId('more-fixes')).toHaveCount(0)
  await shot(page, 'home-battery-only')
})

test('delivery error: the bot fact says data does not arrive, with the reason, and the button leads to the delivery page', async ({ page }) => {
  await launch(page, 'deliveryError')
  await expect(page.getByTestId('status')).toHaveText('Данные не доходят до бота')
  await expect(page.getByTestId('summary')).toContainText('Не найден адрес сервера')
  await expect(page.getByTestId('summary')).not.toContainText('dial tcp')
  await expect(page.getByTestId('fact-bot-word')).toHaveText('Не доходят')
  await expect(page.getByTestId('fact-bot')).toContainText('Последние данные: 10:55, 3 ч 10 мин назад')
  await shot(page, 'home-delivery-error')
  await page.getByTestId('fix-action').click()
  await expect(page.getByRole('region', { name: 'Доставка' })).toBeVisible()
})

test('no bot address: the status says it and the button leads to the delivery page', async ({ page }) => {
  await launch(page, 'noAddress')
  await expect(page.getByTestId('status')).toHaveText('Адрес бота не задан')
  await expect(page.getByTestId('fact-bot-word')).toHaveText('Не настроено')
  await shot(page, 'home-no-address')
  await page.getByTestId('fix-action').click()
  await expect(page.getByRole('region', { name: 'Доставка' })).toBeVisible()
})

test('an empty day says so instead of showing zeros, and the bot fact says nothing was sent yet', async ({ page }) => {
  await launch(page, 'emptyDay')
  await expect(page.getByText('Данных за сегодня пока нет')).toBeVisible()
  await expect(page.getByTestId('screen-time')).toHaveCount(0)
  await expect(page.getByTestId('fact-bot')).toContainText('Данные ещё не отправлялись')
  await expect(page.getByTestId('status')).toHaveText('Бот пока не получил данных')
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
  await expect(page.getByTestId('check-band_sync').getByRole('button', { name: 'Открыть Mi Fitness' })).toBeVisible()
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

test('the home screen says how many hours of the last day Focus worked and what stopped it', async ({ page }) => {
  await launch(page, 'autostartOff')
  await expect(page.getByTestId('last-day-title')).toHaveText('За сутки Focus работал 14 ч 1 мин из 24 ч')
  await expect(page.getByTestId('last-day')).toContainText('01:35–09:10: смахнули из недавних')
  await expect(page.getByTestId('last-day')).toContainText('11:06–13:30: телефон не давал работать')
  const card = await page.getByTestId('last-day').boundingBox()
  const facts = await page.getByTestId('facts').boundingBox()
  expect(card?.y ?? 0).toBeLessThan(facts?.y ?? 0)
  await expect(page.getByTestId('fix-steps')).toContainText('Смахните Focus из недавних и не открывайте полчаса')
  await shot(page, 'home-last-day', true)
})

test('a stop during the day is not hidden behind "everything works" even when the settings look right', async ({ page }) => {
  await launch(page, 'stoppedToday')
  await expect(page.getByTestId('status')).toHaveText('Focus останавливался за сутки')
  await expect(page.getByTestId('summary')).toHaveText('Остановок за сутки: 2.')
  await expect(page.getByTestId('last-day')).toContainText('01:35–09:10: смахнули из недавних')
  await expect(page.getByTestId('fact-background-word')).toHaveText('Прерывалась')
  await expect(page.getByTestId('last-day')).toContainText('11:06–13:30: телефон не давал работать')
  await shot(page, 'home-stopped-today', true)
})

test('a day without stops says so below the facts', async ({ page }) => {
  await launch(page, 'healthy')
  await expect(page.getByTestId('last-day-title')).toHaveText('За сутки Focus работал 23 ч 50 мин из 24 ч')
  await expect(page.getByTestId('last-day')).toContainText('Без остановок')
  await expect(page.getByText('Замер раз в 10 минут')).toHaveCount(0)
})
