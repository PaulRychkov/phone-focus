import type { ReactNode } from 'react'

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="mx-4 mt-4 flex flex-col items-center gap-2 rounded-card border border-hairline bg-surface px-6 py-8 text-center">
      <p className="text-section">{title}</p>
      {text && <p className="text-secondary text-muted">{text}</p>}
      {action}
    </div>
  )
}
