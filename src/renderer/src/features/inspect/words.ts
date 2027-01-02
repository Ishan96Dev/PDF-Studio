// Words and where they are on a page. No DOM.
import type { PdfRect } from '../overlay'

export type Word = { text: string; page: number; rects: PdfRect[] }

// A run of text as PDF.js reports it.
export type TextRun = { str: string; transform: number[]; width: number; height: number }

const round = (n: number): number => Math.round(n * 1000) / 1000 || 0

export function itemsToWords(items: TextRun[], page: number): Word[] {
  const words: Word[] = []
  // Where the last word ended, if a run that follows on may continue it.
  let open: { x: number; y: number; height: number } | null = null
  for (const { str, transform, width, height: tall } of items) {
    if (!str) continue
    const [a, b, c, d, e, f] = transform
    const along = Math.hypot(a, b) || 1
    const upright = Math.hypot(c, d) || 1
    const height = tall || upright
    const point = (offset: number, up: number): [number, number] => [
      e + (a / along) * offset + (c / upright) * up,
      f + (b / along) * offset + (d / upright) * up
    ]
    const box = (from: number, to: number): PdfRect => {
      const corners = [point(from, -0.2 * height), point(to, 0.8 * height)]
      const x = Math.min(corners[0][0], corners[1][0])
      const y = Math.min(corners[0][1], corners[1][1])
      return {
        x: round(x),
        y: round(y),
        w: round(Math.max(corners[0][0], corners[1][0]) - x),
        h: round(Math.max(corners[0][1], corners[1][1]) - y)
      }
    }
    const follows: boolean =
      !!open && Math.hypot(e - open.x, f - open.y) < 0.15 * Math.max(height, open.height) && !/^\s/.test(str)
    let last = -1
    for (const match of str.matchAll(/\S+/g)) {
      const from = (width * match.index) / str.length
      const to = (width * (match.index + match[0].length)) / str.length
      if (match.index === 0 && follows) {
        const word = words[words.length - 1]
        word.text += match[0]
        word.rects.push(box(from, to))
      } else {
        words.push({ text: match[0], page, rects: [box(from, to)] })
      }
      last = match.index + match[0].length
    }
    const [x, y] = point(width, 0)
    open = last === str.length ? { x, y, height } : null
  }
  return words
}

// A word as recognised in a picture, in its pixels.
export type OcrWord = {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  // Where the line's baseline passes the word's left and right ends.
  baseline: number
  baselineEnd: number
  // Of the line, which sets the size of the type.
  height: number
  confidence: number
}

// A word to be written on a page: baseline start in points, how long, how big
// and at what angle (degrees, anticlockwise).
export type PdfWord = { text: string; x: number; y: number; width: number; size: number; angle: number }

export function toPdfWords(
  words: OcrWord[],
  toPdf: (x: number, y: number) => [number, number],
  pixelsPerPoint: number
): PdfWord[] {
  return words.map((word) => {
    const [x, y] = toPdf(word.x0, word.baseline)
    const [endX, endY] = toPdf(word.x1, word.baselineEnd)
    return {
      text: word.text,
      x: round(x),
      y: round(y),
      width: round(Math.hypot(endX - x, endY - y)),
      size: round(word.height / pixelsPerPoint),
      angle: round((Math.atan2(endY - y, endX - x) * 180) / Math.PI)
    }
  })
}
