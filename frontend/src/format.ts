export const MONTHS = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
]

const DAY_MS = 24 * 60 * 60 * 1000

export function plural(count: number, forms: [string, string, string]): string {
  const n = Math.abs(count) % 100
  const last = n % 10
  if (n > 10 && n < 20) return forms[2]
  if (last === 1) return forms[0]
  if (last >= 2 && last <= 4) return forms[1]
  return forms[2]
}

export function countOf(count: number, forms: [string, string, string]): string {
  return `${count} ${plural(count, forms)}`
}

const pad = (n: number) => String(n).padStart(2, '0')

export function formatTime(value: string | number): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

export function dayKey(value: string | number): string {
  const d = new Date(value)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function dayLabel(value: string | number, now: number): string {
  const d = new Date(value)
  const today = startOfDay(new Date(now))
  const diff = Math.round((today - startOfDay(d)) / DAY_MS)
  if (diff === 0) return 'Сегодня'
  if (diff === 1) return 'Вчера'
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${sameYear ? '' : ` ${d.getFullYear()}`}`
}

export function formatDay(value: string | number, now = Date.now()): string {
  return dayLabel(value, now)
}

export function formatMoment(value: number, now = Date.now()): string {
  const label = dayLabel(value, now)
  const time = formatTime(value)
  if (label === 'Сегодня') return time
  return `${label.toLowerCase()} в ${time}`
}

export function formatSince(at: number, now = Date.now()): string {
  const moment = formatMoment(at, now)
  return `${moment.startsWith('вчера') ? 'со' : 'с'} ${moment}`
}

export function formatSpan(from: number, to: number, now = Date.now()): string {
  const day = dayLabel(from, now)
  const prefix = day === 'Сегодня' ? '' : `${day.toLowerCase()} `
  const sameDay = dayKey(from) === dayKey(to)
  const endsToday = dayLabel(to, now) === 'Сегодня'
  if (sameDay || endsToday) return `${prefix}${formatTime(from)}–${formatTime(to)}`
  return `${prefix}${formatTime(from)} – ${formatMoment(to, now)}`
}

export function formatAgo(ms?: number, now = Date.now()): string {
  if (!ms) return 'ни разу'
  const min = Math.round(Math.max(0, now - ms) / 60000)
  if (min < 1) return 'только что'
  if (min < 60) return `${min} мин назад`
  const hours = Math.floor(min / 60)
  if (hours < 24) return min % 60 === 0 ? `${hours} ч назад` : `${hours} ч ${min % 60} мин назад`
  const days = Math.floor(hours / 24)
  return `${days} ${plural(days, ['день', 'дня', 'дней'])} назад`
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0) return minutes === 0 ? `${hours} ч` : `${hours} ч ${minutes} мин`
  if (minutes > 0) return `${minutes} мин`
  return `${total} с`
}

export function formatDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${formatTime(ms)}`
}

export function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text
}

export function sentence(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  const first = capitalize(trimmed)
  return /[.!?…»]$/.test(first) ? first : `${first}.`
}
