export function SwitchTrack({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative inline-block h-8 w-[52px] shrink-0 rounded-full border-2 transition-colors ${
        on ? 'border-accent bg-accent' : 'border-muted bg-fill'
      }`}
    >
      <span
        className={`absolute left-0 top-1/2 -translate-y-1/2 rounded-full transition-transform ${
          on ? 'h-6 w-6 translate-x-6 bg-surface' : 'h-4 w-4 translate-x-1 bg-muted'
        }`}
      />
    </span>
  )
}
