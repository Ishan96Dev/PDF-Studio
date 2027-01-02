import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import type { Size } from '../../../shared/api'
import { MAX_PRINT_BYTES, MAX_PRINT_PAGE_BYTES, MAX_PRINT_PAGES } from '../../../shared/limits'
import { chosenLayers } from '../view/layers'
import { outputScale } from '../view/zoom'

// Pixels per point: 200 dots to the inch.
const DPI_SCALE = 200 / 72

const TOO_LARGE = 'These pages are too large to print at once. Print fewer pages at a time.'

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
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('A page couldn\'t be drawn.'))), 'image/png')
  )

// The chosen pages as PNG pictures, with their sizes in points, turned as the
// user sees them. One at a time, so only one canvas is ever held. Null if stopped.
export async function rasterize(
  doc: PDFDocumentProxy,
  numbers: number[],
  rotation: number,
  signal: AbortSignal,
  onPage: (done: number) => void
): Promise<{ pages: Uint8Array[]; sizes: Size[] } | null> {
  if (numbers.length > MAX_PRINT_PAGES) {
    throw new Error(`At most ${MAX_PRINT_PAGES.toLocaleString('en-US')} pages can be printed at once.`)
  }
  const pages: Uint8Array[] = []
  const sizes: Size[] = []
  let total = 0
  let task: RenderTask | undefined
  const stop = (): void => task?.cancel()
  signal.addEventListener('abort', stop)
  const layers = printLayers(doc)
  try {
    const optionalContent = await layers
    for (const number of numbers) {
      if (signal.aborted) return null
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
          ...(optionalContent && { optionalContentConfigPromise: Promise.resolve(optionalContent) })
        })
        await task.promise
        const blob = await encode(canvas)
        total += blob.size
        if (blob.size > MAX_PRINT_PAGE_BYTES || total > MAX_PRINT_BYTES) throw new Error(TOO_LARGE)
        pages.push(new Uint8Array(await blob.arrayBuffer()))
        sizes.push({ w: size.width, h: size.height })
      } finally {
        // A canvas keeps its memory until it is collected, unless it is emptied.
        canvas.width = canvas.height = 0
        // Refused while the view is drawing the same page, which then keeps it.
        page.cleanup()
      }
      onPage(pages.length)
    }
    return signal.aborted ? null : { pages, sizes }
  } catch (error) {
    // Cancelling makes the drawing fail, which is not a fault.
    if (signal.aborted) return null
    throw error
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
