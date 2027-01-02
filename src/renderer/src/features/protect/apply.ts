// The renderer's part of redaction and of changing a line: reading pages,
// drawing them, recognising text, and checking the result before it is taken.
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist'
import { commitBytes } from '../../doc/edit'
import { permit } from '../../doc/guard'
import { loadPdf } from '../../doc/pdfjs'
import { useSessions, type Session } from '../../doc/session'
import { runOp, runTask, type RunOptions } from '../../edit/client'
import type { Snapshot } from '../../edit/types'
import { createOcr, type Ocr } from '../../ocr'
import type { PdfRect } from '../overlay'
import { cellSize, coarsen } from './coarsen'
import { detectSensitive } from './detect'
import type { ReplaceLineOp } from './editops'
import { intersects, occurrences, pageText, rangeRects, telling, textUnder, type TextItem } from './pagetext'
import type { Rebuilt, Word } from './redact'
import { nextId, type Mark, type Suggestion } from './store'

export async function textItems(page: PDFPageProxy): Promise<TextItem[]> {
  const content = await page.getTextContent()
  return content.items.flatMap((item) => ('str' in item ? [item as TextItem] : []))
}

// About 200 dots to the inch, without making a canvas too large to draw.
function viewportOf(page: PDFPageProxy): PageViewport {
  const { width, height } = page.getViewport({ scale: 1 })
  return page.getViewport({ scale: Math.min(200 / 72, 4000 / Math.max(width, height)) })
}

async function draw(page: PDFPageProxy): Promise<{ canvas: HTMLCanvasElement; viewport: PageViewport }> {
  const viewport = viewportOf(page)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport, background: '#FFFFFF' }).promise
  return { canvas, viewport }
}

type Recognised = { text: string; confidence: number; x0: number; y0: number; x1: number; y1: number }

async function recognise(ocr: Ocr, canvas: HTMLCanvasElement): Promise<Recognised[]> {
  const { data } = await ocr.recognize(canvas, {}, { blocks: true })
  return (data.blocks ?? []).flatMap((block) =>
    block.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => ({ text: w.text, confidence: w.confidence, ...w.bbox }))))
  )
}

// Recognised words as PDF.js would give them, for a page that is only a picture.
function asItems(words: Recognised[], viewport: PageViewport): TextItem[] {
  return words.map(({ text, x0, y0, x1, y1 }) => {
    const [sx, sy] = viewport.convertToPdfPoint(x0, y1)
    const [ex, ey] = viewport.convertToPdfPoint(x1, y1)
    const width = Math.hypot(ex - sx, ey - sy)
    const [ux, uy] = width ? [(ex - sx) / width, (ey - sy) / width] : [1, 0]
    const height = (y1 - y0) / viewport.scale
    return { str: text, transform: [ux * height, uy * height, -uy * height, ux * height, sx, sy], width, height }
  })
}

// One recogniser for a whole job, started only if a page needs it.
function recogniser() {
  let started: Promise<Ocr> | undefined
  return {
    get: () => (started ??= createOcr()),
    stop: async () => void (await started?.then((ocr) => ocr.terminate()).catch(console.error))
  }
}

async function readPage(doc: PDFDocumentProxy, number: number, ocr: ReturnType<typeof recogniser>): Promise<TextItem[]> {
  const page = await doc.getPage(number)
  const items = await textItems(page)
  if (items.some((item) => item.str.trim())) return items
  // A scanned page: read what the picture says.
  const { canvas, viewport } = await draw(page)
  return asItems(await recognise(await ocr.get(), canvas), viewport)
}

export async function findSensitive(doc: PDFDocumentProxy, { signal, progress }: RunOptions): Promise<Suggestion[]> {
  const ocr = recogniser()
  const found: Suggestion[] = []
  try {
    for (let page = 1; page <= doc.numPages; page++) {
      signal?.throwIfAborted()
      const text = pageText(await readPage(doc, page, ocr))
      for (const { start, end, kind } of detectSensitive(text.text)) {
        const rects = rangeRects(text, start, end)
        found.push({ id: nextId(), page, kind, value: text.text.slice(start, end), rects, chosen: true })
      }
      progress?.(page, doc.numPages)
    }
  } finally {
    await ocr.stop()
  }
  return found
}

type Box = { x: number; y: number; w: number; h: number }

const onCanvas = (viewport: PageViewport, { x, y, w, h }: PdfRect): Box => {
  const [ax, ay] = viewport.convertToViewportPoint(x, y)
  const [bx, by] = viewport.convertToViewportPoint(x + w, y + h)
  return {
    x: Math.floor(Math.min(ax, bx)),
    y: Math.floor(Math.min(ay, by)),
    w: Math.ceil(Math.abs(bx - ax)) + 1,
    h: Math.ceil(Math.abs(by - ay)) + 1
  }
}

