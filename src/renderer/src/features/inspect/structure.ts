// What a file holds besides what its pages show: metadata, fonts and what a
// screen reader needs. Read with pdf-lib, in the worker. No DOM.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  PDFBool,
  type PDFObject
} from '@cantoo/pdf-lib'
import { openPdf, readSecurity } from '../../edit/pdf'
import type { PdfRect } from '../overlay'

export type FindingGroup = 'hidden' | 'metadata' | 'fonts' | 'accessibility'

export type Finding = {
  id: string
  group: FindingGroup
  severity: 'problem' | 'warning' | 'note'
  title: string
  // What it is, why it matters and what to do.
  detail: string
  page?: number
  rects?: PdfRect[]
}

const name = (n: string): PDFName => PDFName.of(n)

const dict = (value: unknown): PDFDict | undefined => (value instanceof PDFDict ? value : undefined)
const array = (value: unknown): PDFArray | undefined => (value instanceof PDFArray ? value : undefined)
const text = (value: unknown): string =>
  value instanceof PDFString || value instanceof PDFHexString ? value.decodeText().trim() : ''
const nameOf = (value: unknown): string => (value instanceof PDFName ? value.decodeText() : '')

const child = (parent: PDFDict | undefined, key: string): PDFObject | undefined => parent?.lookup(name(key))

// "a, b, c and 4 more"
export const listed = (items: string[], most = 6): string =>
  items.length > most ? `${items.slice(0, most).join(', ')} and ${items.length - most} more` : items.join(', ')

