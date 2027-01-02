// Text recognition, in English, from files shipped with the app: nothing is
// fetched from elsewhere. Used by the Scan tools and after redaction.
import { createWorker, OEM, type Worker } from 'tesseract.js'

export type Ocr = Worker

const shipped = (path: string): string => new URL(`ocr/${path}`, document.baseURI).href

// Takes a second or so. Call terminate() when done with it.
// recognize(canvas | blob, {}, { blocks: true }) gives words with boxes, and
// recognize(…, { pdfTextOnly: true }, { pdf: true }) an invisible text layer.
export function createOcr(onProgress?: (fraction: number) => void): Promise<Ocr> {
  return createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: shipped('worker.min.js'),
    corePath: shipped('core'),
    langPath: shipped('lang'),
    // A blob: worker is refused by the policy.
    workerBlobURL: false,
    // Nothing kept in the browser's storage.
    cacheMethod: 'none',
    gzip: true,
    logger: (message) => {
      if (message.status === 'recognizing text') onProgress?.(message.progress)
    },
    errorHandler: (error) => console.error(error)
  })
}
