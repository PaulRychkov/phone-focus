import type { ReactNode } from 'react'
import { CircleAlert, Info } from 'lucide-react'

export function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'error'; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === 'error' ? CircleAlert : Info
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className="flex items-start gap-3 px-4 py-3">
      <Icon aria-hidden className={`mt-0.5 h-6 w-6 shrink-0 ${tone === 'error' ? 'text-danger' : 'text-muted'}`} />
      <div className="min-w-0 flex-1 text-secondary">{children}</div>
      {action}
    </div>
  )
}
