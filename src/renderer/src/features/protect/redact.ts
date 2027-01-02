// Builds the redacted document: a new one, holding only what is to be kept.
// Pages with something to hide arrive as pictures of themselves, already filled.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFObject,
  PDFOperator,
  PDFOperatorNames,
  PDFNumber,
  PDFStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
  type PDFFont,
  type PDFPage
} from '@cantoo/pdf-lib'
import { openPdf, readSecurity, savePdf } from '../../edit/pdf'
import type { OpContext, Snapshot } from '../../edit/types'
import { parseContent, shownStrings } from './content'
import { bare, byteString, name, streamBytes } from './pdfpage'
import { occurrences, telling } from './pagetext'

// A word read from the picture, in points from the bottom left of the page as shown.
export type Word = { text: string; x: number; y: number; w: number; h: number }

export type Rebuilt = { page: number; width: number; height: number; image: Uint8Array; words: Word[] }

export type RedactArgs = {
  bytes: Uint8Array
  password?: string
  owner?: string
  pages: Rebuilt[]
  strings: string[]
}

// Invisible text over the picture, so that it can still be found and selected.
function hiddenText(page: PDFPage, font: PDFFont, words: Word[]): void {
  page.pushOperators(
    pushGraphicsState(),
    PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)])
  )
  for (const { text, x, y, w, h } of words) {
    // Only what the standard font can write.
    const safe = [...text].filter((c) => /[\x20-\x7e\xa0-\xff]/.test(c)).join('')
    if (!safe.trim() || w <= 0 || h <= 0) continue
    const size = Math.min(h, (h * w) / font.widthOfTextAtSize(safe, h))
    page.drawText(safe, { x, y: y + h * 0.2, size, font })
  }
  page.pushOperators(popGraphicsState())
}

export async function redact(args: RedactArgs, { progress }: OpContext): Promise<Snapshot> {
  const { bytes, password, owner, pages, strings } = args
  const security = await readSecurity(bytes)
  const source = await openPdf(bytes, password)
  const rebuilt = new Map(pages.map((p) => [p.page, p]))
  const kept = source.getPages().flatMap((page, i) => (rebuilt.has(i + 1) ? [] : [{ page, i }]))
  for (const { page } of kept) bare(page)

  const out = await PDFDocument.create({ updateMetadata: false })
  const font = await out.embedFont(StandardFonts.Helvetica)
  const copies = await out.copyPages(source, kept.map((k) => k.i))
  const total = source.getPageCount()
  for (let i = 0; i < total; i++) {
    const picture = rebuilt.get(i + 1)
    if (picture) {
      const { width, height, image, words } = picture
      const page = out.addPage([width, height])
      const embedded = image[0] === 0x89 ? await out.embedPng(image) : await out.embedJpg(image)
      page.drawImage(embedded, { x: 0, y: 0, width, height })
      hiddenText(page, font, words)
    } else out.addPage(copies.shift()!)
    progress(i + 1, total)
  }

  const saved = await savePdf(out, security && { ref: null, permissions: security.permissions }, password, owner)
  const left = await findLeft(saved, strings, password)
  if (left.length) {
    throw new Error(`Not saved: “${left[0]}” would still be in the file. Mark every place it appears and try again.`)
  }
  return { bytes: saved, password: security ? password : undefined, owner: security ? owner : undefined }
}

// Every string the file holds that is meant for reading, not drawing numbers.
async function readable(bytes: Uint8Array, password?: string): Promise<string[]> {
  const doc = await openPdf(bytes, password)
  const found: string[] = []
  const visit = (object: PDFObject | undefined): void => {
    if (object instanceof PDFString || object instanceof PDFHexString) found.push(object.decodeText())
    else if (object instanceof PDFDict) for (const [, value] of object.entries()) visit(value)
    else if (object instanceof PDFArray) for (const value of object.asArray()) visit(value)
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFStream)) {
      visit(object)
      continue
    }
    visit(object.dict)
    const subtype = object.dict.lookup(name('Subtype'))
    const type = object.dict.lookup(name('Type'))
    // Pictures and font programs hold no text to search.
    if (subtype === PDFName.of('Image') || object.dict.has(name('Length1'))) continue
    const data = streamBytes(object)
    if (!data) continue
    const text = byteString(data)
    if (type === PDFName.of('Metadata') || type === PDFName.of('EmbeddedFile')) {
      found.push(new TextDecoder().decode(data), new TextDecoder('utf-16be').decode(data))
    } else if (/\bB[T]\b/.test(text)) {
      // The text of one page or form, run together as it is drawn.
      found.push(parseContent(text).filter((op) => /^(Tj|TJ|'|")$/.test(op.name)).map((op) => shownStrings(op).join('')).join(' '))
    }
  }
  return found
}

// The redacted strings that can still be read in the file.
export async function findLeft(bytes: Uint8Array, strings: string[], password?: string): Promise<string[]> {
  const all = (await readable(bytes, password)).join('\n')
  return telling(strings).filter((s) => occurrences(all, s).length > 0)
}
