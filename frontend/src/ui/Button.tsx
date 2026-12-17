import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

type Variant = 'filled' | 'tonal' | 'text'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'md' | 'sm'
  tone?: 'danger'
  busy?: boolean
  full?: boolean
  icon?: ReactNode
}

const VARIANTS: Record<Variant, string> = {
  filled: 'bg-accent text-surface active:brightness-90 disabled:bg-fill disabled:text-muted',
  tonal: 'bg-tint text-ink active:bg-tint-pressed disabled:bg-fill disabled:text-muted',
  text: 'text-accent active:bg-tint-pressed disabled:text-muted',
}

export function Button({
  variant = 'tonal',
  size = 'md',
  tone,
  busy = false,
  full = false,
  icon,
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const label = tone === 'danger' ? 'text-ink' : ''
  const sizing = size === 'md' ? 'min-h-14 px-4 text-body font-medium' : 'min-h-12 px-3 text-secondary font-medium'
  return (
    <button
      type={type}
      disabled={disabled || busy}
      className={`inline-flex min-w-12 items-center justify-center gap-2 rounded-control transition-colors duration-press ${sizing} ${VARIANTS[variant]} ${label} ${full ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {busy ? <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none" /> : icon}
      <span className="min-w-0">{children}</span>
    </button>
  )
}
