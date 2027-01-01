import type { ComponentPropsWithRef, ReactNode } from 'react'
import styles from './IconButton.module.css'

export function IconButton({
  icon,
  label,
  pressed,
  className,
  ...rest
}: Omit<ComponentPropsWithRef<'button'>, 'children'> & {
  icon: ReactNode
  label: string
  pressed?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      {...rest}
      className={[styles.button, className].filter(Boolean).join(' ')}
    >
      <span className={styles.icon} aria-hidden="true">
        {icon}
      </span>
    </button>
  )
}
