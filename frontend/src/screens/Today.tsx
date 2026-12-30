import { bridge, type Check, type Snapshot } from '../bridge'
import { bandSilence } from '../assess'
import { appsByTime, healthFacts } from '../derive'
import { formatDuration } from '../format'
import { Bar, Button, Card, Empty, Row, Section } from '../ui'
import { ScreenFigure } from './ScreenFigure'

const TOP_APPS = 5

interface TodayProps {
  snapshot: Snapshot | null
  checks: Check[]
}

export function Today({ snapshot, checks }: TodayProps) {
  const apps = snapshot ? appsByTime(snapshot.today.apps) : []
  const total = snapshot?.today.total_foreground_seconds ?? 0
  const facts = healthFacts(checks)
  const band = checks.find((check) => check.id === 'band_sync' && check.state === 'warn')
  const empty = !snapshot || (total === 0 && apps.length === 0)
  const top = apps.slice(0, TOP_APPS)
  return (
    <>
      <Section title="Сегодня" bare>
        {empty ? (
          <Empty title="Данных за сегодня пока нет" text="Появятся после первого замера." />
        ) : (
          <Card>
            <ScreenFigure seconds={total} unlocks={snapshot.today.unlocks} />
            <div role="list" className="border-t border-hairline">
              {top.map((app) => (
                <Row
                  key={app.package}
                  title={app.label}
                  clamp
                  dense
                  value={formatDuration(app.foreground_seconds)}
                  below={
                    <div className="px-4 pb-3">
                      <Bar share={total > 0 ? app.foreground_seconds / total : 0} />
                    </div>
                  }
                />
              ))}
            </div>
          </Card>
        )}
      </Section>
      {(facts.length > 0 || band) && (
        <Section title="Сон и тренировки">
          {band && (
            <Row
              data-testid="band-stale"
              title="Новые данные ещё на браслете"
              secondary={bandSilence(band)}
              below={
                <div className="px-4 pb-3">
                  <Button size="sm" onClick={() => bridge.openCheck(band.id)}>
                    Открыть Mi Fitness
                  </Button>
                </div>
              }
            />
          )}
          {facts.map((fact) => (
            <Row key={fact.title} title={fact.title} secondary={fact.detail} value={fact.value} />
          ))}
        </Section>
      )}
    </>
  )
}
