import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'

interface AppBarProps {
  title: string
  onBack?: () => void
}

export function AppBar({ title, onBack }: AppBarProps) {
  return (
    <header className="flex shrink-0 items-center gap-1 border-b border-hairline bg-canvas pl-1 pr-4 pt-[env(safe-area-inset-top,0px)]">
      {onBack ? (
        <button
          type="button"
          aria-label="Назад"
          data-testid="back"
          onClick={onBack}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ink active:bg-tint-pressed"
        >
          <ChevronLeft aria-hidden className="h-6 w-6" />
        </button>
      ) : (
        <span className="w-2 shrink-0" />
      )}
      <h1 className="flex min-h-14 flex-1 items-center break-words py-2 text-title">{title}</h1>
    </header>
  )
}

interface PageProps {
  title: string
  covered: boolean
  onBack: () => void
  children: ReactNode
}

export function Page({ title, covered, onBack, children }: PageProps) {
  return (
    <section
      aria-label={title}
      data-testid="page"
      className="absolute inset-0 z-10 flex flex-col bg-canvas motion-safe:animate-page-in"
      {...(covered ? { inert: '' } : {})}
    >
      <AppBar title={title} onBack={onBack} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom,0px)+24px)]">
        {children}
      </div>
    </section>
  )
}
