import { useState } from 'react'
import { BarChart3, ScrollText, Send, Settings, ShieldCheck } from 'lucide-react'
import { bridge, type LastDay } from '../bridge'
import { assess, type Assessment, type Fact, type Fix } from '../assess'
import { queueText } from '../derive'
import { countOf, formatDuration, formatMoment, formatTime } from '../format'
import type { FocusData } from '../hooks/useFocusData'
import type { PageId } from '../hooks/useNavigation'
import { AppBar, Button, Card, Notice, Row, Skeleton, StateIcon } from '../ui'
import { Today } from './Today'

const SETTLE_MS = 1500

interface HomeProps {
  data: FocusData | null
  open: (page: PageId) => void
  refresh: () => void
}

function HomeSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 pt-4">
      <Skeleton className="h-56 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
    </div>
  )
}

function FactRow({ fact, open }: { fact: Fact; open: (page: PageId) => void }) {
  return (
    <div role="listitem" className="border-t border-hairline first:border-t-0">
      <button
        type="button"
        onClick={() => open(fact.page)}
        data-testid={`fact-${fact.id}`}
        className="flex w-full items-start gap-3 px-4 py-3 text-left active:bg-tint-pressed"
      >
        <span className="flex h-6 shrink-0 items-center">
          <StateIcon tone={fact.tone} />
        </span>
        <span className="block min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words text-body">{fact.label}</span>
            <span data-testid={`fact-${fact.id}-word`} className="shrink-0 text-body font-medium">
              {fact.word}
            </span>
          </span>
          <span className="block break-words text-secondary text-muted">{fact.detail}</span>
        </span>
      </button>
    </div>
  )
}

interface HeroProps {
  assessment: Assessment
  go: (fix: Fix) => void
  open: (page: PageId) => void
}

