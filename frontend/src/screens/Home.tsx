import { useState } from 'react'
import { bridge } from '../bridge'
import { actionLabel, checkDetail, deliveryLine, findProblems, queueText, statusSentence } from '../derive'
import type { FocusData } from '../hooks/useFocusData'
import type { PageId } from '../hooks/useNavigation'
import { AppBar, Button, Dot, Notice, Row, Skeleton } from '../ui'
import { Today } from './Today'

const SETTLE_MS = 1500
const PROBLEM_ROWS = 4

interface HomeProps {
  data: FocusData | null
  open: (page: PageId) => void
  refresh: () => void
}

function HomeSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 pt-6">
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="mt-6 h-14 w-full" />
      <Skeleton className="h-14 w-full" />
    </div>
  )
}

function HomeBody({ data, open, refresh }: HomeProps & { data: FocusData }) {
  const { status, snapshot, checks, delivery, connected } = data
  const problems = findProblems(checks)
  const healthy = connected && problems.length === 0
  const fix = (id: string) => {
    if (id === 'server') return open('delivery')
    bridge.openCheck(id)
    window.setTimeout(refresh, SETTLE_MS)
  }
  return (
    <>
      {connected && !data.answered && (
        <div className="pt-2" data-testid="no-answer">
          <Notice>Служба сбора не ответила вовремя. Показаны последние полученные данные.</Notice>
        </div>
      )}
      <div className="px-4 pt-6">
        <div className="flex items-start gap-3">
          <span className="mt-1.5">
            <Dot tone={healthy ? 'ok' : 'bad'} size="lg" />
          </span>
          <h2 data-testid="status" className="min-w-0 break-words text-figure">
            {connected ? statusSentence(problems) : 'Открыто вне телефона'}
          </h2>
        </div>
        <p data-testid="delivery-line" className="mt-1 pl-6 text-secondary text-muted">
          {connected ? deliveryLine(delivery) : 'Данных нет'}
        </p>
      </div>

      {problems.length > 0 && (
        <div role="list" className="mt-4" data-testid="problems">
          {problems.slice(0, PROBLEM_ROWS).map((check) => (
            <Row
              key={check.id}
              data-testid={`problem-${check.id}`}
              title={check.title}
              clamp
              secondary={<span className="line-clamp-2">{checkDetail(check, delivery)}</span>}
              trailing={
                <Button variant="text" size="sm" onClick={() => fix(check.id)}>
                  {actionLabel(check)}
                </Button>
              }
            />
          ))}
          {problems.length > PROBLEM_ROWS && (
            <Row title={`Ещё ${problems.length - PROBLEM_ROWS}`} chevron onClick={() => open('permissions')} />
          )}
        </div>
      )}

      <Today snapshot={snapshot} checks={checks} />

      <div role="list" className="mt-6">
        <Row
          title="Разрешения"
          hint={problems.length > 0 ? `Исправить: ${problems.length}` : 'Всё в порядке'}
          chevron
          onClick={() => open('permissions')}
          data-testid="open-permissions"
        />
        <Row
          title="Доставка"
          hint={queueText(delivery?.pending ?? status.pending)}
          chevron
          onClick={() => open('delivery')}
          data-testid="open-delivery"
        />
        <Row title="Статистика" chevron onClick={() => open('stats')} data-testid="open-stats" />
        <Row title="Журнал работы" chevron onClick={() => open('log')} data-testid="open-log" />
        <Row
          title="Приложение"
          hint={status.version}
          chevron
          onClick={() => open('app')}
          data-testid="open-app"
        />
      </div>
    </>
  )
}

export function Home({ data, open, refresh }: HomeProps) {
  const [measuring, setMeasuring] = useState(false)
  const measure = () => {
    if (measuring) return
    setMeasuring(true)
    void bridge.sampleNow().then(() => {
      setMeasuring(false)
      refresh()
    })
  }
  return (
    <>
      <AppBar title="Focus" />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6" data-testid="home-scroll">
        {data ? <HomeBody data={data} open={open} refresh={refresh} /> : <HomeSkeleton />}
      </div>
      <div className="shrink-0 border-t border-hairline bg-surface px-4 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] pt-3">
        <Button variant="filled" full busy={measuring} onClick={measure} data-testid="measure-now">
          {measuring ? 'Замеряю…' : 'Замерить сейчас'}
        </Button>
      </div>
    </>
  )
}
