import { useState } from 'react'
import { ChevronDown, ChevronUp, Lightbulb, Power, ShieldCheck } from 'lucide-react'
import { bridge, type CollectOption } from '../bridge'
import { formatDate } from '../format'
import type { FocusData } from '../hooks/useFocusData'
import type { PageId, TurnOffStep } from '../hooks/useNavigation'
import { Button, Notice, Row, Section, StateIcon, SwitchTrack } from '../ui'

const TIPS = [
  'Закрепи Focus в недавних: долгое нажатие на карточку, «Закрепить».',
  'Не нажимай «Остановить» в сведениях о приложении: сам Focus после этого не запустится.',
  'ColorOS иногда сбрасывает настройки: раз в несколько дней заглядывай в «Разрешения».',
]

const STANDBY: Record<string, string> = {
  exempted: 'без ограничений',
  active: 'открыто недавно',
  working_set: 'используется каждый день',
  frequent: 'используется часто',
  rare: 'используется редко',
  restricted: 'ограничено',
  never: 'не запускалось',
}

const cursorText = (ms: number) => (ms ? `Последнее событие: ${formatDate(ms)}.` : 'Лента ещё не отправлялась.')

interface AppSettingsProps {
  data: FocusData
  refresh: () => void
  open: (page: PageId) => void
  askTurnOff: (step: TurnOffStep) => void
}

export function AppSettings({ data, refresh, open, askTurnOff }: AppSettingsProps) {
  const { status } = data
  const [tips, setTips] = useState(false)
  const TipsChevron = tips ? ChevronUp : ChevronDown
  const facts = status.diagnostics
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
        <Row
          leading={<StateIcon tone={status.on ? 'ok' : 'bad'} />}
          title={status.on ? 'Сбор идёт всегда' : 'Сбор выключен'}
          secondary={status.on ? 'Выключить можно только кнопкой внизу.' : 'Открой Focus заново, чтобы включить.'}
        />
        <Row title="Версия" value={status.version ?? '—'} />
        {facts?.last_exit && (
          <Row
            title="Последняя остановка"
            secondary={`${formatDate(facts.last_exit.at)}: ${facts.last_exit.meaning}.`}
            data-testid="last-exit"
          />
        )}
        {facts && facts.battery_exempt_lost_at > 0 && (
          <Row
            title="Исключение из экономии батареи пропадало"
            secondary={`Замечено ${formatDate(facts.battery_exempt_lost_at)}. ${facts.battery_exempt ? 'Сейчас снова выдано.' : 'Сейчас не выдано.'}`}
            data-testid="battery-lost"
          />
        )}
        {facts && STANDBY[facts.standby_bucket] && (
          <Row title="Режим ожидания" value={STANDBY[facts.standby_bucket]} data-testid="standby" />
        )}
        {facts && facts.app_updated_at > 0 && (
          <Row title="Приложение обновлено" value={formatDate(facts.app_updated_at)} data-testid="updated-at" />
        )}
        {facts && facts.booted_at > 0 && <Row title="Телефон включён" value={formatDate(facts.booted_at)} data-testid="booted-at" />}
      </Section>

      <Section title="Что собирать">
        {toggle(
          'events',
          'Все события телефона',
          status.collectEvents,
          `Приложения, экран и разблокировки. ${cursorText(status.eventsCursor)}`,
        )}
        {toggle(
          'media',
          'Что играет',
          status.collectMedia,
          'Видео и музыка. Нужен доступ к уведомлениям.',
        )}
        {status.collectMedia && !status.notificationAccess && (
          <Notice
            inCard
            action={
              <Button variant="text" size="sm" onClick={bridge.openAppDetails}>
                Открыть
              </Button>
            }
          >
            Пишет «Ограниченная настройка»? Сведения о приложении → ⋮ → разрешить, потом выдай доступ.
          </Notice>
        )}
        {toggle(
          'health',
          'Сон, тренировки и показатели тела',
          status.collectHealth,
          'Из Health Connect, куда их пишет Mi Fitness.',
        )}
        {status.collectHealth && (
          <Notice inCard>
            В Mi Fitness: «Профиль» → «Сторонние данные» → Health Connect → «Подключить».
          </Notice>
        )}
        {status.collectHealth &&
          toggle(
            'band',
            'Забирать с браслета самому',
            status.collectBand,
            'При выключенном экране открывает Mi Fitness. Нужно «Поверх других приложений».',
          )}
      </Section>

      <Section title="Если сбор останавливается">
        <Row
          leading={<ShieldCheck aria-hidden className="h-6 w-6 shrink-0 text-accent" />}
          title="Разрешения и работа в фоне"
          secondary="Автозапуск, ночная оптимизация, доступы"
          chevron
          onClick={() => open('permissions')}
          data-testid="open-permissions-from-app"
        />
        <Row title="Настройки батареи" chevron onClick={bridge.openBattery} data-testid="open-battery" />
        <Row title="Сведения о приложении" chevron onClick={bridge.openAppDetails} data-testid="open-details" />
        <Row
          title="Советы"
          leading={<Lightbulb aria-hidden className="h-6 w-6 shrink-0 text-accent" />}
          trailing={<TipsChevron aria-hidden className="h-6 w-6 text-muted" />}
          onClick={() => setTips(!tips)}
          aria-expanded={tips}
          data-testid="tips"
          below={
            tips && (
              <ul className="flex flex-col gap-2 px-4 pb-3 text-secondary text-muted">
                {TIPS.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            )
          }
        />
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
