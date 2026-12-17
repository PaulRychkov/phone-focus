export function Bar({ share }: { share: number }) {
  const width = Math.min(100, Math.max(2, Math.round(share * 100)))
  return (
    <div aria-hidden className="h-1 overflow-hidden rounded-full bg-fill">
      <div className="h-full rounded-full bg-bright" style={{ width: `${width}%` }} />
    </div>
  )
}
