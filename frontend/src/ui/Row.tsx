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
  clamp = false,
  onClick,
  'data-testid': testId,
  ...rest
}: RowProps) {
  const own = below ? { 'data-testid': testId } : {}
  const frameOwn = below ? {} : { 'data-testid': testId }
  const size = dense ? 'min-h-12' : 'min-h-[52px]'
  const pad = dense ? 'py-3' : 'py-[14px]'
  const box = dense ? 'h-12' : 'h-[52px]'
  const press = onClick ? 'active:bg-tint-pressed' : ''
  const body = (
    <>
      {leading && <span className={`flex shrink-0 items-center ${box}`}>{leading}</span>}
      <span className={`block min-w-0 flex-1 ${pad}`}>
        {eyebrow && <span className="block text-secondary text-muted">{eyebrow}</span>}
        <span className={`break-words text-body ${clamp ? 'line-clamp-2' : 'block'}`}>{title}</span>
        {secondary && <span className="block break-words text-secondary text-muted">{secondary}</span>}
      </span>
      {value && <span className={`block max-w-[45%] shrink-0 break-words text-right text-body ${pad}`}>{value}</span>}
      {hint && <span className={`block max-w-[45%] shrink-0 break-words text-right text-secondary text-muted ${pad}`}>{hint}</span>}
      {trailing && <span className={`flex shrink-0 items-center ${box}`}>{trailing}</span>}
      {chevron && (
        <span className={`flex shrink-0 items-center ${box}`}>
          <ChevronRight aria-hidden className="h-6 w-6 text-muted" />
        </span>
      )}
    </>
  )
  const frame = `flex w-full items-start gap-3 px-4 text-left ${size} ${press}`
  return (
    <div role="listitem" className="border-t border-hairline first:border-t-0" {...own}>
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
