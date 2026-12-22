import { useId, type ReactNode } from 'react'
import { Card } from './Card'

interface SectionProps {
  title: string
  count?: number
  leading?: ReactNode
  action?: ReactNode
  note?: ReactNode
  bare?: boolean
  children: ReactNode
}

export function Section({ title, count, leading, action, note, bare = false, children }: SectionProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mt-6">
      <div className="flex items-center justify-between gap-2 px-4 pb-2">
        <h2 id={id} className="flex min-w-0 items-center gap-2 text-section">
          {leading}
          <span className="min-w-0 break-words">
            {title}
            {count !== undefined && <span className="font-normal text-muted"> · {count}</span>}
          </span>
        </h2>
        {action}
      </div>
      {note && <p className="px-4 pb-2 text-secondary text-muted">{note}</p>}
      {bare ? children : <Card role="list">{children}</Card>}
    </section>
  )
}
