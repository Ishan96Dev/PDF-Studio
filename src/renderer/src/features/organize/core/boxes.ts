// The visible part of a page, as it is seen on screen, and as the file has it.
import type { PDFPage } from '@cantoo/pdf-lib'

export type Box = {
  // The visible box in the file's own points.
  x: number
  y: number
  w: number
  h: number
  // The page's turn, clockwise.
  rotation: number
  // As seen.
  width: number
  height: number
}

export function visibleBox(page: PDFPage): Box {
  const media = page.getMediaBox()
  const crop = page.getCropBox()
  const x = Math.max(media.x, crop.x)
  const y = Math.max(media.y, crop.y)
  const w = Math.min(media.x + media.width, crop.x + crop.width) - x
  const h = Math.min(media.y + media.height, crop.y + crop.height) - y
  const rotation = ((page.getRotation().angle % 360) + 360) % 360
  const turned = rotation % 180 !== 0
  return { x, y, w, h, rotation, width: turned ? h : w, height: turned ? w : h }
}

// A point given from the bottom left of the page as seen, in the file's points.
export function toUser({ x, y, w, h, rotation }: Box, u: number, v: number): [number, number] {
  if (rotation === 90) return [x + w - v, y + u]
  if (rotation === 180) return [x + w - u, y + h - v]
  if (rotation === 270) return [x + v, y + h - u]
  return [x + u, y + v]
}
