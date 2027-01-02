// Where the pages go in the Read view. Sizes are page sizes as shown (already
// turned if the view is rotated). `scale` is CSS pixels per unit of size: for
// PDF points that is the zoom times 96/72. Pages are numbered from 1.
import type { Size } from '../../../shared/api'
import type { Session } from '../doc/session'

export type { Size }
export type Box = { page: number; x: number; y: number; w: number; h: number }

type Mode = Session['layout']

const perRow = (mode: Mode): number => (mode === 'two' ? 2 : 1)

// Rows run down the page, each centered on the widest one, so x starts at 0 and
// the caller centers the whole block in its viewport. The gap is not scaled.
export function layoutPages(sizes: Size[], mode: Mode, scale: number, gap: number, current: number): Box[] {
  let boxes: Box[] = sizes.map((size, i) => ({ page: i + 1, x: 0, y: 0, w: size.w * scale, h: size.h * scale }))
  if (mode === 'single') boxes = boxes.slice(Math.min(Math.max(current, 1), sizes.length) - 1).slice(0, 1)

  const rows: Box[][] = []
  for (let i = 0; i < boxes.length; i += perRow(mode)) rows.push(boxes.slice(i, i + perRow(mode)))
  const widths = rows.map((row) => row.reduce((sum, box) => sum + box.w, gap * (row.length - 1)))
  const widest = widths.reduce((max, width) => Math.max(max, width), 0)

  let y = 0
  rows.forEach((row, i) => {
    let x = (widest - widths[i]) / 2
    for (const box of row) {
      box.x = x
      box.y = y
      x += box.w + gap
    }
    y += Math.max(...row.map((box) => box.h)) + gap
  })
  return boxes
}

// The scale at which `page` fits. In two pages it is taken twice over; the
// caller takes the gap and any padding out of `viewport` first.
export function fitScale(page: Size, viewport: Size, fit: 'fit-width' | 'fit-page', mode: Mode): number {
  const width = viewport.w / (page.w * perRow(mode))
  return fit === 'fit-width' ? width : Math.min(width, viewport.h / page.h)
}

// The pages in view, plus `overscan` rows before and after. A row is one page,
// or a pair in two pages. Takes boxes in the order layoutPages gives them.
export function visiblePages(boxes: Box[], scrollTop: number, viewportH: number, overscan: number): number[] {
  const rows: Box[][] = []
  for (const box of boxes) {
    const row = rows.at(-1)
    if (row && row[0].y === box.y) row.push(box)
    else rows.push([box])
  }
  let first = rows.findIndex((row) => row.some((box) => box.y + box.h > scrollTop))
  if (first < 0) first = rows.length
  const last = rows.findLastIndex((row) => row[0].y < scrollTop + viewportH)
  return rows
    .slice(Math.max(0, first - overscan), last + overscan + 1)
    .flat()
    .map((box) => box.page)
}

export const clampZoom = (z: number): number => Math.min(8, Math.max(0.1, z))

// The page that counts as "the" page: the one showing most, the first of equals.
export function currentPage(boxes: Box[], scrollTop: number, viewportH: number): number {
  let page = boxes[0]?.page ?? 1
  let most = 0
  for (const box of boxes) {
    const shown = Math.min(box.y + box.h, scrollTop + viewportH) - Math.max(box.y, scrollTop)
    // A fraction of a pixel is rounding, not more of a page.
    if (shown > most + 0.5) {
      page = box.page
      most = shown
    }
  }
  return page
}
