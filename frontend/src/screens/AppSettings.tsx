import { Power } from 'lucide-react'
import { bridge, type CollectOption } from '../bridge'
import { formatDate } from '../format'
import type { FocusData } from '../hooks/useFocusData'
import type { TurnOffStep } from '../hooks/useNavigation'
import { Button, Notice, Row, Section, SwitchTrack } from '../ui'

const BATTERY_STEPS = [
  'Разрешить автозапуск приложения.',
  'Батарея: «Не оптимизировать», отключить глубокую оптимизацию и оптимизацию в режиме сна.',
  'Закрепить приложение в списке недавних.',
  'На OnePlus настройка батареи иногда возвращается сама, поэтому её стоит проверять в разделе «Разрешения».',
  'Не нажимать «Остановить» в сведениях о приложении: после этого Android не будит его до ручного запуска.',
]

const cursorText = (ms: number) => (ms ? `Последнее событие: ${formatDate(ms)}.` : 'Лента ещё не отправлялась.')

interface AppSettingsProps {
  data: FocusData
  refresh: () => void
  askTurnOff: (step: TurnOffStep) => void
}

export function AppSettings({ data, refresh, askTurnOff }: AppSettingsProps) {
  const { status } = data
  const collect = (name: CollectOption, value: boolean) => {
    bridge.setOption(name, value)
    refresh()
  }
  const toggle = (name: CollectOption, title: string, on: boolean, hint: string) => (
    <Row
      title={title}
      secondary={hint}
      role="switch"
      aria-checked={on}
      trailing={<SwitchTrack on={on} />}
      onClick={() => collect(name, !on)}
      data-testid={`collect-${name}`}
    />
  )
  return (
    <>
      <Section title="Состояние">
        <Row title="Версия" value={status.version ?? '—'} />
        <Row
          title="Сбор"
          secondary={status.on ? 'Идёт всегда. Если закрыть приложение, он не останавливается.' : 'Выключен'}
        />
      </Section>

      <Section title="Что собирать">
        {toggle(
          'events',
          'Все события телефона',
          status.collectEvents,
          `Каждое открытие приложения, экран и разблокировки с точным временем. При первом запуске догружаются 7 дней. ${cursorText(status.eventsCursor)}`,
        )}
        {toggle(
          'media',
          'Что играет',
          status.collectMedia,
          'Название видео или трека, канал, начало и пауза. Нужен доступ к уведомлениям.',
        )}
        {status.collectMedia && !status.notificationAccess && (
          <Notice
            action={
              <Button variant="text" size="sm" onClick={bridge.openAppDetails}>
                Открыть
              </Button>
            }
          >
            Если Android пишет «Ограниченная настройка»: сведения о приложении, меню ⋮, «Разрешить ограниченные
            настройки», затем снова выдать доступ.
          </Notice>
        )}
        {toggle(
          'health',
          'Сон, тренировки и показатели тела',
          status.collectHealth,
          'Из Health Connect, куда их пишет Mi Fitness: сон с фазами и тренировки за 7 дней, вес, рост, жир и другие показатели с датой и временем. Шаги и пульс читаются только для проверки, что браслет пишет в Health Connect.',
        )}
        {status.collectHealth && (
          <Notice>
            В Mi Fitness: «Профиль», «Сторонние данные», Health Connect, «Подключить» и разрешить запись сна, тренировок,
            веса и роста.
          </Notice>
        )}
      </Section>

      <Section title="Чтобы система не выгружала сбор">
        <ol className="flex flex-col gap-2 px-4 pb-2 pt-1 text-secondary">
          {BATTERY_STEPS.map((step, index) => (
            <li key={step} className="flex gap-3">
              <span className="w-4 shrink-0 text-muted">{index + 1}.</span>
              <span className="min-w-0 break-words">{step}</span>
            </li>
          ))}
        </ol>
        <Row title="Настройки батареи" chevron onClick={bridge.openBattery} data-testid="open-battery" />
        <Row title="Сведения о приложении" chevron onClick={bridge.openAppDetails} data-testid="open-details" />
      </Section>

      <Section title="Выключение">
        <Row
          title="Выключить Focus"
          leading={<Power aria-hidden className="h-6 w-6 shrink-0 text-danger" />}
          onClick={() => askTurnOff('question')}
          data-testid="turn-off"
        />
      </Section>
    </>
  )
}
