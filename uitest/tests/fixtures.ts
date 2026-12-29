export const NOW = Date.parse('2026-12-15T14:05:00+05:00')

const MINUTE = 60_000

export interface CheckFixture {
  id: string
  title: string
  state: 'ok' | 'missing' | 'warn' | 'unknown'
  detail: string
  action: string
  required: boolean
  waiting?: boolean
  cause?: string
}

export interface LogFixture {
  t: string
  level: 'info' | 'warn' | 'error'
  area: string
  msg: string
}

export interface Scenario {
  status: Record<string, unknown>
  snapshot: Record<string, unknown> | null
  checks: CheckFixture[]
  delivery: Record<string, unknown>
  log: LogFixture[]
}

const at = (day: number, time: string) => new Date(Date.parse(`2026-12-${String(day).padStart(2, '0')}T${time}:00+05:00`)).toISOString()
const ago = (minutes: number) => NOW - minutes * MINUTE

const check = (
  id: string,
  title: string,
  state: CheckFixture['state'],
  detail: string,
  action: string,
  required: boolean,
): CheckFixture => ({ id, title, state, detail, action, required })

const baseChecks = (): CheckFixture[] => [
  check('usage', 'Доступ к истории использования', 'ok', 'выдан', 'Выдать', true),
  check('notifications', 'Показ уведомлений', 'ok', 'включён', 'Включить', false),
  check('listener', 'Доступ к уведомлениям', 'ok', 'выдан: видно, что играет, и сбор просыпается от уведомлений', 'Выдать', true),
  check('health', 'Health Connect', 'ok', 'установлен', '', true),
  check('health_sleep', 'Health Connect: сон', 'ok', 'разрешено', 'Разрешить', true),
  check('health_exercise', 'Health Connect: тренировки', 'ok', 'разрешено', 'Разрешить', true),
  check('health_steps', 'Health Connect: шаги', 'ok', 'разрешено', 'Разрешить', false),
  check('health_heart', 'Health Connect: пульс', 'ok', 'разрешено', 'Разрешить', false),
  check('health_body', 'Health Connect: вес, рост, состав тела', 'ok', 'разрешено', 'Разрешить', false),
  check('health_background', 'Health Connect: чтение в фоне', 'ok', 'разрешено', 'Разрешить', true),
  check('health_sleep_data', 'Сон с браслета', 'ok', 'последний: 15.12 02:10–08:20', '', false),
  check('health_workout_data', 'Тренировки с браслета', 'ok', 'последняя: 14.12 18:30–19:40', '', false),
  check('battery', 'Без оптимизации батареи', 'ok', 'приложение не оптимизируется', 'Отключить', true),
  check('background', 'Работа в фоне', 'ok', 'не ограничена', 'Открыть', true),
  check('data', 'Передача данных в фоне', 'ok', 'разрешена', 'Разрешить', true),
  check('alarms', 'Точные будильники', 'ok', 'замер раз в 10 минут по точному будильнику', '', false),
  check('unused', 'Не отзывать разрешения', 'ok', 'система не заберёт разрешения у неоткрываемого приложения', 'Отключить', false),
  check(
    'widget',
    'Виджет на рабочем столе',
    'unknown',
    'покажет экранное время и идёт ли сбор; приложения с виджетом OnePlus и OPPO реже закрывают при очистке',
    'Добавить на экран',
    false,
  ),
  check(
    'autostart',
    'Работа без остановок',
    'unknown',
    'не проверена: Android не сообщает приложениям, включён ли «Автозапуск». Включи «Автозапуск» и «Разрешить фоновую активность», дальше Focus проверит себя сам',
    'Открыть',
    true,
  ),
  check(
    'night',
    'Работа ночью',
    'unknown',
    'не проверена: Android не сообщает приложениям, выключена ли «Оптимизация в режиме сна». Выключи её, а ночью Focus проверит себя сам',
    'Открыть',
    true,
  ),
  check('service', 'Фоновый сбор', 'ok', 'последний замер 15.12 14:00 (alarm)', 'Перезапустить', true),
  check('server', 'Связь с ботом', 'ok', 'бот на связи, последний сигнал 15.12 14:02; в очереди 0', 'Проверить', true),
]

