import { BookOpen } from 'lucide-react'
import styles from './Rail.module.css'

// The tasks. Only Read exists, so it is a marker of where you are, not a button.
export function Rail() {
  return (
    <nav className={styles.rail} aria-label="Tasks">
      <span className={styles.task} aria-current="page">
        <BookOpen aria-hidden="true" />
        Read
      </span>
    </nav>
  )
}
