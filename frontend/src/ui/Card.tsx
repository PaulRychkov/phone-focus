import type { HTMLAttributes, ReactNode } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  'data-testid'?: string
  children: ReactNode
}

export function Card({ className = '', children, ...rest }: CardProps) {
  return (
    <div className={`mx-4 overflow-hidden rounded-card border border-hairline bg-surface ${className}`} {...rest}>
      {children}
    </div>
  )
}
