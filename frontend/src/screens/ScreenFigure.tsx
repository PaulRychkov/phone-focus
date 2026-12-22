import { countOf, formatDuration } from '../format'

export function ScreenFigure({ seconds, unlocks }: { seconds: number; unlocks: number }) {
  return (
    <div className="px-4 py-4">
      <p data-testid="screen-time" className="text-figure">
        {formatDuration(seconds)}
      </p>
      <p className="text-secondary text-muted">
        на экране · {countOf(unlocks, ['разблокировка', 'разблокировки', 'разблокировок'])}
      </p>
    </div>
  )
}
