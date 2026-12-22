import { useState } from 'react'
import { appsByTime, categoryRows, distractingShare } from '../derive'
import { formatDuration } from '../format'
import type { FocusData } from '../hooks/useFocusData'
import { categoryName } from '../labels'
import { Bar, Button, Card, Dot, Empty, Row, Section } from '../ui'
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
      <Section title="Сегодня" bare>
        <Card>
          <ScreenFigure seconds={today.total_foreground_seconds} unlocks={today.unlocks} />
          <div role="list" className="border-t border-hairline">
            <Row
              title={
                <span className="inline-flex items-center gap-2">
                  <Dot tone="bad" />
                  Отвлекающие
                </span>
              }
              value={`${formatDuration(distracting.seconds)} · ${distracting.percent}%`}
              data-testid="distracting"
              below={
                <div className="px-4 pb-3">
                  <Bar share={distracting.percent / 100} tone="accent" />
                </div>
              }
            />
          </div>
        </Card>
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
            below={
              <div className="px-4 pb-3">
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
          <div className="flex justify-center border-t border-hairline">
            <Button variant="text" onClick={() => setLimit(limit + NEXT_PAGE)}>
              Показать ещё
            </Button>
          </div>
        )}
      </Section>
    </>
  )
}
