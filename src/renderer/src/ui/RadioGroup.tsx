import { RadioGroup as Radix } from 'radix-ui'
import { useId } from 'react'
import styles from './RadioGroup.module.css'

export function RadioGroup({
  label,
  value,
  onChange,
  options,
  disabled
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className={styles.group} data-disabled={disabled || undefined}>
      <span className={styles.legend} id={id}>
        {label}
      </span>
      <Radix.Root aria-labelledby={id} value={value} onValueChange={onChange} disabled={disabled}>
        {options.map((option) => (
          <div className={styles.row} key={option.value}>
            <Radix.Item className={styles.radio} id={`${id}-${option.value}`} value={option.value}>
              <Radix.Indicator className={styles.dot} />
            </Radix.Item>
            <label className={styles.label} htmlFor={`${id}-${option.value}`}>
              {option.label}
            </label>
          </div>
        ))}
      </Radix.Root>
    </div>
  )
}
