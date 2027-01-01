import { useId } from 'react'
import { Field } from './Field'
import field from './Field.module.css'
import styles from './Select.module.css'
import { SelectControl, type Option } from './SelectControl'

export function Select({
  label,
  value,
  onChange,
  options,
  disabled
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: Option[]
  disabled?: boolean
}) {
  const id = useId()
  return (
    <Field label={label} htmlFor={id} disabled={disabled}>
      <SelectControl
        id={id}
        className={`${field.box} ${styles.boxed}`}
        value={value}
        onChange={onChange}
        options={options}
        disabled={disabled}
      />
    </Field>
  )
}
