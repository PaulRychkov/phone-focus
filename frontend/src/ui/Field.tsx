import { useId, useState, type InputHTMLAttributes } from 'react'
import { CircleAlert } from 'lucide-react'
import { Button } from './Button'

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  secret?: boolean
}

export function Field({ label, value, onChange, error, secret = false, ...input }: FieldProps) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const frame = error
    ? 'border-danger outline outline-1 outline-danger'
    : 'border-muted focus-within:outline focus-within:outline-2 focus-within:outline-accent'
  return (
    <div className="px-4">
      <label htmlFor={id} className="mb-2 block text-secondary font-medium">
        {label}
      </label>
      <div className={`flex min-h-12 items-center rounded-control border bg-surface ${frame}`}>
        <input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          className={`min-h-12 min-w-0 flex-1 bg-transparent px-3 text-body outline-none ${
            secret && !shown ? '[-webkit-text-security:disc]' : ''
          }`}
          {...input}
        />
        {secret && (
          <Button variant="text" size="sm" onClick={() => setShown(!shown)}>
            {shown ? 'Скрыть' : 'Показать'}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 flex items-start gap-2 text-secondary">
          <CircleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
          {error}
        </p>
      )}
    </div>
  )
}
