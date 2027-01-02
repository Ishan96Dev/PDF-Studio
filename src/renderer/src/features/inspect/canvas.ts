// Pages and pictures as canvases: drawing, straightening, cleaning, encoding.
import type { PDFDocumentProxy, PageViewport } from 'pdfjs-dist'
import { clean, estimateSkew, luminance, type Cleaning } from './image'
import { itemsToWords, type TextRun, type Word } from './words'

// Enough for a page at 300 dpi, and no more.
const MOST_PIXELS = 12 * 1024 * 1024
// The angle is measured on a copy this wide: quicker, and no less exact.
const SKEW_WIDTH = 1000

export function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

export function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('There is not enough memory to draw this page.')
  return ctx
}

const shrink = (width: number, height: number, most = MOST_PIXELS): number =>
  Math.min(1, Math.sqrt(most / (width * height)))

// A page on white, as it is shown, at so many pixels a point.
export async function renderPage(
  doc: PDFDocumentProxy,
  number: number,
  scale: number,
  signal?: AbortSignal
): Promise<{ canvas: HTMLCanvasElement; viewport: PageViewport; widthPt: number; heightPt: number }> {
  signal?.throwIfAborted()
  const page = await doc.getPage(number)
  const size = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: scale * shrink(size.width * scale, size.height * scale) })
  const canvas = newCanvas(viewport.width, viewport.height)
  const task = page.render({ canvas, viewport, background: '#ffffff' })
  const stop = (): void => task.cancel()
  signal?.addEventListener('abort', stop)
  try {
    await task.promise
  } finally {
    signal?.removeEventListener('abort', stop)
  }
  return { canvas, viewport, widthPt: size.width, heightPt: size.height }
}

export async function pageWords(doc: PDFDocumentProxy, number: number): Promise<Word[]> {
  const content = await (await doc.getPage(number)).getTextContent()
  return itemsToWords(
    content.items.filter((item) => 'str' in item) as TextRun[],
    number
  )
}

export async function canvasBytes(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.88))
  if (!blob) throw new Error('A page could not be made into a picture.')
  return new Uint8Array(await blob.arrayBuffer())
}

// A picture file on white, the right way up.
export async function decodePicture(data: Uint8Array, name: string): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(new Blob([data.slice()]), { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(`${name} is not a picture that can be read.`)
  })
  const k = shrink(bitmap.width, bitmap.height)
  const canvas = newCanvas(bitmap.width * k, bitmap.height * k)
  const ctx = context(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}

// Turned so that its lines of text are level.
export function straighten(source: HTMLCanvasElement): HTMLCanvasElement {
  const k = Math.min(1, SKEW_WIDTH / source.width)
  const small = newCanvas(source.width * k, source.height * k)
  context(small).drawImage(source, 0, 0, small.width, small.height)
  const pixels = context(small).getImageData(0, 0, small.width, small.height)
  const angle = estimateSkew(luminance(pixels.data), small.width, small.height)
  if (!angle) return source
  const canvas = newCanvas(source.width, source.height)
  const ctx = context(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((-angle * Math.PI) / 180)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  return canvas
}

export type Tidying = Cleaning & { straighten: boolean }

export function tidy(source: HTMLCanvasElement, how: Tidying): HTMLCanvasElement {
  let canvas = how.straighten ? straighten(source) : source
  if (how.color === 'keep' && !how.whiten && !how.despeckle) return canvas
  if (canvas === source) {
    canvas = newCanvas(source.width, source.height)
    context(canvas).drawImage(source, 0, 0)
  }
  const ctx = context(canvas)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  clean(pixels.data, canvas.width, canvas.height, how)
  ctx.putImageData(pixels, 0, 0)
  return canvas
}
