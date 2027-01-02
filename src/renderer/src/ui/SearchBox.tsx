import { Search, X } from 'lucide-react'
import { useId, useRef, type KeyboardEvent, type RefObject } from 'react'
import { errorProps, Field } from './Field'
import styles from './Field.module.css'
import own from './SearchBox.module.css'

export function SearchBox({
  label,
  value,
  onChange,
  error,
  disabled,
  inputRef,
  onKeyDown
}: {
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
  disabled?: boolean
  inputRef?: RefObject<HTMLInputElement | null>
  // Sees each key first; preventing it keeps the box's own Escape from acting.
  onKeyDown?: (e: KeyboardEvent) => void
}) {
  const id = useId()
  const fallback = useRef<HTMLInputElement>(null)
  const input = inputRef ?? fallback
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
            onKeyDown?.(e)
            if (e.defaultPrevented) return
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
