import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSessions, type Session } from '../doc/session'
import { parsePageRange } from '../read/pageRange'
import { rasterize } from '../read/print'
import { Button, Dialog, ProgressBar, TextInput } from '../ui'
import { useUi } from './commands'
import styles from './PrintDialog.module.css'

const close = (): void => useUi.setState({ print: null })

// Pages drawn so far; all of them drawn means the print dialog is on its way.
type Progress = { done: number; of: number }

function PrintForm({ session, open }: { session: Session | undefined; open: boolean }) {
  const [range, setRange] = useState('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState('')
  const job = useRef<AbortController | null>(null)
  const count = session?.doc.numPages ?? 0
  const numbers = parsePageRange(range, count)
  const busy = progress !== null

  // Each asking starts afresh. What was there stays while the dialog fades out.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setRange('')
      setError('')
      setProgress(null)
    }
  }

  const stop = (): void => {
    if (!job.current) return
    job.current.abort()
    job.current = null
    void window.studio.cancelPrint().catch(console.error)
  }
  // However the dialog goes away, its job goes with it.
  useEffect(() => {
    if (!open) stop()
  }, [open])
  useEffect(() => stop, [])

  const print = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!session || !numbers || busy) return
    const mine = (job.current = new AbortController())
    setError('')
    setProgress({ done: 0, of: numbers.length })
    try {
      const drawn = await rasterize(session.doc, numbers, session.rotation, mine.signal, (done) =>
        setProgress({ done, of: numbers.length })
      )
      if (!drawn) return
      await window.studio.print(drawn.pages, drawn.sizes)
      if (!mine.signal.aborted) close()
    } catch (failure) {
      if (mine.signal.aborted) return
      console.error(failure)
      setError(failure instanceof Error ? failure.message : "The pages couldn't be printed.")
    } finally {
      if (job.current === mine) {
        job.current = null
        setProgress(null)
      }
    }
  }

  const cancel = (): void => {
    stop()
    close()
  }

  return (
    <Dialog
      open={open}
      onClose={cancel}
      title="Print"
      actions={
        <>
          <Button label="Cancel" onClick={cancel} />
          <Button variant="primary" label="Print" type="submit" form="print-form" disabled={!numbers || busy} />
        </>
      }
    >
      <form id="print-form" className={styles.form} onSubmit={(event) => void print(event)}>
        <TextInput
          label="Pages"
          value={range}
          onChange={setRange}
          disabled={busy}
          error={numbers ? undefined : `Use page numbers from 1 to ${count}, such as 1-3, 5.`}
        />
        <p className={styles.text}>Leave empty for all {count === 1 ? '1 page' : `${count} pages`}.</p>
        {progress &&
          (progress.done < progress.of ? (
            <ProgressBar
              label={`Preparing page ${progress.done + 1} of ${progress.of}`}
              value={(progress.done / progress.of) * 100}
            />
          ) : (
            <ProgressBar label="Opening the print dialog" />
          ))}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}

export function PrintDialog() {
  const id = useUi((s) => s.print)
  const session = useSessions((s) => s.sessions.find((each) => each.id === id))
  // The last one asked about stays while the dialog fades out.
  const [last, setLast] = useState(session)
  if (session && session !== last) setLast(session)
  return <PrintForm session={session ?? last} open={!!session} />
}
