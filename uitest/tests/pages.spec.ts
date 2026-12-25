import { expect, test } from '@playwright/test'
import { calls } from './fakeBridge'
import { healthy, healthyChecks, withChecks } from './fixtures'
import { launch, redMarks, shot, visit } from './helpers'

test('permissions: the verdict, three groups, every row says its own state, problems first', async ({ page }) => {
  await launch(page, 'manyProblems')
  await visit(page, 'permissions')
  const region = page.getByRole('region', { name: 'Разрешения', exact: true })
  await expect(page.getByTestId('permissions-verdict')).toHaveText('Нужно исправить: 9 пунктов')
  await expect(page.getByTestId('permissions-summary')).toContainText('Работа в фоне: 2 из 7 · Доступ к данным: 6 из 10')
  const sections = region.locator('section')
  await expect(sections.nth(0).getByRole('heading', { level: 2 })).toHaveText('Работа в фоне')
  await expect(sections.nth(0)).toContainText('2 из 7')
  await expect(sections.nth(1).getByRole('heading', { level: 2 })).toHaveText('Доступ к данным')
  await expect(sections.nth(1)).toContainText('6 из 10')
  await expect(sections.nth(2).getByRole('heading', { level: 2 })).toHaveText('Что идёт сейчас')
  await expect(sections.nth(3).getByRole('heading', { level: 2 })).toHaveText('Если страница не открылась')
  await expect(page.getByTestId('status-usage')).toHaveText('Не выдано')
  await expect(page.getByTestId('status-health_steps')).toHaveText('Выдано')
  await expect(page.getByTestId('status-health')).toHaveText('Установлен')
  await expect(page.getByTestId('status-battery')).toHaveText('Нужно исправить')
  await expect(page.getByTestId('status-unused')).toHaveText('В порядке')
  await expect(page.getByTestId('check-usage')).toContainText('Без него нет экрана')
  await expect(page.getByTestId('check-health_steps').getByRole('button')).toHaveCount(0)
  await expect(page.getByTestId('status-autostart')).toHaveText('Не проверена')
  await expect(page.getByTestId('status-night')).toHaveText('Не проверена')
  await expect(page.getByTestId('check-night')).not.toContainText('Android не сообщает')
  await expect(page.getByTestId('steps-night')).toContainText('выключите «Оптимизация в режиме сна»')
  await expect(page.getByTestId('check-service')).toContainText('Последний замер 15 декабря, 14:00 (по будильнику)')
  await expect(page.getByTestId('status-service')).toHaveText('Идёт')
  await expect(page.getByTestId('status-server')).toHaveText('На связи')
  const background = sections.nth(0).getByRole('listitem')
  await expect(background.nth(0)).toContainText('Без оптимизации батареи')
  await shot(page, 'permissions')
  await shot(page, 'permissions', true)
  await page.getByTestId('check-battery').getByRole('button', { name: 'Отключить оптимизацию' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'battery'])
  await page.getByTestId('check-usage').getByRole('button', { name: 'Выдать доступ' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'usage'])
})

test('permissions: everything granted and checked says so in one line, rows show their words', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'permissions')
  await expect(page.getByTestId('permissions-verdict')).toHaveText('Всё в порядке')
  await expect(page.getByTestId('permissions-summary')).toContainText('Работа в фоне: 7 из 7 · Доступ к данным: 10 из 10')
  await expect(page.getByTestId('status-autostart')).toHaveText('Работает')
  await expect(page.getByTestId('status-night')).toHaveText('Работает')
  await expect(page.getByTestId('check-autostart')).toContainText('Focus закрылся и сам запустился снова')
  await expect(page.getByTestId('status-usage')).toHaveText('Выдано')
  await shot(page, 'permissions-healthy', true)
})

test('permissions: the phone settings come first and say where to tap, and the check closes Focus only after a confirmation', async ({ page }) => {
  await launch(page, 'autostartOff')
  await visit(page, 'permissions')
  await expect(page.getByTestId('permissions-verdict')).toHaveText('Нужно исправить: 2 пункта')
  await expect(page.getByTestId('status-autostart')).toHaveText('Прерывалась')
  await expect(page.getByTestId('check-autostart')).toContainText('15 декабря, 11:06 телефон остановил Focus')
  await expect(page.getByTestId('steps-autostart')).toContainText('Приложения → Focus → Использование батареи')
  await expect(page.getByTestId('steps-autostart')).toContainText('Проверьте, что включены «Автозапуск» и «Разрешить фоновую активность»')
  await expect(page.getByTestId('steps-night')).toContainText('Дополнительные настройки → выключите «Оптимизация в режиме сна»')
  const first = page.getByRole('region', { name: 'Разрешения', exact: true }).locator('section').first().getByRole('listitem').first()
  await expect(first).toContainText('Работа без остановок')
  await shot(page, 'permissions-autostart-off', true)
  await page.getByTestId('check-night').getByRole('button', { name: 'Открыть настройки батареи' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'night'])
  await page.getByTestId('check-autostart').getByRole('button', { name: 'Открыть настройки Focus' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'background'])
  await page.getByTestId('open-autostart-list').click()
  expect(await calls(page)).toContainEqual(['openCheck', 'autostart'])
  await page.getByTestId('open-app-details').click()
  expect(await calls(page)).toContainEqual(['openAppDetails'])
})

