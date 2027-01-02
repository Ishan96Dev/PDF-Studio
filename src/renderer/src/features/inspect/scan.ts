// The Scan tools: recognising text, tidying pages and making scans from pictures.
import type { OpenedFile } from '../../../../shared/api'
import { applyEdit } from '../../doc/edit'
import type { Session } from '../../doc/session'
import { runTask } from '../../edit/client'
import { canvasBytes, context, decodePicture, newCanvas, pageWords, renderPage, tidy, type Tidying } from './canvas'
import { createPageReader, type PageReader } from './ocr'
import type { ScanPage } from './ops'
import { toPdfWords, type OcrWord, type PdfWord } from './words'

type Progress = (done: number, total: number) => void

// Pixels a point: about 250 dpi to read from, 200 dpi to keep.
const READ_SCALE = 250 / 72
const KEEP_SCALE = 200 / 72

// The words of a picture that fills a page this many points in size.
const onPage = (words: OcrWord[], canvas: HTMLCanvasElement, height: number, width: number): PdfWord[] => {
  const k = canvas.width / width
  return toPdfWords(words, (x, y) => [x / k, height - y / k], k)
}

// Adds hidden, searchable text over pictures of text. Returns how many pages got some.
export async function makeSearchable(
  session: Session,
  pages: number[],
  skipWithText: boolean,
  signal: AbortSignal,
  progress: Progress
): Promise<number> {
  const read: { page: number; words: PdfWord[] }[] = []
  let reader: PageReader | undefined
  try {
    for (const [i, page] of pages.entries()) {
      signal.throwIfAborted()
      progress(i * 100, pages.length * 100)
      if (skipWithText && (await pageWords(session.doc, page)).length) continue
      reader ??= await createPageReader(signal)
      const { canvas, viewport } = await renderPage(session.doc, page, READ_SCALE, signal)
      const words = await reader.read(canvas, (f) => progress((i + f) * 100, pages.length * 100))
      if (!words.length) continue
      read.push({
        page,
        words: toPdfWords(words, (x, y) => viewport.convertToPdfPoint(x, y) as [number, number], viewport.scale)
      })
    }
  } finally {
    await reader?.close()
  }
  if (read.length) await applyEdit(session.id, { type: 'inspect.addTextLayer', pages: read }, { signal })
  return read.length
}

async function scanPage(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  color: Tidying['color'],
  reader: PageReader | undefined,
  onProgress: (fraction: number) => void
): Promise<ScanPage> {
  const words = reader ? onPage(await reader.read(canvas, onProgress), canvas, height, width) : []
  // Black and white is far smaller without JPEG, and stays crisp.
  const image = await canvasBytes(canvas, color === 'bw' ? 'image/png' : 'image/jpeg')
  return { image, width, height, words }
}

// Replaces pages with straightened and cleaned pictures of themselves.
export async function tidyPages(
  session: Session,
  pages: number[],
  how: Tidying,
  searchable: boolean,
  signal: AbortSignal,
  progress: Progress
): Promise<void> {
  const done: (ScanPage & { page: number })[] = []
  const reader = searchable ? await createPageReader(signal) : undefined
  try {
    for (const [i, page] of pages.entries()) {
      signal.throwIfAborted()
      progress(i * 100, pages.length * 100)
      const drawn = await renderPage(session.doc, page, KEEP_SCALE, signal)
      const scan = await scanPage(tidy(drawn.canvas, how), drawn.widthPt, drawn.heightPt, how.color, reader, (f) =>
        progress((i + f) * 100, pages.length * 100)
      )
      done.push({ ...scan, page })
    }
  } finally {
    await reader?.close()
  }
  await applyEdit(session.id, { type: 'inspect.rebuildPages', pages: done }, { signal })
}

export type PageSize = 'a4' | 'letter' | 'picture'

const SIZES = { a4: [595, 842], letter: [612, 792] } as const

// The picture on a page of the chosen size, with white around it where the
// shapes differ.
function fit(source: HTMLCanvasElement, size: PageSize): { canvas: HTMLCanvasElement; width: number; height: number } {
  if (size === 'picture') {
    // Taken to be scanned at 150 dpi, and never larger than a poster.
    const k = Math.min(72 / 150, 2000 / Math.max(source.width, source.height))
    return { canvas: source, width: source.width * k, height: source.height * k }
  }
  const [short, long] = SIZES[size]
  const [width, height] = source.width > source.height ? [long, short] : [short, long]
  const k = Math.max(source.width / width, source.height / height)
  const canvas = newCanvas(width * k, height * k)
  const ctx = context(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, (canvas.width - source.width) / 2, (canvas.height - source.height) / 2)
  return { canvas, width, height }
}

export async function picturesToPdf(
  pictures: Pick<OpenedFile, 'name' | 'data'>[],
  options: { size: PageSize; how: Tidying; searchable: boolean },
  signal: AbortSignal,
  progress: Progress
): Promise<Uint8Array> {
  const pages: ScanPage[] = []
  const total = pictures.length * 100
  const reader = options.searchable ? await createPageReader(signal) : undefined
  try {
    for (const [i, picture] of pictures.entries()) {
      signal.throwIfAborted()
      progress(i * 100, total)
      const tidied = tidy(await decodePicture(picture.data, picture.name), options.how)
      const { canvas, width, height } = fit(tidied, options.size)
      pages.push(
        await scanPage(canvas, width, height, options.how.color, reader, (f) => progress((i + f) * 100, total))
      )
    }
  } finally {
    await reader?.close()
  }
  return runTask<Uint8Array>('inspect.buildScan', { pages }, { signal })
}
