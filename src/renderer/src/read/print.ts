import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import type { Size } from '../../../shared/api'
import { chosenLayers } from '../view/layers'
import { outputScale } from '../view/zoom'

// Pixels per point: 200 dots to the inch.
const DPI_SCALE = 200 / 72
// A third the size of PNG or less for a scanned page, and no larger for text.
const QUALITY = 0.92

// A message that may be shown to the user.
export class PrintError extends Error {}
export const PRINT_FAILED = "The pages couldn't be printed."

// PDF.js takes only layers read for the purpose it draws for, so the user's own
// choices are carried over to a set read for printing. The rest stay as the file
// says they print.
async function printLayers(doc: PDFDocumentProxy) {
  const chosen = chosenLayers(doc)
  if (!chosen) return undefined
  const [screen, print] = await Promise.all([chosen, doc.getOptionalContentConfig({ intent: 'print' })])
  for (const [id, group] of screen) {
    if (group.serializable.userSet) print.setVisibility(id, group.visible, false)
  }
  return print
}

const encode = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Not encoded'))), 'image/jpeg', QUALITY)
  )

// Draws the chosen pages as JPEG pictures, turned as the user sees them, and
// hands each over with its size in points before drawing the next, so only one
// is ever held. False if stopped.
export async function rasterize(
  doc: PDFDocumentProxy,
  numbers: number[],
  rotation: number,
  signal: AbortSignal,
  send: (data: Uint8Array, size: Size, index: number) => Promise<void>
): Promise<boolean> {
  let task: RenderTask | undefined
  const stop = (): void => task?.cancel()
  signal.addEventListener('abort', stop)

  const draw = async (number: number, layers: Awaited<ReturnType<typeof printLayers>>) => {
    const page = await doc.getPage(number)
    if (signal.aborted) return null
    const turn = (page.rotate + rotation) % 360
    const size = page.getViewport({ scale: 1, rotation: turn })
    // Smaller than 200 dpi only where a canvas could not hold the page.
    const scale = outputScale(size.width, size.height, DPI_SCALE)
    const viewport = page.getViewport({ scale, rotation: turn })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    try {
      task = page.render({
        canvas,
        viewport,
        intent: 'print',
        ...(layers && { optionalContentConfigPromise: Promise.resolve(layers) })
      })
      await task.promise
      const data = new Uint8Array(await (await encode(canvas)).arrayBuffer())
      return { data, size: { w: size.width, h: size.height } }
    } finally {
      // A canvas keeps its memory until it is collected, unless it is emptied.
      canvas.width = canvas.height = 0
      // Refused while the view is drawing the same page, which then keeps it.
      page.cleanup()
    }
  }
  // What goes wrong in drawing is for the log, not for the user to read.
  const hidden = (error: unknown): never => {
    console.error(error)
    throw new PrintError(PRINT_FAILED)
  }

  try {
    const layers = await printLayers(doc).catch(hidden)
    for (const [index, number] of numbers.entries()) {
      if (signal.aborted) return false
      const drawn = await draw(number, layers).catch((error) => {
        // Cancelling makes the drawing fail, which is not a fault.
        if (signal.aborted) return null
        return hidden(error)
      })
      if (!drawn || signal.aborted) return false
      await send(drawn.data, drawn.size, index)
    }
    return !signal.aborted
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
