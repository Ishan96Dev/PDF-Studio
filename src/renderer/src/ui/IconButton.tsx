import type { ReactNode } from 'react'
import styles from './IconButton.module.css'

export function IconButton({
  icon,
  label,
  pressed,
  onClick,
  disabled
}: {
  icon: ReactNode
  label: string
  pressed?: boolean
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={styles.button}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      <span className={styles.icon} aria-hidden="true">
        {icon}
      </span>
    </button>
  )
}
