import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { DayStop, LastDay } from '../bridge'
import { capitalize, countOf, formatDuration, formatSince, formatSpan } from '../format'
import { Card } from '../ui'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const HOURS_BETWEEN_MARKS = 6
const FIRST_MARK_ROOM = 0.04
const NOW_LABEL_ROOM = 0.8

const unbroken = (seconds: number) => formatDuration(seconds).replace(/ (?=ч|мин|с$)/g, '\u00a0')

interface Span {
  from: number
  to: number
}

function workedSpans(since: number, until: number, stops: DayStop[]): Span[] {
  const spans: Span[] = []
  let cursor = since
  for (const stop of stops) {
    if (stop.from > cursor) spans.push({ from: cursor, to: stop.from })
    cursor = Math.max(cursor, stop.to)
  }
  if (until > cursor) spans.push({ from: cursor, to: until })
  return spans
}

function hourMarks(start: number, until: number) {
  const marks: Array<{ share: number; label: string }> = []
  const hour = new Date(start)
  hour.setMinutes(0, 0, 0)
  for (let at = hour.getTime() + HOUR_MS; at < until; at += HOUR_MS) {
    const hours = new Date(at).getHours()
    const share = (at - start) / DAY_MS
    if (hours % HOURS_BETWEEN_MARKS !== 0 || share < FIRST_MARK_ROOM || share > NOW_LABEL_ROOM) continue
    marks.push({ share, label: String(hours).padStart(2, '0') })
  }
  return marks
}

const percent = (share: number) => `${(share * 100).toFixed(3)}%`

function Timeline({ since, until, stops }: { since: number; until: number; stops: DayStop[] }) {
  const start = until - DAY_MS
  const share = (at: number) => Math.min(1, Math.max(0, (at - start) / DAY_MS))
  const marks = hourMarks(start, until)
  return (
    <div className="mt-3" data-testid="timeline">
      <div className="relative h-8 overflow-hidden rounded-control border border-hairline bg-fill">
        {workedSpans(Math.max(since, start), until, stops).map((span) => (
          <span
            key={span.from}
            data-testid="worked-span"
            className="absolute inset-y-0 bg-bright"
            style={{ left: percent(share(span.from)), width: percent(share(span.to) - share(span.from)) }}
          />
        ))}
      </div>
      <div className="relative h-6 text-caption text-muted">
        {marks.map((mark) => (
          <span key={mark.label} aria-hidden className="absolute top-0 h-1 w-px bg-muted" style={{ left: percent(mark.share) }} />
        ))}
        {marks.map((mark) => (
          <span key={mark.label} data-testid="hour-mark" className="absolute top-2 -translate-x-1/2" style={{ left: percent(mark.share) }}>
            {mark.label}
          </span>
        ))}
        <span className="absolute right-0 top-2 font-medium text-ink">сейчас</span>
      </div>
    </div>
  )
}

export function DayCard({ day }: { day: LastDay | undefined }) {
  const [open, setOpen] = useState(false)
  if (!day?.until || !day.since) return null
  const { since, until } = day
  const span = until - since
  const worked = (day.worked_ms ?? 0) < 60_000 ? '0\u00a0ч' : unbroken((day.worked_ms ?? 0) / 1000)
  const title =
    span >= DAY_MS - 60_000
      ? `Работал ${worked} из 24\u00a0ч`
      : `${capitalize(formatSince(since))} работал ${worked} из ${unbroken(span / 1000)}`
  const stops = [...(day.stops ?? [])].sort((a, b) => a.from - b.from)
  const Chevron = open ? ChevronUp : ChevronDown
  const summary = (
    <>
      <p className="text-body font-medium" data-testid="last-day-title">
        {title}
      </p>
      <Timeline since={since} until={until} stops={stops} />
    </>
  )
  return (
    <Card className="mt-4" data-testid="last-day">
      {stops.length === 0 ? (
        <div className="px-4 pt-4 pb-2">{summary}</div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          data-testid="day-toggle"
          onClick={() => setOpen(!open)}
          className="block w-full px-4 py-4 text-left active:bg-tint-pressed"
        >
          {summary}
          <span className="mt-2 flex items-center justify-between gap-2 text-secondary font-medium text-accent">
            {countOf(stops.length, ['остановка', 'остановки', 'остановок'])}: {open ? 'скрыть' : 'когда и почему'}
            <Chevron aria-hidden className="h-5 w-5 shrink-0" />
          </span>
        </button>
      )}
      {open && (
        <ul className="border-t border-hairline" data-testid="stop-list">
          {stops.map((stop) => (
            <li key={stop.from} className="divided flex items-start justify-between gap-3 px-4 py-3">
              <span className="min-w-0">
                <span className="block text-body">{formatSpan(stop.from, stop.to)}</span>
                <span className="block text-secondary text-muted">{capitalize(stop.why)}</span>
              </span>
              <span className="shrink-0 text-secondary text-muted">{unbroken((stop.to - stop.from) / 1000)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
