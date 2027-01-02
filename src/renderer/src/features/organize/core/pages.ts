// Arranging and shaping pages. Runs in the edit worker.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFObject,
  type PDFPage
} from '@cantoo/pdf-lib'
import { copyPagesInto } from '../../../edit/copy'
import { toUser, visibleBox } from './boxes'

// The page numbers given, each once and in order.
export function checkPages(doc: PDFDocument, pages: unknown): number[] {
  const count = doc.getPageCount()
  if (!Array.isArray(pages) || !pages.length || !pages.every((p) => Number.isInteger(p) && p >= 1 && p <= count)) {
    throw new Error('Choose pages that are in the document.')
  }
  return [...new Set<number>(pages)].sort((a, b) => a - b)
}

// What a page gets from the tree above it, written on the page itself, so that it
// can be moved within the tree.
function settle(page: PDFPage): void {
  for (const name of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
    const key = PDFName.of(name)
    const value = page.node.getInheritableAttribute(key)
    if (value && !page.node.get(key)) page.node.set(key, value)
  }
}

// Drops the objects nothing leads to any more.
export function prune(doc: PDFDocument): void {
  const { context } = doc
  const seen = new Set<PDFRef>()
  const todo: (PDFObject | undefined)[] = Object.values(context.trailerInfo)
  while (todo.length) {
    const object = todo.pop()
    if (object instanceof PDFRef) {
      if (seen.has(object)) continue
      seen.add(object)
      todo.push(context.lookup(object))
    } else if (object instanceof PDFDict) todo.push(...object.values())
    else if (object instanceof PDFArray) todo.push(...object.asArray())
    else if (object instanceof PDFStream) todo.push(object.dict)
  }
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    // Object and index streams of the old file hold nothing that is still wanted.
    const packed =
      object instanceof PDFRawStream && ['/ObjStm', '/XRef'].includes(String(object.dict.get(PDFName.of('Type'))))
    if (!seen.has(ref) || packed) context.delete(ref)
  }
}

export function deletePages(doc: PDFDocument, pages: number[]): void {
  const chosen = checkPages(doc, pages)
  if (chosen.length >= doc.getPageCount()) throw new Error('A PDF needs at least one page.')
  for (const number of chosen.reverse()) doc.removePage(number - 1)
}

export function reorderPages(doc: PDFDocument, order: number[]): void {
  const pages = doc.getPages()
  if (!Array.isArray(order) || order.length !== pages.length || checkPages(doc, order).length !== pages.length) {
    throw new Error('Every page must be listed once.')
  }
  // The tree is made flat, with the pages in their new order.
  pages.forEach(settle)
  const parent = doc.catalog.get(PDFName.of('Pages')) as PDFRef
  pages.forEach((page) => page.node.set(PDFName.of('Parent'), parent))
  const root = doc.catalog.Pages()
  root.set(PDFName.of('Kids'), doc.context.obj(order.map((number) => pages[number - 1].ref)))
  root.set(PDFName.of('Count'), PDFNumber.of(pages.length))
}

export async function duplicatePages(doc: PDFDocument, pages: number[]): Promise<void> {
  const chosen = checkPages(doc, pages)
  doc.getPages().forEach(settle)
  const copies = await copyPagesInto(
    doc,
    doc,
    chosen.map((p) => p - 1)
  )
  // Each copy after its page; the last first, so that places do not move.
  for (let i = chosen.length - 1; i >= 0; i--) doc.insertPage(chosen[i], copies[i])
}

const place = (doc: PDFDocument, at: number): number => Math.min(doc.getPageCount(), Math.max(0, Math.round(at) || 0))

export async function insertPages(doc: PDFDocument, at: number, source: PDFDocument): Promise<void> {
  const from = place(doc, at)
  const copies = await copyPagesInto(doc, source, source.getPageIndices())
  copies.forEach((page, i) => doc.insertPage(from + i, page))
}

