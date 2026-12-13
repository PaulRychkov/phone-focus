export interface Status {
  version?: string
  usageAccess: boolean
  batteryFree: boolean
  mode: 'on' | 'collect' | 'off'
  selfRestore: boolean
  url: string
  token: string
  chat: string
  notificationAccess: boolean
  collectEvents: boolean
  collectMedia: boolean
  collectHealth: boolean
  healthState: 'available' | 'update' | 'unavailable'
  healthGranted: boolean
  healthBackground: boolean
  eventsCursor: number
  summary: string
  pending: number
}

export interface AppUsage {
  package: string
  label: string
  category: string
  foreground_seconds: number
  launch_count: number
}

export interface Snapshot {
  window_start: string
  window_end: string
  foreground_app?: string
  foreground_category?: string
  screen_on: boolean
  apps: AppUsage[]
  distracting_seconds: number
  today: {
    date: string
    total_foreground_seconds: number
    unlocks: number
    apps: AppUsage[]
  }
}

export type CheckState = 'ok' | 'missing' | 'warn' | 'unknown'

export interface Check {
  id: string
  title: string
  state: CheckState
  detail: string
  action: string
  required: boolean
}

export interface Delivery {
  configured: boolean
  delivered: Record<string, number>
  collected: Record<string, number>
  pending: number
  last_error?: string
  last_error_at?: number
  last_heartbeat_at?: number
  last_heartbeat_error?: string
}

export interface LogEntry {
  t: string
  level: 'info' | 'warn' | 'error'
  area: string
  msg: string
}

interface BridgeApi {
  checks(): string
  delivery(): string
  log(limit: number, minLevel: string): string
  shareLog(): void
  openCheck(id: string): void
  status(): string
  snapshot(): string
  sampleNow(): void
  save(url: string, token: string, chat: string): void
  setSelfRestore(on: boolean): void
  closeApp(): void
  turnOff(): void
  exitApp(): void
  setOption(name: string, value: boolean): void
  openUsageAccess(): void
  openNotificationAccess(): void
  requestHealth(): void
  openAppDetails(): void
  openBattery(): void
}

declare global {
  interface Window {
    Bridge?: BridgeApi
    refresh?: () => void
    askClose?: () => void
  }
}

const fallback: Status = {
  usageAccess: false,
  batteryFree: false,
  mode: 'off',
  selfRestore: true,
  url: '',
  token: '',
  chat: '',
  notificationAccess: false,
  collectEvents: true,
  collectMedia: true,
  collectHealth: true,
  healthState: 'unavailable',
  healthGranted: false,
  healthBackground: false,
  eventsCursor: 0,
  summary: 'Приложение открыто вне телефона — данных нет',
  pending: 0,
}

export function readStatus(): Status {
  if (!window.Bridge) return fallback
  try {
    return JSON.parse(window.Bridge.status()) as Status
  } catch {
    return fallback
  }
}

export function readSnapshot(): Snapshot | null {
  if (!window.Bridge) return null
  try {
    const raw = window.Bridge.snapshot()
    if (!raw) return null
    return JSON.parse(raw) as Snapshot
  } catch {
    return null
  }
}

function parse<T>(read: () => string, empty: T): T {
  try {
    const raw = read()
    return raw ? (JSON.parse(raw) as T) : empty
  } catch {
    return empty
  }
}

export function readChecks(): Check[] {
  const b = window.Bridge
  if (!b) return []
  return parse<Check[]>(() => b.checks(), [])
}

export function readDelivery(): Delivery | null {
  const b = window.Bridge
  if (!b) return null
  return parse<Delivery | null>(() => b.delivery(), null)
}

export function readLog(limit: number, minLevel: string): LogEntry[] {
  const b = window.Bridge
  if (!b) return []
  return parse<LogEntry[]>(() => b.log(limit, minLevel), [])
}

export function formatAgo(ms?: number): string {
  if (!ms) return 'ни разу'
  const diff = Math.max(0, Date.now() - ms)
  const min = Math.round(diff / 60000)
  if (min < 1) return 'только что'
  if (min < 60) return `${min} мин назад`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} ч ${min % 60} мин назад`
  return `${Math.floor(h / 24)} дн назад`
}

export function formatClock(value: string | number): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) return `${h} ч ${m} мин`
  if (m > 0) return `${m} мин`
  return `${total} с`
}

export const bridge = {
  save: (url: string, token: string, chat: string) => window.Bridge?.save(url, token, chat),
  setSelfRestore: (on: boolean) => window.Bridge?.setSelfRestore(on),
  closeApp: () => window.Bridge?.closeApp(),
  turnOff: () => window.Bridge?.turnOff(),
  exitApp: () => window.Bridge?.exitApp(),
  sampleNow: () => window.Bridge?.sampleNow(),
  setOption: (name: 'events' | 'media' | 'health', value: boolean) => window.Bridge?.setOption(name, value),
  openUsageAccess: () => window.Bridge?.openUsageAccess(),
  openNotificationAccess: () => window.Bridge?.openNotificationAccess(),
  requestHealth: () => window.Bridge?.requestHealth(),
  openAppDetails: () => window.Bridge?.openAppDetails(),
  openBattery: () => window.Bridge?.openBattery(),
  openCheck: (id: string) => window.Bridge?.openCheck(id),
  shareLog: () => window.Bridge?.shareLog(),
}
