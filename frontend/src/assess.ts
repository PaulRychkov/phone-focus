import type { Check, Delivery, LastDay, Snapshot } from './bridge'
import { explanation, isDataNote, isPhoneSetting, lastDeliveredAt, leadSentence } from './derive'
import { formatAgo, formatMoment, formatSince, formatSpan, sentence } from './format'
import { humanizeError } from './humanize'
import type { PageId } from './hooks/useNavigation'
import type { Tone } from './ui'

export const STALE_DELIVERY_MS = 60 * 60 * 1000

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
  'band_fetch',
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
  quiet?: boolean
}

export interface Fix {
  check: Check
  title: string
  text: string
  steps: string[]
  action: string
  bridgeId?: string
  page?: PageId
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
  lastDay?: LastDay
}

const STOPS_BY_CHOICE = new Set(['телефон был выключен', 'выключили кнопкой'])

const PHONE_STOPS = new Set(['телефон не давал работать', 'смахнули из недавних'])

const stopsNotChosen = (lastDay: LastDay | undefined) => (lastDay?.stops ?? []).filter((stop) => !STOPS_BY_CHOICE.has(stop.why)).length

const stoppedByPhone = (lastDay: LastDay | undefined) => (lastDay?.stops ?? []).some((stop) => PHONE_STOPS.has(stop.why))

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
  if (isDataNote(check)) return false
  if (check.state === 'missing' || check.state === 'warn') return true
  return check.state === 'unknown' && isPhoneSetting(check) && !check.waiting
}

export function openChecks(checks: Check[]): Check[] {
  return checks.filter(isOpen).sort((a, b) => rankOf(a) - rankOf(b) || priorityOf(a) - priorityOf(b))
}

const STAMP = /(\d{2})\.(\d{2}) (\d{2}):(\d{2})/g

function stampsOf(text: string, now: number): number[] {
  const year = new Date(now).getFullYear()
  return Array.from(text.matchAll(STAMP), ([, day, month, hour, minute]) => {
    const inYear = (value: number) => new Date(value, Number(month) - 1, Number(day), Number(hour), Number(minute)).getTime()
    const at = inYear(year)
    return at > now + 60 * 60 * 1000 ? inYear(year - 1) : at
  })
}

const stampOf = (text: string, now: number): number => stampsOf(text, now)[0] ?? 0

const whenWas = (at: number, now: number) => {
  const moment = formatMoment(at, now)
  return /^\d/.test(moment) ? `в ${moment}` : moment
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
  const last = at ? `Последние данные: ${formatMoment(at, now)}` : 'Данные ещё не отправлялись'
  if (delivery.last_error) return { ...base, title: 'Данные не доходят до бота', tone: 'bad', word: 'Не доходят', detail: last }
  if (!at) return { ...base, title: 'Бот пока не получил данных', tone: 'unknown', word: 'Пока ничего', detail: last }
  if (now - at > STALE_DELIVERY_MS) return { ...base, title: 'Данные давно не приходили', tone: 'attention', word: 'Давно не было', detail: last }
  return { ...base, title: 'Бот получает данные', tone: 'ok', word: 'Получает', detail: last }
}

const BROKEN_PHRASES: Record<string, string> = {
  autostart: 'телефон останавливал сбор',
  night: 'ночью сбор прерывался',
  battery: 'батарея оптимизирует Focus',
  background: 'фон ограничен',
  data: 'экономия трафика мешает',
}

const UNCHECKED_NAMES: Record<string, string> = {
  autostart: 'работа без остановок',
  night: 'работа ночью',
}

const phrases = (checks: Check[], names: Record<string, string>) => checks.map((check) => names[check.id] ?? check.title.toLowerCase()).join(', ')

