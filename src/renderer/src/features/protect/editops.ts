// The Edit task's changes. Worker side.
import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFImage,
  type PDFObject,
  type PDFPage
} from '@cantoo/pdf-lib'
import { openPdf } from '../../edit/pdf'
import type { PdfRect } from '../overlay'
import { invert, multiply, parseContent, splice, walk, type Matrix, type Op } from './content'
import { collectGarbage, fromShown, name, ownResources, pageBox, pageContent, setPageContent, SPOKEN, upright } from './pdfpage'

export type Family = 'sans' | 'serif' | 'mono'
export type TextStyle = { size: number; color: string; family: Family; bold: boolean; italic: boolean }

const FONTS: Record<Family, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique]
}

const fontFor = (doc: PDFDocument, style: Pick<TextStyle, 'family' | 'bold' | 'italic'>): Promise<PDFFont> =>
  doc.embedFont(FONTS[style.family][(style.bold ? 1 : 0) + (style.italic ? 2 : 0)])

const color = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16) || 0
  return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

function writable(font: PDFFont, text: string): string {
  try {
    for (const line of text.split('\n')) font.encodeText(line)
  } catch {
    throw new Error('Some of these characters are not in the built-in fonts (Latin text only).')
  }
  return text
}

function pageAt(doc: PDFDocument, page: number): PDFPage {
  return doc.getPage(page - 1)
}

// What is added goes over the page, whatever state the page's own content leaves.
function fence(page: PDFPage): void {
  const content = pageContent(page)
  setPageContent(page, `q\n${content}\nQ\n`)
}

