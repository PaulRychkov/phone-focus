import type { Check, Delivery, Snapshot } from './bridge'
import { explanation, lastDeliveredAt, leadSentence } from './derive'
import { formatAgo, formatMoment, sentence } from './format'
import type { PageId } from './hooks/useNavigation'
import type { Tone } from './ui'

export const SILENT_AFTER_MS = 25 * 60 * 1000
export const STALE_DELIVERY_MS = 30 * 60 * 1000

const PHONE_SETTINGS = new Set(['autostart', 'night'])

const PRIORITY = [
  'service',
  'usage',
  'server',
  'autostart',
  'night',
  'battery',
  'background',
  'data',
  'listener',
  'health',
  'health_sleep',
  'health_exercise',
  'health_background',
  'health_steps',
  'health_heart',
  'health_body',
  'notifications',
  'alarms',
  'unused',
  'health_sleep_data',
  'health_workout_data',
  'health_body_data',
  'health_data',
]

export interface Fact {
  id: 'collect' | 'bot' | 'background'
  label: string
  title: string
  tone: Tone
  word: string
  detail: string
  page: PageId
}

export interface Fix {
  check: Check
  title: string
  text: string
  steps: string[]
  action: string
  bridgeId?: string
  page?: PageId
  verifiable?: boolean
}

export interface Assessment {
  tone: Tone
  headline: string
  summary: string
  facts: Fact[]
  fixes: Fix[]
}

export interface AssessInput {
  checks: Check[]
  delivery: Delivery | null
  snapshot: Snapshot | null
  connected: boolean
}

const find = (checks: Check[], id: string) => checks.find((check) => check.id === id)

const priorityOf = (check: Check) => {
  const index = PRIORITY.indexOf(check.id)
  return index < 0 ? PRIORITY.length : index
}

const rankOf = (check: Check) => {
  if (check.state === 'missing' && check.required) return 0
  if (check.state === 'unknown') return 1
  return 2
}

export function isOpen(check: Check): boolean {
  if (check.id === 'band_sync') return false
  if (check.state === 'missing' || check.state === 'warn') return true
  return check.state === 'unknown' && PHONE_SETTINGS.has(check.id)
}

export function openChecks(checks: Check[]): Check[] {
  return checks.filter(isOpen).sort((a, b) => rankOf(a) - rankOf(b) || priorityOf(a) - priorityOf(b))
}

const STAMP = /(\d{2})\.(\d{2}) (\d{2}):(\d{2})/

function stampOf(text: string, now: number): number {
  const match = STAMP.exec(text)
  if (!match) return 0
  const [, day, month, hour, minute] = match
  const year = new Date(now).getFullYear()
  const at = new Date(year, Number(month) - 1, Number(day), Number(hour), Number(minute)).getTime()
  return at > now + 60 * 60 * 1000 ? new Date(year - 1, Number(month) - 1, Number(day), Number(hour), Number(minute)).getTime() : at
}

export function lastCycleAt(checks: Check[], snapshot: Snapshot | null, now: number): number {
  const service = find(checks, 'service')
  const fromCheck = service ? stampOf(service.detail, now) : 0
  if (fromCheck) return fromCheck
  const fromSnapshot = snapshot ? Date.parse(snapshot.window_end) : 0
  return Number.isNaN(fromSnapshot) ? 0 : fromSnapshot
}

function collectFact({ checks, snapshot }: AssessInput, now: number): Fact {
  const service = find(checks, 'service')
  const at = lastCycleAt(checks, snapshot, now)
  const base = { id: 'collect' as const, label: 'Сбор на телефоне', page: 'permissions' as PageId }
  if (service && service.state !== 'ok') {
    return {
      ...base,
      title: 'Сбор остановлен',
      tone: 'bad',
      word: 'Остановлен',
      detail: at ? `Последний замер ${formatMoment(at, now)}` : 'Замеров ещё не было',
    }
  }
  return { ...base, title: 'Сбор идёт', tone: 'ok', word: 'Идёт', detail: at ? `Последний замер ${formatAgo(at, now)}` : 'Замеры идут' }
}

