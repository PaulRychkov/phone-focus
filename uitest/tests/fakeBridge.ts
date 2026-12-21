import type { Page } from '@playwright/test'
import type { Scenario } from './fixtures'

export type Call = [string, ...unknown[]]

export async function installBridge(page: Page, scenario: Scenario): Promise<void> {
  await page.addInitScript((initial) => {
    const state = JSON.parse(JSON.stringify(initial)) as Scenario
    const calls: unknown[][] = []
    const counts: Record<string, number> = {}
    const note = (name: string, ...args: unknown[]) => {
      calls.push([name, ...args])
    }
    const levelRank: Record<string, number> = { info: 0, warn: 1, error: 2 }
    const control = { answerDelayMs: 0, silent: false, cycleMs: 400 }
    const value = (what: string, limit: number, minLevel: string): unknown => {
      switch (what) {
        case 'status':
          return state.status
        case 'snapshot':
          return state.snapshot
        case 'checks':
          return state.checks
        case 'delivery':
          return state.delivery
        case 'log': {
          const kept = state.log.filter((entry) => levelRank[entry.level] >= (levelRank[minLevel] ?? 0))
          return limit > 0 ? kept.slice(-limit) : kept
        }
      }
      return null
    }
    const endCycle = () => {
      window.setTimeout(() => (window as unknown as { cycleDone?: () => void }).cycleDone?.(), control.cycleMs)
    }
    const bridge = {
      ask: (id: number, what: string, limit: number, minLevel: string) => {
        counts[what] = (counts[what] ?? 0) + 1
        if (control.silent) return
        const answer = value(what, limit, minLevel)
        const raw = answer === null ? '' : JSON.stringify(answer)
        window.setTimeout(
          () => (window as unknown as { bridgeAnswer?: (id: number, raw: string) => void }).bridgeAnswer?.(id, raw),
          control.answerDelayMs,
        )
      },
      shareLog: () => note('shareLog'),
      openCheck: (id: string) => {
        note('openCheck', id)
        if (id === 'server') endCycle()
      },
      testAutostart: () => note('testAutostart'),
      sampleNow: () => {
        note('sampleNow')
        endCycle()
      },
      save: (url: string, token: string, chat: string) => {
        note('save', url, token, chat)
        Object.assign(state.status, { url, token, chat })
        state.delivery.configured = url !== '' && chat !== ''
      },
      turnOff: () => note('turnOff'),
      setOption: (name: string, value: boolean) => {
        note('setOption', name, value)
        const key = { events: 'collectEvents', media: 'collectMedia', health: 'collectHealth' }[name]
        if (key) state.status[key] = value
      },
      openAppDetails: () => note('openAppDetails'),
      openBattery: () => note('openBattery'),
    }
    Object.assign(window, { Bridge: bridge, __fake: { state, calls, counts, control } })
  }, scenario)
}

export async function calls(page: Page): Promise<Call[]> {
  return page.evaluate(() => (window as unknown as { __fake: { calls: Call[] } }).__fake.calls)
}

export async function readCount(page: Page, name: string): Promise<number> {
  return page.evaluate(
    (key) => (window as unknown as { __fake: { counts: Record<string, number> } }).__fake.counts[key] ?? 0,
    name,
  )
}

export async function slowBridge(page: Page, change: { answerDelayMs?: number; silent?: boolean; cycleMs?: number }): Promise<void> {
  await page.evaluate((next) => {
    Object.assign((window as unknown as { __fake: { control: Record<string, unknown> } }).__fake.control, next)
  }, change)
}
