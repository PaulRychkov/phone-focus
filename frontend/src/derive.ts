import type { AppUsage, Check, Delivery } from './bridge'
import { countOf, formatAgo, formatDuration, formatMoment, MONTHS, sentence } from './format'
import { humanizeError } from './humanize'
import { categoryName, DISTRACTING_CATEGORIES } from './labels'

export const RUNTIME_CHECKS = new Set(['service', 'server'])

const QUIET_WHEN_OK = new Set(['service', 'server', 'health_sleep_data', 'health_workout_data', 'health_body_data', 'band_sync'])

const OPENS_APP = new Set(['health_data', 'health_sleep_data', 'health_workout_data', 'health_body_data', 'band_sync'])

export const isProblem = (check: Check) => check.state === 'missing' || check.state === 'warn'

const SHOWN_WITH_THE_DAY = new Set(['band_sync'])

export function findProblems(checks: Check[]): Check[] {
  const rank = (check: Check) => (check.state === 'missing' ? 0 : 1)
  return checks.filter((check) => isProblem(check) && !SHOWN_WITH_THE_DAY.has(check.id)).sort((a, b) => rank(a) - rank(b))
}

export function actionLabel(check: Check): string {
  if (check.state === 'unknown' || OPENS_APP.has(check.id)) return 'Открыть'
  return RUNTIME_CHECKS.has(check.id) ? 'Исправить' : 'Разрешить'
}

export const showsDetailWhenOk = (check: Check) => QUIET_WHEN_OK.has(check.id)

export type CheckKind = 'permission' | 'phone' | 'data'

const PHONE_SETTINGS = new Set(['autostart', 'night'])

export function checkKind(check: Check): CheckKind {
  if (PHONE_SETTINGS.has(check.id)) return 'phone'
  if (QUIET_WHEN_OK.has(check.id)) return 'data'
  return 'permission'
}

const FEMININE = new Set(['night'])

export function statusWord(check: Check): string {
  if (checkKind(check) === 'phone') {
    if (check.state === 'ok') return 'Работает'
    if (check.state === 'unknown') return FEMININE.has(check.id) ? 'Не проверена' : 'Не проверен'
    return 'Не работает'
  }
  if (check.state === 'ok') return check.id === 'health' ? 'Установлен' : 'Выдано'
  if (check.state === 'unknown') return 'Не проверено'
  return check.id === 'health' ? 'Не установлен' : 'Не выдано'
}

export function explanation(check: Check, delivery: Delivery | null): string {
  if (checkKind(check) !== 'phone') return checkDetail(check, delivery)
  const text = localize(check.detail)
  const colon = text.indexOf(': ')
  return sentence(colon > 0 && colon < 16 ? text.slice(colon + 2) : text)
}

export function permissionsSummary(checks: Check[]): string {
  const permissions = checks.filter((check) => checkKind(check) === 'permission')
  const missing = permissions.filter((check) => check.state !== 'ok')
  const first = missing.length === 0
    ? `Все разрешения Android выданы: ${permissions.length} из ${permissions.length}.`
    : `Не выдано: ${missing.map((check) => quietTitle(check.title)).join(', ')}.`
  const phone = checks
    .filter((check) => checkKind(check) === 'phone')
    .map((check) => `${quietTitle(check.title)} — ${lowerFirst(statusWord(check))}`)
  return phone.length === 0 ? first : `${first} ${sentence(phone.join(', '))}`
}

const quietTitle = (title: string) => (/^[A-Z]/.test(title) ? title : lowerFirst(title))