function botFact({ delivery }: AssessInput, now: number): Fact {
  const base = { id: 'bot' as const, label: 'Данные у бота', page: 'delivery' as PageId }
  if (!delivery) {
    return { ...base, title: 'Связь с ботом не проверялась', tone: 'unknown', word: 'Нет ответа', detail: 'Служба сбора не ответила' }
  }
  if (!delivery.configured) {
    return { ...base, title: 'Адрес бота не задан', tone: 'bad', word: 'Не настроено', detail: 'Адрес бота или ID чата не заданы' }
  }
  const at = lastDeliveredAt(delivery)
  const last = at ? `Последние данные: ${formatMoment(at, now)}, ${formatAgo(at, now)}` : 'Данные ещё не отправлялись'
  if (delivery.last_error) return { ...base, title: 'Данные не доходят до бота', tone: 'bad', word: 'Не доходят', detail: last }
  if (!at) return { ...base, title: 'Бот пока не получил данных', tone: 'unknown', word: 'Пока ничего', detail: last }
  if (now - at > STALE_DELIVERY_MS) return { ...base, title: 'Данные давно не приходили', tone: 'attention', word: 'Давно не было', detail: last }
  return { ...base, title: 'Бот получает данные', tone: 'ok', word: 'Получает', detail: last }
}

const BROKEN_PHRASES: Record<string, string> = {
  autostart: 'автозапуск не работает',
  night: 'ночью сбор останавливается',
  battery: 'батарея оптимизирует Focus',
  background: 'фон ограничен',
  data: 'экономия трафика мешает',
}

const UNCHECKED_NAMES: Record<string, string> = {
  autostart: 'автозапуск',
  night: 'ночная оптимизация',
}

const phrases = (checks: Check[], names: Record<string, string>) => checks.map((check) => names[check.id] ?? check.title.toLowerCase()).join(', ')

function backgroundFact({ checks }: AssessInput): Fact {
  const base = { id: 'background' as const, label: 'Работа в фоне', page: 'permissions' as PageId }
  const watched = ['autostart', 'night', 'battery', 'background', 'data']
    .map((id) => find(checks, id))
    .filter((check): check is Check => check !== undefined)
  const broken = watched.filter((check) => check.state === 'missing')
  if (broken.length > 0) {
    return { ...base, title: 'Работа в фоне нарушена', tone: 'bad', word: 'Не работает', detail: sentence(phrases(broken, BROKEN_PHRASES)) }
  }
  const unchecked = watched.filter((check) => check.state === 'unknown')
  if (unchecked.length > 0) {
    return { ...base, title: 'Работа в фоне не проверена', tone: 'unknown', word: 'Не проверена', detail: `Не проверено: ${phrases(unchecked, UNCHECKED_NAMES)}` }
  }
  return { ...base, title: 'Работа в фоне проверена', tone: 'ok', word: 'Работает', detail: 'Автозапуск и ночь проверены' }
}

const SETTINGS_OF_FOCUS = 'Откроется страница Focus: Приложения → Focus → Использование батареи.'