async function picture(doc: PDFDocument, bytes: Uint8Array): Promise<PDFImage> {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return doc.embedPng(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return doc.embedJpg(bytes)
  throw new Error('Use a PNG or JPEG picture.')
}

export async function addText(
  doc: PDFDocument,
  op: { page: number; x: number; y: number; text: string; style: TextStyle }
): Promise<void> {
  const page = pageAt(doc, op.page)
  const font = await fontFor(doc, op.style)
  const text = writable(font, op.text)
  fence(page)
  page.drawText(text, {
    x: op.x,
    y: op.y,
    size: op.style.size,
    lineHeight: op.style.size * 1.2,
    font,
    color: color(op.style.color),
    rotate: degrees(pageBox(page).rotation)
  })
}

export async function addImage(doc: PDFDocument, op: { page: number; rect: PdfRect; image: Uint8Array }): Promise<void> {
  const page = pageAt(doc, op.page)
  const image = await picture(doc, op.image)
  const rotation = pageBox(page).rotation
  fence(page)
  page.drawImage(image, { ...upright(op.rect, rotation), rotate: degrees(rotation) })
}

export type ReplaceLineOp = {
  page: number
  // The old line: where its baseline starts, how long it is and its size.
  line: { x: number; y: number; width: number; size: number }
  // Empty to delete the line.
  text: string
  style: Omit<TextStyle, 'size' | 'color'> & { size?: number; color?: string }
}

// The fill colour an instruction asks for, as rgb.
function fillColor(fill: string) {
  const parts = fill.split(/\s+/)
  const kind = parts.pop()
  const [a = 0, b = 0, c = 0, d = 0] = parts.map(Number)
  if (kind === 'rg') return rgb(a, b, c)
  if (kind === 'k') return rgb((1 - a) * (1 - d), (1 - b) * (1 - d), (1 - c) * (1 - d))
  return rgb(a, a, a)
}

// An inline property list without them, and the number that ties it to the tree.
function inline(token: string): { token: string; mcid?: number; changed: boolean } {
  const parts = parseContent(`${token.slice(2, -2)} end`)[0].args
  const kept: string[] = []
  let mcid: number | undefined
  let changed = false
  for (let i = 0; i < parts.length; i += 2) {
    // A name may be written with any of its letters as #xx.
    const key = parts[i].slice(1).replace(/#([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    if (SPOKEN.includes(key)) changed = true
    else kept.push(parts[i], parts[i + 1])
    if (key === 'MCID') mcid = Number(parts[i + 1])
  }
  return { token: `<<${kept.join(' ')}>>`, mcid, changed }
}

// Takes those words from everything around the instructions being changed, which
// would otherwise go on saying what the line used to say.
function unsay(page: PDFPage, ops: Op[], hits: number[], changes: Map<number, string>): void {
  const open: number[] = []
  const around = new Set<number>()
  const wanted = new Set(hits)
  ops.forEach((op, at) => {
    if (op.name === 'BDC' || op.name === 'BMC') open.push(at)
    else if (op.name === 'EMC') open.pop()
    else if (wanted.has(at)) for (const outer of open) around.add(outer)
  })
  const mcids = new Set<number>()
  const lists = page.node.Resources()?.lookup(name('Properties'))
  for (const at of around) {
    const [tag, properties] = ops[at].args
    if (!properties) continue
    if (properties.startsWith('<<')) {
      const { token, mcid, changed } = inline(properties)
      if (mcid !== undefined) mcids.add(mcid)
      if (changed) changes.set(at, `${tag} ${token} BDC`)
    } else if (lists instanceof PDFDict) {
      const list = lists.lookup(name(properties.slice(1)))
      if (!(list instanceof PDFDict)) continue
      const mcid = list.lookup(name('MCID'))
      if (mcid instanceof PDFNumber) mcids.add(mcid.asNumber())
      for (const key of SPOKEN) list.delete(name(key))
    }
  }
  if (mcids.size) unsayTree(page, mcids)
}

// The elements holding that marked content, and all those they are part of.
function unsayTree(page: PDFPage, mcids: Set<number>): void {
  const { context, catalog } = page.doc
  const root = catalog.lookup(name('StructTreeRoot'))
  if (!(root instanceof PDFDict)) return
  const seen = new Set<PDFObject>()
  const visit = (entry: PDFObject | undefined, on: PDFObject | undefined, above: PDFDict[]): void => {
    const value = context.lookup(entry as PDFRef)
    const mine = (mcid: PDFObject | undefined, where: PDFObject | undefined): void => {
      if (where !== page.ref || !(mcid instanceof PDFNumber) || !mcids.has(mcid.asNumber())) return
      for (const element of above) for (const key of SPOKEN) element.delete(name(key))
    }
    if (value instanceof PDFArray) for (const kid of value.asArray()) visit(kid, on, above)
    else if (value instanceof PDFNumber) mine(value, on)
    else if (value instanceof PDFDict && !seen.has(value)) {
      seen.add(value)
      const where = value.get(name('Pg')) ?? on
      if (value.get(name('Type')) === name('MCR')) mine(value.lookup(name('MCID')), where)
      else visit(value.get(name('K')), where, [...above, value])
    }
  }
  visit(root.get(name('K')), undefined, [])
}

// Takes a line of text out of the page's instructions and writes another.
export async function replaceLine(doc: PDFDocument, op: ReplaceLineOp): Promise<void> {
  const page = pageAt(doc, op.page)
  const { line } = op
  const content = pageContent(page)
  const ops = parseContent(content)
  const near = line.size * 0.3
  const hits = walk(ops).shows.filter(
    (s) => Math.abs(s.y - line.y) <= near && s.x >= line.x - line.size && s.x < line.x + line.width - line.size * 0.1
  )
  if (!hits.length) throw new Error('This text is drawn in a way that cannot be changed here.')
  const changes = new Map<number, string>()
  for (const hit of hits) {
    const { name: operator, args } = ops[hit.op]
    // ' and " also move to the next line, which must still happen.
    changes.set(hit.op, operator === "'" ? 'T*' : operator === '"' ? `${args[0]} Tw ${args[1]} Tc T*` : '')
  }
  unsay(page, ops, hits.map((hit) => hit.op), changes)
  setPageContent(page, `q\n${splice(content, ops, changes)}\nQ\n`)
  if (!op.text) return
  const font = await fontFor(doc, op.style)
  page.drawText(writable(font, op.text), {
    x: line.x,
    y: line.y,
    size: op.style.size ?? line.size,
    font,
    color: op.style.color ? color(op.style.color) : fillColor(hits[0].fill)
  })
}

// The pictures a page draws, with the instruction that draws each.
function pictures(page: PDFPage) {
  const content = pageContent(page)
  const ops = parseContent(content)
  const xobjects = page.node.Resources()?.lookup(name('XObject'))
  const found = walk(ops).draws.filter((draw) => {
    if (!(xobjects instanceof PDFDict)) return false
    const object = xobjects.lookup(name(draw.name)) as { dict?: PDFDict } | undefined
    return object?.dict?.lookup(name('Subtype')) === PDFName.of('Image')
  })
  return { content, ops, found }
}

function bounds([a, b, c, d, e, f]: Matrix): PdfRect {
  const xs = [e, e + a, e + c, e + a + c]
  const ys = [f, f + b, f + d, f + b + d]
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

export async function listImages(args: { bytes: Uint8Array; password?: string; page: number }): Promise<PdfRect[]> {
  const doc = await openPdf(args.bytes, args.password)
  return pictures(pageAt(doc, args.page)).found.map((draw) => bounds(draw.ctm))
}

export type ChangeImageOp = { page: number; index: number } & (
  | { action: 'move'; rect: PdfRect }
  | { action: 'delete' }
  | { action: 'replace'; image: Uint8Array }
)

export async function changeImage(doc: PDFDocument, op: ChangeImageOp): Promise<void> {
  const page = pageAt(doc, op.page)
  const { content, ops, found } = pictures(page)
  const draw = found[op.index]
  if (!draw) throw new Error('That picture is no longer there.')
  const operator = `/${draw.name} Do`
  let replacement = ''
  if (op.action === 'move') {
    const old = bounds(draw.ctm)
    // The same drawing, stretched and shifted from its old box to the new one.
    const [sx, sy] = [op.rect.w / old.w, op.rect.h / old.h]
    const target = multiply(draw.ctm, [sx, 0, 0, sy, op.rect.x - old.x * sx, op.rect.y - old.y * sy])
    replacement = `q ${multiply(target, invert(draw.ctm)).map((n) => Number(n.toFixed(6))).join(' ')} cm ${operator} Q`
  } else if (op.action === 'replace') {
    const image = await picture(doc, op.image)
    const key = `Im${image.ref.objectNumber}R`
    ownResources(page, 'XObject').set(name(key), image.ref)
    replacement = `/${key} Do`
  }
  const changed = splice(content, ops, new Map([[draw.op, replacement]]))
  setPageContent(page, changed)
  // A picture no longer drawn leaves the file.
  if (op.action !== 'move' && !parseContent(changed).some((o) => o.name === 'Do' && o.args[0] === `/${draw.name}`)) {
    ownResources(page, 'XObject').delete(name(draw.name))
    await doc.flush()
    collectGarbage(doc)
  }
}

export type LinkInfo = { rect: PdfRect; target: string }

function linkAnnots(page: PDFPage): { at: number; dict: PDFDict }[] {
  const annots = page.node.Annots()
  if (!annots) return []
  return annots.asArray().flatMap((ref, at) => {
    const dict = page.doc.context.lookup(ref)
    return dict instanceof PDFDict && dict.lookup(name('Subtype')) === PDFName.of('Link') ? [{ at, dict }] : []
  })
}

export async function listLinks(args: { bytes: Uint8Array; password?: string; page: number }): Promise<LinkInfo[]> {
  const doc = await openPdf(args.bytes, args.password)
  const pages = doc.getPages()
  return linkAnnots(pageAt(doc, args.page)).map(({ dict }) => {
    const r = (dict.lookup(name('Rect')) as PDFArray).asArray().map((n) => (n as PDFNumber).asNumber())
    const rect = { x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), w: Math.abs(r[2] - r[0]), h: Math.abs(r[3] - r[1]) }
    const action = dict.lookup(name('A'))
    const uri = action instanceof PDFDict ? action.lookup(name('URI')) : undefined
    let dest = dict.lookup(name('Dest'))
    if (!dest && action instanceof PDFDict) dest = action.lookup(name('D'))
    const to = dest instanceof PDFArray ? pages.findIndex((p) => p.ref === dest.get(0)) : -1
    const target = uri instanceof PDFString ? uri.decodeText() : to >= 0 ? `Page ${to + 1}` : 'A link'
    return { rect, target }
  })
}

// Fit to stand inside a PDF string: nothing in it can end the string.
function linkAddress(url: string): string {
  let plain = url
  try {
    plain = decodeURI(url)
  } catch {
    // Badly encoded: taken as it is written.
  }
  return encodeURI(plain).replace(/\(/g, '%28').replace(/\)/g, '%29')
}

export function addLink(doc: PDFDocument, op: { page: number; rect: PdfRect; url?: string; toPage?: number }): void {
  const page = pageAt(doc, op.page)
  const { x, y, w, h } = op.rect
  let target: Record<string, unknown>
  if (op.url) {
    if (!/^(https?:\/\/|mailto:)[^\s]+$/i.test(op.url)) throw new Error('Use an address that starts http, https or mailto.')
    target = { A: { S: 'URI', URI: PDFString.of(linkAddress(op.url)) } }
  } else {
    const to = op.toPage ?? 0
    if (!Number.isInteger(to) || to < 1 || to > doc.getPageCount()) throw new Error('There is no such page.')
    target = { Dest: [doc.getPage(to - 1).ref, 'Fit'] }
  }
  const annot = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x, y, x + w, y + h], Border: [0, 0, 0] })
  for (const [key, value] of Object.entries(target)) annot.set(name(key), doc.context.obj(value as never))
  page.node.addAnnot(doc.context.register(annot))
}