const AUTOSTART_UNKNOWN = {
  state: 'unknown' as const,
  detail:
    'не проверена: Android не сообщает приложениям, включён ли «Автозапуск». Включи «Автозапуск» и «Разрешить фоновую активность», дальше Focus проверит себя сам',
}

const NIGHT_UNKNOWN = {
  state: 'unknown' as const,
  detail: 'не проверена: Android не сообщает приложениям, выключена ли «Оптимизация в режиме сна». Выключи её, а ночью Focus проверит себя сам',
}

const AUTOSTART_WAITING = {
  state: 'unknown' as const,
  waiting: true,
  detail:
    'проверяется: с 15.12 13:40 сбор идёт без остановок, ответ будет к 15.12 19:40. Прошлая остановка, 14.12 19:20, не в счёт: она была до того, как открывали настройки',
}

const NIGHT_WAITING = {
  state: 'unknown' as const,
  waiting: true,
  detail:
    'проверяется: ответ будет утром, после ближайшей ночи. Прошлая остановка ночью, 14.12 01:36, не в счёт: она была до того, как открывали настройки',
}

const AUTOSTART_PASSED = {
  state: 'ok' as const,
  detail: 'работает: проверено 14.12 22:10 — Focus закрылся и сам запустился снова',
}

const NIGHT_PASSED = {
  state: 'ok' as const,
  detail: 'работает: ночь до 15.12 06:00 прошла без остановок сбора',
}

export const healthyChecks = (): CheckFixture[] =>
  baseChecks().map((item) => ({
    ...item,
    ...(item.id === 'autostart' ? AUTOSTART_PASSED : {}),
    ...(item.id === 'night' ? NIGHT_PASSED : {}),
  }))

export const unverifiedChecks = (): CheckFixture[] =>
  healthyChecks().map((item) => ({
    ...item,
    ...(item.id === 'autostart' ? AUTOSTART_UNKNOWN : {}),
    ...(item.id === 'night' ? NIGHT_UNKNOWN : {}),
  }))

export function withChecks(changes: Record<string, Partial<CheckFixture>>, base: CheckFixture[] = healthyChecks()): CheckFixture[] {
  return base.map((item) => ({ ...item, ...(changes[item.id] ?? {}) }))
}

const APPS = [
  ['com.google.android.youtube', 'YouTube', 'video', 4320, 9],
  ['org.telegram.messenger', 'Telegram', 'communication', 3600, 41],
  ['com.instagram.android', 'Instagram', 'social', 2820, 12],
  ['com.android.chrome', 'Chrome', 'other', 2400, 18],
  ['com.google.android.apps.docs', 'Google Документы', 'productivity', 1800, 5],
  ['ru.sberbankmobile', 'Сбербанк Онлайн', 'other', 1500, 7],
  ['ru.yandex.yandexmaps', 'Яндекс Карты', 'other', 1200, 3],
  ['com.reader.books', 'Читалка', 'reading', 780, 2],
  ['com.chess.game', 'Шахматы', 'games', 300, 1],
] as const

const toApp = ([pkg, label, category, seconds, launches]: readonly [string, string, string, number, number]) => ({
  package: pkg,
  label,
  category,
  foreground_seconds: seconds,
  launch_count: launches,
})

export const TOTAL_SECONDS = APPS.reduce((sum, app) => sum + app[3], 0)

export function snapshotOf(apps: ReturnType<typeof toApp>[], unlocks = 47) {
  return {
    window_start: new Date(ago(15)).toISOString(),
    window_end: new Date(ago(5)).toISOString(),
    foreground_app: 'Telegram',
    foreground_category: 'communication',
    screen_on: true,
    apps: apps.slice(0, 3),
    distracting_seconds: 600,
    today: {
      date: '2026-12-15',
      total_foreground_seconds: apps.reduce((sum, app) => sum + app.foreground_seconds, 0),
      unlocks,
      apps,
    },
  }
}

