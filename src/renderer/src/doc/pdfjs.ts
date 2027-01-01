import { getDocument, PasswordResponses, PDFWorker, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

export class PasswordCancelled extends Error {}

// Copied next to the page by the build (see electron.vite.config.ts).
const bundled = (folder: string): string => new URL(`pdfjs/${folder}/`, document.baseURI).href

export async function loadPdf(
  data: Uint8Array,
  askPassword: (retry: boolean) => Promise<string | null>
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
    try {
      await destroy()
    } finally {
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

  try {
    return await task.promise
  } catch (error) {
    await task.destroy().catch(console.error)
    throw cancelled ? new PasswordCancelled() : error
  }
}
