// Reading a document in the page with PDF.js: pictures of pages, their words and
// the pictures in them.
import { OPS, Util, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist'
import { loadPdf, PasswordCancelled } from '../../doc/pdfjs'
import { pictureType, jpegOrientation } from './core/images'
import { toDocx } from './word/docx'
import { analysePage, type Block, type PageImage, type TextItem } from './word/layout'

export type Progress = (done: number, total: number) => void
export type Work = { signal?: AbortSignal; progress?: Progress }

// Opens bytes for the length of one piece of work.
export async function withDoc<Result>(
  bytes: Uint8Array,
  password: string | undefined,
  work: (doc: PDFDocumentProxy) => Promise<Result>
): Promise<Result> {
  const doc = await loadPdf(bytes.slice(), async (retry) => (retry ? null : (password ?? null))).catch((error) => {
    if (error instanceof PasswordCancelled) throw new Error('It needs a password.')
    throw error?.name === 'InvalidPDFException' ? new Error("It isn't a readable PDF.") : error
  })
  try {
    return await work(doc)
  } finally {
    void doc.loadingTask.destroy().catch(console.error)
  }
}

// More than this and a canvas cannot be made.
const MOST_PIXELS = 64_000_000

export async function renderPage(
  doc: PDFDocumentProxy,
  number: number,
  scale: number
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const page = await doc.getPage(number)
  const { width, height } = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: Math.min(scale, Math.sqrt(MOST_PIXELS / (width * height))) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  await page.render({ canvas, viewport, intent: 'print' }).promise
  return { canvas, width, height }
}

export async function canvasBytes(canvas: HTMLCanvasElement, type: 'png' | 'jpeg', quality = 0.92): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, `image/${type}`, quality))
  // The memory goes at once rather than when it is collected.
  canvas.width = canvas.height = 0
  if (!blob) throw new Error('A page was too large to turn into a picture.')
  return new Uint8Array(await blob.arrayBuffer())
}

export const pageName = (stem: string, page: number, ending: string): string =>
  `${stem}-page-${String(page).padStart(3, '0')}.${ending}`

export async function toImages(
  doc: PDFDocumentProxy,
  pages: number[],
  { format, dpi }: { format: 'png' | 'jpeg'; dpi: number },
  stem: string,
  { signal, progress }: Work = {}
): Promise<{ name: string; data: Uint8Array }[]> {
  const out: { name: string; data: Uint8Array }[] = []
  for (const number of pages) {
    signal?.throwIfAborted()
    const { canvas } = await renderPage(doc, number, dpi / 72)
    out.push({ name: pageName(stem, number, format === 'png' ? 'png' : 'jpg'), data: await canvasBytes(canvas, format) })
    progress?.(out.length, pages.length)
  }
  return out
}

// Grey pictures of every page at 150 dots to the inch.
export async function greySheets(
  doc: PDFDocumentProxy,
  { signal, progress }: Work = {}
): Promise<{ jpeg: Uint8Array; width: number; height: number }[]> {
  const out: { jpeg: Uint8Array; width: number; height: number }[] = []
  for (let number = 1; number <= doc.numPages; number++) {
    signal?.throwIfAborted()
    const { canvas, width, height } = await renderPage(doc, number, 150 / 72)
    const context = canvas.getContext('2d')!
    const picture = context.getImageData(0, 0, canvas.width, canvas.height)
    const { data } = picture
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i + 1] = data[i + 2] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    }
    context.putImageData(picture, 0, 0)
    out.push({ jpeg: await canvasBytes(canvas, 'jpeg', 0.8), width, height })
    progress?.(number, doc.numPages)
  }
  return out
}

export async function toText(doc: PDFDocumentProxy, pages: number[], { signal, progress }: Work = {}): Promise<string> {
  const out: string[] = []
  for (const number of pages) {
    signal?.throwIfAborted()
    const content = await (await doc.getPage(number)).getTextContent()
    out.push(
      content.items
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\r\n' : '') : ''))
        .join('')
        .trim()
    )
    progress?.(out.length, pages.length)
  }
  if (!out.some(Boolean)) throw new Error('This file has no text to export. Use the Scan tool to recognise its text first.')
  return out.join('\r\n\r\n')
}

type Picture = { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray; bitmap?: ImageBitmap }
type Painted = { id: string; picture: Picture; matrix: number[] }

// Every picture the page paints, and the transform it is painted with.
async function painted(page: PDFPageProxy): Promise<Painted[]> {
  const { fnArray, argsArray } = await page.getOperatorList()
  const out: Painted[] = []
  const stack: number[][] = []
  let matrix = [1, 0, 0, 1, 0, 0]
  const fetch = (id: string): Promise<Picture> =>
    new Promise((resolve) => (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, resolve))
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]
    const args = argsArray[i]
    if (fn === OPS.save) stack.push(matrix)
    else if (fn === OPS.restore) matrix = stack.pop() ?? matrix
    else if (fn === OPS.transform) matrix = Util.transform(matrix, args)
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(matrix)
      if (args[0]) matrix = Util.transform(matrix, args[0])
    } else if (fn === OPS.paintFormXObjectEnd) matrix = stack.pop() ?? matrix
    else if (fn === OPS.paintImageXObject) out.push({ id: args[0], picture: await fetch(args[0]), matrix })
    else if (fn === OPS.paintInlineImageXObject) out.push({ id: `inline-${i}`, picture: args[0], matrix })
  }
  return out
}