test('permissions: after the settings were opened nothing is red and the rows say what is awaited and why the old stop does not count', async ({ page }) => {
  await launch(page, 'settingsSeen')
  await visit(page, 'permissions')
  await expect(page.getByTestId('permissions-verdict')).toHaveText('Исправлять нечего')
  await expect(page.getByTestId('permissions-summary')).toContainText('Работа в фоне: 5 из 7, проверяется 2')
  await expect(page.getByTestId('status-autostart')).toHaveText('Проверяется')
  await expect(page.getByTestId('status-night')).toHaveText('Проверяется')
  await expect(page.getByTestId('check-autostart')).toContainText('Прошлая остановка, 14 декабря, 19:20, не в счёт')
  await expect(page.getByTestId('steps-autostart')).toHaveCount(0)
  await expect(page.getByTestId('steps-night')).toHaveCount(0)
  await expect(page.getByTestId('check-night').getByRole('button')).toHaveCount(0)
  await expect(page.getByTestId('check-autostart').getByRole('button')).toHaveCount(0)
  expect(await redMarks(page)).toBe(0)
  await shot(page, 'permissions-settings-seen', true)
})

test('permissions: exactly one filled button, on the first problem', async ({ page }) => {
  await launch(page, 'manyProblems')
  await visit(page, 'permissions')
  const filled = await page.getByRole('region', { name: 'Разрешения', exact: true }).getByRole('button').evaluateAll(
    (buttons) => buttons.filter((button) => getComputedStyle(button).backgroundColor === 'rgb(0, 125, 156)').map((button) => button.textContent),
  )
  expect(filled).toEqual(['Выдать доступ'])
})

test('permissions: the bot link row opens the delivery page', async ({ page }) => {
  await launch(page, 'deliveryError')
  await visit(page, 'permissions')
  await expect(page.getByTestId('check-server')).toContainText('Не найден адрес сервера')
  await expect(page.getByTestId('status-server')).toHaveText('Нет связи')
  await page.getByTestId('check-server').getByRole('button', { name: 'Открыть доставку' }).click()
  await expect(page.getByRole('region', { name: 'Доставка' })).toBeVisible()
})

test('delivery: queue, readable error, hidden token and sending now', async ({ page }) => {
  await launch(page, 'deliveryError')
  await visit(page, 'delivery')
  await expect(page.getByTestId('delivery-title')).toHaveText('Данные не доходят до бота')
  await expect(page.getByTestId('delivery-state')).toContainText('Последние данные: 10:55, 3 ч 10 мин назад')
  await expect(page.getByTestId('queue')).toContainText('14 пакетов')
  const error = page.getByTestId('last-error')
  await expect(error).toContainText('Не найден адрес сервера')
  await expect(error).toContainText('Последняя ошибка · 9 мин назад')
  const text = (await page.getByRole('region', { name: 'Доставка' }).innerText()).toLowerCase()
  for (const english of ['dial tcp', 'no such host', 'post "', 'deadline']) expect(text).not.toContain(english)
  await expect(page.getByText('Сервер не ответил вовремя')).toBeVisible()
  const token = page.getByTestId('field-token')
  await expect(token).toHaveValue('test-token-value')
  expect(await token.evaluate((input) => getComputedStyle(input).getPropertyValue('-webkit-text-security'))).toBe('disc')
  await page.getByRole('button', { name: 'Показать' }).click()
  expect(await token.evaluate((input) => getComputedStyle(input).getPropertyValue('-webkit-text-security'))).toBe('none')
  await page.getByRole('button', { name: 'Скрыть' }).click()
  await shot(page, 'delivery-error')
  await shot(page, 'delivery-error', true)
  await page.getByTestId('send-now').click()
  await expect(page.getByTestId('send-now')).toContainText('Отправляю')
  expect(await calls(page)).toContainEqual(['openCheck', 'server'])
  await expect(page.getByTestId('send-now')).toHaveText('Отправить сейчас')
})

