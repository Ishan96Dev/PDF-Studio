import { Progress } from 'radix-ui'
import styles from './ProgressBar.module.css'

// Without a value the length of the work is unknown, and the bar sweeps.
export function ProgressBar({ label, value }: { label: string; value?: number }) {
  const percent = value === undefined ? undefined : Math.round(Math.min(100, Math.max(0, value)))
  return (
    <div className={styles.progress}>
      <div className={styles.header}>
        <span className={styles.label}>{label}</span>
        {percent !== undefined && <span className={styles.value}>{percent}%</span>}
      </div>
      <Progress.Root className={styles.track} value={percent ?? null} aria-label={label}>
        <Progress.Indicator
          className={styles.indicator}
          // The width is data, not theme.
          style={percent === undefined ? undefined : { width: `${percent}%` }}
        />
      </Progress.Root>
    </div>
  )
}
