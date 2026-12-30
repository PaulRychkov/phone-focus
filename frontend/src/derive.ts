import type { AppUsage, Check, Delivery } from './bridge'
import { countOf, formatDuration, formatMoment, MONTHS, sentence } from './format'
import { humanizeError } from './humanize'
import { categoryName, DISTRACTING_CATEGORIES } from './labels'
import type { Tone } from './ui'

export type CheckKind = 'permission' | 'phone' | 'data'

export type CheckGroup = 'background' | 'access' | 'running' | 'note'

const QUIET_WHEN_OK = new Set(['service', 'server', 'health_sleep_data', 'health_workout_data', 'health_body_data', 'health_data', 'band_sync'])

const PHONE_SETTINGS = new Set(['autostart', 'night'])

const BACKGROUND_CHECKS = new Set(['autostart', 'night', 'battery', 'background', 'data', 'alarms', 'unused'])

const OPTIONAL_EXTRAS = new Set(['widget'])

const PHONE_WORDS: Record<Check['state'], string> = {
  ok: 'Работает',
  missing: 'Прерывалась',
  warn: 'Прерывалась',
  unknown: 'Не проверена',
}

const DATA_NOTES = new Set(['health_sleep_data', 'health_workout_data', 'health_body_data', 'health_data', 'band_sync'])

export function checkKind(check: Check): CheckKind {
  if (PHONE_SETTINGS.has(check.id)) return 'phone'
  if (QUIET_WHEN_OK.has(check.id)) return 'data'
  return 'permission'
}

export const isPhoneSetting = (check: Check): boolean => PHONE_SETTINGS.has(check.id)

export const isDataNote = (check: Check): boolean => DATA_NOTES.has(check.id)

export function checkGroup(check: Check): CheckGroup {
  if (check.id === 'band_fetch' && check.state === 'unknown') return 'note'
  if (BACKGROUND_CHECKS.has(check.id) || OPTIONAL_EXTRAS.has(check.id)) return 'background'
  if (QUIET_WHEN_OK.has(check.id)) return 'running'
  return 'access'
}

export function checkTone(check: Check): Tone {
  if (check.state === 'ok') return 'ok'
  if (check.state === 'unknown') return 'unknown'
  return check.state === 'warn' ? 'attention' : 'bad'
}

const RUNNING_WORDS: Record<string, [string, string, string]> = {
  service: ['Идёт', 'Остановлен', 'Остановлен'],
  server: ['На связи', 'Нет связи', 'Нет ответа'],
}

export function statusWord(check: Check): string {
  if (check.id === 'widget') return check.state === 'ok' ? 'Добавлен' : 'Не добавлен'
  if (check.id === 'band_fetch') {
    if (check.state === 'ok') return 'Включено'
    return check.cause === 'off' ? 'Выключено' : 'Не разрешено'
  }
  const kind = checkKind(check)
  if (kind === 'phone') return check.waiting ? 'Проверяется' : PHONE_WORDS[check.state]
  if (kind === 'data') {
    const words = RUNNING_WORDS[check.id] ?? ['Есть данные', 'Нет данных', 'Нет данных']
    return check.state === 'ok' ? words[0] : check.state === 'warn' ? words[2] : words[1]
  }
  if (checkGroup(check) === 'background') return check.state === 'ok' ? 'В порядке' : 'Нужно исправить'
  if (check.state === 'ok') return check.id === 'health' ? 'Установлен' : 'Выдано'
  if (check.state === 'unknown') return 'Не проверено'
  return check.id === 'health' ? 'Не установлен' : 'Не выдано'
}

function withoutStateWord(text: string): string {
  const colon = text.indexOf(': ')
  return colon > 0 && colon < 16 ? text.slice(colon + 2) : text
}

export function explanation(check: Check, delivery: Delivery | null): string {
  if (checkKind(check) !== 'phone') return checkDetail(check, delivery)
  return sentence(withoutStateWord(localize(check.detail)))
}

export interface GroupCount {
  done: number
  waiting: number
  total: number
}

export function groupCount(checks: Check[], group: CheckGroup): GroupCount {
  const members = checks.filter((check) => checkGroup(check) === group && !OPTIONAL_EXTRAS.has(check.id))
  return {
    done: members.filter((check) => check.state === 'ok').length,
    waiting: members.filter((check) => check.waiting).length,
    total: members.length,
  }
}

export function groupCountText({ done, waiting, total }: GroupCount): string {
  return waiting > 0 ? `${done} из ${total}, проверяется ${waiting}` : `${done} из ${total}`
}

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
  send: 'по кнопке «Отправить»',
  neighbour: 'по просьбе соседнего приложения',
  widget: 'по нажатию на виджет',
}

function localize(detail: string): string {
  return detail
    .replace(/с (\d{2}\.\d{2}) (\d{2}:\d{2}) по \1 (\d{2}:\d{2})/g, 'с $1 $2 по $3')
    .replace(/(\d{2})\.(\d{2}) (\d{2}:\d{2})/g, (_, day: string, month: string, time: string) => `${Number(day)} ${MONTHS[Number(month) - 1]} в ${time}`)
    .replace(/\((\d{2})\.(\d{2})\)/g, (_, day: string, month: string) => `(${Number(day)} ${MONTHS[Number(month) - 1]})`)
    .replace(/\((alarm|watchdog|service|restart|media|manual|notification|stopping|stopped|send|neighbour|widget)\)/g, (_, trigger: string) => `(${TRIGGERS[trigger]})`)
    .replace(/(\d)\.(\d)/g, '$1,$2')
}

export function checkDetail(check: Check, delivery: Delivery | null): string {
  if (check.id === 'server' && delivery) return deliveryDetail(delivery)
  return sentence(localize(check.detail))
}

export function leadSentence(check: Check): string {
  const text = withoutStateWord(localize(check.detail))
  const end = text.indexOf('. ')
  return sentence(end > 0 ? text.slice(0, end) : text)
}

export function lastDeliveredAt(delivery: Delivery | null): number {
  return delivery ? Math.max(0, ...Object.values(delivery.delivered)) : 0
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
