import { useEffect, useId, useRef, type ReactNode } from 'react'

interface DialogProps {
  title: string
  onClose: () => void
  testId?: string
  children: ReactNode
}

export function Dialog({ title, onClose, testId, children }: DialogProps) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => panel.current?.focus(), [])
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-scrim p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        data-testid={testId}
        className="w-full max-w-sm rounded-dialog bg-surface p-6 shadow-floating outline-none motion-safe:animate-dialog-in"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={id} className="text-section">
          {title}
        </h2>
        {children}
      </div>
    </div>
  )
}