test('delivery: the address is validated, trimmed and saved', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'delivery')
  const save = page.getByTestId('save-address')
  await expect(save).toBeDisabled()
  await page.getByTestId('field-url').fill('bot.example:9000')
  await expect(page.getByText('Адрес должен начинаться с http:// или https://')).toBeVisible()
  await expect(save).toBeDisabled()
  await page.getByTestId('field-url').fill('  https://bot.example:9000  ')
  await page.getByTestId('field-chat').fill('12a3-4b5')
  await expect(page.getByTestId('field-chat')).toHaveValue('123-45')
  await expect(save).toBeEnabled()
  await save.click()
  expect(await calls(page)).toContainEqual(['save', 'https://bot.example:9000', 'test-token-value', '123-45'])
  await expect(page.getByText('Сохранено')).toBeVisible()
  await expect(save).toBeDisabled()
})

test('delivery: no address — the form comes first, there is nothing to send and the page says why', async ({ page }) => {
  await launch(page, 'noAddress')
  await visit(page, 'delivery')
  await expect(page.getByTestId('delivery-title')).toHaveText('Адрес бота не задан')
  await expect(page.getByTestId('send-now')).toHaveCount(0)
  await expect(page.getByTestId('queue')).toContainText('6 пакетов')
  await expect(page.getByTestId('field-url')).toHaveValue('')
  const form = await page.getByTestId('address-form').boundingBox()
  const history = await page.getByRole('heading', { name: 'Что дошло до бота' }).boundingBox()
  expect(form?.y ?? 0).toBeLessThan(history?.y ?? 0)
  await shot(page, 'delivery-no-address', true)
})

test('delivery: an empty history is explained and nothing is shown as delivered', async ({ page }) => {
  await launch(page, 'emptyDay')
  await visit(page, 'delivery')
  await expect(page.getByText('Ничего ещё не дошло')).toBeVisible()
  await expect(page.getByText('Сбор ещё не запускался')).toBeVisible()
  await expect(page.getByTestId('queue')).toContainText('0 пакетов')
})

test('log: day headers, times, readable text and the problems filter', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'log')
  const headers = page.getByRole('region', { name: 'Журнал работы' }).getByRole('heading', { level: 2 })
  await expect(headers.nth(0)).toHaveText('Сегодня')
  await expect(headers.nth(1)).toHaveText('Вчера')
  await expect(headers.nth(2)).toHaveText('13 декабря')
  const entries = page.getByTestId('log-entry')
  await expect(entries.first()).toContainText('14:00')
  await expect(entries.first()).toContainText('Отправка')
  await expect(entries.first()).toContainText('Отправлено 3')
  await shot(page, 'log')
  await shot(page, 'log', true)
  const text = await page.getByRole('region', { name: 'Журнал работы' }).innerText()
  for (const technical of ['dial tcp', 'no such host', 'SecurityException', 'Unprocessable', '{"error"', 'chat_id', 'phone-usage']) {
    expect(text).not.toContain(technical)
  }
  await expect(page.getByText('Не отправлено снимок: не найден адрес сервера')).toBeVisible()
  await page.getByRole('radio', { name: 'Проблемы' }).click()
  await expect(page.getByRole('radio', { name: 'Проблемы' })).toHaveAttribute('aria-checked', 'true')
  await expect(entries).toHaveCount(4)
  await expect(entries.first()).toContainText('Ошибка')
  await shot(page, 'log-problems')
  await page.getByRole('radio', { name: 'Все' }).click()
  await page.getByRole('button', { name: 'Отправить журнал' }).click()
  expect(await calls(page)).toContainEqual(['shareLog'])
})

test('log: more entries are loaded on request and an empty log says so', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'log')
  await expect(page.getByTestId('log-entry')).toHaveCount(50)
  await page.getByRole('button', { name: 'Показать ещё' }).click()
  await expect(page.getByTestId('log-entry')).toHaveCount(79)
  await expect(page.getByRole('button', { name: 'Показать ещё' })).toHaveCount(0)
})

test('log: an empty log and an empty problems filter explain themselves', async ({ page }) => {
  await launch(page, 'emptyDay')
  await visit(page, 'log')
  await expect(page.getByText('Записей пока нет')).toBeVisible()
  await page.getByRole('radio', { name: 'Проблемы' }).click()
  await expect(page.getByText('Проблем не было')).toBeVisible()
  await shot(page, 'log-empty')
})