export function insertBlank(doc: PDFDocument, at: number, width: number, height: number): void {
  if (!(width >= 1 && height >= 1 && width <= 14400 && height <= 14400)) throw new Error('That page size cannot be used.')
  doc.insertPage(place(doc, at), [width, height])
}

// A new document of these pages, in this order.
export async function pick(source: PDFDocument, pages: number[]): Promise<PDFDocument> {
  checkPages(source, pages)
  const doc = await PDFDocument.create()
  const copies = await copyPagesInto(
    doc,
    source,
    pages.map((p) => p - 1)
  )
  copies.forEach((page) => doc.addPage(page))
  await doc.flush()
  prune(doc)
  return doc
}

export type Trim = { left: number; top: number; right: number; bottom: number }

const OTHER_BOXES = ['BleedBox', 'TrimBox', 'ArtBox']

export function cropPages(doc: PDFDocument, pages: number[], trim: Trim): void {
  const edges = [trim?.left, trim?.top, trim?.right, trim?.bottom]
  if (!edges.every((v) => Number.isFinite(v) && v >= 0)) throw new Error('Enter margins of zero or more.')
  for (const number of checkPages(doc, pages)) {
    const page = doc.getPage(number - 1)
    const box = visibleBox(page)
    const width = box.width - trim.left - trim.right
    const height = box.height - trim.top - trim.bottom
    if (width < 1 || height < 1) throw new Error(`Those margins leave nothing of page ${number}.`)
    const [ax, ay] = toUser(box, trim.left, trim.bottom)
    const [bx, by] = toUser(box, trim.left + width, trim.bottom + height)
    page.setCropBox(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay))
    for (const name of OTHER_BOXES) page.node.delete(PDFName.of(name))
  }
}

// Annotations go where the content under them goes.
function moveAnnotations(page: PDFPage, s: number, tx: number, ty: number): void {
  const annots = page.node.Annots()
  if (!annots) return
  const move = (list: unknown): void => {
    if (!(list instanceof PDFArray)) return
    for (let i = 0; i < list.size(); i++) {
      const value = list.lookup(i)
      if (value instanceof PDFArray) move(value)
      else if (value instanceof PDFNumber) list.set(i, PDFNumber.of(value.asNumber() * s + (i % 2 ? ty : tx)))
    }
  }
  for (let i = 0; i < annots.size(); i++) {
    const annot = annots.lookup(i)
    if (!(annot instanceof PDFDict)) continue
    for (const name of ['Rect', 'QuadPoints', 'InkList', 'Vertices', 'L', 'CL']) move(annot.lookup(PDFName.of(name)))
  }
}

export type Resize = { width: number; height: number; mode: 'fit' | 'keep' }

// `width` and `height` are of the page as seen. 'fit' scales what is on it to the
// new size; 'keep' leaves it the size it is, in the middle.
export function resizePages(doc: PDFDocument, pages: number[], { width, height, mode }: Resize): void {
  if (!(width >= 1 && height >= 1 && width <= 14400 && height <= 14400)) throw new Error('That page size cannot be used.')
  for (const number of checkPages(doc, pages)) {
    const page = doc.getPage(number - 1)
    const box = visibleBox(page)
    const turned = box.rotation % 180 !== 0
    const [w, h] = turned ? [height, width] : [width, height]
    const s = mode === 'fit' ? Math.min(w / box.w, h / box.h) : 1
    const tx = (w - box.w * s) / 2 - box.x * s
    const ty = (h - box.h * s) / 2 - box.y * s
    if (s !== 1) page.scaleContent(s, s)
    page.translateContent(tx, ty)
    moveAnnotations(page, s, tx, ty)
    page.setMediaBox(0, 0, w, h)
    page.setCropBox(0, 0, w, h)
    for (const name of OTHER_BOXES) page.node.delete(PDFName.of(name))
  }
}