export function removeLink(doc: PDFDocument, op: { page: number; index: number }): void {
  const page = pageAt(doc, op.page)
  const link = linkAnnots(page)[op.index]
  if (!link) throw new Error('That link is no longer there.')
  page.node.Annots()!.remove(link.at)
}

export type StampOp = {
  // Left, centre and right; {page} and {pages} are filled in.
  header: [string, string, string]
  footer: [string, string, string]
  watermark?: { text?: string; image?: Uint8Array; opacity: number; angle: number; size: number }
  size: number
  color: string
  // From 1; all when empty.
  pages: number[]
}

export async function stamp(doc: PDFDocument, op: StampOp): Promise<void> {
  const total = doc.getPageCount()
  const numbers = op.pages.length ? op.pages : Array.from({ length: total }, (_, i) => i + 1)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const mark = op.watermark
  const image = mark?.image && (await picture(doc, mark.image))
  const margin = 36
  if (![...op.header, ...op.footer, mark?.text ?? ''].some((s) => s.trim()) && !image) {
    throw new Error('Type a header, footer or watermark first.')
  }
  for (const n of numbers) {
    if (n < 1 || n > total) continue
    const page = pageAt(doc, n)
    const box = pageBox(page)
    const sideways = box.rotation % 180 !== 0
    const [W, H] = sideways ? [box.h, box.w] : [box.w, box.h]
    fence(page)
    const write = (text: string, u: number, v: number, f: PDFFont, size: number, extra: object = {}): void => {
      const [x, y] = fromShown(box, u, v)
      page.drawText(writable(f, text), { x, y, size, font: f, color: color(op.color), rotate: degrees(box.rotation), ...extra })
    }
    for (const [parts, v] of [[op.header, H - margin], [op.footer, margin - op.size / 2]] as const) {
      parts.forEach((raw, place) => {
        const text = raw.replaceAll('{page}', String(n)).replaceAll('{pages}', String(total))
        if (!text.trim()) return
        const width = font.widthOfTextAtSize(writable(font, text), op.size)
        write(text, [margin, (W - width) / 2, W - margin - width][place], v, font, op.size)
      })
    }
    if (!mark) continue
    const angle = (mark.angle * Math.PI) / 180
    // Centred on the page: half the width and height back along the turned axes.
    const centre = (w: number, h: number): [number, number] => [
      W / 2 - (w / 2) * Math.cos(angle) + (h / 2) * Math.sin(angle),
      H / 2 - (w / 2) * Math.sin(angle) - (h / 2) * Math.cos(angle)
    ]
    const turn = degrees(box.rotation + mark.angle)
    if (image) {
      const scale = Math.min((W * mark.size) / 100 / image.width, (H * mark.size) / 100 / image.height)
      const [w, h] = [image.width * scale, image.height * scale]
      const [x, y] = fromShown(box, ...centre(w, h))
      page.drawImage(image, { x, y, width: w, height: h, rotate: turn, opacity: mark.opacity })
    } else if (mark.text?.trim()) {
      const text = writable(bold, mark.text)
      const size = mark.size
      const [u, v] = centre(bold.widthOfTextAtSize(text, size), size * 0.7)
      write(text, u, v, bold, size, { rotate: turn, opacity: mark.opacity })
    }
  }
}