test('statistics: total, distracting share, categories and the full application list', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'stats')
  await expect(page.getByTestId('page').getByTestId('screen-time')).toHaveText('5 ч 12 мин')
  await expect(page.getByTestId('distracting')).toContainText('2 ч 4 мин · 40%')
  await expect(page.getByRole('region', { name: 'Статистика' }).getByRole('heading', { name: /Категории/ })).toContainText('· 7')
  await expect(page.getByRole('region', { name: 'Статистика' }).getByRole('heading', { name: /Приложения/ })).toContainText('· 9')
  await expect(page.getByRole('listitem').filter({ hasText: 'Шахматы' })).toContainText('Игры')
  await shot(page, 'stats')
  await shot(page, 'stats', true)
})

test('statistics: an empty day has no figures', async ({ page }) => {
  await launch(page, 'emptyDay')
  await visit(page, 'stats')
  await expect(page.getByTestId('page').getByText('Данных за сегодня пока нет')).toBeVisible()
})

test('application page: version, mode, collection switches and battery help', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'app')
  await expect(page.getByRole('listitem').filter({ hasText: 'Версия' })).toContainText('1.0.15')
  await expect(page.getByRole('listitem').filter({ hasText: 'Закрытие окна и смахивание сбор не выключают' })).toBeVisible()
  await expect(page.getByTestId('collect-events')).toContainText('Последнее событие: 15 декабря, 11:55')
  await expect(page.getByTestId('collect-events')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('collect-media').click()
  expect(await calls(page)).toContainEqual(['setOption', 'media', false])
  await expect(page.getByTestId('collect-media')).toHaveAttribute('aria-checked', 'false')
  await page.getByTestId('collect-health').click()
  expect(await calls(page)).toContainEqual(['setOption', 'health', false])
  await expect(page.getByTestId('collect-band')).toHaveCount(0)
  await expect(page.getByText('Не нажимайте «Остановить»')).toBeVisible()
  await shot(page, 'app')
  await shot(page, 'app', true)
  await page.getByTestId('open-battery').click()
  await page.getByTestId('open-details').click()
  const names = (await calls(page)).map(([name]) => name)
  expect(names).toContain('openBattery')
  expect(names).toContain('openAppDetails')
  await page.getByTestId('open-permissions-from-app').click()
  await expect(page.getByRole('region', { name: 'Разрешения', exact: true })).toBeVisible()
})

test('application page: the app is turned off only by its own button and after a question', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'app')
  await page.getByTestId('turn-off').click()
  const dialog = page.getByTestId('turn-off-dialog')
  await expect(dialog).toContainText('Выключить Focus?')
  await shot(page, 'turn-off-dialog')
  await page.getByTestId('turn-off-cancel').click()
  await expect(dialog).toHaveCount(0)
  expect((await calls(page)).filter(([name]) => name === 'turnOff')).toHaveLength(0)
})

test('turning off: shows calm progress, ignores back and taps, asks the bridge once', async ({ page }) => {
  await launch(page, 'healthy')
  await visit(page, 'app')
  await page.getByTestId('turn-off').click()
  await page.getByTestId('turn-off-confirm').click()
  const progress = page.getByTestId('turn-off-progress')
  await expect(progress).toBeVisible()
  await expect(progress).toContainText('Отправляю накопленное боту')
  await expect(progress).toContainText('до 25 секунд')
  await expect(progress.getByRole('button')).toHaveCount(0)
  await shot(page, 'turn-off-progress')
  expect((await calls(page)).filter(([name]) => name === 'turnOff')).toHaveLength(1)
  expect(await page.evaluate(() => window.handleBack?.())).toBe(true)
  await page.mouse.click(4, 4)
  await expect(progress).toBeVisible()
  expect((await calls(page)).filter(([name]) => name === 'turnOff')).toHaveLength(1)
})

test('permissions: the home screen widget is offered quietly and never counted as a problem', async ({ page }) => {
  await launch(page, 'healthy')
  await expect(page.getByText('Виджет на рабочем столе')).toHaveCount(0)
  await visit(page, 'permissions')
  await expect(page.getByTestId('permissions-verdict')).toHaveText('Всё в порядке')
  await expect(page.getByTestId('permissions-summary')).toContainText('Работа в фоне: 7 из 7')
  await expect(page.getByTestId('status-widget')).toHaveText('Не добавлен')
  await expect(page.getByTestId('check-widget')).toContainText('Покажет экранное время и идёт ли сбор')
  expect(await redMarks(page)).toBe(0)
  await page.getByTestId('check-widget').scrollIntoViewIfNeeded()
  await shot(page, 'permissions-widget')
  await page.getByTestId('check-widget').getByRole('button', { name: 'Добавить на экран' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'widget'])
})

