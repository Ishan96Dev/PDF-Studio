import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSessions, type Session } from '../doc/session'
import { parsePageRange } from '../read/pageRange'
import { PRINT_FAILED, rasterize } from '../read/print'
import { Button, Dialog, ProgressBar, TextInput, toast } from '../ui'
import { useUi } from './commands'
import styles from './PrintDialog.module.css'

const close = (): void => useUi.setState({ print: null })

// Pages drawn so far; all of them drawn means the print dialog is on its way.
type Progress = { done: number; of: number }

function PrintForm({ session, open }: { session: Session | undefined; open: boolean }) {
  const [range, setRange] = useState('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState('')
  // The system dialog has the job, and only it can now stop it.
  const [sent, setSent] = useState(false)
  // Stops the job, up to the moment the system dialog has it.
  const job = useRef<AbortController | null>(null)
  // Which asking is on screen, so that an old job's ending leaves a new one be.
  const asking = useRef(0)
  const shown = useRef(open)
  shown.current = open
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
      setSent(false)
    }
  }
  useEffect(() => {
    if (open) asking.current++
  }, [open])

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
    const turn = asking.current
    const here = (): boolean => shown.current && asking.current === turn
    let handedOff = false
    setError('')
    setProgress({ done: 0, of: numbers.length })
    try {
      // First, so that a job already under way is said before anything is drawn.
      const id = await window.studio.beginPrint(numbers.length)
      if (mine.signal.aborted) return
      const drawn = await rasterize(session.doc, numbers, session.rotation, mine.signal, async (data, size, index) => {
        await window.studio.printPage(id, index, data, size)
        if (!mine.signal.aborted) setProgress({ done: index + 1, of: numbers.length })
      })
      if (!drawn || !(await window.studio.finishPrint(id))) return
      handedOff = true
      job.current = null
      // Cancel can come after the system dialog has the job but before this hears of it.
      if (mine.signal.aborted) toast('Printing continues in the Windows print dialog.')
      if (here()) setSent(true)
      await window.studio.printResult(id)
      if (here()) close()
    } catch (failure) {
      if (!handedOff) {
        if (mine.signal.aborted) return
        // Nothing of a failed job is kept.
        void window.studio.cancelPrint().catch(console.error)
      }
      console.error(failure)
      // The main process and read/print.ts word these for the user.
      const message = failure instanceof Error ? failure.message : PRINT_FAILED
      if (here()) {
        setError(message)
        setSent(false)
        setProgress(null)
      } else {
        toast(message, 'error')
      }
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
      onClose={sent ? close : cancel}
      title="Print"
      actions={
        sent ? (
          <Button variant="primary" label="Close" onClick={close} />
        ) : (
          <>
            <Button label="Cancel" onClick={cancel} />
            <Button variant="primary" label="Print" type="submit" form="print-form" disabled={!numbers || busy} />
          </>
        )
      }
    >
      {sent ? (
        <p className={styles.sent} role="status">
          Printing continues in the Windows print dialog. Finish or cancel it there.
        </p>
      ) : (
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
      )}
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