export const longNames = [
  'Очень длинное название приложения для проверки переноса строк и обрезки текста до края экрана',
  'ПриложениеСоВсемиСловамиСлитнымБезПробеловДляПроверкиПереносаДлиннойСтрокиВУзкойКолонке',
  'Telegram Plus Extended Edition Beta Channel Release Candidate Build 2026',
]

const baseStatus = {
  version: '1.0.15',
  usageAccess: true,
  batteryFree: true,
  on: true,
  url: 'https://bot.example:8083',
  token: 'test-token-value',
  chat: '100000000',
  notificationAccess: true,
  collectEvents: true,
  collectMedia: true,
  collectHealth: true,
  collectBand: true,
  healthState: 'available',
  healthGranted: true,
  healthBackground: true,
  eventsCursor: ago(130),
  summary: '',
  pending: 0,
  diagnostics: {
    battery_exempt: true,
    battery_exempt_lost_at: 0,
    standby_bucket: 'active',
    app_updated_at: Date.parse('2026-12-14T21:00:00+05:00'),
    booted_at: Date.parse('2026-12-10T07:30:00+05:00'),
  },
}

const baseDelivery = {
  configured: true,
  delivered: {
    'phone.usage.snapshot': ago(3),
    'phone.activity.events': ago(3),
    'phone.app.heartbeat': ago(3),
  },
  collected: { usage: ago(5), events: ago(5), media: ago(95), sleep: ago(700), workout: ago(1200) },
  pending: 0,
  last_heartbeat_at: ago(3),
}

function logEntries(): LogFixture[] {
  const fillers: LogFixture[] = []
  for (let i = 0; i < 70; i += 1) {
    const day = 14 - Math.floor(i / 30)
    const hour = String(8 + (i % 12)).padStart(2, '0')
    const minute = String((i * 7) % 60).padStart(2, '0')
    fillers.push({
      t: at(day, `${hour}:${minute}`),
      level: 'info',
      area: 'collect',
      msg: `лента: событий ${10 + i}, пачек 1`,
    })
  }
  const recent: LogFixture[] = [
    { t: at(13, '09:00'), level: 'info', area: 'service', msg: 'приложение открыто — включаю сбор' },
    {
      t: at(14, '10:00'),
      level: 'error',
      area: 'send',
      msg: 'бот отклонил снимок (2048 Б), пакет удалён: сервер ответил 422 Unprocessable Entity: {"error":"bad event"}',
    },
    {
      t: at(14, '18:00'),
      level: 'error',
      area: 'health',
      msg: 'Health Connect: прочитано снов 0, тренировок 1, показателей тела 0, новых 0; ошибка: SecurityException: Caller does not have permission android.permission.health.READ_SLEEP',
    },
    {
      t: at(14, '23:59'),
      level: 'info',
      area: 'config',
      msg: 'настройки изменены: адрес "https://bot.example:8083", chat_id 100000000, токен задан',
    },
    { t: at(15, '02:30'), level: 'info', area: 'health', msg: 'Health Connect: прочитано снов 1, тренировок 0, показателей тела 5, новых 2' },
    {
      t: at(15, '12:00'),
      level: 'warn',
      area: 'perm',
      msg: 'нет: Показ уведомлений — значок фонового сбора не виден, систему проще убедить выгрузить сбор',
    },
    {
      t: at(15, '13:10'),
      level: 'error',
      area: 'send',
      msg: 'не отправлено снимок: отправка: Post "https://bot.example:8083/ingest/v1/phone-usage": dial tcp: lookup bot.example: no such host',
    },
    { t: at(15, '13:50'), level: 'info', area: 'collect', msg: 'лента: событий 12 (экран и приложения 9, медиа 2, сон 0, тренировки 0, тело 1), пачек 1' },
    { t: at(15, '14:00'), level: 'info', area: 'send', msg: 'отправлено 3 (снимок 2, лента 1), в очереди 0' },
  ]
  return [...fillers.sort((a, b) => a.t.localeCompare(b.t)), ...recent].sort((a, b) => a.t.localeCompare(b.t))
}

const dayApps = APPS.map(toApp)

