import { useState } from 'react'
import { appsByTime, categoryRows, distractingShare } from '../derive'
import { formatDuration } from '../format'
import type { FocusData } from '../hooks/useFocusData'
import { categoryName } from '../labels'
import { Bar, Button, Dot, Empty, Row, Section } from '../ui'
import { ScreenFigure } from './ScreenFigure'

const FIRST_PAGE = 30
const NEXT_PAGE = 50

export function Stats({ data }: { data: FocusData }) {
  const [limit, setLimit] = useState(FIRST_PAGE)
  const today = data.snapshot?.today
  const apps = today ? appsByTime(today.apps) : []
  if (!today || (today.total_foreground_seconds === 0 && apps.length === 0)) {
    return <Empty title="Данных за сегодня пока нет" text="Замер выполняется раз в 10 минут." />
  }
  const rows = categoryRows(apps)
  const distracting = distractingShare(rows)
  const total = today.total_foreground_seconds
  return (
    <>
      <Section title="Сегодня" list={false}>
        <ScreenFigure seconds={today.total_foreground_seconds} unlocks={today.unlocks} />
        <div role="list" className="mt-3">
          <Row
            title={
              <span className="inline-flex items-center gap-2">
                <Dot tone="bad" />
                Отвлекающие
              </span>
            }
            value={`${formatDuration(distracting.seconds)} · ${distracting.percent}%`}
            data-testid="distracting"
          />
        </div>
      </Section>

      <Section title="Категории" count={rows.length}>
        {rows.map((row) => (
          <Row
            key={row.id}
            title={row.name}
            dense
            secondary={
              row.distracting && (
                <span className="inline-flex items-center gap-2">
                  <Dot tone="bad" />
                  Отвлекает
                </span>
              )
            }
            value={formatDuration(row.seconds)}
            divider={false}
            below={
              <div className="px-2 pb-3">
                <Bar share={total > 0 ? row.seconds / total : 0} />
              </div>
            }
          />
        ))}
      </Section>

      <Section title="Приложения" count={apps.length}>
        {apps.slice(0, limit).map((app) => (
          <Row
            key={app.package}
            title={app.label}
            secondary={categoryName(app.category)}
            value={formatDuration(app.foreground_seconds)}
          />
        ))}
        {apps.length > limit && (
          <div className="mt-2 flex justify-center">
            <Button variant="text" onClick={() => setLimit(limit + NEXT_PAGE)}>
              Показать ещё
            </Button>
          </div>
        )}
      </Section>
    </>
  )
}
