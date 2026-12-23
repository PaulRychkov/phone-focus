import { expect, type Page } from '@playwright/test'
import { installBridge } from './fakeBridge'
import { NOW, scenarios, type Scenario, type ScenarioName } from './fixtures'

const shotsDirectory = process.env.UITEST_SHOTS

export type View = 'home' | 'permissions' | 'delivery' | 'log' | 'stats' | 'app'

export const PAGE_VIEWS: View[] = ['permissions', 'delivery', 'log', 'stats', 'app']

export const VIEW_TITLES: Record<Exclude<View, 'home'>, string> = {
  permissions: 'Разрешения',
  delivery: 'Доставка',
  log: 'Журнал работы',
  stats: 'Статистика',
  app: 'Приложение',
}

export async function launch(page: Page, scenario: ScenarioName | Scenario = 'healthy'): Promise<void> {
  const data = typeof scenario === 'string' ? scenarios[scenario]() : scenario
  await page.clock.setFixedTime(NOW)
  await installBridge(page, data)
  await page.goto('/')
  await expect(page.getByTestId('status')).toBeVisible()
  await settle(page)
}

export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
    await Promise.all(finite.map((animation) => animation.finished.catch(() => undefined)))
  })
}

export async function visit(page: Page, view: View): Promise<void> {
  if (view === 'home') return
  await page.getByTestId(`open-${view}`).click()
  await expect(page.getByRole('region', { name: VIEW_TITLES[view], exact: true })).toBeVisible()
  await settle(page)
}

export async function shot(page: Page, name: string, full = false): Promise<void> {
  if (!shotsDirectory) return
  await settle(page)
  const width = page.viewportSize()?.width ?? 0
  const original = page.viewportSize()
  if (full && original) {
    const extra = await page.evaluate(() => {
      const pages = Array.from(document.querySelectorAll<HTMLElement>('[data-testid=page] > div'))
      const scroller = pages[pages.length - 1] ?? document.querySelector<HTMLElement>('[data-testid=home-scroll]')
      return scroller ? scroller.scrollHeight - scroller.clientHeight : 0
    })
    if (extra > 0) {
      await page.setViewportSize({ width: original.width, height: original.height + extra })
      await settle(page)
    }
  }
  await page.screenshot({
    path: `${shotsDirectory}/${name}-${width}${full ? '-full' : ''}.jpg`,
    type: 'jpeg',
    quality: 80,
  })
  if (full && original) await page.setViewportSize(original)
}

export interface Audit {
  overflow: string[]
  smallTargets: string[]
  foreignColors: string[]
  fontSizes: number[]
  fontWeights: string[]
  letterSpacings: string[]
  filledButtons: number
}

export async function audit(page: Page): Promise<Audit> {
  return page.evaluate(() => {
    const allowed = new Set([
      'rgb(30, 41, 59)',
      'rgb(100, 116, 139)',
      'rgb(71, 85, 105)',
      'rgb(248, 250, 252)',
      'rgb(255, 255, 255)',
      'rgb(0, 125, 156)',
      'rgb(0, 173, 216)',
      'rgb(93, 201, 226)',
      'rgb(230, 247, 251)',
      'rgb(219, 244, 250)',
      'rgb(16, 185, 129)',
      'rgb(239, 68, 68)',
      'rgb(226, 232, 240)',
      'rgb(241, 245, 249)',
      'rgba(30, 41, 59, 0.4)',
      'rgba(0, 0, 0, 0)',
    ])
    const width = document.documentElement.clientWidth
    const overflow: string[] = []
    if (document.documentElement.scrollWidth > width) overflow.push(`document ${document.documentElement.scrollWidth} > ${width}`)
    const foreign = new Set<string>()
    const sizes = new Set<number>()
    const weights = new Set<string>()
    const spacings = new Set<string>()
    const small: string[] = []
    let filled = 0
    const interactive = 'button, a[href], input, select, textarea, [role="switch"], [role="radio"]'
    const describe = (element: Element) => `${element.tagName.toLowerCase()}[${(element.textContent ?? '').trim().slice(0, 24)}]`
    for (const element of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      if (element.closest('[inert]')) continue
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden') continue
      if (rect.right > width + 0.5 || rect.left < -0.5) {
        overflow.push(`${describe(element)} ${Math.round(rect.left)}..${Math.round(rect.right)} of ${width}`)
      }
      const colors = [style.color, style.backgroundColor]
      for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
        if (parseFloat(style[`border${side}Width` as 'borderTopWidth']) > 0 && style[`border${side}Style` as 'borderTopStyle'] !== 'none') {
          colors.push(style[`border${side}Color` as 'borderTopColor'])
        }
      }
      if (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) colors.push(style.outlineColor)
      for (const color of colors) if (!allowed.has(color)) foreign.add(color)
      const hasText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '')
      if (hasText) {
        sizes.add(parseFloat(style.fontSize))
        weights.add(style.fontWeight)
        spacings.add(style.letterSpacing)
      }
      if (element.matches(interactive) && (rect.width < 47.5 || rect.height < 47.5)) {
        small.push(`${describe(element)} ${Math.round(rect.width)}x${Math.round(rect.height)}`)
      }
      if (element.matches('button') && style.backgroundColor === 'rgb(0, 125, 156)') filled += 1
    }
    return {
      overflow,
      smallTargets: small,
      foreignColors: Array.from(foreign),
      fontSizes: Array.from(sizes).sort((a, b) => a - b),
      fontWeights: Array.from(weights),
      letterSpacings: Array.from(spacings),
      filledButtons: filled,
    }
  })
}

export async function setTextScale(page: Page, percent: number): Promise<void> {
  await page.evaluate((value) => {
    document.documentElement.style.fontSize = `${value}%`
  }, percent)
  await settle(page)
}

export const redMarks = (page: Page): Promise<number> =>
  page.evaluate(() => Array.from(document.querySelectorAll('*')).filter((node) => getComputedStyle(node).backgroundColor === 'rgb(239, 68, 68)').length)
