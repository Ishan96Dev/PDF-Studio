// Watermarks and page numbers, placed by what is seen of each page.
import { degrees, rgb, StandardFonts, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from '@cantoo/pdf-lib'
import { toUser, visibleBox, type Box } from './boxes'
import { pictureType } from './images'
import { checkPages } from './pages'

export type WatermarkPosition = 'center' | 'top' | 'bottom' | 'tile'
export type Watermark = {
  pages: number[]
  text?: string
  image?: Uint8Array
  opacity: number
  // Anticlockwise as seen, in degrees.
  angle: number
  // Text: points. Picture: its width as a percentage of the page's.
  size: number
  color: string
  position: WatermarkPosition
}

export type NumberFormat = 'n' | 'page n' | 'n of N'
export type Corner = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'
export type PageNumbers = {
  pages: number[]
  format: NumberFormat
  position: Corner
  start: number
  size: number
  color: string
}

const colorOf = (hex: string) => {
  const n = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0
  return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

// The built-in font draws Western European letters only.
function checkGlyphs(font: PDFFont, text: string): void {
  const has = new Set(font.getCharacterSet())
  const missing = [...new Set(text)].filter((c) => !has.has(c.codePointAt(0)!))
  if (missing.length) {
    throw new Error(`These characters cannot be drawn: ${missing.join(' ')}. Use Latin letters, numbers and punctuation.`)
  }
}

// Where to start drawing something `w` by `h`, turned by `angle`, so that its
// middle is at (cu, cv) of the page as seen.
function placed(box: Box, cu: number, cv: number, w: number, h: number, angle: number) {
  const a = (angle * Math.PI) / 180
  const u = cu - (w / 2) * Math.cos(a) + (h / 2) * Math.sin(a)
  const v = cv - (w / 2) * Math.sin(a) - (h / 2) * Math.cos(a)
  const [x, y] = toUser(box, u, v)
  return { x, y, rotate: degrees(angle + box.rotation) }
}

function spots(box: Box, position: WatermarkPosition, w: number, h: number): [number, number][] {
  const middle = box.width / 2
  if (position === 'top') return [[middle, box.height - h / 2 - 36]]
  if (position === 'bottom') return [[middle, h / 2 + 36]]
  if (position !== 'tile') return [[middle, box.height / 2]]
  const stepX = Math.max(w * 1.5, 120)
  const stepY = Math.max(h * 4, 120)
  const at: [number, number][] = []
  for (let v = stepY / 2; v < box.height + h; v += stepY) {
    for (let u = stepX / 2; u < box.width + w / 2 && at.length < 2000; u += stepX) at.push([u, v])
  }
  return at
}

export async function watermark(doc: PDFDocument, op: Watermark): Promise<void> {
  const pages = checkPages(doc, op.pages)
  const opacity = Math.min(1, Math.max(0.02, Number(op.opacity) || 0.3))
  const angle = Number(op.angle) || 0
  const size = Math.min(1000, Math.max(1, Number(op.size) || 48))
  let picture: PDFImage | undefined
  let font: PDFFont | undefined
  const text = op.text?.trim() ?? ''
  if (op.image) {
    const type = pictureType(op.image)
    if (type !== 'png' && type !== 'jpg') throw new Error('The watermark picture must be a PNG or JPEG.')
    picture = type === 'png' ? await doc.embedPng(op.image) : await doc.embedJpg(op.image)
  } else {
    if (!text) throw new Error('Enter the watermark text.')
    font = await doc.embedFont(StandardFonts.HelveticaBold)
    checkGlyphs(font, text)
  }
  for (const number of pages) {
    const page = doc.getPage(number - 1)
    const box = visibleBox(page)
    const w = picture ? (box.width * Math.min(100, size)) / 100 : font!.widthOfTextAtSize(text, size)
    // Capitals reach about seven tenths of the size.
    const h = picture ? (w * picture.height) / picture.width : size * 0.72
    for (const [cu, cv] of spots(box, op.position, w, h)) {
      const at = placed(box, cu, cv, w, h, angle)
      if (picture) page.drawImage(picture, { ...at, width: w, height: h, opacity })
      else page.drawText(text, { ...at, size, font, color: colorOf(op.color), opacity })
    }
  }
}

export const numberText = (format: NumberFormat, n: number, last: number): string =>
  format === 'page n' ? `Page ${n}` : format === 'n of N' ? `${n} of ${last}` : String(n)

export async function pageNumbers(doc: PDFDocument, op: PageNumbers): Promise<void> {
  const pages = checkPages(doc, op.pages)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const size = Math.min(100, Math.max(4, Number(op.size) || 10))
  const start = Math.max(0, Math.round(Number(op.start)) || 0)
  const last = start + pages.length - 1
  const [row, side] = String(op.position).split('-')
  pages.forEach((number, i) => {
    const page: PDFPage = doc.getPage(number - 1)
    const box = visibleBox(page)
    const text = numberText(op.format, start + i, last)
    const w = font.widthOfTextAtSize(text, size)
    const margin = Math.min(28, box.width / 10, box.height / 10)
    const u = side === 'left' ? margin : side === 'right' ? box.width - margin - w : (box.width - w) / 2
    const v = row === 'top' ? box.height - margin - size * 0.72 : margin
    const [x, y] = toUser(box, u, v)
    page.drawText(text, { x, y, size, font, color: colorOf(op.color), rotate: degrees(box.rotation) })
  })
}
