import { Search, X } from 'lucide-react'
import { useId, useRef } from 'react'
import { errorProps, Field } from './Field'
import styles from './Field.module.css'
import own from './SearchBox.module.css'

export function SearchBox({
  label,
  value,
  onChange,
  error,
  disabled
}: {
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
  disabled?: boolean
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  return (
    <Field label={label} htmlFor={id} error={error} disabled={disabled} hideLabel>
      <div className={styles.box}>
        <Search className={styles.icon} aria-hidden="true" />
        <input
          ref={input}
          id={id}
          type="search"
          className={`${styles.input} ${own.input}`}
          placeholder={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !value) return
            // Only the text goes; an enclosing popover or dialog stays open.
            e.preventDefault()
            e.stopPropagation()
            onChange('')
          }}
          disabled={disabled}
          {...errorProps(id, error)}
        />
        {value && !disabled && (
          <button
            type="button"
            className={styles.adornment}
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => {
              onChange('')
              input.current?.focus()
            }}
          >
            <X aria-hidden="true" />
          </button>
        )}
      </div>
    </Field>
  )
}
