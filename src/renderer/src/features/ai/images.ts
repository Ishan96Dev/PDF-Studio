// Pages as pictures, for a model that can read them.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { AiImage } from '../../../../shared/features/ai'

const LONG_SIDE = 1600

export async function pageImages(doc: PDFDocumentProxy, pages: number[], signal: AbortSignal): Promise<AiImage[]> {
  const images: AiImage[] = []
  for (const number of pages) {
    signal.throwIfAborted()
    const page = await doc.getPage(number)
    const natural = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(3, LONG_SIDE / Math.max(natural.width, natural.height)) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    await page.render({ canvas, viewport }).promise
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error(`Page ${number} couldn't be made into a picture.`)
    images.push({ mediaType: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) })
  }
  return images
}