export function queueText(pending: number): string {
  return pending === 0 ? 'Очередь пуста' : `В очереди: ${countOf(pending, ['пакет', 'пакета', 'пакетов'])}`
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

export function deliveryDetail(delivery: Delivery): string {
  if (!delivery.configured) return 'Не заданы адрес бота или ID чата. Данные копятся на телефоне.'
  if (delivery.last_error) return `${humanizeError(delivery.last_error)}. ${queueText(delivery.pending)}.`
  if (delivery.last_heartbeat_error) {
    return `Сигнал боту не доходит: ${lowerFirst(humanizeError(delivery.last_heartbeat_error))}.`
  }
  if (!delivery.last_heartbeat_at) return 'Бот ещё не получал сигнала от приложения.'
  return `Бот на связи. Последний сигнал: ${formatMoment(delivery.last_heartbeat_at)}.`
}

const TRIGGERS: Record<string, string> = {
  alarm: 'по будильнику',
  watchdog: 'по сторожу',
  service: 'из службы',
  restart: 'после перезапуска',
  media: 'по событию плеера',
  manual: 'вручную',
  notification: 'по уведомлению',
  stopped: 'при остановке',
  stopping: 'при выключении',
}

function localize(detail: string): string {
  return detail
    .replace(/(\d{2})\.(\d{2}) (\d{2}:\d{2})/g, (_, day: string, month: string, time: string) => `${Number(day)} ${MONTHS[Number(month) - 1]}, ${time}`)
    .replace(/\((\d{2})\.(\d{2})\)/g, (_, day: string, month: string) => `(${Number(day)} ${MONTHS[Number(month) - 1]})`)
    .replace(/\((alarm|watchdog|service|restart|media|manual|notification|stopping|stopped)\)/g, (_, trigger: string) => `(${TRIGGERS[trigger]})`)
    .replace(/(\d)\.(\d)/g, '$1,$2')
}

export function checkDetail(check: Check, delivery: Delivery | null): string {
  if (check.id === 'server' && delivery) return deliveryDetail(delivery)
  return sentence(localize(check.detail))
}

export function leadSentence(check: Check): string {
  const text = localize(check.detail)
  const end = text.indexOf('. ')
  return sentence(end > 0 ? text.slice(0, end) : text)
}

export function statusSentence(problems: Check[]): string {
  if (problems.length === 0) return 'Всё работает'
  if (problems.every((check) => !RUNTIME_CHECKS.has(check.id))) {
    return `Нужно внимание: ${countOf(problems.length, ['разрешение', 'разрешения', 'разрешений'])}`
  }
  if (problems.length === 1) return `Нужно внимание: ${lowerFirst(problems[0].title)}`
  return `Нужно внимание: ${countOf(problems.length, ['пункт', 'пункта', 'пунктов'])}`
}

export function lastDeliveredAt(delivery: Delivery | null): number {
  return delivery ? Math.max(0, ...Object.values(delivery.delivered)) : 0
}

export function deliveryLine(delivery: Delivery | null): string {
  if (!delivery) return 'Связь с ботом не проверялась'
  if (!delivery.configured) return 'Адрес бота не задан'
  const at = lastDeliveredAt(delivery)
  if (!at) return 'Ничего ещё не доставлено'
  return `Последняя доставка: ${formatMoment(at)}, ${formatAgo(at)}`
}

export interface CategoryRow {
  id: string
  name: string
  seconds: number
  distracting: boolean
}

export function categoryRows(apps: AppUsage[]): CategoryRow[] {
  const totals = new Map<string, number>()
  for (const app of apps) totals.set(app.category, (totals.get(app.category) ?? 0) + app.foreground_seconds)
  return Array.from(totals, ([id, seconds]) => ({
    id,
    name: categoryName(id),
    seconds,
    distracting: DISTRACTING_CATEGORIES.has(id),
  })).sort((a, b) => b.seconds - a.seconds)
}

export function appsByTime(apps: AppUsage[]): AppUsage[] {
  return [...apps].sort((a, b) => b.foreground_seconds - a.foreground_seconds)
}

export function distractingShare(rows: CategoryRow[]): { seconds: number; percent: number } {
  const total = rows.reduce((sum, row) => sum + row.seconds, 0)
  const seconds = rows.filter((row) => row.distracting).reduce((sum, row) => sum + row.seconds, 0)
  return { seconds, percent: total > 0 ? Math.round((seconds / total) * 100) : 0 }
}

export interface HealthFact {
  title: string
  value: string
  detail: string
}

const JOINER = '\u2060'

const SPAN = /(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})\s*[–-]\s*(\d{2}):(\d{2})/

function healthFact(check: Check | undefined, title: string): HealthFact | null {
  if (!check || check.state !== 'ok') return null
  const match = SPAN.exec(check.detail)
  if (!match) return { title, value: '', detail: sentence(check.detail.replace(/^последн\S+:\s*/i, '')) }
  const [, day, month, fromH, fromM, toH, toM] = match
  const from = Number(fromH) * 60 + Number(fromM)
  const to = Number(toH) * 60 + Number(toM)
  const minutes = (to - from + 24 * 60) % (24 * 60)
  return {
    title,
    value: formatDuration(minutes * 60),
    detail: `${Number(day)} ${MONTHS[Number(month) - 1]}, ${fromH}:${fromM}${JOINER}–${JOINER}${toH}:${toM}`,
  }
}

export function healthFacts(checks: Check[]): HealthFact[] {
  const find = (id: string) => checks.find((check) => check.id === id)
  return [healthFact(find('health_sleep_data'), 'Сон'), healthFact(find('health_workout_data'), 'Тренировка')].filter(
    (fact): fact is HealthFact => fact !== null,
  )
}
