import { useState } from 'react'
import { bridge, type Status } from '../bridge'
import { Button, Card, Field, Section } from '../ui'

const URL_PATTERN = /^https?:\/\/\S+$/i

export function AddressForm({ status, onSaved }: { status: Status; onSaved: () => void }) {
  const [url, setUrl] = useState(status.url)
  const [token, setToken] = useState(status.token)
  const [chat, setChat] = useState(status.chat)
  const [saved, setSaved] = useState(false)
  const edit = (change: () => void) => {
    change()
    setSaved(false)
  }
  const trimmed = url.trim()
  const urlError = trimmed && !URL_PATTERN.test(trimmed) ? 'Адрес должен начинаться с http:// или https://' : ''
  const dirty = trimmed !== status.url || token.trim() !== status.token || chat.trim() !== status.chat
  const save = () => {
    bridge.save(trimmed, token.trim(), chat.trim())
    setSaved(true)
    onSaved()
  }
  return (
    <Section title="Куда отправлять" bare>
      <Card className="flex flex-col gap-4 py-4" data-testid="address-form">
        <Field
          label="Адрес бота"
          value={url}
          error={urlError}
          onChange={(value) => edit(() => setUrl(value))}
          placeholder="https://host:8083"
          inputMode="url"
          data-testid="field-url"
        />
        <Field
          label="Токен доступа"
          value={token}
          secret
          onChange={(value) => edit(() => setToken(value))}
          data-testid="field-token"
        />
        <Field
          label="ID чата в Telegram"
          value={chat}
          onChange={(value) => edit(() => setChat(value.replace(/[^\d-]/g, '')))}
          inputMode="numeric"
          data-testid="field-chat"
        />
        <div className="px-4">
          <Button variant="filled" full disabled={!dirty || urlError !== ''} onClick={save} data-testid="save-address">
            Сохранить
          </Button>
          {saved && !dirty && (
            <p role="status" className="mt-2 text-secondary">
              Сохранено
            </p>
          )}
          {trimmed === '' && (
            <p className="mt-3 text-secondary text-muted">
              Пока адрес пустой, замеры копятся на телефоне и уйдут, как только он появится.
            </p>
          )}
        </div>
      </Card>
    </Section>
  )
}
