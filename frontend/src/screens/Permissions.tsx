import { useState } from 'react'
import { bridge, type Check } from '../bridge'
import { fixFor, isOpen, openChecks } from '../assess'
import { checkGroup, checkKind, checkTone, explanation, groupCount, leadSentence, statusWord, type CheckGroup } from '../derive'
import { countOf } from '../format'
import type { FocusData } from '../hooks/useFocusData'
import type { PageId } from '../hooks/useNavigation'
import { Button, Card, Empty, Row, Section, StateIcon } from '../ui'
import { AutostartDialog } from './AutostartDialog'

const SETTLE_MS = 1500

const INDENT = 'pl-[52px] pr-4'

const SECTIONS: Array<{ group: CheckGroup; title: string; note?: string; counted: boolean }> = [
  {
    group: 'background',
    title: 'Работа в фоне',
    note: 'Android не показывает приложениям, включены ли автозапуск и ночная оптимизация, поэтому Focus проверяет их сам.',
    counted: true,
  },
  { group: 'access', title: 'Доступ к данным', counted: true },
  { group: 'running', title: 'Что идёт сейчас', counted: false },
]

const orderInGroup = (checks: Check[], group: CheckGroup): Check[] => {
  const members = checks.filter((check) => checkGroup(check) === group)
  const quiet = members.filter((check) => !isOpen(check))
  const phoneFirst = [...quiet.filter((check) => checkKind(check) === 'phone'), ...quiet.filter((check) => checkKind(check) !== 'phone')]
  return [...openChecks(members), ...phoneFirst]
}

interface PermissionsProps {
  data: FocusData
  open: (page: PageId) => void
  refresh: () => void
}

export function Permissions({ data, open, refresh }: PermissionsProps) {
  const { checks, delivery } = data
  const [testing, setTesting] = useState(false)
  if (checks.length === 0) return <Empty title="Проверка доступна только на телефоне" />

  const problems = openChecks(checks)
  const primaryId = problems[0]?.id
  const act = (check: Check) => {
    const fix = fixFor(check, delivery)
    if (fix.page) return open(fix.page)
    bridge.openCheck(fix.bridgeId ?? check.id)
    window.setTimeout(refresh, SETTLE_MS)
  }

  const word = (check: Check) => statusWord(check)

  const steps = (check: Check) => {
    const list = fixFor(check, delivery).steps
    if (list.length === 0) return null
    return (
      <ol data-testid={`steps-${check.id}`} className={`flex flex-col gap-1 pb-3 text-secondary ${INDENT}`}>
        {list.map((step, index) => (
          <li key={step} className="flex gap-2">
            <span className="w-4 shrink-0 text-muted">{index + 1}.</span>
            <span className="min-w-0 break-words">{step}</span>
          </li>
        ))}
      </ol>
    )
  }

  const buttons = (check: Check) => {
    const fix = fixFor(check, delivery)
    const main = (
      <Button key="main" size="sm" variant={check.id === primaryId ? 'filled' : 'tonal'} onClick={() => act(check)}>
        {fix.action}
      </Button>
    )
    if (check.id === 'autostart') {
      return [
        main,
        <Button key="test" size="sm" onClick={() => setTesting(true)} data-testid="autostart-test">
          Проверить автозапуск
        </Button>,
      ]
    }
    return [main]
  }

  const row = (check: Check, showDetail: boolean) => {
    const ok = check.state === 'ok'
    const phone = checkKind(check) === 'phone'
    const leading = <StateIcon tone={checkTone(check)} />
    if (ok && !phone) {
      return (
        <Row
          key={check.id}
          data-testid={`check-${check.id}`}
          dense
          leading={leading}
          title={check.title}
          secondary={showDetail ? explanation(check, delivery) : undefined}
          trailing={
            <span data-testid={`status-${check.id}`} className="shrink-0 text-secondary text-muted">
              {word(check)}
            </span>
          }
        />
      )
    }
    const below = (
      <>
        {!ok && steps(check)}
        <div className={`flex flex-wrap gap-2 pb-3 ${INDENT}`}>
          {ok ? (
            check.id === 'autostart' && (
              <Button size="sm" onClick={() => setTesting(true)} data-testid="autostart-test">
                Проверить снова
              </Button>
            )
          ) : (
            buttons(check)
          )}
        </div>
      </>
    )
    return (
      <Row
        key={check.id}
        data-testid={`check-${check.id}`}
        leading={leading}
        title={check.title}
        secondary={
          <>
            <span data-testid={`status-${check.id}`} className="block font-medium text-ink">
              {word(check)}
            </span>
            {(!phone || check.state !== 'unknown') && <span className="block">{phone ? leadSentence(check) : explanation(check, delivery)}</span>}
          </>
        }
        below={ok && check.id !== 'autostart' ? undefined : below}
      />
    )
  }

  const groupStats = SECTIONS.filter((section) => section.counted)
    .map((section) => {
      const { done, total } = groupCount(checks, section.group)
      return `${section.title}: ${done} из ${total}`
    })
    .join(' · ')

  return (
    <>
      <Card className="mt-4" data-testid="permissions-summary">
        <div className="flex items-start gap-4 px-4 py-4">
          <StateIcon tone={problems.length === 0 ? 'ok' : problems.some((check) => check.state === 'missing') ? 'bad' : 'attention'} size="lg" />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-title" data-testid="permissions-verdict">
              {problems.length === 0 ? 'Всё в порядке' : `Нужно исправить: ${countOf(problems.length, ['пункт', 'пункта', 'пунктов'])}`}
            </h2>
            <p className="mt-1 break-words text-secondary text-muted">{groupStats}</p>
          </div>
        </div>
      </Card>

      {SECTIONS.map(({ group, title, note, counted }) => {
        const members = orderInGroup(checks, group)
        if (members.length === 0) return null
        const { done, total } = groupCount(checks, group)
        return (
          <Section
            key={group}
            title={title}
            note={note}
            action={counted ? <span className="shrink-0 text-secondary text-muted">{done} из {total}</span> : undefined}
          >
            {members.map((check) => row(check, group === 'running' || checkKind(check) !== 'permission'))}
          </Section>
        )
      })}
      <Section
        title="Если страница не открылась"
        note="Откройте вручную: Настройки → Приложения → Focus → Использование батареи. Там включаются «Автозапуск» и «Разрешить фоновую активность»."
      >
        <Row title="Сведения о приложении" chevron onClick={bridge.openAppDetails} data-testid="open-app-details" />
        <Row title="Список автозапуска" chevron onClick={() => bridge.openCheck('autostart')} data-testid="open-autostart-list" />
      </Section>
      {testing && <AutostartDialog onClose={() => setTesting(false)} />}
    </>
  )
}
