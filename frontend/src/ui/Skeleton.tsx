export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`animate-skeleton-in rounded-control bg-fill ${className}`} />
}
