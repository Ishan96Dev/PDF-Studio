// Worker-side helpers on pdf-lib pages: content, boxes and unused objects.
import {
  decodePDFRawStream,
  PDFArray,
  PDFContentStream,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObject,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFPage
} from '@cantoo/pdf-lib'
import type { PdfRect } from '../overlay'
import { parseContent } from './content'

export const name = (value: string): PDFName => PDFName.of(value)

export const toBytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 255)

// TextDecoder's latin1 is really windows-1252, which changes some bytes.
export function byteString(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return out
}

// A stream's bytes unpacked, or undefined if they cannot be.
export function streamBytes(stream: PDFObject | undefined): Uint8Array | undefined {
  try {
    if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode()
    if (stream instanceof PDFContentStream) return stream.getUnencodedContents()
  } catch (error) {
    console.error(error)
  }
  return undefined
}

export function pageContent(page: PDFPage): string {
  const entry = page.node.Contents()
  const streams = entry instanceof PDFArray ? entry.asArray().map((ref) => page.doc.context.lookup(ref)) : [entry]
  return streams
    .filter((s) => s !== undefined)
    .map((stream) => {
      const bytes = streamBytes(stream)
      if (!bytes) throw new Error('This page is written in a way that cannot be changed safely.')
      return byteString(bytes)
    })
    .join('\n')
}

export function setPageContent(page: PDFPage, content: string): void {
  const { context } = page.doc
  page.node.set(name('Contents'), context.register(context.flateStream(toBytes(content))))
}

// The page's own copy of its resources and one group of them, so that changing
// them leaves other pages alone.
export function ownResources(page: PDFPage, group: string): PDFDict {
  const { context } = page.doc
  const shared = page.node.Resources()
  const resources = shared ? shared.clone(context) : context.obj({})
  page.node.set(name('Resources'), resources)
  const old = resources.lookup(name(group))
  const own = old instanceof PDFDict ? old.clone(context) : context.obj({})
  resources.set(name(group), own)
  return own
}

