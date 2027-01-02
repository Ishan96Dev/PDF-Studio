import type { ReactNode } from 'react'
import styles from './Field.module.css'

// Label above, control, then the error. Shared by the text-like controls.
export function Field({
  label,
  htmlFor,
  error,
  hideLabel,
  disabled,
  children
}: {
  label: string
  htmlFor: string
  error?: string
  hideLabel?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <div className={styles.field} data-disabled={disabled || undefined}>
      <label className={hideLabel ? styles.hidden : styles.label} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error && (
        <span className={styles.error} id={`${htmlFor}-error`} role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

export const errorProps = (id: string, error?: string) =>
  error ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {}
