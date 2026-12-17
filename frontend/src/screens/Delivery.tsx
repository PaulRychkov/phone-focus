import { useState } from 'react'
import { bridge } from '../bridge'
import { countOf, formatAgo } from '../format'
import { humanizeError } from '../humanize'
import type { FocusData } from '../hooks/useFocusData'
import { collectName, deliveryName } from '../labels'
import { Button, Notice, Row, Section } from '../ui'
import { AddressForm } from './AddressForm'

const SETTLE_MS = 1500

function timesOf(entries: Record<string, number>, name: (key: string) => string, empty: string) {
  const rows = Object.entries(entries).sort((a, b) => b[1] - a[1])
  if (rows.length === 0) return <Row title={empty} />
  return rows.map(([key, at]) => <Row key={key} title={name(key)} value={formatAgo(at)} />)
}

export function Delivery({ data, refresh }: { data: FocusData; refresh: () => void }) {
  const { status, delivery } = data
  const [sending, setSending] = useState(false)
  const send = () => {
    setSending(true)
    bridge.sendNow()
    window.setTimeout(() => {
      refresh()
      setSending(false)
    }, SETTLE_MS)
  }
  return (
    <>
      {delivery && !delivery.configured && (
        <div className="pt-2">
          <Notice tone="error">Адрес бота или ID чата не заданы. Данные копятся на телефоне.</Notice>
        </div>
      )}
      {delivery?.last_error && (
        <div className="pt-2" data-testid="last-error">
          <Notice tone="error">
            <span className="block text-body">{humanizeError(delivery.last_error)}</span>
            <span className="block text-muted">Последняя ошибка · {formatAgo(delivery.last_error_at)}</span>
          </Notice>
        </div>
      )}

      <Section title="Состояние" list={false}>
        <div role="list">
          <Row title="Ждёт отправки" value={countOf(delivery?.pending ?? status.pending, ['пакет', 'пакета', 'пакетов'])} data-testid="queue" />
          <Row
            title="Сигнал боту"
            value={delivery?.last_heartbeat_error ? undefined : formatAgo(delivery?.last_heartbeat_at)}
            secondary={delivery?.last_heartbeat_error ? humanizeError(delivery.last_heartbeat_error) : undefined}
          />
        </div>
        <div className="mt-3 px-4">
          <Button full busy={sending} onClick={send} data-testid="send-now">
            {sending ? 'Отправляю…' : 'Отправить сейчас'}
          </Button>
        </div>
      </Section>

      <AddressForm status={status} onSaved={refresh} />

      {delivery && (
        <>
          <Section title="Что дошло до бота">
            {timesOf(delivery.delivered, deliveryName, 'Ничего ещё не дошло')}
          </Section>
          <Section title="Что собрано">{timesOf(delivery.collected, collectName, 'Сбор ещё не запускался')}</Section>
        </>
      )}
    </>
  )
}
