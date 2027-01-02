import { runEdit, runJob } from './run'
import type { Reply, Request } from './client'

const post = (reply: Reply, transfer: Transferable[] = []): void => self.postMessage(reply, { transfer })

// The buffers in a result that may be handed over rather than copied.
function buffersIn(value: unknown, found = new Set<ArrayBuffer>(), depth = 0): ArrayBuffer[] {
  if (value instanceof Uint8Array && value.buffer instanceof ArrayBuffer) found.add(value.buffer)
  else if (value && typeof value === 'object' && depth < 3) {
    for (const child of Object.values(value)) buffersIn(child, found, depth + 1)
  }
  return [...found]
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  let told = 0
  const progress = (done: number, total: number): void => {
    // A few times a second is enough.
    if (done < total && performance.now() - told < 100) return
    told = performance.now()
    post({ kind: 'progress', done, total })
  }
  try {
    const result =
      data.kind === 'edit'
        ? await runEdit(data.bytes, data.op, data.password, progress, data.owner)
        : await runJob(data.name, data.args, progress)
    post({ kind: 'done', result }, buffersIn(result))
  } catch (error) {
    console.error(error)
    post({ kind: 'error', message: error instanceof Error ? error.message : 'That did not work.' })
  }
}
