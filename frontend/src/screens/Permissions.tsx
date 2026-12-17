import { bridge, type Check } from '../bridge'
import { actionLabel, checkDetail, showsDetailWhenOk } from '../derive'
import type { FocusData } from '../hooks/useFocusData'
import type { PageId } from '../hooks/useNavigation'
import { CHECK_STATE_WORDS } from '../labels'
import { Button, Dot, Empty, Row, Section, type DotTone } from '../ui'

const SETTLE_MS = 1500
const GROUPS: Array<{ state: Check['state']; tone: DotTone }> = [
  { state: 'missing', tone: 'bad' },
  { state: 'warn', tone: 'warn' },
  { state: 'unknown', tone: 'unknown' },
  { state: 'ok', tone: 'ok' },
]

interface PermissionsProps {
  data: FocusData
  open: (page: PageId) => void
  refresh: () => void
}

export function Permissions({ data, open, refresh }: PermissionsProps) {
  const { checks, delivery } = data
  const act = (check: Check) => {
    if (check.id === 'server') return open('delivery')
    bridge.openCheck(check.id)
    window.setTimeout(refresh, SETTLE_MS)
  }
  const row = (check: Check) => {
    const explained = check.state !== 'ok' || showsDetailWhenOk(check)
    return (
      <Row
        key={check.id}
        data-testid={`check-${check.id}`}
        title={check.title}
        dense={!explained}
        secondary={explained ? checkDetail(check, delivery) : undefined}
        trailing={
          check.state !== 'ok' && (
            <Button variant="text" size="sm" onClick={() => act(check)}>
              {actionLabel(check)}
            </Button>
          )
        }
      />
    )
  }
  if (checks.length === 0) {
    return <Empty title="Проверка доступна только на телефоне" />
  }
  return (
    <>
      {GROUPS.map(({ state, tone }) => {
        const group = checks.filter((check) => check.state === state)
        return (
          group.length > 0 && (
            <Section
              key={state}
              title={CHECK_STATE_WORDS[state]}
              count={group.length}
              leading={<Dot tone={tone} />}
            >
              {group.map(row)}
            </Section>
          )
        )
      })}
    </>
  )
}
