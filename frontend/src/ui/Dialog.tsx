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
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-scrim animate-fade-in" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        data-testid={testId}
        className="w-full max-w-md rounded-t-sheet bg-surface px-6 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-6 shadow-floating outline-none motion-safe:animate-sheet-in"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={id} className="text-title">
          {title}
        </h2>
        {children}
      </div>
    </div>
  )
}
