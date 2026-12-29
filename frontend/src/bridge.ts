export interface LastExit {
  at: number
  kind: string
  code: number
  meaning: string
  text: string
}

export interface Diagnostics {
  battery_exempt: boolean
  battery_exempt_lost_at: number
  standby_bucket: string
  app_updated_at: number
  booted_at: number
  last_exit?: LastExit
}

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
  collectBand: boolean
  healthState: 'available' | 'update' | 'unavailable'
  healthGranted: boolean
  healthBackground: boolean
  eventsCursor: number
  summary: string
  pending: number
  diagnostics?: Diagnostics
  lastDay?: LastDay
}

export interface DayStop {
  from: number
  to: number
  why: string
}

export interface LastDay {
  since?: number
  until?: number
  worked_ms?: number
  stops?: DayStop[]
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
  waiting?: boolean
  cause?: string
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

export type CollectOption = 'events' | 'media' | 'health' | 'band'

export type Question = 'status' | 'snapshot' | 'checks' | 'delivery' | 'log'

interface BridgeApi {
  ask(id: number, what: Question, limit: number, minLevel: string): void
  shareLog(): void
  openCheck(id: string): void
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
    bridgeAnswer?: (id: number, raw: string) => void
    cycleDone?: () => void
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
  collectBand: true,
  healthState: 'unavailable',
  healthGranted: false,
  healthBackground: false,
  eventsCursor: 0,
  summary: '',
  pending: 0,
}

export const ANSWER_TIMEOUT_MS = 15_000

const waiting = new Map<number, (raw: string | null) => void>()
let nextQuestion = 1

window.bridgeAnswer = (id, raw) => {
  const settle = waiting.get(id)
  if (!settle) return
  waiting.delete(id)
  settle(raw)
}

function ask(what: Question, limit = 0, minLevel = ''): Promise<string | null> {
  const bridge = window.Bridge
  if (!bridge) return Promise.resolve('')
  const id = nextQuestion++
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      waiting.delete(id)
      resolve(null)
    }, ANSWER_TIMEOUT_MS)
    waiting.set(id, (raw) => {
      window.clearTimeout(timer)
      resolve(raw)
    })
    try {
      bridge.ask(id, what, limit, minLevel)
    } catch {
      waiting.delete(id)
      window.clearTimeout(timer)
      resolve(null)
    }
  })
}

async function read<T>(what: Question, empty: T, limit = 0, minLevel = ''): Promise<T | undefined> {
  const raw = await ask(what, limit, minLevel)
  if (raw === null) return undefined
  try {
    return raw ? (JSON.parse(raw) as T) : empty
  } catch {
    return empty
  }
}

export const hasBridge = () => window.Bridge !== undefined
export const readStatus = () => read<Status>('status', fallbackStatus)
export const readSnapshot = () => read<Snapshot | null>('snapshot', null)
export const readChecks = () => read<Check[]>('checks', [])
export const readDelivery = () => read<Delivery | null>('delivery', null)
export const readLog = (limit: number, minLevel: 'info' | 'warn') => read<LogEntry[]>('log', [], limit, minLevel)

const cycleWaiters = new Set<() => void>()

window.cycleDone = () => {
  const settled = [...cycleWaiters]
  cycleWaiters.clear()
  settled.forEach((settle) => settle())
  window.refresh?.()
}

export const CYCLE_LIMIT_MS = 90_000

function untilCycleEnds(): Promise<void> {
  return new Promise((resolve) => {
    const settle = () => {
      window.clearTimeout(timer)
      cycleWaiters.delete(settle)
      resolve()
    }
    const timer = window.setTimeout(settle, CYCLE_LIMIT_MS)
    cycleWaiters.add(settle)
  })
}

function start(action: () => void): Promise<void> {
  if (!window.Bridge) return Promise.resolve()
  const ended = untilCycleEnds()
  action()
  return ended
}

export const bridge = {
  save: (url: string, token: string, chat: string) => window.Bridge?.save(url, token, chat),
  turnOff: () => window.Bridge?.turnOff(),
  sampleNow: () => start(() => window.Bridge?.sampleNow()),
  sendNow: () => start(() => window.Bridge?.openCheck('server')),
  setOption: (name: CollectOption, value: boolean) => window.Bridge?.setOption(name, value),
  openAppDetails: () => window.Bridge?.openAppDetails(),
  openBattery: () => window.Bridge?.openBattery(),
  openCheck: (id: string) => window.Bridge?.openCheck(id),
  shareLog: () => window.Bridge?.shareLog(),
}
