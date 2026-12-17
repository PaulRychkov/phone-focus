import { useEffect } from 'react'
import { Loader2, Power } from 'lucide-react'
import { bridge } from '../bridge'
import type { TurnOffStep } from '../hooks/useNavigation'
import { Button, Dialog } from '../ui'

const SAFETY_MS = 30_000

interface TurnOffDialogProps {
  step: TurnOffStep
  onChange: (next: TurnOffStep | null) => void
}

function Progress({ onChange }: Pick<TurnOffDialogProps, 'onChange'>) {
  useEffect(() => {
    const timer = window.setTimeout(() => onChange(null), SAFETY_MS)
    return () => window.clearTimeout(timer)
  }, [onChange])
  return (
    <Dialog title="Выключаю Focus" onClose={() => undefined} testId="turn-off-progress">
      <div className="mt-4 flex items-start gap-3" role="status">
        <Loader2 aria-hidden className="mt-0.5 h-6 w-6 shrink-0 animate-spin text-accent motion-reduce:animate-none" />
        <p className="text-secondary text-muted">
          Отправляю накопленное боту. Это может занять до 25 секунд, нажимать ничего не нужно.
        </p>
      </div>
    </Dialog>
  )
}

export function TurnOffDialog({ step, onChange }: TurnOffDialogProps) {
  if (step === 'working') return <Progress onChange={onChange} />
  const keep = () => onChange(null)
  const turnOff = () => {
    bridge.turnOff()
    onChange('working')
  }
  return (
    <Dialog title="Выключить Focus?" onClose={keep} testId="turn-off-dialog">
      <p className="mt-2 text-secondary text-muted">
        Сбор остановится, и бот перестанет видеть телефон, сон и тренировки, пока приложение не откроют снова.
        Накопленное перед этим уйдёт боту.
      </p>
      <div className="mt-6 flex flex-col gap-2">
        <Button variant="filled" full onClick={keep} data-testid="turn-off-cancel">
          Оставить
        </Button>
        <Button
          variant="text"
          tone="danger"
          full
          icon={<Power aria-hidden className="h-5 w-5 text-danger" />}
          onClick={turnOff}
          data-testid="turn-off-confirm"
        >
          Выключить
        </Button>
      </div>
    </Dialog>
  )
}
