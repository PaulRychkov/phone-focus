import { useState } from 'react'
import { bridge } from '../bridge'
import { assess } from '../assess'
import { countOf, formatAgo } from '../format'
import { humanizeError } from '../humanize'
import type { FocusData } from '../hooks/useFocusData'
import { collectName, deliveryName } from '../labels'
import { Button, Card, Notice, Row, Section, StateIcon } from '../ui'
import { AddressForm } from './AddressForm'

function timesOf(entries: Record<string, number>, name: (key: string) => string, empty: string) {
  const rows = Object.entries(entries).sort((a, b) => b[1] - a[1])
  if (rows.length === 0) return <Row title={empty} />
  return rows.map(([key, at]) => <Row key={key} title={name(key)} value={formatAgo(at)} />)
}

export function Delivery({ data, refresh }: { data: FocusData; refresh: () => void }) {
  const { status, delivery, checks, snapshot, connected } = data
  const [sending, setSending] = useState(false)
  const bot = assess({ checks, delivery, snapshot, connected }).facts[1]
  const pending = delivery?.pending ?? status.pending
  const configured = delivery?.configured ?? true
  const send = () => {
    if (sending) return
    setSending(true)
    void bridge.sendNow().then(() => {
      setSending(false)
      refresh()
    })
  }
  return (
    <>
      <Card className="mt-4" data-testid="delivery-state">
        <div className="flex items-start gap-4 px-4 py-4">
          <StateIcon tone={bot.tone} size="lg" />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-title" data-testid="delivery-title">
              {bot.title}
            </h2>
            <p className="mt-1 break-words text-secondary text-muted">{bot.detail}</p>
          </div>
        </div>
        <div role="list" className="border-t border-hairline">
          <Row title="Ждёт отправки" value={countOf(pending, ['пакет', 'пакета', 'пакетов'])} data-testid="queue" />
          <Row
            title="Сигнал боту"
            value={delivery?.last_heartbeat_error ? undefined : formatAgo(delivery?.last_heartbeat_at)}
            secondary={delivery?.last_heartbeat_error ? humanizeError(delivery.last_heartbeat_error) : undefined}
          />
        </div>
        {configured && (
          <div className="border-t border-hairline p-4">
            <Button variant="tonal" full busy={sending} onClick={send} data-testid="send-now">
              {sending ? 'Отправляю…' : 'Отправить сейчас'}
            </Button>
          </div>
        )}
      </Card>

      {delivery?.last_error && (
        <div className="pt-4" data-testid="last-error">
          <Notice tone="error">
            <span className="block text-body">{humanizeError(delivery.last_error)}</span>
            <span className="block text-muted">Последняя ошибка · {formatAgo(delivery.last_error_at)}</span>
          </Notice>
        </div>
      )}

      {!configured && <AddressForm status={status} onSaved={refresh} />}

      {delivery && (
        <>
          <Section title="Что дошло до бота">{timesOf(delivery.delivered, deliveryName, 'Ничего ещё не дошло')}</Section>
          <Section title="Что собрано">{timesOf(delivery.collected, collectName, 'Сбор ещё не запускался')}</Section>
        </>
      )}

      {configured && <AddressForm status={status} onSaved={refresh} />}
    </>
  )
}
