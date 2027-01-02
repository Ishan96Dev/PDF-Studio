// Reading the words in a picture of a page, offline. Usable by other areas.
import { createOcr } from '../../ocr'
import type { OcrWord } from './words'

export type { OcrWord }

// Below this the engine is guessing at smudges.
const LEAST_CONFIDENCE = 30

export type PageReader = {
  // Words with their boxes, in the canvas's pixels.
  read(canvas: HTMLCanvasElement | OffscreenCanvas, onProgress?: (fraction: number) => void): Promise<OcrWord[]>
  close(): Promise<void>
}

// One engine for many pages. Aborting the signal stops it at once.
export async function createPageReader(signal?: AbortSignal): Promise<PageReader> {
  signal?.throwIfAborted()
  let report: ((fraction: number) => void) | undefined
  const engine = await createOcr((fraction) => report?.(fraction))
  let closed = false
  const close = async (): Promise<void> => {
    if (closed) return
    closed = true
    await engine.terminate()
  }
  // A terminated engine never answers, so the wait is ended here too.
  const stopped = new Promise<never>((_, reject) => {
    const stop = (): void => {
      reject(signal!.reason)
      void close()
    }
    if (signal?.aborted) stop()
    signal?.addEventListener('abort', stop, { once: true })
  })
  stopped.catch(() => {})

  return {
    close,
    read: async (canvas, onProgress) => {
      signal?.throwIfAborted()
      report = onProgress
      const { data } = await Promise.race([engine.recognize(canvas, {}, { blocks: true }), stopped])
      const lines = (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines))
      return lines.flatMap((line) => {
        const { x0, y0, x1, y1 } = line.baseline
        const at = (x: number): number => y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1)
        const height = line.rowAttributes?.rowHeight || line.bbox.y1 - line.bbox.y0
        return line.words
          .filter((word) => word.text.trim() && word.confidence >= LEAST_CONFIDENCE)
          .map((word) => ({
            text: word.text,
            ...word.bbox,
            baseline: at(word.bbox.x0),
            baselineEnd: at(word.bbox.x1),
            height,
            confidence: word.confidence
          }))
      })
    }
  }
}

// The words of one page picture, with their boxes in its pixels.
export async function ocrPage(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  options: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {}
): Promise<OcrWord[]> {
  const reader = await createPageReader(options.signal)
  try {
    return await reader.read(canvas, options.onProgress)
  } finally {
    await reader.close()
  }
}
