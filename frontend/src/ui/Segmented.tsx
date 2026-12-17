interface Option<T extends string> {
  value: T
  label: string
}

interface SegmentedProps<T extends string> {
  label: string
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
}

export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex">
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className="group flex min-h-12 min-w-12 items-center"
          >
            <span
              className={`flex h-10 items-center rounded-control px-4 text-secondary group-active:bg-tint-pressed ${
                selected ? 'bg-tint font-semibold' : 'font-medium'
              }`}
            >
              {option.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}