const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`

// The entries of a name tree, its branches included.
function treeSize(node: PDFDict | undefined, depth = 0): number {
  if (!node || depth > 20) return 0
  const names = array(child(node, 'Names'))
  const kids = array(child(node, 'Kids'))
  let total = names ? names.size() / 2 : 0
  for (let i = 0; i < (kids?.size() ?? 0); i++) total += treeSize(dict(kids!.lookup(i)), depth + 1)
  return total
}

const STANDARD = /^(Times-(Roman|Bold|Italic|BoldItalic)|(Helvetica|Courier)(-(Bold|Oblique|BoldOblique))?|Symbol|ZapfDingbats)$/

// The fonts the pages use that are not inside the file, with the first page of each.
function fontsNotEmbedded(doc: PDFDocument): Map<string, number> {
  const missing = new Map<string, number>()
  const seen = new Set<PDFDict>()
  const visit = (resources: PDFDict | undefined, page: number): void => {
    if (!resources || seen.has(resources)) return
    seen.add(resources)
    const fonts = dict(child(resources, 'Font'))
    for (const key of fonts?.keys() ?? []) {
      const font = dict(fonts!.lookup(key))
      // A Type3 font is drawn by the file itself.
      if (!font || nameOf(child(font, 'Subtype')) === 'Type3') continue
      const described =
        nameOf(child(font, 'Subtype')) === 'Type0' ? dict(array(child(font, 'DescendantFonts'))?.lookup(0)) : font
      const descriptor = dict(child(described, 'FontDescriptor'))
      if (['FontFile', 'FontFile2', 'FontFile3'].some((k) => descriptor?.has(name(k)))) continue
      const base = nameOf(child(font, 'BaseFont')) || 'unnamed font'
      if (!missing.has(base)) missing.set(base, page)
    }
    const xobjects = dict(child(resources, 'XObject'))
    for (const key of xobjects?.keys() ?? []) {
      const form = xobjects!.lookup(key) as unknown as { dict?: PDFDict }
      if (form?.dict) visit(dict(child(form.dict, 'Resources')), page)
    }
  }
  doc.getPages().forEach((page, i) => visit(page.node.Resources(), i + 1))
  return missing
}

// Pictures in the structure tree with nothing to read aloud in their place.
function figuresWithoutAlt(root: PDFDict): number {
  let found = 0
  const seen = new Set<PDFDict>()
  const stack: unknown[] = [child(root, 'K')]
  while (stack.length && seen.size < 100_000) {
    const node = stack.pop()
    if (node instanceof PDFArray) {
      for (let i = 0; i < node.size(); i++) stack.push(node.lookup(i))
    } else if (node instanceof PDFDict && !seen.has(node)) {
      seen.add(node)
      if (nameOf(child(node, 'S')) === 'Figure' && !text(child(node, 'Alt')) && !text(child(node, 'ActualText'))) found++
      stack.push(child(node, 'K'))
    }
  }
  return found
}

// How many saved versions the bytes hold.
function versions(bytes: Uint8Array): number {
  const raw = new TextDecoder('latin1').decode(bytes)
  const ends = raw.split('%%EOF').length - 1
  // A file laid out for the web has two ends and one version.
  return raw.slice(0, 2048).includes('/Linearized') ? ends - 1 : ends
}

const INFO = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']

export async function checkStructure(bytes: Uint8Array, password?: string): Promise<Finding[]> {
  const security = await readSecurity(bytes)
  const doc = await openPdf(bytes, password)
  const { catalog, context } = doc
  const pages = doc.getPages()
  const found: Finding[] = []
  const add = (finding: Finding): void => void found.push(finding)

  // Leftover information.
  const info = dict(context.trailerInfo.Info && context.lookup(context.trailerInfo.Info))
  const entries = INFO.map((key) => [key, text(child(info, key))] as const).filter(([, value]) => value)
  if (entries.length) {
    add({
      id: 'info',
      group: 'metadata',
      severity: entries.some(([k]) => k === 'Author' || k === 'Subject' || k === 'Keywords') ? 'warning' : 'note',
      title: 'Document information is filled in',
      detail:
        `Anyone with the file can read this. ${entries.map(([k, v]) => `${k}: ${v.slice(0, 120)}`).join('; ')}. ` +
        'Remove metadata (in Protect) before sharing if any of it is private.'
    })
  }
  if (catalog.has(name('Metadata'))) {
    add({
      id: 'xmp',
      group: 'metadata',
      severity: 'note',
      title: 'Embedded XMP metadata',
      detail:
        'The file carries a second, XML copy of its details, which can name the author, software and editing history. Removing metadata in Protect clears it.'
    })
  }
  const names = dict(child(catalog, 'Names'))
  const attachments = treeSize(dict(child(names, 'EmbeddedFiles')))
  if (attachments) {
    add({
      id: 'attachments',
      group: 'metadata',
      severity: 'warning',
      title: `${count(attachments, 'attached file')} inside`,
      detail:
        'Whole files travel inside this PDF and are easy to overlook. Open the Attachments panel in Read to see them before sharing.'
    })
  }
  const opening = dict(child(catalog, 'OpenAction'))
  if (treeSize(dict(child(names, 'JavaScript'))) || nameOf(child(opening, 'S')) === 'JavaScript') {
    add({
      id: 'javascript',
      group: 'metadata',
      severity: 'warning',
      title: 'Contains scripts',
      detail:
        'The file asks a reader to run JavaScript. PDF Studio does not run it, but other readers may. Be wary if you did not expect it.'
    })
  }
  const authors = new Set<string>()
  let comments = 0
  let untabbed = 0
  let unlabelled = 0
  pages.forEach((page) => {
    const annots = page.node.Annots()
    if (annots?.size() && nameOf(child(page.node, 'Tabs')) !== 'S') untabbed++
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const annot = dict(annots!.lookup(i))
      const kind = nameOf(child(annot, 'Subtype'))
      if (kind === 'Widget') {
        const field = annot!.has(name('TU')) ? annot : dict(child(annot, 'Parent'))
        if (!text(child(annot, 'TU')) && !text(child(field, 'TU'))) unlabelled++
      } else if (kind && kind !== 'Link' && kind !== 'Popup') {
        comments++
        const author = text(child(annot, 'T'))
        if (author) authors.add(author)
      }
    }
  })
  if (comments) {
    add({
      id: 'comments',
      group: 'metadata',
      severity: 'warning',
      title: `${count(comments, 'comment or mark')} in the file`,
      detail:
        `Comments, highlights and stamps go with the file${authors.size ? `, signed with: ${listed([...authors])}` : ''}. ` +
        'Delete the ones that were only meant for you before sharing.'
    })
  }
  const layers = array(child(dict(child(dict(child(catalog, 'OCProperties')), 'D')), 'OFF'))
  if (layers?.size()) {
    add({
      id: 'layers',
      group: 'metadata',
      severity: 'warning',
      title: `${count(layers.size(), 'layer')} switched off`,
      detail:
        'Content on a hidden layer does not show but is still in the file, and any reader can switch it on. Check the Layers panel in Read.'
    })
  }
  if (versions(bytes) > 1) {
    add({
      id: 'revisions',
      group: 'metadata',
      severity: 'warning',
      title: 'Earlier versions are still inside',
      detail:
        'The file was saved by adding changes to the end, so text that was deleted or replaced can be recovered. Saving a copy from PDF Studio after an edit rewrites the file.'
    })
  }

  // Fonts.
  const missing = [...fontsNotEmbedded(doc)]
  const standard = missing.filter(([font]) => STANDARD.test(font))
  const other = missing.filter(([font]) => !STANDARD.test(font))
  if (other.length) {
    add({
      id: 'fonts-missing',
      group: 'fonts',
      severity: 'problem',
      title: `${count(other.length, 'font')} not embedded`,
      detail:
        `${listed(other.map(([font]) => font))}. The file relies on the reader's computer having these. Where it does not, ` +
        'a substitute is used and text may shift, overlap or show the wrong characters. Export again from the source with fonts embedded.',
      page: other[0][1]
    })
  }
  if (standard.length) {
    add({
      id: 'fonts-standard',
      group: 'fonts',
      severity: 'note',
      title: 'Standard fonts are not embedded',
      detail:
        `${listed(standard.map(([font]) => font))}. Nearly every reader has a stand-in for these, so they usually look right, ` +
        'but archive formats such as PDF/A require them to be embedded.',
      page: standard[0][1]
    })
  }

  // Accessibility.
  const marked = child(dict(child(catalog, 'MarkInfo')), 'Marked') === PDFBool.True
  const tree = dict(child(catalog, 'StructTreeRoot'))
  if (!marked || !tree) {
    add({
      id: 'untagged',
      group: 'accessibility',
      severity: 'problem',
      title: 'The document is not tagged',
      detail:
        'There are no tags saying which text is a heading, a list or a table, or in what order to read it. Screen readers must guess. Turn on "tagged PDF" when exporting from the source.'
    })
  } else {
    const silent = figuresWithoutAlt(tree)
    if (silent) {
      add({
        id: 'alt',
        group: 'accessibility',
        severity: 'problem',
        title: `${count(silent, 'picture')} without alternative text`,
        detail: 'Someone who cannot see these pictures is told nothing about them. Add alternative text in the source document.'
      })
    }
  }
  if (!text(child(catalog, 'Lang'))) {
    add({
      id: 'language',
      group: 'accessibility',
      severity: 'warning',
      title: 'No document language',
      detail: 'Without a language, a screen reader may read the text with the wrong pronunciation. Set it in the source document.'
    })
  }
  const shows = child(dict(child(catalog, 'ViewerPreferences')), 'DisplayDocTitle') === PDFBool.True
  if (!text(child(info, 'Title')) || !shows) {
    add({
      id: 'title',
      group: 'accessibility',
      severity: 'note',
      title: text(child(info, 'Title')) ? 'The title is not shown in the window' : 'No document title',
      detail:
        'Readers announce a document by its title. Without one, or without "show document title" set, they fall back to the file name.'
    })
  }
  if (unlabelled) {
    add({
      id: 'fields',
      group: 'accessibility',
      severity: 'warning',
      title: `${count(unlabelled, 'form field')} without a description`,
      detail: 'A screen reader cannot say what to type into a field that has no tooltip. Add descriptions where the form is made.'
    })
  }
  if (untabbed && marked) {
    add({
      id: 'tabs',
      group: 'accessibility',
      severity: 'note',
      title: 'Tab order does not follow the structure',
      detail: `On ${count(untabbed, 'page')} with links or fields, the Tab key may jump about rather than follow the reading order.`
    })
  }
  if (pages.length >= 20 && !catalog.has(name('Outlines'))) {
    add({
      id: 'bookmarks',
      group: 'accessibility',
      severity: 'note',
      title: 'A long document with no bookmarks',
      detail: `Bookmarks let readers move around ${pages.length} pages without scrolling through them all.`
    })
  }
  if (security && !(security.permissions & (1 << 9))) {
    add({
      id: 'locked-out',
      group: 'accessibility',
      severity: 'problem',
      title: 'Protection blocks assistive technology',
      detail: 'The permissions of this file do not let screen readers take its text. Change the protection to allow accessibility.'
    })
  }
  return found
}