export function fixFor(check: Check, delivery: Delivery | null): Fix {
  const happened = () => explanation(check, delivery)
  switch (check.id) {
    case 'service':
      return { check, title: 'Сбор остановлен', text: leadSentence(check), steps: [], action: 'Запустить сбор', bridgeId: 'service' }
    case 'usage':
      return {
        check,
        title: 'Нет доступа к истории использования',
        text: 'Без него Focus не видит экран, разблокировки и приложения.',
        steps: ['В списке найдите Focus.', 'Включите «Разрешить доступ».'],
        action: 'Выдать доступ',
        bridgeId: 'usage',
      }
    case 'server':
      return {
        check,
        title: delivery && !delivery.configured ? 'Адрес бота не задан' : 'Данные не доходят до бота',
        text: delivery ? explanation(check, delivery) : happened(),
        steps: [],
        action: 'Открыть доставку',
        page: 'delivery',
      }
    case 'autostart':
      return {
        check,
        title: check.state === 'unknown' ? 'Автозапуск не проверен' : 'Автозапуск не работает',
        text:
          check.state === 'unknown'
            ? 'Android не сообщает, включён ли он у Focus. Без автозапуска телефон может остановить сбор и не дать ему вернуться.'
            : leadSentence(check),
        steps: [SETTINGS_OF_FOCUS, 'Включите «Автозапуск» и «Разрешить фоновую активность».', 'Вернитесь в Focus и нажмите «Проверить автозапуск».'],
        action: 'Открыть настройки Focus',
        bridgeId: 'background',
        verifiable: true,
      }
    case 'night':
      return {
        check,
        title: check.state === 'unknown' ? 'Ночная оптимизация не проверена' : 'Ночью сбор останавливается',
        text:
          check.state === 'unknown'
            ? 'Выключите её заранее: Focus проверит это сам этой ночью, и утром здесь будет «Работает».'
            : leadSentence(check),
        steps: ['Откроются настройки батареи.', 'Дополнительные настройки → выключите «Оптимизация в режиме сна».'],
        action: 'Открыть настройки батареи',
        bridgeId: 'night',
      }
    case 'battery':
      return {
        check,
        title: 'Батарея оптимизирует Focus',
        text: 'Система будет усыплять и выгружать сбор.',
        steps: ['Выберите «Не оптимизировать».'],
        action: 'Отключить оптимизацию',
        bridgeId: 'battery',
      }
    case 'background':
      return {
        check,
        title: 'Фон запрещён',
        text: 'Батарея Focus в режиме «Ограничено»: сбор в фоне не работает.',
        steps: [SETTINGS_OF_FOCUS, 'Включите «Разрешить фоновую активность».'],
        action: 'Открыть настройки Focus',
        bridgeId: 'background',
      }
    case 'data':
      return {
        check,
        title: 'Экономия трафика мешает сбору',
        text: 'Пока она включена, в фоне ничего не уходит боту.',
        steps: ['Разрешите передачу данных в фоне для Focus.'],
        action: 'Разрешить передачу',
        bridgeId: 'data',
      }
    case 'listener':
      return {
        check,
        title: 'Нет доступа к уведомлениям',
        text: 'Без него не видно, что играет, и сбор не просыпается от уведомлений.',
        steps: ['Если Android пишет «Ограниченная настройка»: Сведения о приложении → ⋮ → «Разрешить ограниченные настройки».'],
        action: 'Выдать доступ',
        bridgeId: 'listener',
      }
    case 'notifications':
      return {
        check,
        title: 'Уведомления Focus выключены',
        text: 'Значка фонового сбора не видно, и систему проще убедить выгрузить сбор.',
        steps: [],
        action: 'Включить',
        bridgeId: 'notifications',
      }
    case 'alarms':
      return {
        check,
        title: 'Нет точных будильников',
        text: 'Замеры будут сдвигаться, ночью — реже.',
        steps: [],
        action: 'Разрешить',
        bridgeId: 'alarms',
      }
    case 'unused':
      return {
        check,
        title: 'Android может забрать разрешения',
        text: 'Если долго не открывать приложение, система заберёт разрешения и остановит его.',
        steps: [],
        action: 'Отключить',
        bridgeId: 'unused',
      }
    case 'band_sync':
      return {
        check,
        title: 'Данные браслета не передаются',
        text: leadSentence(check),
        steps: [],
        action: 'Открыть Mi Fitness',
        bridgeId: 'band_sync',
      }
    default:
      return {
        check,
        title: check.title,
        text: happened(),
        steps: [],
        action: check.id.startsWith('health') ? 'Разрешить' : 'Открыть',
        bridgeId: check.id,
      }
  }
}

function verdict(fixes: Fix[], facts: Fact[]): Pick<Assessment, 'tone' | 'headline' | 'summary'> {
  const top = fixes[0]
  if (top) return { tone: top.check.state === 'missing' ? 'bad' : 'attention', headline: top.title, summary: top.text }
  const unsettled = facts.find((fact) => fact.tone !== 'ok')
  if (unsettled) return { tone: unsettled.tone === 'bad' ? 'bad' : 'attention', headline: unsettled.title, summary: unsettled.detail + '.' }
  return { tone: 'ok', headline: 'Всё работает', summary: 'Сбор, доставка и работа в фоне в порядке.' }
}

export function assess(input: AssessInput, now = Date.now()): Assessment {
  const facts = [collectFact(input, now), botFact(input, now), backgroundFact(input)]
  if (!input.connected) {
    return { tone: 'unknown', headline: 'Открыто вне телефона', summary: 'Данных нет.', facts, fixes: [] }
  }
  const fixes = openChecks(input.checks).map((check) => fixFor(check, input.delivery))
  return { ...verdict(fixes, facts), facts, fixes }
}
