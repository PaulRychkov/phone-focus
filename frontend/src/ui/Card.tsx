import type { HTMLAttributes, ReactNode } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  'data-testid'?: string
  filled?: boolean
  children: ReactNode
}

export function Card({ className = '', filled = false, children, ...rest }: CardProps) {
  const surface = filled ? 'bg-accent text-surface' : 'bg-surface'
  return (
    <div className={`mx-4 overflow-hidden rounded-card shadow-card ${surface} ${className}`} {...rest}>
      {children}
    </div>
  )
}