const dayOf = (worked: number, stops: { from: string; to: string; why: string }[] = []) => ({
  since: ago(24 * 60),
  until: NOW,
  worked_ms: worked * MINUTE,
  stops: stops.map((stop) => ({ from: Date.parse(stop.from), to: Date.parse(stop.to), why: stop.why })),
})

const brokenDay = () =>
  dayOf(24 * 60 - 455 - 144, [
    { from: at(15, '01:35'), to: at(15, '09:10'), why: 'смахнули из недавних' },
    { from: at(15, '11:06'), to: at(15, '13:30'), why: 'телефон не давал работать' },
  ])

export function healthy(): Scenario {
  return {
    status: { ...baseStatus, lastDay: dayOf(24 * 60 - 10) },
    snapshot: snapshotOf(dayApps),
    checks: healthyChecks(),
    delivery: { ...baseDelivery },
    log: logEntries(),
  }
}

export function missingPermissions(): Scenario {
  return {
    ...healthy(),
    status: { ...baseStatus, usageAccess: false, batteryFree: false, notificationAccess: false },
    checks: withChecks({
      usage: { state: 'missing', detail: 'без него нет экрана, разблокировок и приложений' },
      battery: { state: 'missing', detail: 'система будет усыплять и выгружать сбор' },
    }, unverifiedChecks()),
  }
}

export function manyProblems(): Scenario {
  return {
    ...healthy(),
    checks: withChecks({
      usage: { state: 'missing', detail: 'без него нет экрана, разблокировок и приложений' },
      listener: {
        state: 'missing',
        detail:
          'не видно, что играет; если Android пишет «Ограниченная настройка» — сведения о приложении → ⋮ → «Разрешить ограниченные настройки»',
      },
      battery: { state: 'missing', detail: 'система будет усыплять и выгружать сбор' },
      notifications: { state: 'warn', detail: 'значок фонового сбора не виден, систему проще убедить выгрузить сбор' },
      health_sleep: { state: 'missing', detail: 'нет разрешения: сна в отчёте не будет' },
      data: { state: 'missing', detail: 'включена экономия трафика: в фоне ничего не уходит в бот' },
      alarms: { state: 'warn', detail: 'замеры будут сдвигаться, ночью — реже' },
    }, unverifiedChecks()),
  }
}

export function deliveryError(): Scenario {
  const lastError = 'отправка: Post "https://bot.example:8083/ingest/v1/phone-usage": dial tcp: lookup bot.example: no such host'
  return {
    ...healthy(),
    status: { ...baseStatus, pending: 14 },
    checks: withChecks({
      server: { state: 'missing', detail: `ошибка отправки: ${lastError}; в очереди 14` },
    }, unverifiedChecks()),
    delivery: {
      ...baseDelivery,
      delivered: { 'phone.usage.snapshot': ago(190), 'phone.activity.events': ago(190), 'phone.app.heartbeat': ago(190) },
      pending: 14,
      last_error: lastError,
      last_error_at: ago(9),
      last_heartbeat_at: ago(190),
      last_heartbeat_error: 'отправка: Post "https://bot.example:8083/ingest/v1/phone-usage": context deadline exceeded',
    },
  }
}

export function emptyDay(): Scenario {
  return {
    ...healthy(),
    snapshot: snapshotOf([], 0),
    delivery: { ...baseDelivery, delivered: {}, collected: {}, last_heartbeat_at: 0 },
    log: [],
  }
}

export function longApplicationNames(): Scenario {
  const apps = [
    ...dayApps.slice(0, 2),
    ...longNames.map((label, index) => ({
      package: `long.${index}`,
      label,
      category: ['video', 'other', 'social'][index],
      foreground_seconds: 3000 - index * 400,
      launch_count: 3,
    })),
    ...dayApps.slice(2),
  ]
  return {
    ...healthy(),
    snapshot: snapshotOf(apps),
    checks: withChecks({
      health_body: { title: 'Health Connect: вес, рост, состав тела, показатели обмена веществ и пульс покоя' },
      usage: { state: 'missing', title: 'Доступ к истории использования приложений и разблокировок экрана телефона', detail: 'без него нет экрана' },
    }, unverifiedChecks()),
  }
}

