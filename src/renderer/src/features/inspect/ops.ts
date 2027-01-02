// Work of the inspect area done in the edit worker: no React, no DOM.
import {
  beginText,
  endText,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  StandardFonts,
  TextRenderingMode,
  type PDFFont,
  type PDFPage
} from '@cantoo/pdf-lib'
import type { FeatureOps } from '../../edit/types'
import { compareWords } from './compare'
import { checkStructure } from './structure'
import type { PdfWord, Word } from './words'

// A page that is a picture: its size in points and the words read in it.
export type ScanPage = { image: Uint8Array; width: number; height: number; words: PdfWord[] }

// Text that is not seen but can be found, selected and read aloud.
async function writer(doc: PDFDocument): Promise<(page: PDFPage, words: PdfWord[]) => void> {
  const font: PDFFont = await doc.embedFont(StandardFonts.Helvetica)
  const known = new Set(font.getCharacterSet())
  return (page, words) => {
    if (!words.length) return
    const key = page.node.newFontDictionary('OCR', font.ref)
    for (const word of words) {
      // Ligatures are spelt out; what the font cannot write is left out.
      const written = [...word.text.normalize('NFKC')].filter((c) => known.has(c.codePointAt(0)!)).join('')
      const natural = written && font.widthOfTextAtSize(written, word.size)
      if (!natural || !(word.width > 0)) continue
      const turn = (word.angle * Math.PI) / 180
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
      page.pushOperators(
        pushGraphicsState(),
        beginText(),
        setFontAndSize(key, word.size),
        setTextRenderingMode(TextRenderingMode.Invisible),
        setCharacterSqueeze((100 * word.width) / natural),
        setTextMatrix(cos, sin, -sin, cos, word.x, word.y),
        showText(font.encodeText(written)),
        endText(),
        popGraphicsState()
      )
    }
  }
}

const isPng = (bytes: Uint8Array): boolean => bytes[0] === 0x89 && bytes[1] === 0x50

async function drawScan(page: PDFPage, scan: ScanPage): Promise<void> {
  const image = isPng(scan.image) ? await page.doc.embedPng(scan.image) : await page.doc.embedJpg(scan.image)
  page.drawImage(image, { x: 0, y: 0, width: scan.width, height: scan.height })
}

// Objects nothing leads to any more, which saving would otherwise keep.
function dropUnreachable(doc: PDFDocument): void {
  const { context } = doc
  const reached = new Set<PDFRef>()
  const stack: unknown[] = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.Encrypt]
  while (stack.length) {
    const value = stack.pop()
    if (value instanceof PDFRef) {
      if (reached.has(value)) continue
      reached.add(value)
      stack.push(context.lookup(value))
    } else if (value instanceof PDFDict) stack.push(...value.values())
    else if (value instanceof PDFArray) stack.push(...value.asArray())
    else if (value instanceof PDFStream) stack.push(value.dict)
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref)
}

// Everything that drew or lay over the old page.
const OLD = ['Contents', 'Annots', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'Rotate', 'UserUnit', 'Group', 'Thumb']

const pageAt = (doc: PDFDocument, number: number): PDFPage => {
  if (!Number.isInteger(number) || number < 1 || number > doc.getPageCount()) throw new Error('There is no such page.')
  return doc.getPage(number - 1)
}

export const inspectOps: FeatureOps = {
  edits: {
    'inspect.addTextLayer': async (doc, op: { pages: { page: number; words: PdfWord[] }[] }, { progress }) => {
      const write = await writer(doc)
      op.pages.forEach(({ page, words }, i) => {
        write(pageAt(doc, page), words)
        progress(i + 1, op.pages.length)
      })
    },

    // The page object is kept, so that bookmarks and links still lead to it.
    'inspect.rebuildPages': async (doc, op: { pages: (ScanPage & { page: number })[] }, { progress }) => {
      const write = await writer(doc)
      for (const [i, scan] of op.pages.entries()) {
        const page = pageAt(doc, scan.page)
        for (const key of OLD) page.node.delete(PDFName.of(key))
        page.node.set(PDFName.of('Resources'), doc.context.obj({}))
        page.node.set(PDFName.of('MediaBox'), doc.context.obj([0, 0, scan.width, scan.height]))
        await drawScan(page, scan)
        write(page, scan.words)
        progress(i + 1, op.pages.length)
      }
      await doc.flush()
      dropUnreachable(doc)
    }
  },
  tasks: {
    'inspect.buildScan': async ({ pages }: { pages: ScanPage[] }, { progress }) => {
      if (!pages.length) throw new Error('Add at least one picture.')
      const doc = await PDFDocument.create()
      const write = await writer(doc)
      for (const [i, scan] of pages.entries()) {
        const page = doc.addPage([scan.width, scan.height])
        await drawScan(page, scan)
        write(page, scan.words)
        progress(i + 1, pages.length)
      }
      return doc.save()
    },
    'inspect.compare': ({ left, right }: { left: Word[][]; right: Word[][] }) => compareWords(left, right),
    'inspect.structure': ({ bytes, password }: { bytes: Uint8Array; password?: string }) =>
      checkStructure(bytes, password)
  }
}