function fill(context: CanvasRenderingContext2D, mark: Mark, box: Box, scale: number): void {
  const { x, y, w, h } = box
  if (mark.kind === 'blur' || mark.kind === 'pixelate') return soften(context, mark, box, scale)
  context.fillStyle = mark.kind === 'mask' ? mark.color : '#000000'
  context.fillRect(x, y, w, h)
  if (mark.kind !== 'mask') return
  const n = parseInt(mark.color.slice(1), 16)
  const light = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150
  if (mark.pattern === 'stripes') {
    context.save()
    context.beginPath()
    context.rect(x, y, w, h)
    context.clip()
    context.strokeStyle = light ? 'rgba(0, 0, 0, 0.35)' : 'rgba(255, 255, 255, 0.35)'
    context.lineWidth = 4 * scale
    for (let at = x - h; at < x + w; at += 10 * scale) {
      context.beginPath()
      context.moveTo(at, y + h)
      context.lineTo(at + h, y)
      context.stroke()
    }
    context.restore()
  }
  if (!mark.label) return
  let size = h * 0.7
  context.font = `${size}px "Segoe UI", sans-serif`
  const width = context.measureText(mark.label).width
  if (width > w * 0.92) context.font = `${(size *= (w * 0.92) / width)}px "Segoe UI", sans-serif`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  // A plate behind the words, so that stripes don't run through them.
  if (mark.pattern === 'stripes') {
    const wide = Math.min(w, context.measureText(mark.label).width + size / 2)
    context.fillStyle = mark.color
    context.fillRect(x + (w - wide) / 2, y + (h - size) / 2, wide, size)
  }
  context.fillStyle = light ? '#000000' : '#FFFFFF'
  context.fillText(mark.label, x + w / 2, y + h / 2)
}

// Blur and pixelate are made of what is there, averaged too coarsely to read.
function soften(context: CanvasRenderingContext2D, mark: Mark, { x, y, w, h }: Box, scale: number): void {
  const left = Math.max(0, x)
  const top = Math.max(0, y)
  const width = Math.min(context.canvas.width, x + w) - left
  const height = Math.min(context.canvas.height, y + h) - top
  if (width <= 0 || height <= 0) return
  const cell = cellSize(height, scale, mark.strength ?? 'medium')
  const pixels = context.getImageData(left, top, width, height)
  coarsen(pixels.data, width, height, cell)
  context.putImageData(pixels, left, top)
  if (mark.kind !== 'blur') return
  // The coarse cells, smoothed into one another, drawn only inside the box.
  const copy = document.createElement('canvas')
  copy.width = width
  copy.height = height
  copy.getContext('2d')!.putImageData(pixels, 0, 0)
  context.save()
  context.beginPath()
  context.rect(left, top, width, height)
  context.clip()
  context.filter = `blur(${Math.max(2, cell / 2)}px)`
  context.drawImage(copy, left, top)
  context.restore()
}

const jpeg = async (canvas: HTMLCanvasElement): Promise<Uint8Array> => {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
  if (!blob) throw new Error('A page could not be drawn.')
  return new Uint8Array(await blob.arrayBuffer())
}

// Opens a result as a reader would and looks for the strings in it.
async function verify(result: Snapshot, strings: string[]): Promise<void> {
  const doc = await loadPdf(result.bytes.slice(), async (retry) => (retry ? null : (result.password ?? null)))
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const { text } = pageText(await textItems(await doc.getPage(n)))
      const left = strings.find((value) => occurrences(text, value).length)
      if (left) {
        throw new Error(`Not saved: “${left}” can still be read on page ${n}. Mark it there too, or turn on “Also every other copy”.`)
      }
    }
  } finally {
    await doc.loadingTask.destroy()
  }
}

// Already hidden only if wholly inside: a box over half a word leaves the rest.
const contains = (a: PdfRect, b: PdfRect): boolean =>
  a.x <= b.x + 0.5 && a.y <= b.y + 0.5 && a.x + a.w >= b.x + b.w - 0.5 && a.y + a.h >= b.y + b.h - 0.5

