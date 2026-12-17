export type DotTone = 'ok' | 'bad' | 'warn' | 'unknown'

const TONES: Record<DotTone, string> = {
  ok: 'bg-success',
  bad: 'bg-danger',
  warn: 'border-2 border-danger',
  unknown: 'border-2 border-muted',
}

const SIZES = { sm: 'h-2 w-2', lg: 'h-3 w-3' }

export function Dot({ tone, size = 'sm' }: { tone: DotTone; size?: keyof typeof SIZES }) {
  return <span aria-hidden className={`inline-block shrink-0 rounded-full ${SIZES[size]} ${TONES[tone]}`} />
}
