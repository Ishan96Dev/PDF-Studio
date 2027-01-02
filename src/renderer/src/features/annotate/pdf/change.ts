// Changes to annotations already in the file: move, reply, delete, copy to other
// pages and make permanent. Runs in the worker.
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  PDFRawStream,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
  type PDFPage
} from '@cantoo/pdf-lib'
import type { PdfRect } from '../../overlay'
import { asTurn, mapPoint, placeOn, type PageBox, type Point } from '../geometry'
import { FILL_MARK } from '../model'
import { appearance, MATRIX, newName, register } from './write'

const key = (name: string): PDFName => PDFName.of(name)

const GONE = 'That comment is no longer in the document.'

type Found = { page: PDFPage; annots: PDFArray; ref: PDFRef; dict: PDFDict }

// `id` is the one PDF.js gives: the object number, R, and a generation if not 0.
export function findAnnot(doc: PDFDocument, pageNumber: number, id: string): Found {
  const match = /^(\d+)R(\d*)$/.exec(id)
  const page = doc.getPage(pageNumber - 1)
  const annots = page.node.Annots()
  if (!match || !annots) throw new Error(GONE)
  const ref = PDFRef.of(Number(match[1]), Number(match[2] || 0))
  const dict = annots.asArray().includes(ref) ? doc.context.lookup(ref) : undefined
  if (!(dict instanceof PDFDict)) throw new Error(GONE)
  return { page, annots, ref, dict }
}

const numbers = (value: PDFObject | undefined): number[] =>
  value instanceof PDFArray ? value.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : 0)) : []

export const rectOf = (dict: PDFDict): PdfRect => {
  const [a, b, c, d] = numbers(dict.lookup(key('Rect')))
  return { x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b) }
}

// What hangs on the annotations given: replies to them, theirs, and popups.
function withDependents(doc: PDFDocument, annots: PDFArray, start: PDFRef[]): Set<PDFRef> {
  const found = new Set(start)
  let grew = true
  while (grew) {
    grew = false
    for (const entry of annots.asArray()) {
      if (!(entry instanceof PDFRef) || found.has(entry)) continue
      const dict = doc.context.lookup(entry)
      if (!(dict instanceof PDFDict)) continue
      const parent = dict.get(key('IRT')) ?? (dict.get(key('Subtype')) === key('Popup') ? dict.get(key('Parent')) : undefined)
      if (parent instanceof PDFRef && found.has(parent)) {
        found.add(entry)
        grew = true
      }
    }
  }
  return found
}

const remove = (annots: PDFArray, gone: Set<PDFRef>): void => {
  for (let i = annots.size() - 1; i >= 0; i--) {
    if (gone.has(annots.get(i) as PDFRef)) annots.remove(i)
  }
}

export function deleteAnnot(doc: PDFDocument, page: number, id: string): void {
  const { annots, ref, dict } = findAnnot(doc, page, id)
  if (dict.get(key('Subtype')) === key('Widget')) throw new Error('Form fields are not comments.')
  const gone = withDependents(doc, annots, [ref])
  const popup = dict.get(key('Popup'))
  if (popup instanceof PDFRef) gone.add(popup)
  remove(annots, gone)
  for (const each of gone) doc.context.delete(each)
}

// Moves or resizes. Viewers fit the appearance to /Rect; the geometry is moved to match.
export function moveAnnot(doc: PDFDocument, page: number, id: string, to: PdfRect): void {
  const { annots, ref, dict } = findAnnot(doc, page, id)
  const from = rectOf(dict)
  const mapped = (flat: number[]): number[] =>
    flat.flatMap((_, i) => (i % 2 ? [] : mapPoint([flat[i], flat[i + 1]] as Point, from, to)))
  for (const name of ['QuadPoints', 'L', 'Vertices']) {
    const value = numbers(dict.lookup(key(name)))
    if (value.length) dict.set(key(name), doc.context.obj(mapped(value)))
  }
  const ink = dict.lookup(key('InkList'))
  if (ink instanceof PDFArray) {
    const strokes = ink.asArray().map((_, i) => mapped(numbers(ink.lookup(i))))
    dict.set(key('InkList'), doc.context.obj(strokes))
  }
  // Replies travel with it.
  for (const each of withDependents(doc, annots, [ref])) {
    const other = doc.context.lookup(each)
    if (other === dict) continue
    if (other instanceof PDFDict && other.get(key('IRT'))) other.set(key('Rect'), doc.context.obj([to.x, to.y, to.x + to.w, to.y + to.h]))
  }
  dict.set(key('Rect'), doc.context.obj([to.x, to.y, to.x + to.w, to.y + to.h]))
  dict.set(key('M'), PDFString.fromDate(new Date()))
}

export function replyTo(doc: PDFDocument, pageNumber: number, id: string, text: string, author?: string): void {
  const { page, ref, dict } = findAnnot(doc, pageNumber, id)
  const rect = rectOf(dict)
  register(
    doc,
    page,
    {
      subtype: 'Text',
      rect,
      // Nothing is drawn: a reply shows in the list of comments.
      ap: appearance(doc, { box: rect, content: '' }),
      // Print, no zoom, no turn. It has nothing to show on the page.
      extra: { IRT: ref, RT: 'R', Name: 'Comment', Open: false, F: 28 },
      contents: text
    },
    '#FFD60A',
    author
  )
}

