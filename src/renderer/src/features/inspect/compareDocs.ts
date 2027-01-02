// Comparing two open documents: their words, and how their pages look.
import pixelmatch from 'pixelmatch'
import type { Session } from '../../doc/session'
import { runTask } from '../../edit/client'
import { pageGeometry, type PdfRect } from '../overlay'
import { context, newCanvas, pageWords, renderPage } from './canvas'
import { alignPages, type Change } from './compare'
import { regions, type Box } from './image'
import type { Word } from './words'

export type Pair = [number | null, number | null]

export type Difference = {
  kind: 'added' | 'removed' | 'changed' | 'visual' | 'page-added' | 'page-removed'
  // The pages to show for it.
  pair: Pair
  title: string
  detail: string
  left: PdfRect[]
  right: PdfRect[]
}

// Pixels a point for the comparison of looks.
const SCALE = 1.25

// Room for descenders and soft edges around a word's box.
const EDGE = 3

// Two pages drawn on sheets of one size, and the pixels that differ. With
// `besides`, differences within those words of each page are not boxed.
export async function pixelDifference(
  left: Session,
  right: Session,
  [a, b]: [number, number],
  signal?: AbortSignal,
  besides?: [PdfRect[], PdfRect[]]
) {
  const one = await renderPage(left.doc, a, SCALE, signal)
  const two = await renderPage(right.doc, b, SCALE, signal)
  const width = Math.max(one.canvas.width, two.canvas.width)
  const height = Math.max(one.canvas.height, two.canvas.height)
  const pixels = (drawn: HTMLCanvasElement): Uint8ClampedArray => {
    const sheet = newCanvas(width, height)
    const ctx = context(sheet)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(drawn, 0, 0)
    return ctx.getImageData(0, 0, width, height).data
  }
  const picture = newCanvas(width, height)
  const output = context(picture).createImageData(width, height)
  const first = pixels(one.canvas)
  pixelmatch(first, pixels(two.canvas), output.data, width, height, { threshold: 0.15, alpha: 0.15 })
  context(picture).putImageData(output, 0, 0)
  // pixelmatch paints what differs in pure red and everything else in gray.
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i++) {
    if (output.data[i * 4] === 255 && output.data[i * 4 + 1] === 0) mask[i] = 1
  }
  const views = [pageGeometry(one.viewport), pageGeometry(two.viewport)] as const
  besides?.forEach((rects, side) => {
    for (const rect of rects) {
      const box = views[side].toViewRect(rect)
      const x0 = Math.max(0, Math.floor(box.left - EDGE))
      const x1 = Math.min(width, Math.ceil(box.left + box.width + EDGE))
      const bottom = Math.min(height, Math.ceil(box.top + box.height + EDGE))
      for (let y = Math.max(0, Math.floor(box.top - EDGE)); y < bottom; y++) mask.fill(0, y * width + x0, y * width + x1)
    }
  })
  const boxes: Box[] = regions(mask, width, height)
  return { boxes, views, picture }
}

const quote = (text: string): string => (text.length > 120 ? `“${text.slice(0, 120)}…”` : `“${text}”`)

function fromText(change: Change): Difference {
  const { kind, left, right } = change
  return {
    kind,
    pair: [left.page, right.page],
    title: `${kind === 'added' ? 'Added' : kind === 'removed' ? 'Removed' : 'Changed'} on page ${kind === 'removed' ? left.page : right.page}`,
    detail:
      kind === 'added' ? quote(right.text) : kind === 'removed' ? quote(left.text) : `${quote(left.text)} → ${quote(right.text)}`,
    left: left.rects,
    right: right.rects
  }
}

export async function compareSessions(
  left: Session,
  right: Session,
  signal: AbortSignal,
  progress: (done: number, total: number) => void
): Promise<{ pairs: Pair[]; differences: Difference[] }> {
  const total = left.doc.numPages + right.doc.numPages + Math.max(left.doc.numPages, right.doc.numPages)
  let done = 0
  const read = async (session: Session): Promise<Word[][]> => {
    const pages: Word[][] = []
    for (let page = 1; page <= session.doc.numPages; page++) {
      signal.throwIfAborted()
      pages.push(await pageWords(session.doc, page))
      progress(++done, total)
    }
    return pages
  }
  const a = await read(left)
  const b = await read(right)
  const changes = await runTask<Change[]>('inspect.compare', { left: a, right: b }, { signal })
  const text = (words: Word[]): string => words.map((w) => w.text).join(' ')
  const pairs = alignPages(a.map(text), b.map(text))
  const differences = changes.map(fromText)
  for (const pair of pairs) {
    signal.throwIfAborted()
    const [one, two] = pair
    if (one === null) {
      differences.push({ kind: 'page-added', pair, title: `Page ${two} added`, detail: 'Only in the changed file.', left: [], right: [] })
    } else if (two === null) {
      differences.push({ kind: 'page-removed', pair, title: `Page ${one} removed`, detail: 'Only in the original.', left: [], right: [] })
    } else {
      // Where the words differ, only what lies clear of all words is news: the
      // words themselves are listed already.
      const reworded = changes.some((c) => c.left.page === one || c.right.page === two)
      const rects = (words: Word[]): PdfRect[] => words.flatMap((w) => w.rects)
      const seen = await pixelDifference(
        left,
        right,
        [one, two],
        signal,
        reworded ? [rects(a[one - 1]), rects(b[two - 1])] : undefined
      )
      if (seen.boxes.length) {
        differences.push({
          kind: 'visual',
          pair,
          title: `Looks different on page ${two}`,
          detail: 'Pictures, drawing or layout differ. Turn on pixel differences to see every changed pixel.',
          left: seen.boxes.map((box) => seen.views[0].toPdfRect(box)),
          right: seen.boxes.map((box) => seen.views[1].toPdfRect(box))
        })
      }
    }
    progress(Math.min(++done, total), total)
  }
  const at = (d: Difference): number => d.pair[1] ?? d.pair[0]!
  return { pairs, differences: differences.sort((x, y) => at(x) - at(y)) }
}
