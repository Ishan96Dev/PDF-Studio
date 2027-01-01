import { Slider as Radix } from 'radix-ui'
import { useId } from 'react'
import styles from './Slider.module.css'

export function Slider({
  label,
  value,
  onChange,
  min,
  max,
  disabled
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className={styles.slider} data-disabled={disabled || undefined}>
      <div className={styles.header}>
        <span id={id} className={styles.label}>
          {label}
        </span>
        <span className={styles.value}>{value}</span>
      </div>
      <Radix.Root
        className={styles.root}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
        min={min}
        max={max}
        disabled={disabled}
      >
        <Radix.Track className={styles.track}>
          <Radix.Range className={styles.range} />
        </Radix.Track>
        <Radix.Thumb className={styles.thumb} aria-labelledby={id} />
      </Radix.Root>
    </div>
  )
}
