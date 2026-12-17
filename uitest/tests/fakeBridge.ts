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
    const read = (name: string, value: unknown) => {
      counts[name] = (counts[name] ?? 0) + 1
      return value === null ? '' : JSON.stringify(value)
    }
    const levelRank: Record<string, number> = { info: 0, warn: 1, error: 2 }
    const bridge = {
      status: () => read('status', state.status),
      snapshot: () => read('snapshot', state.snapshot),
      checks: () => read('checks', state.checks),
      delivery: () => read('delivery', state.delivery),
      log: (limit: number, minLevel: string) => {
        const kept = state.log.filter((entry) => levelRank[entry.level] >= (levelRank[minLevel] ?? 0))
        return read('log', limit > 0 ? kept.slice(-limit) : kept)
      },
      shareLog: () => note('shareLog'),
      openCheck: (id: string) => note('openCheck', id),
      sampleNow: () => note('sampleNow'),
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
    Object.assign(window, { Bridge: bridge, __fake: { state, calls, counts } })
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
