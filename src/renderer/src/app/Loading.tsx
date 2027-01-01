import { useLoading, usePasswordPrompt } from '../doc/session'
import { ProgressBar } from '../ui'
import styles from './Loading.module.css'

// Shown while files are being read. The password dialog has its own.
export function Loading() {
  const files = useLoading((s) => s.files)
  const asking = usePasswordPrompt((s) => s.request !== null)
  if (files.length === 0 || asking) return null
  return (
    <div className={styles.loading}>
      <ProgressBar label={files.length === 1 ? `Opening ${files[0].name}` : `Opening ${files.length} files`} />
    </div>
  )
}
