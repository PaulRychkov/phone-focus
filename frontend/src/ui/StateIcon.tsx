export type Tone = 'ok' | 'bad' | 'attention' | 'unknown'

const BACKGROUNDS: Record<Tone, string> = {
  ok: 'bg-success',
  bad: 'bg-danger',
  attention: 'bg-accent',
  unknown: 'bg-muted',
}

const GLYPHS: Record<Tone, string> = {
  ok: 'M6 12.5l4 4L18 8',
  bad: 'M8 8l8 8M16 8l-8 8',
  attention: 'M12 7v6M12 16.5h.01',
  unknown: 'M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 16.5h.01',
}

const SIZES = { sm: 'h-6 w-6', lg: 'h-10 w-10' }

interface StateIconProps {
  tone: Tone
  size?: keyof typeof SIZES
  inverted?: boolean
}

export function StateIcon({ tone, size = 'sm', inverted = false }: StateIconProps) {
  const colors = inverted ? 'bg-surface text-accent' : `text-surface ${BACKGROUNDS[tone]}`
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center rounded-full ${SIZES[size]} ${colors}`}>
      <svg viewBox="0 0 24 24" className="h-[70%] w-[70%]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={GLYPHS[tone]} />
      </svg>
    </span>
  )
}