// A name may be written with any of its characters as #xx.
export const decodedName = (written: string): string =>
  written.replace(/#([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))

// Keeps in a resource dictionary only what the content names. `unread` is told of
// a form or pattern whose own list could not be cut down.
function pruned(
  doc: PDFDocument,
  resources: PDFDict,
  content: string,
  seen: Set<PDFObject>,
  unread: () => void
): PDFDict {
  const used = new Set<string>()
  const xobjects = resources.lookup(name('XObject'))
  const note = (text: string): void => {
    for (const op of parseContent(text)) {
      for (const arg of op.args) {
        for (const found of arg.match(/\/[^\0\t\n\f\r ()<>[\]{}/%]+/g) ?? []) {
          const written = decodedName(found.slice(1))
          if (used.has(written)) continue
          used.add(written)
          // A form with no list of its own draws with names from this one.
          const form = xobjects instanceof PDFDict ? xobjects.lookup(name(found.slice(1))) : undefined
          if (form instanceof PDFStream && !form.dict.has(name('Resources'))) {
            if (form.dict.lookup(name('Subtype')) !== name('Form')) continue
            const bytes = streamBytes(form)
            if (bytes) note(byteString(bytes))
          }
        }
      }
    }
  }
  note(content)
  const out = resources.clone(doc.context)
  for (const group of ['XObject', 'Font', 'Pattern', 'Properties', 'Shading', 'ExtGState']) {
    const all = out.lookup(name(group))
    if (!(all instanceof PDFDict)) continue
    const keep = doc.context.obj({})
    for (const [key, value] of all.entries()) {
      if (!used.has(key.decodeText())) continue
      keep.set(key, value)
      const object = doc.context.lookup(value)
      if (object instanceof PDFStream && !seen.has(object)) {
        seen.add(object)
        const inner = object.dict.lookup(name('Resources'))
        const bytes = inner instanceof PDFDict ? streamBytes(object) : undefined
        if (!(inner instanceof PDFDict)) continue
        if (!bytes) unread()
        else object.dict.set(name('Resources'), pruned(doc, inner, byteString(bytes), seen, unread))
      }
    }
    out.set(name(group), keep)
  }
  return out
}

// What marked content and the structure tree say in place of the drawn text.
export const SPOKEN = ['ActualText', 'Alt', 'E', 'T']

// Everything a list of resources can draw that may hold words or pictures,
// through the lists of the forms in it. Fonts are left out, as pages share them as
// a matter of course, all but Type 3, whose letters are drawings of their own.
export function drawnFrom(resources: PDFObject | undefined, found: Set<PDFObject> = new Set()): Set<PDFObject> {
  if (!(resources instanceof PDFDict)) return found
  const take = (object: PDFObject | undefined): void => {
    if (!object || found.has(object)) return
    found.add(object)
    if (object instanceof PDFStream) drawnFrom(object.dict.lookup(name('Resources')), found)
  }
  const each = (group: string, visit: (object: PDFObject | undefined) => void): void => {
    const all = resources.lookup(name(group))
    if (all instanceof PDFDict) for (const key of all.keys()) visit(all.lookup(key))
  }
  for (const group of ['XObject', 'Pattern', 'Properties']) each(group, take)
  // The picture a graphics state uses as its soft mask.
  each('ExtGState', (state) => {
    const mask = state instanceof PDFDict ? state.lookup(name('SMask')) : undefined
    if (mask instanceof PDFDict) take(mask.lookup(name('G')))
  })
  each('Font', (font) => {
    if (!(font instanceof PDFDict) || font.lookup(name('Subtype')) !== name('Type3')) return
    const letters = font.lookup(name('CharProcs'))
    if (letters instanceof PDFDict) for (const key of letters.keys()) take(letters.lookup(key))
    drawnFrom(font.lookup(name('Resources')), found)
  })
  return found
}

// Takes out of a page's lists of pictures and fonts what it does not draw.
// False if the page, or a form it draws, could not be read.
export function trimResources(page: PDFPage): boolean {
  const resources = page.node.Resources()
  if (!resources) return true
  let read = true
  try {
    const kept = pruned(page.doc, resources, pageContent(page), new Set(), () => (read = false))
    page.node.set(name('Resources'), kept)
  } catch (error) {
    // Content that cannot be read keeps everything.
    console.warn(error)
    return false
  }
  return read
}

// Takes from a page everything but what it draws, before it is copied elsewhere:
// a link or a shared list of resources would carry other pages' content along.
export function bare(page: PDFPage): void {
  const keys = ['Annots', 'B', 'AA', 'Metadata', 'PieceInfo', 'Thumb', 'StructParents', 'ID', 'PZ', 'AF', 'Tabs', 'LastModified']
  const resources = page.node.Resources()
  const unread = (): never => {
    throw new Error('This page is written in a way that cannot be changed safely.')
  }
  if (resources) page.node.set(name('Resources'), pruned(page.doc, resources, pageContent(page), new Set(), unread))
  for (const key of keys) page.node.delete(name(key))
}

// Deletes whatever nothing in the document points to any more.
export function collectGarbage(doc: PDFDocument): void {
  const { context } = doc
  const reached = new Set<PDFRef>()
  const stack: (PDFObject | undefined)[] = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.Encrypt]
  while (stack.length) {
    const object = stack.pop()
    if (object instanceof PDFRef) {
      if (reached.has(object)) continue
      reached.add(object)
      stack.push(context.lookup(object))
    } else if (object instanceof PDFDict) stack.push(...object.values())
    else if (object instanceof PDFArray) stack.push(...object.asArray())
    else if (object instanceof PDFStream) stack.push(...object.dict.values())
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref)
}

// The part of the page a reader shows, and how it is turned.
export function pageBox(page: PDFPage): PdfRect & { rotation: number } {
  const { x, y, width, height } = page.getCropBox()
  return { x, y, w: width, h: height, rotation: ((page.getRotation().angle % 360) + 360) % 360 }
}

// From a place on the page as shown (from its bottom left) to the file's own.
export function fromShown(box: PdfRect & { rotation: number }, u: number, v: number): [number, number] {
  const { x, y, w, h, rotation } = box
  if (rotation === 90) return [x + w - v, y + u]
  if (rotation === 180) return [x + w - u, y + h - v]
  if (rotation === 270) return [x + v, y + h - u]
  return [x + u, y + v]
}

// Where to draw so that something fills `rect` and reads upright on screen.
export function upright(rect: PdfRect, rotation: number): { x: number; y: number; width: number; height: number } {
  const { x, y, w, h } = rect
  if (rotation === 90) return { x: x + w, y, width: h, height: w }
  if (rotation === 180) return { x: x + w, y: y + h, width: w, height: h }
  if (rotation === 270) return { x, y: y + h, width: h, height: w }
  return { x, y, width: w, height: h }
}
