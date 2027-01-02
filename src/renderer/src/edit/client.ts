// Runs work in a worker of its own, which is stopped if the signal says so.
import type { EditOp, Snapshot } from './types'
import EditWorker from './worker?worker'

export type Request =
  | { kind: 'edit'; bytes: Uint8Array; op: EditOp; password?: string; owner?: string }
  | { kind: 'task'; name: string; args: unknown }

export type Reply =
  | { kind: 'progress'; done: number; total: number }
  | { kind: 'done'; result: unknown }
  | { kind: 'error'; message: string }

export type RunOptions = { signal?: AbortSignal; progress?: (done: number, total: number) => void }

function inWorker<Result>(request: Request, { signal, progress }: RunOptions): Promise<Result> {
  signal?.throwIfAborted()
  const worker = new EditWorker()
  return new Promise<Result>((resolve, reject) => {
    const end = (settle: () => void): void => {
      worker.terminate()
      signal?.removeEventListener('abort', cancel)
      settle()
    }
    const cancel = (): void => end(() => reject(signal!.reason))
    signal?.addEventListener('abort', cancel)
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.kind === 'progress') progress?.(data.done, data.total)
      else if (data.kind === 'done') end(() => resolve(data.result as Result))
      else end(() => reject(new Error(data.message)))
    }
    worker.onerror = () => end(() => reject(new Error('The PDF engine failed.')))
    // Copied, not transferred: the caller keeps its bytes.
    worker.postMessage(request)
  })
}

export const runOp = (
  bytes: Uint8Array,
  op: EditOp,
  password?: string,
  options: RunOptions = {},
  owner?: string
): Promise<Snapshot> => inWorker({ kind: 'edit', bytes, op, password, owner }, options)

// A task registered in a feature's ops.ts.
export const runTask = <Result>(name: string, args: unknown, options: RunOptions = {}): Promise<Result> =>
  inWorker({ kind: 'task', name, args }, options)
