import { getDocument, PasswordResponses, PDFWorker, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

export class PasswordCancelled extends Error {}

// A worker stuck on a file never finishes tidying up.
const TIDY_TIME = 1000

// Copied next to the page by the build (see electron.vite.config.ts).
const bundled = (folder: string): string => new URL(`pdfjs/${folder}/`, document.baseURI).href

export async function loadPdf(
  data: Uint8Array,
  askPassword: (retry: boolean) => Promise<string | null>,
  signal?: AbortSignal
): Promise<PDFDocumentProxy> {
  // Our own worker, one per document. Left to itself PDF.js would wrap the
  // script in a blob: URL for a file:// page, which the CSP refuses.
  const port = new Worker(workerUrl, { type: 'module' })
  const worker = PDFWorker.create({ port })
  const task = getDocument({
    data,
    worker,
    cMapUrl: bundled('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: bundled('standard_fonts'),
    wasmUrl: bundled('wasm'),
    iccUrl: bundled('iccs')
  })

  // task.destroy() is how the document is closed; it must take the worker too.
  const destroy = task.destroy.bind(task)
  task.destroy = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // Asked politely, then stopped whether it has answered or not.
      await Promise.race([destroy(), new Promise((resolve) => (timer = setTimeout(resolve, TIDY_TIME)))])
    } finally {
      clearTimeout(timer)
      worker.destroy()
      port.terminate()
    }
  }

  let cancelled = false
  task.onPassword = (answer: (password: string | Error) => void, reason: number) => {
    void askPassword(reason === PasswordResponses.INCORRECT_PASSWORD).then((password) => {
      if (password === null) cancelled = true
      answer(password ?? new PasswordCancelled())
    })
  }

  // Two ways the task may never settle: the user gives up, or the worker never starts.
  let listening = (): void => {}
  const stopped = new Promise<never>((_, reject) => {
    const abort = (): void => reject(new PasswordCancelled())
    const failed = (): void => {
      port.terminate()
      reject(new Error('The PDF engine failed to start.'))
    }
    signal?.addEventListener('abort', abort)
    port.addEventListener('error', failed)
    listening = () => {
      signal?.removeEventListener('abort', abort)
      port.removeEventListener('error', failed)
    }
  })

  try {
    return await Promise.race([task.promise, stopped])
  } catch (error) {
    // Not awaited: a worker that has failed would never answer.
    void task.destroy().catch(console.error)
    throw cancelled || signal?.aborted ? new PasswordCancelled() : error
  } finally {
    listening()
  }
}
