export interface Status {
  version?: string
  usageAccess: boolean
  batteryFree: boolean
  on: boolean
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

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEntry {
  t: string
  level: LogLevel
  area: string
  msg: string
}

export type CollectOption = 'events' | 'media' | 'health'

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
  turnOff(): void
  setOption(name: string, value: boolean): void
  openAppDetails(): void
  openBattery(): void
}

declare global {
  interface Window {
    Bridge?: BridgeApi
    refresh?: () => void
    handleBack?: () => boolean
  }
}

export const fallbackStatus: Status = {
  usageAccess: false,
  batteryFree: false,
  on: false,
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
  summary: '',
  pending: 0,
}

function parse<T>(read: (bridge: BridgeApi) => string, empty: T): T {
  const bridge = window.Bridge
  if (!bridge) return empty
  try {
    const raw = read(bridge)
    return raw ? (JSON.parse(raw) as T) : empty
  } catch {
    return empty
  }
}

export const hasBridge = () => window.Bridge !== undefined
export const readStatus = () => parse<Status>((b) => b.status(), fallbackStatus)
export const readSnapshot = () => parse<Snapshot | null>((b) => b.snapshot(), null)
export const readChecks = () => parse<Check[]>((b) => b.checks(), [])
export const readDelivery = () => parse<Delivery | null>((b) => b.delivery(), null)
export const readLog = (limit: number, minLevel: 'info' | 'warn') =>
  parse<LogEntry[]>((b) => b.log(limit, minLevel), [])

export const bridge = {
  save: (url: string, token: string, chat: string) => window.Bridge?.save(url, token, chat),
  turnOff: () => window.Bridge?.turnOff(),
  sampleNow: () => window.Bridge?.sampleNow(),
  sendNow: () => window.Bridge?.openCheck('server'),
  setOption: (name: CollectOption, value: boolean) => window.Bridge?.setOption(name, value),
  openAppDetails: () => window.Bridge?.openAppDetails(),
  openBattery: () => window.Bridge?.openBattery(),
  openCheck: (id: string) => window.Bridge?.openCheck(id),
  shareLog: () => window.Bridge?.shareLog(),
}
