import type { HTMLAttributes, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'

interface RowProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  'data-testid'?: string
  title: ReactNode
  eyebrow?: ReactNode
  secondary?: ReactNode
  value?: ReactNode
  hint?: ReactNode
  leading?: ReactNode
  trailing?: ReactNode
  below?: ReactNode
  chevron?: boolean
  dense?: boolean
  divider?: boolean
  clamp?: boolean
  onClick?: () => void
}

export function Row({
  title,
  eyebrow,
  secondary,
  value,
  hint,
  leading,
  trailing,
  below,
  chevron = false,
  dense = false,
  divider = true,
  clamp = false,
  onClick,
  'data-testid': testId,
  ...rest
}: RowProps) {
  const own = below ? { 'data-testid': testId } : {}
  const frameOwn = below ? {} : { 'data-testid': testId }
  const inset = leading ? 'after:ml-[44px]' : ''
  const line = divider ? `after:mx-2 after:block after:h-px after:bg-hairline last:after:hidden ${inset}` : ''
  const size = dense ? 'min-h-12' : 'min-h-14'
  const press = onClick ? 'active:bg-tint-pressed' : ''
  const body = (
    <>
      {leading}
      <span className="block min-w-0 flex-1 py-3">
        {eyebrow && <span className="block text-secondary text-muted">{eyebrow}</span>}
        <span className={`break-words text-body ${clamp ? 'line-clamp-2' : 'block'}`}>{title}</span>
        {secondary && <span className="block break-words text-secondary text-muted">{secondary}</span>}
      </span>
      {value && <span className="block max-w-[45%] shrink-0 break-words text-right text-body">{value}</span>}
      {hint && <span className="block max-w-[45%] shrink-0 break-words text-right text-secondary text-muted">{hint}</span>}
      {trailing}
      {chevron && <ChevronRight aria-hidden className="h-6 w-6 shrink-0 text-muted" />}
    </>
  )
  const frame = `flex w-full items-center gap-3 rounded-control px-2 text-left ${size} ${press}`
  return (
    <div role="listitem" className={`mx-2 ${line}`} {...own}>
      {onClick ? (
        <button type="button" onClick={onClick} className={frame} {...frameOwn} {...rest}>
          {body}
        </button>
      ) : (
        <div className={frame} {...frameOwn} {...rest}>
          {body}
        </div>
      )}
      {below}
    </div>
  )
}
