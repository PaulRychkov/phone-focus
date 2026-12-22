export function Bar({ share, tone = 'bright' }: { share: number; tone?: 'bright' | 'accent' }) {
  const width = Math.min(100, Math.max(2, Math.round(share * 100)))
  return (
    <div aria-hidden className="h-2 overflow-hidden rounded-full bg-fill">
      <div className={`h-full rounded-full ${tone === 'accent' ? 'bg-accent' : 'bg-bright'}`} style={{ width: `${width}%` }} />
    </div>
  )
}
