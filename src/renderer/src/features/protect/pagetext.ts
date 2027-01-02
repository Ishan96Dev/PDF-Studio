// The text of a page with the place of each character, from what PDF.js gives.
// Pure. Places are in PDF points, as the file has the page.
import type { PdfRect } from '../overlay'

export type TextItem = { str: string; transform: number[]; width: number; height: number; fontName?: string }

type Char = { rect: PdfRect; item: number } | null

export type PageText = { text: string; chars: Char[] }

// Relative widths, near enough to place a character within its run of text.
const weight = (char: string): number =>
  /[ijl.,:;'!|Ifrt()[\] ]/.test(char) ? 0.55 : /[mwMW@%]/.test(char) ? 1.5 : /[A-Z0-9]/.test(char) ? 1.1 : 1

const bounds = (points: [number, number][]): PdfRect => {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

export function pageText(items: TextItem[]): PageText {
  let text = ''
  const chars: Char[] = []
  // Where the last run ended, its direction and its height.
  let last: { x: number; y: number; ux: number; uy: number; h: number } | undefined
  items.forEach((item, index) => {
    if (!item.str) return
    const [a, b, c, d, x, y] = item.transform
    const along = Math.hypot(a, b) || 1
    const [ux, uy] = [a / along, b / along]
    const h = item.height || Math.hypot(c, d) || 1
    if (last) {
      // Along and across the last run's direction.
      const gap = (x - last.x) * last.ux + (y - last.y) * last.uy
      const drop = (y - last.y) * last.ux - (x - last.x) * last.uy
      const separator =
        Math.abs(drop) > last.h * 0.5 || gap < -last.h ? '\n' : gap > last.h * 0.15 && !/\s$/.test(text) ? ' ' : ''
      text += separator
      if (separator) chars.push(null)
    }
    const list = [...item.str]
    const total = list.reduce((sum, ch) => sum + weight(ch), 0)
    let done = 0
    for (const char of list) {
      const from = (done / total) * item.width
      done += weight(char)
      const to = (done / total) * item.width
      const corner = (s: number, t: number): [number, number] => [x + ux * s - uy * t, y + uy * s + ux * t]
      const rect = bounds([corner(from, -0.25 * h), corner(to, -0.25 * h), corner(from, 0.9 * h), corner(to, 0.9 * h)])
      // One entry for each UTF-16 unit, as string positions count.
      for (let i = 0; i < char.length; i++) chars.push({ rect, item: index })
      text += char
    }
    last = { x: x + ux * item.width, y: y + uy * item.width, ux, uy, h }
  })
  return { text, chars }
}

const overlaps = (a: PdfRect, b: PdfRect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export const intersects = overlaps

// The boxes that cover a stretch of the text, one to a line, a little generous.
export function rangeRects({ chars }: PageText, start: number, end: number): PdfRect[] {
  const rects: PdfRect[] = []
  for (const char of chars.slice(start, end)) {
    if (!char) continue
    const r = char.rect
    const previous = rects[rects.length - 1]
    // On the same line if their middles are level.
    if (previous && Math.abs(previous.y + previous.h / 2 - (r.y + r.h / 2)) < r.h * 0.5) {
      const x = Math.min(previous.x, r.x)
      const y = Math.min(previous.y, r.y)
      previous.w = Math.max(previous.x + previous.w, r.x + r.w) - x
      previous.h = Math.max(previous.y + previous.h, r.y + r.h) - y
      previous.x = x
      previous.y = y
    } else rects.push({ ...r })
  }
  return rects.map(({ x, y, w, h }) => ({ x: x - h * 0.08, y, w: w + h * 0.16, h }))
}

// The text whose characters are mostly inside one of the boxes, a string for each
// unbroken stretch.
export function textUnder({ text, chars }: PageText, rects: PdfRect[]): string[] {
  const out: string[] = []
  let run = ''
  const end = (): void => {
    if (run.trim()) out.push(run.trim())
    run = ''
  }
  for (let i = 0; i < text.length; i++) {
    const char = chars[i]
    if (!char) {
      // A space between two covered runs stays with them.
      if (run && text[i] === ' ') run += ' '
      else end()
      continue
    }
    const cx = char.rect.x + char.rect.w / 2
    const cy = char.rect.y + char.rect.h / 2
    if (rects.some((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h)) run += text[i]
    else end()
  }
  end()
  return out
}

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

// Where a string occurs, whatever the spacing and case. A short one must stand
// alone, so that "Lee" is not found in "sleep".
export function occurrences(haystack: string, needle: string): { start: number; end: number }[] {
  const chars = [...needle.replace(/\s+/g, '')]
  if (!chars.length) return []
  let source = chars.map(escape).join('\\s*')
  if (chars.length < 6) source = `(?<![\\p{L}\\p{N}])${source}(?![\\p{L}\\p{N}])`
  // With the u flag only syntax characters may be escaped.
  const pattern = new RegExp(source.replace(/\\-/g, '-'), 'giu')
  return [...haystack.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length }))
}

// Strings too short to tell apart from ordinary text are not looked for.
export const telling = (strings: string[]): string[] => [
  ...new Set(strings.map((s) => s.trim()).filter((s) => s.replace(/\s+/g, '').length >= 3))
]

export type TextLine = { text: string; x: number; y: number; width: number; size: number; fontName?: string }

// Runs of level text joined into lines, for changing one. Turned text is left out.
export function textLines(items: TextItem[]): TextLine[] {
  const lines: TextLine[] = []
  for (const item of items) {
    const [a, b, , d, x, y] = item.transform
    if (!item.str.trim() || Math.abs(b) > Math.abs(a) * 0.01 || a <= 0 || d <= 0) continue
    const size = item.height || d
    const line = lines.find(
      (l) => Math.abs(l.y - y) < l.size * 0.3 && x - (l.x + l.width) < l.size * 1.5 && x >= l.x - 1
    )
    if (line) {
      const gap = x - (line.x + line.width)
      line.text += (gap > line.size * 0.15 && !line.text.endsWith(' ') ? ' ' : '') + item.str
      line.width = Math.max(line.width, x + item.width - line.x)
    } else lines.push({ text: item.str, x, y, width: item.width, size, fontName: item.fontName })
  }
  return lines
}
