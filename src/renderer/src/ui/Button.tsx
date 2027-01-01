import type { ComponentPropsWithRef, ReactNode } from 'react'
import styles from './Button.module.css'

export function Button({
  label,
  variant = 'secondary',
  icon,
  className,
  ...rest
}: Omit<ComponentPropsWithRef<'button'>, 'children'> & {
  label: string
  variant?: 'primary' | 'secondary' | 'ghost'
  icon?: ReactNode
}) {
  return (
    // The rest lets menus and tooltips use the button as their trigger.
    <button type="button" {...rest} className={[styles.button, styles[variant], className].filter(Boolean).join(' ')}>
      {icon && (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      )}
      {label}
    </button>
  )
}