function backgroundFact({ checks, lastDay }: AssessInput, headline?: string): Fact {
  const base = { id: 'background' as const, label: 'Работа в фоне', page: 'permissions' as PageId }
  const watched = ['autostart', 'night', 'battery', 'background', 'data']
    .map((id) => find(checks, id))
    .filter((check): check is Check => check !== undefined)
  const broken = watched.filter((check) => check.state === 'missing')
  if (broken.length > 0) {
    const others = broken.filter((check) => check.id !== headline)
    const detail = others.length > 0 ? sentence(phrases(others, BROKEN_PHRASES)) : ''
    return { ...base, title: 'Работа в фоне прерывалась', tone: 'bad', word: 'Прерывалась', detail }
  }
  const stops = stopsNotChosen(lastDay)
  if (stops > 0) {
    return { ...base, title: 'Focus останавливался за сутки', tone: 'attention', word: 'Прерывалась', detail: `Остановок за сутки: ${stops}` }
  }
  const unchecked = watched.filter((check) => check.state === 'unknown')
  if (unchecked.length > 0 && unchecked.every((check) => check.waiting)) {
    return { ...base, title: 'Работа в фоне проверяется', tone: 'unknown', word: 'Проверяется', detail: explanation(unchecked[0], null).split('. ')[0], quiet: true }
  }
  if (unchecked.length > 0) {
    return { ...base, title: 'Работа в фоне не проверена', tone: 'unknown', word: 'Не проверена', detail: `Не проверено: ${phrases(unchecked, UNCHECKED_NAMES)}` }
  }
  return { ...base, title: 'Работа в фоне проверена', tone: 'ok', word: 'Работает', detail: 'Днём и ночью без остановок' }
}

const OPEN_BATTERY_PAGE = 'Открой «Использование батареи».'

function stoppedSummary(check: Check, now: number): string {
  if (check.cause === 'cleanup') return 'Остановил при очистке недавних.'
  const [from, to] = stampsOf(check.detail, now)
  if (from && to) return `Последний раз ${formatSpan(from, to, now)}.`
  return from ? `Остановил ${whenWas(from, now)}.` : leadSentence(check)
}

export function bandSilence(check: Check, now = Date.now()): string {
  const at = stampOf(check.detail, now)
  return at ? `Mi Fitness молчит ${formatSince(at, now)}.` : leadSentence(check)
}

const lockFix = (check: Check): Fix => ({
  check,
  title: 'Телефон останавливал Focus',
  text: 'Остановил при очистке недавних.',
  steps: ['Открой недавние и найди карточку Focus.', 'Повесь на неё замок, вернись и нажми кнопку.'],
  action: 'Карточка закреплена',
  bridgeId: 'recents_lock',
})