async function pngOf({ width, height, kind, data, bitmap }: Picture): Promise<Uint8Array | null> {
  if (!(width > 1 && height > 1)) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  if (bitmap) context.drawImage(bitmap, 0, 0)
  else if (data) {
    const image = context.createImageData(width, height)
    const rgba = image.data
    // 1: one bit for each grey dot. 2: RGB. 3: RGBA.
    if (kind === 1) {
      const row = (width + 7) >> 3
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const at = (y * width + x) * 4
          rgba[at] = rgba[at + 1] = rgba[at + 2] = data[y * row + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0
          rgba[at + 3] = 255
        }
      }
    } else {
      const step = kind === 3 ? 4 : 3
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += step) {
        rgba[i] = data[j]
        rgba[i + 1] = data[j + 1]
        rgba[i + 2] = data[j + 2]
        rgba[i + 3] = step === 4 ? data[j + 3] : 255
      }
    }
    context.putImageData(image, 0, 0)
  } else return null
  return canvasBytes(canvas, 'png')
}

export async function extractImages(
  doc: PDFDocumentProxy,
  pages: number[],
  stem: string,
  { signal, progress }: Work = {}
): Promise<{ name: string; data: Uint8Array }[]> {
  const out: { name: string; data: Uint8Array }[] = []
  // A picture used on many pages is written once.
  const seen = new Set<string>()
  for (const [at, number] of pages.entries()) {
    signal?.throwIfAborted()
    let count = 0
    for (const { id, picture } of await painted(await doc.getPage(number))) {
      const key = id.startsWith('g_') ? id : `${number}-${id}`
      if (seen.has(key)) continue
      seen.add(key)
      const data = await pngOf(picture)
      if (data) out.push({ name: `${stem}-page-${number}-image-${++count}.png`, data })
    }
    progress?.(at + 1, pages.length)
  }
  if (!out.length) throw new Error('No pictures were found on those pages.')
  return out
}

async function blocksOf(doc: PDFDocumentProxy, number: number) {
  const page = await doc.getPage(number)
  const view = page.getViewport({ scale: 1 })
  const pictures = await painted(page)
  const content = await page.getTextContent()
  const items: TextItem[] = []
  for (const item of content.items) {
    if (!('str' in item) || !item.str) continue
    const m = Util.transform(view.transform, item.transform)
    // The fonts are known once the page's operators have been read.
    const font = page.commonObjs.has(item.fontName) ? page.commonObjs.get(item.fontName) : undefined
    items.push({
      str: item.str,
      x: m[4],
      y: view.height - m[5],
      w: item.width,
      h: Math.hypot(m[2], m[3]),
      bold: !!(font?.bold || font?.black),
      italic: !!font?.italic
    })
  }
  const images: PageImage[] = []
  for (const { picture, matrix } of pictures) {
    const m = Util.transform(view.transform, matrix)
    const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]]
    const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]]
    const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
    // Specks and rules drawn as pictures are left out.
    if (w < 16 || h < 16) continue
    const bytes = await pngOf(picture)
    if (bytes) images.push({ x: Math.min(...xs), y: view.height - Math.max(...ys), w, h, bytes })
  }
  const size = { w: view.width, h: view.height }
  return { size, blocks: analysePage(items, size, images), words: items.some((i) => i.str.trim()) }
}

export async function toWord(doc: PDFDocumentProxy, pages: number[], { signal, progress }: Work = {}): Promise<Uint8Array> {
  const blocks: Block[][] = []
  const sizes: { w: number; h: number }[] = []
  let words = false
  for (const number of pages) {
    signal?.throwIfAborted()
    const page = await blocksOf(doc, number)
    blocks.push(page.blocks)
    sizes.push(page.size)
    words ||= page.words
    progress?.(blocks.length, pages.length)
  }
  if (!words) throw new Error('This file has no text to convert. Use the Scan tool to recognise its text first.')
  return toDocx(blocks, sizes)
}

// A picture as PNG or JPEG, the right way up.
export async function usablePicture(name: string, bytes: Uint8Array): Promise<{ name: string; bytes: Uint8Array }> {
  const type = pictureType(bytes)
  if (type === 'png' || (type === 'jpg' && jpegOrientation(bytes) === 1)) return { name, bytes }
  const unreadable = (): never => {
    throw new Error(`${name} isn't a picture that can be read.`)
  }
  if (!type) return unreadable()
  const image = await createImageBitmap(new Blob([bytes.slice()]), { imageOrientation: 'from-image' }).catch(unreadable)
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  image.close()
  // A WebP may have holes to see through, which only PNG keeps.
  return { name, bytes: await canvasBytes(canvas, type === 'jpg' ? 'jpeg' : 'png') }
}

// The page each top-level bookmark begins on.
export async function bookmarkStarts(doc: PDFDocumentProxy): Promise<number[]> {
  const out: number[] = []
  for (const mark of (await doc.getOutline()) ?? []) {
    try {
      const dest = typeof mark.dest === 'string' ? await doc.getDestination(mark.dest) : mark.dest
      if (!dest) continue
      const [target] = dest
      out.push(typeof target === 'number' ? target + 1 : (await doc.getPageIndex(target)) + 1)
    } catch (error) {
      // A bookmark that leads nowhere.
      console.warn(error)
    }
  }
  return out
}
