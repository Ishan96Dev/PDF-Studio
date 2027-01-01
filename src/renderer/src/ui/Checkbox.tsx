import { Check } from 'lucide-react'
import { Checkbox as Radix } from 'radix-ui'
import { useId } from 'react'
import styles from './Checkbox.module.css'

export function Checkbox({
  label,
  checked,
  onChange,
  disabled
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className={styles.row} data-disabled={disabled || undefined}>
      <Radix.Root
        id={id}
        className={styles.box}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        disabled={disabled}
      >
        <Radix.Indicator className={styles.indicator}>
          <Check aria-hidden="true" strokeWidth={3} />
        </Radix.Indicator>
      </Radix.Root>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
    </div>
  )
}