export function stoppedToday(): Scenario {
  return { ...healthy(), status: { ...baseStatus, lastDay: brokenDay() } }
}

export function autostartOff(): Scenario {
  return {
    ...healthy(),
    status: { ...baseStatus, lastDay: brokenDay() },
    checks: withChecks(
      {
        autostart: {
          state: 'missing',
          detail:
            'прерывалась: 15.12 11:06 телефон остановил Focus, сбор стоял до 15.12 13:30, пока Focus не запустили снова. Проверь: Настройки → Приложения → Focus → Использование батареи, «Автозапуск» и «Разрешить фоновую активность» включены',
        },
      },
      unverifiedChecks(),
    ),
  }
}

export function unverified(): Scenario {
  return { ...healthy(), checks: unverifiedChecks() }
}

export function settingsSeen(): Scenario {
  return {
    ...healthy(),
    checks: withChecks({
      autostart: AUTOSTART_WAITING,
      night: NIGHT_WAITING,
      health_body_data: {
        state: 'warn',
        detail: 'в Health Connect нет ни веса, ни роста: внеси вес в Mi Fitness или напиши его боту',
      },
    }),
  }
}

export function cleanedUp(): Scenario {
  return {
    ...healthy(),
    checks: withChecks({
      autostart: {
        state: 'missing',
        cause: 'cleanup',
        detail:
          'прерывалась: 15.12 11:06 телефон остановил Focus, похоже, при очистке недавних приложений, сбор стоял до 15.12 13:30, пока Focus не запустили снова. Закрепи Focus замком в списке недавних приложений: тогда очистка его не тронет',
      },
    }),
  }
}

export function nightOff(): Scenario {
  return {
    ...healthy(),
    checks: withChecks({
      night: {
        state: 'missing',
        detail:
          'прерывалась: ночью 15.12 03:10 телефон остановил сбор. Проверь: Настройки → Батарея → Дополнительные настройки, «Оптимизация в режиме сна» выключена',
      },
    }),
  }
}

export function collectionStopped(): Scenario {
  const stoppedAgo = 220
  return {
    ...healthy(),
    snapshot: {
      ...snapshotOf(dayApps),
      window_start: new Date(ago(stoppedAgo + 10)).toISOString(),
      window_end: new Date(ago(stoppedAgo)).toISOString(),
    },
    delivery: {
      ...baseDelivery,
      delivered: {
        'phone.usage.snapshot': ago(stoppedAgo),
        'phone.activity.events': ago(stoppedAgo),
        'phone.app.heartbeat': ago(stoppedAgo),
      },
      last_heartbeat_at: ago(stoppedAgo),
    },
    checks: withChecks(
      {
        service: { state: 'missing', detail: 'последний замер 15.12 10:25 — фоновый сбор остановлен системой' },
        autostart: {
          state: 'missing',
          detail:
            'прерывалась: 15.12 10:30 телефон остановил Focus, сбор стоял до 15.12 14:04, пока Focus не запустили снова. Проверь: Настройки → Приложения → Focus → Использование батареи, «Автозапуск» и «Разрешить фоновую активность» включены',
        },
      },
      unverifiedChecks(),
    ),
  }
}

export function noAddress(): Scenario {
  return {
    ...healthy(),
    status: { ...baseStatus, url: '', token: '', chat: '', pending: 6 },
    checks: withChecks({
      server: { state: 'missing', detail: 'не заданы адрес бота или chat_id — данные копятся на телефоне' },
    }),
    delivery: { ...baseDelivery, configured: false, delivered: {}, pending: 6, last_heartbeat_at: 0 },
  }
}

export function batteryOnly(): Scenario {
  return {
    ...healthy(),
    checks: withChecks({ battery: { state: 'missing', detail: 'система будет усыплять и выгружать сбор' } }),
  }
}

export const scenarios = {
  healthy,
  batteryOnly,
  unverified,
  settingsSeen,
  autostartOff,
  stoppedToday,
  cleanedUp,
  nightOff,
  collectionStopped,
  noAddress,
  missingPermissions,
  manyProblems,
  deliveryError,
  emptyDay,
  longApplicationNames,
}

export type ScenarioName = keyof typeof scenarios
