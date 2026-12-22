import type { ReactNode } from 'react'
import { CircleAlert, Info } from 'lucide-react'

interface NoticeProps {
  tone?: 'info' | 'error'
  children: ReactNode
  action?: ReactNode
  inCard?: boolean
}

export function Notice({ tone = 'info', children, action, inCard = false }: NoticeProps) {
  const Icon = tone === 'error' ? CircleAlert : Info
  const frame = inCard ? '' : `mx-4 rounded-card ${tone === 'error' ? 'border border-danger bg-surface' : 'bg-tint'}`
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 px-4 py-3 ${frame}`}>
      <Icon aria-hidden className={`mt-0.5 h-6 w-6 shrink-0 ${tone === 'error' ? 'text-danger' : 'text-accent'}`} />
      <div className="min-w-0 flex-1 text-secondary">{children}</div>
      {action}
    </div>
  )
}
