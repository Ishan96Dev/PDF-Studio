// Places and sizes: upright things on turned pages, lines of selected text, and
// measuring. PDF points with the origin at the bottom left, as everywhere.
import type { PdfRect, ViewRect } from '../overlay'

// How a page, or a thing on it, is turned on screen, clockwise.
export type Turn = 0 | 90 | 180 | 270
export type Point = [number, number]

export const asTurn = (degrees: number): Turn => ((((Math.round(degrees / 90) * 90) % 360) + 360) % 360) as Turn

// The directions on screen, as directions on the page.
const RIGHT: Record<Turn, Point> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }
const DOWN: Record<Turn, Point> = { 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] }

// The place so far right and down of a point, as seen on screen.
export const step = ([x, y]: Point, right: number, down: number, turn: Turn): Point => [
  x + RIGHT[turn][0] * right + DOWN[turn][0] * down,
  y + RIGHT[turn][1] * right + DOWN[turn][1] * down
]

export const boundsOf = (points: readonly (readonly number[])[], pad = 0): PdfRect => {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const x = Math.min(...xs) - pad
  const y = Math.min(...ys) - pad
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y }
}

// A box that looks w wide and h high, hung from the point that is its top left on screen.
export const boxAt = (anchor: Point, w: number, h: number, turn: Turn): PdfRect =>
  boundsOf([anchor, step(anchor, w, h, turn)])

// Its width and height as seen.
export const visualSize = (rect: PdfRect, turn: Turn): Point => (turn % 180 ? [rect.h, rect.w] : [rect.w, rect.h])

// The corners of a piece of text as it is read: top left, top right, bottom left, bottom right.
export function quadOf({ x, y, w, h }: PdfRect, turn: Turn): number[] {
  const [l, r, b, t] = [x, x + w, y, y + h]
  return {
    0: [l, t, r, t, l, b, r, b],
    90: [l, b, l, t, r, b, r, t],
    180: [r, b, l, b, r, t, l, t],
    270: [r, t, r, b, l, t, l, b]
  }[turn]
}

export function mapPoint([px, py]: Point, from: PdfRect, to: PdfRect): Point {
  const along = (v: number, a: number, size: number, b: number, other: number): number =>
    b + (size ? ((v - a) * other) / size : v - a)
  return [along(px, from.x, from.w, to.x, to.w), along(py, from.y, from.h, to.y, to.h)]
}

// Selected text comes in pieces; those that share a line become one.
export function mergeLineRects(rects: ViewRect[]): ViewRect[] {
  const lines: ViewRect[] = []
  for (const next of [...rects].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const line = lines.find((l) => {
      const shared = Math.min(l.top + l.height, next.top + next.height) - Math.max(l.top, next.top)
      // A wide gap is another column, not the same line.
      const gap = Math.max(l.left, next.left) - Math.min(l.left + l.width, next.left + next.width)
      return shared > Math.min(l.height, next.height) / 2 && gap < Math.max(l.height, next.height)
    })
    if (!line) {
      lines.push({ ...next })
      continue
    }
    const left = Math.min(line.left, next.left)
    const top = Math.min(line.top, next.top)
    line.width = Math.max(line.left + line.width, next.left + next.width) - left
    line.height = Math.max(line.top + line.height, next.top + next.height) - top
    line.left = left
    line.top = top
  }
  return lines
}

export type PageBox = { box: PdfRect; turn: Turn }

// The same place as seen on another page, which may be turned, cropped or smaller.
export function placeOn(rect: PdfRect, from: PageBox, to: PageBox): PdfRect {
  const origin = ({ box: { x, y, w, h }, turn }: PageBox): Point =>
    ({ 0: [x, y + h], 90: [x, y], 180: [x + w, y], 270: [x + w, y + h] })[turn] as Point
  const seen = (p: Point, page: PageBox): Point => {
    const [ox, oy] = origin(page)
    const [dx, dy] = [p[0] - ox, p[1] - oy]
    return [dx * RIGHT[page.turn][0] + dy * RIGHT[page.turn][1], dx * DOWN[page.turn][0] + dy * DOWN[page.turn][1]]
  }
  const a = seen([rect.x, rect.y], from)
  const b = seen([rect.x + rect.w, rect.y + rect.h], from)
  const width = Math.abs(b[0] - a[0])
  const height = Math.abs(b[1] - a[1])
  const [pageW, pageH] = visualSize(to.box, to.turn)
  const left = Math.max(0, Math.min(Math.min(a[0], b[0]), pageW - width))
  const top = Math.max(0, Math.min(Math.min(a[1], b[1]), pageH - height))
  return boxAt(step(origin(to), left, top, to.turn), width, height, to.turn)
}

export const distance = (a: readonly number[], b: readonly number[]): number => Math.hypot(b[0] - a[0], b[1] - a[1])

export const pathLength = (points: readonly Point[]): number =>
  points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0)

export const polygonArea = (points: readonly Point[]): number =>
  Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]
      return sum + x * ny - nx * y
    }, 0)
  ) / 2

export type Shape = 'distance' | 'perimeter' | 'area'
// What a point on the page stands for.
export type Scale = { perPoint: number; unit: string }

const PAPER: Scale = { perPoint: 25.4 / 72, unit: 'mm' }

export const calibrate = (points: number, real: number, unit: string): Scale | null =>
  points > 0 && real > 0 ? { perPoint: real / points, unit } : null

// `value` is in points, or square points for an area. Without a scale, paper size.
export function formatMeasure(shape: Shape, value: number, scale: Scale | null): string {
  const { perPoint, unit } = scale ?? PAPER
  const real = value * perPoint ** (shape === 'area' ? 2 : 1)
  return `${Number(real.toFixed(2))} ${unit}${shape === 'area' ? '²' : ''}`
}