const pageBox = (page: PDFPage): PageBox => {
  const { x, y, width, height } = page.getCropBox()
  return { box: { x, y, w: width, h: height }, turn: asTurn(page.getRotation().angle) }
}

const appearanceOf = (doc: PDFDocument, dict: PDFDict): PDFRawStream | undefined => {
  const ap = dict.lookup(key('AP'))
  if (!(ap instanceof PDFDict)) return
  const stream = doc.context.lookup(ap.get(key('N')))
  return stream instanceof PDFRawStream ? stream : undefined
}

const matrixOf = (stream: PDFRawStream): number[] => {
  const value = numbers(stream.dict.lookup(key('Matrix')))
  return value.length === 6 ? value : [1, 0, 0, 1, 0, 0]
}

// Puts a signature, stamp, mark or text on other pages, where it is seen to be here.
export function copyAnnot(doc: PDFDocument, pageNumber: number, id: string, pages: number[]): void {
  const { page, dict } = findAnnot(doc, pageNumber, id)
  const subtype = dict.get(key('Subtype'))
  const source = appearanceOf(doc, dict)
  if (!source || (subtype !== key('Stamp') && subtype !== key('FreeText'))) {
    throw new Error('Only signatures, stamps, marks and text can be copied to other pages.')
  }
  const [a, b] = matrixOf(source)
  const angle = asTurn((Math.atan2(b, a) * 180) / Math.PI)
  const from = pageBox(page)
  const name = dict.lookup(key('NM'))
  const filled = (name instanceof PDFString || name instanceof PDFHexString) && name.decodeText().startsWith(FILL_MARK)
  for (const number of new Set(pages)) {
    if (number === pageNumber) continue
    const target = doc.getPage(number - 1)
    const to = pageBox(target)
    const rect = placeOn(rectOf(dict), from, to)
    const stream = source.clone(doc.context) as PDFRawStream
    stream.dict.set(key('Matrix'), doc.context.obj(MATRIX[asTurn(angle + to.turn - from.turn)]))
    const copy = dict.clone(doc.context)
    copy.set(key('Rect'), doc.context.obj([rect.x, rect.y, rect.x + rect.w, rect.y + rect.h]))
    copy.set(key('P'), target.ref)
    copy.set(key('NM'), PDFString.of(newName(filled ? FILL_MARK : 'studio-')))
    copy.set(key('AP'), doc.context.obj({ N: doc.context.register(stream) }))
    copy.delete(key('Popup'))
    target.node.addAnnot(doc.context.register(copy))
  }
}

// Draws an annotation's appearance into the page, where a viewer would have drawn it.
function burn(page: PDFPage, dict: PDFDict, stream: PDFRawStream): void {
  const [a, b, c, d, e, f] = matrixOf(stream)
  const [x0, y0, x1, y1] = numbers(stream.dict.lookup(key('BBox')))
  const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  const left = Math.min(...corners.map((p) => p[0]))
  const bottom = Math.min(...corners.map((p) => p[1]))
  const width = Math.max(...corners.map((p) => p[0])) - left || 1
  const height = Math.max(...corners.map((p) => p[1])) - bottom || 1
  const rect = rectOf(dict)
  const sx = rect.w / width
  const sy = rect.h / height
  const name = page.node.newXObject('StudioFill', dict.lookup(key('AP'), PDFDict).get(key('N')) as PDFRef)
  page.pushOperators(
    PDFOperator.of(PDFOperatorNames.PushGraphicsState),
    PDFOperator.of(PDFOperatorNames.ConcatTransformationMatrix, [
      PDFNumber.of(sx),
      PDFNumber.of(0),
      PDFNumber.of(0),
      PDFNumber.of(sy),
      PDFNumber.of(rect.x - left * sx),
      PDFNumber.of(rect.y - bottom * sy)
    ]),
    PDFOperator.of(PDFOperatorNames.DrawObject, [name]),
    PDFOperator.of(PDFOperatorNames.PopGraphicsState)
  )
}

// Everything Fill & sign put on the pages becomes part of them.
export function flattenFill(doc: PDFDocument): void {
  let count = 0
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    const mine = annots.asArray().flatMap((ref) => {
      if (!(ref instanceof PDFRef)) return []
      const dict = doc.context.lookup(ref)
      if (!(dict instanceof PDFDict)) return []
      const name = dict.lookup(key('NM'))
      const text = name instanceof PDFString || name instanceof PDFHexString ? name.decodeText() : ''
      const stream = appearanceOf(doc, dict)
      return text.startsWith(FILL_MARK) && stream ? [{ ref, dict, stream }] : []
    })
    if (!mine.length) continue
    // The page's own drawing is fenced off, so it cannot shift what is added.
    page.node.normalize()
    page.node.wrapContentStreams(
      doc.context.register(doc.context.contentStream([PDFOperator.of(PDFOperatorNames.PushGraphicsState)])),
      doc.context.register(doc.context.contentStream([PDFOperator.of(PDFOperatorNames.PopGraphicsState)]))
    )
    for (const { dict, stream } of mine) burn(page, dict, stream)
    remove(annots, new Set(mine.map((m) => m.ref)))
    count += mine.length
  }
  if (!count) throw new Error('There is nothing from Fill & sign to make permanent.')
}
