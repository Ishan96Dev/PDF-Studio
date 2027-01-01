import type { ReactNode } from 'react'
import styles from './Button.module.css'

export function Button({
  label,
  variant = 'secondary',
  icon,
  onClick,
  disabled
}: {
  label: string
  variant?: 'primary' | 'secondary' | 'ghost'
  icon?: ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button type="button" className={`${styles.button} ${styles[variant]}`} onClick={onClick} disabled={disabled}>
      {icon && (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      )}
      {label}
    </button>
  )
}
