import { useId } from 'react'
import { errorProps, Field } from './Field'
import styles from './Field.module.css'

export function TextInput({
  label,
  value,
  onChange,
  error,
  disabled,
  type = 'text'
}: {
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
  disabled?: boolean
  type?: 'text' | 'password'
}) {
  const id = useId()
  return (
    <Field label={label} htmlFor={id} error={error} disabled={disabled}>
      <div className={styles.box}>
        <input
          id={id}
          type={type}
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