function Hero({ assessment, go, open }: HeroProps) {
  const [fix, ...rest] = assessment.fixes
  return (
    <Card className="mt-4" data-testid="hero">
      <div className="flex items-start gap-4 px-4 pt-4">
        <StateIcon tone={assessment.tone} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 data-testid="status" className="break-words text-title">
            {assessment.headline}
          </h2>
          <p data-testid="summary" className="mt-1 break-words text-body text-muted">
            {assessment.summary}
          </p>
        </div>
      </div>
      {fix ? (
        <div data-testid="fix" className="px-4 pb-4 pt-3">
          {fix.steps.length > 0 && (
            <ol className="mb-4 flex flex-col gap-2 text-secondary" data-testid="fix-steps">
              {fix.steps.map((step, index) => (
                <li key={step} className="flex gap-3">
                  <span className="w-4 shrink-0 text-muted">{index + 1}.</span>
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-col gap-1">
            <Button variant="filled" full onClick={() => go(fix)} data-testid="fix-action">
              {fix.action}
            </Button>
          </div>
        </div>
      ) : (
        <div className="h-4" />
      )}
      {rest.length > 0 && (
        <div role="list" className="border-t border-hairline">
          <Row
            title={`Ещё ${countOf(rest.length, ['пункт', 'пункта', 'пунктов'])}`}
            chevron
            onClick={() => open('permissions')}
            data-testid="more-fixes"
          />
        </div>
      )}
    </Card>
  )
}

const WHOLE_DAY_MS = 24 * 60 * 60 * 1000
const SHOWN_STOPS = 3

const unbroken = (seconds: number) => formatDuration(seconds).replace(/ (?=ч|мин|с$)/g, '\u00a0')

function DayCard({ day }: { day: LastDay | undefined }) {
  if (!day?.until || !day.since) return null
  const span = day.until - day.since
  const worked = (day.worked_ms ?? 0) < 60_000 ? '0\u00a0ч' : unbroken((day.worked_ms ?? 0) / 1000)
  const title =
    span >= WHOLE_DAY_MS - 60_000
      ? `За сутки Focus работал ${worked} из 24\u00a0ч`
      : `С ${formatMoment(day.since)} Focus работал ${worked} из ${unbroken(span / 1000)}`
  const stops = day.stops ?? []
  const shown = [...stops]
    .sort((a, b) => b.to - b.from - (a.to - a.from))
    .slice(0, SHOWN_STOPS)
    .sort((a, b) => a.from - b.from)
  return (
    <Card className="mt-4" data-testid="last-day">
      <p className="px-4 pt-4 text-body font-medium" data-testid="last-day-title">
        {title}
      </p>
      <ul className="px-4 pb-4 pt-1 text-secondary text-muted">
        {shown.length === 0 && <li>Без остановок</li>}
        {shown.map((stop) => (
          <li key={stop.from}>
            {formatTime(stop.from)}–{formatTime(stop.to)}: {stop.why}
          </li>
        ))}
        {stops.length > shown.length && <li>и ещё {countOf(stops.length - shown.length, ['остановка', 'остановки', 'остановок'])}</li>}
      </ul>
    </Card>
  )
}

function permissionsHint({ fixes, facts }: Assessment): string {
  if (fixes.length > 0) return `Исправить: ${fixes.length}`
  return facts.some((fact) => fact.quiet) ? 'Проверяется' : 'Всё в порядке'
}

function HomeBody({ data, open, refresh }: HomeProps & { data: FocusData }) {
  const { status, snapshot, checks, delivery, connected } = data
  const [measuring, setMeasuring] = useState(false)
  const assessment = assess({ checks, delivery, snapshot, connected, lastDay: status.lastDay })
  const stopped = (status.lastDay?.stops?.length ?? 0) > 0
  const measure = () => {
    if (measuring) return
    setMeasuring(true)
    void bridge.sampleNow().then(() => {
      setMeasuring(false)
      refresh()
    })
  }
  const go = (fix: Fix) => {
    if (fix.page) return open(fix.page)
    if (fix.bridgeId) bridge.openCheck(fix.bridgeId)
    window.setTimeout(refresh, SETTLE_MS)
  }
  return (
    <>
      {connected && !data.answered && (
        <div className="pt-4" data-testid="no-answer">
          <Notice>Служба сбора не ответила вовремя. Показаны последние полученные данные.</Notice>
        </div>
      )}
      <Hero assessment={assessment} go={go} open={open} />

      {stopped && <DayCard day={status.lastDay} />}

      <Card className="mt-4" data-testid="facts">
        {connected && (
          <div role="list">
            {assessment.facts.map((fact) => (
              <FactRow key={fact.id} fact={fact} open={open} />
            ))}
          </div>
        )}
        <div className={`p-4 ${connected ? 'border-t border-hairline' : ''}`}>
          <Button variant="tonal" full busy={measuring} onClick={measure} data-testid="measure-now">
            {measuring ? 'Замеряю…' : 'Замерить сейчас'}
          </Button>
        </div>
      </Card>

      {!stopped && <DayCard day={status.lastDay} />}

      <Today snapshot={snapshot} checks={checks} />

      <div className="mt-6">
        <Card role="list">
          <Row
            title="Разрешения"
            leading={<ShieldCheck aria-hidden className="h-6 w-6 shrink-0 text-accent" />}
            hint={permissionsHint(assessment)}
            chevron
            onClick={() => open('permissions')}
            data-testid="open-permissions"
          />
          <Row
            title="Доставка"
            leading={<Send aria-hidden className="h-6 w-6 shrink-0 text-accent" />}
            hint={queueText(delivery?.pending ?? status.pending)}
            chevron
            onClick={() => open('delivery')}
            data-testid="open-delivery"
          />
          <Row
            title="Статистика"
            leading={<BarChart3 aria-hidden className="h-6 w-6 shrink-0 text-accent" />}
            chevron
            onClick={() => open('stats')}
            data-testid="open-stats"
          />
          <Row
            title="Журнал работы"
            leading={<ScrollText aria-hidden className="h-6 w-6 shrink-0 text-accent" />}
            chevron
            onClick={() => open('log')}
            data-testid="open-log"
          />
          <Row
            title="Приложение"
            leading={<Settings aria-hidden className="h-6 w-6 shrink-0 text-accent" />}
            hint={status.version}
            chevron
            onClick={() => open('app')}
            data-testid="open-app"
          />
        </Card>
      </div>
    </>
  )
}

export function Home({ data, open, refresh }: HomeProps) {
  return (
    <>
      <AppBar title="Focus" />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom,0px)+16px)]" data-testid="home-scroll">
        {data ? <HomeBody data={data} open={open} refresh={refresh} /> : <HomeSkeleton />}
      </div>
    </>
  )
}