export function fixFor(check: Check, delivery: Delivery | null, now = Date.now()): Fix {
  switch (check.id) {
    case 'service':
      return {
        check,
        title: 'Сбор остановлен',
        text: check.detail.includes('остановлен системой') ? 'Телефон остановил фоновый сбор.' : leadSentence(check),
        steps: [],
        action: 'Запустить сбор',
        bridgeId: 'service',
      }
    case 'usage':
      return {
        check,
        title: 'Нет доступа к истории использования',
        text: 'Без него не видно приложения.',
        steps: ['Найди в списке Focus.', 'Включи «Разрешить доступ».'],
        action: 'Выдать доступ',
        bridgeId: 'usage',
      }
    case 'server': {
      const unset = delivery !== null && !delivery.configured
      const reason = delivery?.last_error || delivery?.last_heartbeat_error
      return {
        check,
        title: unset ? 'Адрес бота не задан' : 'Данные не доходят до бота',
        text: unset ? 'Укажи адрес и ID чата.' : reason ? sentence(humanizeError(reason)) : leadSentence(check),
        steps: [],
        action: 'Проверить отправку',
        page: 'delivery',
      }
    }
    case 'autostart': {
      if (check.cause === 'cleanup') return lockFix(check)
      const untried = check.state === 'unknown'
      return {
        check,
        title: untried ? 'Разреши Focus работать в фоне' : 'Телефон останавливал Focus',
        text: untried ? 'Иначе телефон остановит сбор.' : stoppedSummary(check, now),
        steps: [OPEN_BATTERY_PAGE, `${untried ? 'Включи' : 'Проверь'} «Автозапуск» и «Разрешить фоновую активность».`],
        action: 'Открыть настройки Focus',
        bridgeId: 'background',
      }
    }
    case 'night': {
      const untried = check.state === 'unknown'
      const at = stampOf(check.detail, now)
      return {
        check,
        title: untried ? 'Разреши Focus работать ночью' : 'Ночью сбор прерывался',
        text: untried ? 'Утром здесь будет ответ.' : at ? `Сбор прерывался ${whenWas(at, now)}.` : leadSentence(check),
        steps: [
          'Открой «Дополнительные настройки».',
          `${untried ? 'Выключи' : 'Проверь, что выключена'} «Оптимизация в режиме сна».`,
        ],
        action: 'Открыть настройки батареи',
        bridgeId: 'night',
      }
    }
    case 'battery':
      return {
        check,
        title: 'Батарея оптимизирует Focus',
        text: 'Система будет усыплять сбор.',
        steps: ['Выбери «Не оптимизировать».'],
        action: 'Отключить оптимизацию',
        bridgeId: 'battery',
      }
    case 'background':
      return {
        check,
        title: 'Фон запрещён',
        text: 'Батарея в режиме «Ограничено».',
        steps: [OPEN_BATTERY_PAGE, 'Включи «Разрешить фоновую активность».'],
        action: 'Открыть настройки Focus',
        bridgeId: 'background',
      }
    case 'data':
      return {
        check,
        title: 'Экономия трафика мешает сбору',
        text: 'В фоне ничего не уходит боту.',
        steps: ['Разреши Focus передавать данные в фоне.'],
        action: 'Разрешить передачу',
        bridgeId: 'data',
      }
    case 'listener':
      return {
        check,
        title: 'Нет доступа к уведомлениям',
        text: 'Не видно, что играет.',
        steps: ['Пишет «Ограниченная настройка»? Сведения о приложении → ⋮ → разрешить.'],
        action: 'Выдать доступ',
        bridgeId: 'listener',
      }
    case 'notifications':
      return {
        check,
        title: 'Уведомления Focus выключены',
        text: 'Значка фонового сбора не видно.',
        steps: [],
        action: 'Включить',
        bridgeId: 'notifications',
      }
    case 'alarms':
      return {
        check,
        title: 'Нет точных будильников',
        text: 'Замеры будут сдвигаться.',
        steps: [],
        action: 'Разрешить',
        bridgeId: 'alarms',
      }
    case 'widget':
      return {
        check,
        title: check.title,
        text: leadSentence(check),
        steps: ['Нажми «Добавить на экран» и подтверди.', 'Нет окна? Долгое нажатие на экране → «Виджеты».'],
        action: 'Добавить на экран',
        bridgeId: 'widget',
      }
    case 'unused':
      return {
        check,
        title: 'Android может забрать разрешения',
        text: 'Если долго не открывать.',
        steps: [],
        action: 'Отключить',
        bridgeId: 'unused',
      }
    case 'band_fetch':
      return {
        check,
        title: check.title,
        text: check.cause === 'off' ? 'Выключено в настройках.' : 'Нет права открывать Mi Fitness.',
        steps: check.cause === 'off' ? [] : ['Включи для Focus «Поверх других приложений».'],
        action: check.cause === 'off' ? 'Открыть настройки' : 'Разрешить',
        bridgeId: 'band_fetch',
        page: check.cause === 'off' ? 'app' : undefined,
      }
    case 'band_sync':
      return {
        check,
        title: 'Данные браслета не передаются',
        text: 'Новые данные ещё на браслете.',
        steps: [],
        action: 'Открыть Mi Fitness',
        bridgeId: 'band_sync',
      }
    default:
      return {
        check,
        title: check.title,
        text: leadSentence(check),
        steps: [],
        action: check.id.startsWith('health') ? 'Разрешить' : 'Открыть',
        bridgeId: check.id,
      }
  }
}

function verdict(fixes: Fix[], facts: Fact[], lastDay: LastDay | undefined): Pick<Assessment, 'tone' | 'headline' | 'summary'> {
  const top = fixes[0]
  if (top) return { tone: top.check.state === 'missing' ? 'bad' : 'attention', headline: top.title, summary: top.text }
  const unsettled = facts.find((fact) => fact.tone !== 'ok' && !fact.quiet)
  if (unsettled?.id === 'background' && stoppedByPhone(lastDay)) {
    return { tone: 'attention', headline: 'Телефон останавливал Focus', summary: 'Сейчас снова работает.' }
  }
  if (unsettled) return { tone: unsettled.tone === 'bad' ? 'bad' : 'attention', headline: unsettled.title, summary: unsettled.detail + '.' }
  if (facts.some((fact) => fact.quiet)) {
    return { tone: 'ok', headline: 'Focus работает', summary: 'Фон проверяется сам.' }
  }
  return { tone: 'ok', headline: 'Focus работает', summary: '' }
}

export function assess(input: AssessInput, now = Date.now()): Assessment {
  const fixes = input.connected ? openChecks(input.checks).map((check) => fixFor(check, input.delivery, now)) : []
  const facts = [collectFact(input, now), botFact(input, now), backgroundFact(input, fixes[0]?.check.id)]
  if (!input.connected) {
    return { tone: 'unknown', headline: 'Открыто вне телефона', summary: 'Данных нет.', facts, fixes }
  }
  return { ...verdict(fixes, facts, input.lastDay), facts, fixes }
}
