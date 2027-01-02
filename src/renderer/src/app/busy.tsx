// Long work: a dialog with progress and Cancel, shown if it takes a moment.
import { create } from 'zustand'
import { Declined } from '../doc/guard'
import { Button, Dialog, ProgressBar, toast } from '../ui'
import { useAsking } from './confirm'

type Work = { label: string; done?: number; total?: number; shown: boolean; cancel(): void }

const useBusy = create<{ work: Work | null }>(() => ({ work: null }))

// Quicker work than this is over before a dialog could be read.
// Long enough that an ordinary edit never dims the window for an instant.
const PATIENCE = 800

// Resolves with the work's result, or undefined if it failed (the user is told)
// or was cancelled.
export async function runBusy<Result>(
  label: string,
  work: (signal: AbortSignal, progress: (done: number, total: number) => void) => Promise<Result>
): Promise<Result | undefined> {
  const stop = new AbortController()
  const mine: Work = { label, shown: false, cancel: () => stop.abort() }
  let now = mine
  const set = (changes: Partial<Work>): void => {
    now = { ...now, ...changes }
    if (useBusy.getState().work?.cancel === mine.cancel) useBusy.setState({ work: now })
  }
  useBusy.setState({ work: mine })
  const timer = setTimeout(() => set({ shown: true }), PATIENCE)
  const cancelled = new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(stop.signal.reason)))
  try {
    return await Promise.race([work(stop.signal, (done, total) => set({ done, total })), cancelled])
  } catch (error) {
    if (stop.signal.aborted || error instanceof Declined) return
    console.error(error)
    toast(error instanceof Error ? error.message : 'That did not work.', 'error')
  } finally {
    clearTimeout(timer)
    if (useBusy.getState().work?.cancel === mine.cancel) useBusy.setState({ work: null })
  }
}

export function BusyDialog() {
  const work = useBusy((s) => s.work)
  const asking = useAsking()
  return (
    <Dialog
      open={work?.shown === true && !asking}
      onClose={() => work?.cancel()}
      title="Working"
      actions={<Button label="Cancel" onClick={() => work?.cancel()} />}
    >
      <ProgressBar
        label={work?.label ?? ''}
        value={work?.total ? (100 * (work.done ?? 0)) / work.total : undefined}
      />
    </Dialog>
  )
}
