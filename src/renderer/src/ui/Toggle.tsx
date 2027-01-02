import { Switch } from 'radix-ui'
import { useId } from 'react'
import styles from './Toggle.module.css'

export function Toggle({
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
      <Switch.Root id={id} className={styles.track} checked={checked} onCheckedChange={onChange} disabled={disabled}>
        <Switch.Thumb className={styles.thumb} />
      </Switch.Root>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
    </div>
  )
}
