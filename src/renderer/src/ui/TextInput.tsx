import { useId } from 'react'
import { errorProps, Field } from './Field'
import styles from './Field.module.css'

export function TextInput({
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
  return (
    <Field label={label} htmlFor={id} error={error} disabled={disabled}>
      <div className={styles.box}>
        <input
          id={id}
          type="text"
          className={styles.input}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          {...errorProps(id, error)}
        />
      </div>
    </Field>
  )
}