test('permissions: a placed widget is just marked as added', async ({ page }) => {
  const scenario = healthy()
  scenario.checks = withChecks({ widget: { state: 'ok', detail: 'добавлен: экранное время и сбор видно, не открывая Focus', action: '' } })
  await launch(page, scenario)
  await visit(page, 'permissions')
  await expect(page.getByTestId('status-widget')).toHaveText('Добавлен')
  await expect(page.getByTestId('check-widget').getByRole('button')).toHaveCount(0)
})

test('application page: says why the phone closed the app and when the battery exemption went away', async ({ page }) => {
  const scenario = healthy()
  scenario.status = {
    ...scenario.status,
    diagnostics: {
      battery_exempt: false,
      battery_exempt_lost_at: Date.parse('2026-12-15T09:40:00+05:00'),
      standby_bucket: 'rare',
      app_updated_at: Date.parse('2026-12-14T21:00:00+05:00'),
      booted_at: Date.parse('2026-12-10T07:30:00+05:00'),
      last_exit: {
        at: Date.parse('2026-12-15T11:06:00+05:00'),
        kind: 'o-kill',
        code: 40,
        meaning: 'смахнули из недавних',
        text: 'остановлено системой: смахнули из недавних, o-kill(40)',
      },
    },
  }
  await launch(page, scenario)
  await visit(page, 'app')
  await expect(page.getByTestId('last-exit')).toContainText('15 декабря, 11:06: смахнули из недавних.')
  await expect(page.getByTestId('battery-lost')).toContainText('Замечено 15 декабря, 09:40. Сейчас не выдано.')
  await expect(page.getByTestId('standby')).toContainText('используется редко')
  await expect(page.getByTestId('booted-at')).toContainText('10 декабря, 07:30')
  await shot(page, 'app-diagnostics')
})


const bandFetch = (state: 'ok' | 'unknown', cause: string, detail: string, action: string) => ({
  id: 'band_fetch',
  title: 'Забирать данные с браслета самому',
  state,
  detail,
  action,
  required: false,
  cause,
})

const withBandFetch = (...args: Parameters<typeof bandFetch>) => {
  const scenario = healthy()
  scenario.checks = [...healthyChecks(), bandFetch(...args)]
  return scenario
}

test('permissions: the band fetch without its permission waits in the notes, is not red and is not counted', async ({ page }) => {
  await launch(page, withBandFetch('unknown', 'permission', 'разрешите «Поверх других приложений»: Focus будет открывать Mi Fitness, пока экран выключен, и сон с тренировками придут сами', 'Разрешить'))
  await visit(page, 'permissions')
  await expect(page.getByTestId('permissions-verdict')).toHaveText('Всё в порядке')
  const notes = page.locator('section').filter({ has: page.getByRole('heading', { name: 'К сведению' }) })
  await expect(notes.getByTestId('check-band_fetch')).toContainText('пока экран выключен')
  await expect(page.getByTestId('status-band_fetch')).toHaveText('Не разрешено')
  expect(await redMarks(page)).toBe(0)
  await page.getByTestId('check-band_fetch').scrollIntoViewIfNeeded()
  await shot(page, 'permissions-band')
  await page.getByTestId('check-band_fetch').getByRole('button', { name: 'Разрешить' }).click()
  expect(await calls(page)).toContainEqual(['openCheck', 'band_fetch'])
})

test('permissions: the allowed band fetch says how the last attempt ended', async ({ page }) => {
  await launch(page, withBandFetch('ok', '', 'последняя попытка 15.12 07:12: данные пришли', ''))
  await visit(page, 'permissions')
  await expect(page.getByTestId('status-band_fetch')).toHaveText('Включено')
  await expect(page.getByTestId('check-band_fetch')).toContainText('15 декабря, 07:12: данные пришли')
  await expect(page.getByTestId('check-band_fetch').getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'К сведению' })).toHaveCount(0)
})

test('the band fetch switched off leads to its switch, and the switch reaches the bridge', async ({ page }) => {
  await launch(page, withBandFetch('unknown', 'off', 'выключено в настройках приложения', ''))
  await visit(page, 'permissions')
  await expect(page.getByTestId('status-band_fetch')).toHaveText('Выключено')
  await page.getByTestId('check-band_fetch').getByRole('button', { name: 'Открыть настройки' }).click()
  await page.getByTestId('collect-band').click()
  expect(await calls(page)).toContainEqual(['setOption', 'band', false])
  await expect(page.getByTestId('collect-band')).toHaveAttribute('aria-checked', 'false')
})
