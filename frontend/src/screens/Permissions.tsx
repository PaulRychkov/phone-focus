import { useState } from 'react'
import { Check as CheckMark, CircleAlert, CircleHelp } from 'lucide-react'
import { bridge, type Check } from '../bridge'
import { actionLabel, checkKind, explanation, permissionsSummary, statusWord, type CheckKind } from '../derive'
import type { FocusData } from '../hooks/useFocusData'
import type { PageId } from '../hooks/useNavigation'
import { Button, Dialog, Empty, Row, Section } from '../ui'

const SETTLE_MS = 1500

const SECTIONS: Array<{ kind: CheckKind; title: string; note?: string }> = [
  { kind: 'permission', title: 'Разрешения Android' },
  {
    kind: 'phone',
    title: 'Настройки OnePlus',
    note: 'Android не показывает приложениям эти настройки, поэтому Focus проверяет их сам: автозапуск — по кнопке «Проверить», ночную оптимизацию — по тому, шёл ли сбор ночью.',
  },
  { kind: 'data', title: 'Сбор и передача' },
]

const PHONE_STEPS: Record<string, string> = {
  autostart: 'Где включить: «Автозапуск» откроет список приложений — включи в нём Focus. «Фоновая активность» откроет батарею Focus — включи «Разрешить фоновую активность». Потом вернись и нажми «Проверить».',
  night: 'Где выключить: «Открыть настройки» откроет настройки батареи → «Дополнительные настройки» → выключи «Оптимизация в режиме сна».',
}

const rank = (check: Check) => (check.state === 'ok' ? 2 : check.state === 'unknown' ? 1 : 0)

function Status({ check }: { check: Check }) {
  const ok = check.state === 'ok'
  const unknown = check.state === 'unknown'
  const Icon = ok ? CheckMark : unknown ? CircleHelp : CircleAlert
  const tone = ok ? 'text-success' : unknown ? 'text-muted' : 'text-danger'
  return (
    <span data-testid={`status-${check.id}`} className={`inline-flex shrink-0 items-center gap-1 text-secondary font-medium ${tone}`}>
      <Icon aria-hidden className="h-5 w-5" />
      {statusWord(check)}
    </span>
  )
}

interface PermissionsProps {
  data: FocusData
  open: (page: PageId) => void
  refresh: () => void
}

export function Permissions({ data, open, refresh }: PermissionsProps) {
  const { checks, delivery } = data
  const [testing, setTesting] = useState(false)
  const act = (check: Check, id = check.id) => {
    if (id === 'server') return open('delivery')
    bridge.openCheck(id)
    window.setTimeout(refresh, SETTLE_MS)
  }
  const actions = (check: Check) => {
    const kind = checkKind(check)
    const buttons = []
    if (kind === 'phone' && check.id === 'autostart') {
      buttons.push(
        <Button key="open" size="sm" onClick={() => act(check)}>
          Автозапуск
        </Button>,
        <Button key="background" size="sm" onClick={() => act(check, 'background')}>
          Фоновая активность
        </Button>,
        <Button key="test" size="sm" variant="filled" onClick={() => setTesting(true)} data-testid="autostart-test">
          Проверить
        </Button>,
      )
    } else if (kind === 'phone') {
      buttons.push(
        <Button key="open" size="sm" onClick={() => act(check)}>
          Открыть настройки
        </Button>,
      )
    } else if (check.state !== 'ok') {
      buttons.push(
        <Button key="fix" size="sm" onClick={() => act(check)}>
          {actionLabel(check)}
        </Button>,
      )
    }
    const steps = PHONE_STEPS[check.id]
    if (buttons.length === 0 && !steps) return undefined
    return (
      <div className="px-2 pb-3">
        {steps && (
          <p data-testid={`steps-${check.id}`} className="pb-2 text-secondary">
            {steps}
          </p>
        )}
        {buttons.length > 0 && <div className="flex flex-wrap gap-2">{buttons}</div>}
      </div>
    )
  }
  const row = (check: Check) => {
    const kind = checkKind(check)
    const explained = kind !== 'permission' || check.state !== 'ok'
    return (
      <Row
        key={check.id}
        data-testid={`check-${check.id}`}
        title={check.title}
        dense={!explained}
        secondary={explained ? explanation(check, delivery) : undefined}
        trailing={kind === 'data' ? undefined : <Status check={check} />}
        below={actions(check)}
      />
    )
  }
  if (checks.length === 0) {
    return <Empty title="Проверка доступна только на телефоне" />
  }
  const summary = permissionsSummary(checks)
  const troubled = checks.some((check) => checkKind(check) === 'permission' && check.state !== 'ok')
  return (
    <>
      <p data-testid="permissions-summary" className={`px-4 pt-4 text-body ${troubled ? 'text-danger' : ''}`}>
        {summary}
      </p>
      {SECTIONS.map(({ kind, title, note }) => {
        const group = checks.filter((check) => checkKind(check) === kind).sort((a, b) => rank(a) - rank(b))
        if (group.length === 0) return null
        const granted = group.filter((check) => check.state === 'ok').length
        return (
          <Section
            key={kind}
            title={title}
            action={kind === 'permission' ? <span className="text-secondary text-muted">выдано {granted} из {group.length}</span> : undefined}
            note={note}
          >
            {group.map(row)}
          </Section>
        )
      })}
      {testing && (
        <Dialog title="Проверить автозапуск?" onClose={() => setTesting(false)} testId="autostart-dialog">
          <p className="mt-2 text-secondary text-muted">
            Focus закроется. Если автозапуск включён, через полминуты он сам запустится и пришлёт уведомление «Автозапуск
            работает». Если уведомления нет через минуту, автозапуск выключен: открой Focus, здесь будет «Не работает».
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <Button
              variant="filled"
              full
              data-testid="autostart-confirm"
              onClick={() => {
                setTesting(false)
                bridge.testAutostart()
              }}
            >
              Проверить
            </Button>
            <Button variant="text" full onClick={() => setTesting(false)} data-testid="autostart-cancel">
              Отмена
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