// Rebuilds the document with every mark made permanent, as one undo step.
export async function applyMarks(session: Session, given: Mark[], others: boolean, { signal, progress }: RunOptions): Promise<void> {
  await permit(session.id)
  const { doc, bytes, password, history } = useSessions.getState().sessions.find((s) => s.id === session.id)!
  const { owner } = history.current
  const ocr = recogniser()
  try {
    const marks = [...given]
    const read = new Map<number, TextItem[]>()
    const itemsOf = async (n: number): Promise<TextItem[]> => {
      let items = read.get(n)
      if (!items) read.set(n, (items = await readPage(doc, n, ocr)))
      return items
    }
    // What is to be hidden, and the style each string was marked with.
    const hidden = new Map<string, Mark>()
    for (const mark of given) {
      const text = pageText(await itemsOf(mark.page))
      for (const value of telling([...textUnder(text, [mark.rect]), ...(mark.text ? [mark.text] : [])])) hidden.set(value, mark)
    }
    const strings = [...hidden.keys()]
    if (others) {
      for (let n = 1; n <= doc.numPages; n++) {
        signal?.throwIfAborted()
        const text = pageText(await itemsOf(n))
        for (const [value, like] of hidden) {
          for (const { start, end } of occurrences(text.text, value)) {
            for (const rect of rangeRects(text, start, end)) {
              if (!marks.some((m) => m.page === n && contains(m.rect, rect))) marks.push({ ...like, id: nextId(), page: n, rect })
            }
          }
        }
      }
    }

    const pages: Rebuilt[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      signal?.throwIfAborted()
      const page = await doc.getPage(n)
      const own = marks.filter((m) => m.page === n)
      // Comments, stamps and form values cannot be carried over safely: a page
      // with any is drawn with them on it.
      const annotated = (await page.getAnnotations()).some((a) => !['Link', 'Popup'].includes(a.subtype))
      if (!own.length && !annotated) continue
      const { canvas, viewport } = await draw(page)
      const context = canvas.getContext('2d')!
      // Softened first: a solid mark that overlaps one stays solid.
      const soft = (m: Mark): number => (m.kind === 'blur' || m.kind === 'pixelate' ? 0 : 1)
      const boxes = [...own].sort((a, b) => soft(a) - soft(b)).map((mark) => {
        const box = onCanvas(viewport, mark.rect)
        fill(context, mark, box, viewport.scale)
        return box
      })
      const words: Word[] = (await recognise(await ocr.get(), canvas))
        .filter(
          (w) =>
            // Shapes in a photo read as nonsense, with little certainty.
            w.confidence >= 50 &&
            !boxes.some((box) => intersects(box, { x: w.x0, y: w.y0, w: w.x1 - w.x0, h: w.y1 - w.y0 })) &&
            !strings.some((value) => occurrences(w.text, value).length)
        )
        .map((w) => ({
          text: w.text,
          x: w.x0 / viewport.scale,
          y: (canvas.height - w.y1) / viewport.scale,
          w: (w.x1 - w.x0) / viewport.scale,
          h: (w.y1 - w.y0) / viewport.scale
        }))
      pages.push({
        page: n,
        width: viewport.width / viewport.scale,
        height: viewport.height / viewport.scale,
        image: await jpeg(canvas),
        words
      })
      progress?.(n, doc.numPages)
    }

    const result = await runTask<Snapshot>('protect.redact', { bytes, password, owner, pages, strings }, { signal })
    await verify(result, strings)
    signal?.throwIfAborted()
    await commitBytes(session.id, result.bytes, result.password, { owner: result.owner })
  } finally {
    await ocr.stop()
  }
}

// Changes a line of text, and takes the change only if the old words are gone.
export async function applyLine(session: Session, op: ReplaceLineOp, options: RunOptions): Promise<void> {
  await permit(session.id)
  const { bytes, password, history } = useSessions.getState().sessions.find((s) => s.id === session.id)!
  const result = await runOp(bytes, { type: 'protect.replaceLine', ...op }, password, options, history.current.owner)
  const doc = await loadPdf(result.bytes.slice(), async (retry) => (retry ? null : (result.password ?? null)))
  try {
    // All that may start on the old line's stretch now is the new text.
    const { x, y, width } = op.line
    const there = (await textItems(await doc.getPage(op.page)))
      .filter((i) => Math.abs(i.transform[5] - y) < 1 && i.transform[4] > x - 1 && i.transform[4] < x + width - 1)
      .map((i) => i.str)
      .join('')
    if (!op.text.replace(/\s+/g, '').startsWith(there.replace(/\s+/g, ''))) {
      throw new Error('This text is drawn in a way that cannot be changed here.')
    }
  } finally {
    await doc.loadingTask.destroy()
  }
  options.signal?.throwIfAborted()
  await commitBytes(session.id, result.bytes, result.password, { owner: result.owner })
}
