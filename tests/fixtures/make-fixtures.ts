// Test documents, generated on demand. All names and text are invented.
import {
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  PDFString,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
  type PDFRef
} from '@cantoo/pdf-lib'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'

export const LOCKED_PASSWORD = 'studio'

const A4: [number, number] = [595, 842]
const ink = rgb(0.13, 0.13, 0.12)
const muted = rgb(0.45, 0.44, 0.41)

const SECTIONS: [title: string, lines: string[]][] = [
  [
    'Parties and premises',
    [
      'This agreement is made between Marigold Property Trust (the landlord)',
      'and Rowan Vale (the tenant) for the flat at 14 Harbour Lane, Fenwick.',
      'The premises are let unfurnished, for use as a private home only.'
    ]
  ],
  [
    'Term and rent',
    [
      'The term is twelve months, beginning on 1 March 2027.',
      'Rent is 1,150 a month, payable in advance on the first working day.',
      'A deposit of 1,325 is held in a protected scheme until the term ends.'
    ]
  ],
  [
    'Tenant obligations',
    [
      'The tenant keeps the premises clean and reports damage without delay.',
      'No structural change is made without written consent.',
      'Quiet hours are from eleven in the evening to seven in the morning.'
    ]
  ],
  [
    'Landlord obligations',
    [
      'The landlord maintains the roof, walls, heating and water supply.',
      'Access needs at least one day of notice, except in an emergency.',
      'Repairs to heating are started within two working days.'
    ]
  ],
  [
    'Ending the lease',
    [
      'Either side may end the lease with two months of written notice',
      'after the first six months. The keys are returned on the last day,',
      'and the deposit is repaid within ten days, less agreed deductions.'
    ]
  ],
  ['Signatures', ['Both parties confirm they have read and accept this agreement.']]
]

function writePage(page: PDFPage, font: PDFFont, bold: PDFFont, index: number): void {
  const [title, lines] = SECTIONS[index]
  page.drawText('Residential Lease Agreement', { x: 64, y: 764, size: 22, font: bold, color: ink })
  page.drawText('Marigold Property Trust  |  14 Harbour Lane, Fenwick', { x: 64, y: 742, size: 10, font, color: muted })
  page.drawRectangle({ x: 64, y: 728, width: 467, height: 1.5, color: rgb(0.76, 0.25, 0.18) })
  page.drawText(`${index + 1}. ${title}`, { x: 64, y: 690, size: 15, font: bold, color: ink })
  lines.forEach((line, i) => page.drawText(line, { x: 64, y: 662 - i * 20, size: 11.5, font, color: ink }))
  page.drawText(`Page ${index + 1} of ${SECTIONS.length}`, { x: 272, y: 40, size: 9, font, color: muted })
}

function addOutline(doc: PDFDocument): void {
  const { context } = doc
  const root = context.nextRef()
  const refs: PDFRef[] = SECTIONS.map(() => context.nextRef())
  refs.forEach((ref, i) => {
    context.assign(
      ref,
      context.obj({
        Title: PDFString.of(SECTIONS[i][0]),
        Parent: root,
        Dest: [doc.getPage(i).ref, 'Fit'],
        ...(i > 0 && { Prev: refs[i - 1] }),
        ...(i < refs.length - 1 && { Next: refs[i + 1] })
      })
    )
  })
  context.assign(root, context.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }))
  doc.catalog.set(PDFName.of('Outlines'), root)
}

// Two layers, each a line of text on the first page.
function addLayers(doc: PDFDocument, font: PDFFont): void {
  const { context } = doc
  const page = doc.getPage(0)
  const layers = ['Draft stamp', 'Office notes'].map((name) =>
    context.register(context.obj({ Type: 'OCG', Name: PDFString.of(name) }))
  )
  doc.catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: layers, D: { Order: layers, ON: layers } }))
  const resources = page.node.normalizedEntries().Resources
  resources.set(PDFName.of('Properties'), context.obj({ L0: layers[0], L1: layers[1] }))
  const text = ['DRAFT FOR SIGNATURE', 'Office copy: keys held at reception']
  text.forEach((line, i) => {
    page.pushOperators(...markedContent(`L${i}`))
    page.drawText(line, { x: 64, y: 560 - i * 20, size: 11, font, color: muted })
    page.pushOperators(endMarked())
  })
}

const markedContent = (name: string) => [
  PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [PDFName.of('OC'), PDFName.of(name)])
]
const endMarked = () => PDFOperator.of(PDFOperatorNames.EndMarkedContent)

function addForm(doc: PDFDocument, font: PDFFont): void {
  const form = doc.getForm()
  const page = doc.getPage(SECTIONS.length - 1)
  const labels = ['Tenant name', 'Date of signature']
  labels.forEach((label, i) => {
    const y = 590 - i * 56
    page.drawText(label, { x: 64, y: y + 26, size: 10, font, color: muted })
    form.createTextField(label).addToPage(page, { x: 64, y, width: 260, height: 22 })
  })
  page.drawText('I have received the keys', { x: 88, y: 482, size: 11, font, color: ink })
  form.createCheckBox('Keys received').addToPage(page, { x: 64, y: 478, width: 16, height: 16 })
}

async function save(dir: string, name: string, bytes: Uint8Array | string): Promise<string> {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  return path
}

async function lease(dir: string, name = 'sample-lease.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  doc.setTitle('Residential Lease Agreement')
  doc.setAuthor('Marigold Property Trust')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  SECTIONS.forEach((_, i) => writePage(doc.addPage(A4), font, bold, i))
  addOutline(doc)
  addLayers(doc, font)
  addForm(doc, font)
  await doc.attach(Buffer.from('Inventory: two keys, one meter card.\n'), 'inventory.txt', { mimeType: 'text/plain' })
  return save(dir, name, await doc.save())
}

async function locked(dir: string, name = 'locked.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage(A4).drawText('Confidential annex to the lease.', { x: 64, y: 764, size: 14, font, color: ink })
  doc.encrypt({ userPassword: LOCKED_PASSWORD, ownerPassword: 'owner-of-the-annex' })
  return save(dir, name, await doc.save())
}

// A greyscale PNG that looks like a scanned page: bars where the lines of text were.
function scanPng(width = 620, height = 877): Buffer {
  const rows = Buffer.alloc((width + 1) * height, 245)
  for (let y = 0; y < height; y++) {
    rows[y * (width + 1)] = 0
    const line = Math.floor((y - 90) / 26)
    if (y < 90 || y > height - 90 || (y - 90) % 26 > 9 || line % 7 === 6) continue
    const end = line % 7 === 5 ? width * 0.55 : width - 70
    for (let x = 70; x < end; x++) if ((x + line * 13) % 47 > 6) rows[y * (width + 1) + 1 + x] = 60
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth; colour type 0 is greyscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

async function scanned(dir: string, name = 'scanned.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  const image = await doc.embedPng(scanPng())
  doc.addPage(A4).drawImage(image, { x: 0, y: 0, width: A4[0], height: A4[1] })
  return save(dir, name, await doc.save())
}

async function long(dir: string, name = 'long.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= 1000; i++) {
    doc.addPage(A4).drawText(`Ledger sheet ${i}`, { x: 64, y: 764, size: 14, font, color: ink })
  }
  return save(dir, name, await doc.save())
}

// Nothing embedded: Japanese text through a predefined character map, and a
// symbol font, so a reader needs its own copies of both.
async function foreign(dir: string, name = 'foreign.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  const { context } = doc
  const page = doc.addPage(A4)
  const descriptor = context.register(
    context.obj({
      Type: 'FontDescriptor',
      FontName: 'HeiseiMin-W3',
      Flags: 4,
      FontBBox: [0, -200, 1000, 900],
      ItalicAngle: 0,
      Ascent: 880,
      Descent: -120,
      CapHeight: 700,
      StemV: 80
    })
  )
  const system = context.obj({ Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Japan1'), Supplement: 2 })
  const descendant = context.register(
    context.obj({ Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'HeiseiMin-W3', CIDSystemInfo: system, FontDescriptor: descriptor })
  )
  const font = context.register(
    context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'HeiseiMin-W3', Encoding: 'UniJIS-UCS2-H', DescendantFonts: [descendant] })
  )
  page.node.normalizedEntries().Resources.set(PDFName.of('Font'), context.obj({ F9: font }))
  page.node.addContentStream(context.register(context.stream('BT /F9 40 Tf 60 700 Td <65E5672C8A9E> Tj ET')))
  const symbols = await doc.embedFont(StandardFonts.ZapfDingbats)
  page.drawText('\u2701\u2702\u2703', { x: 64, y: 600, size: 40, font: symbols, color: ink })
  return save(dir, name, await doc.save())
}

// One link of each kind, in a column down the first of three pages.
async function links(dir: string, name = 'links.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  const { context } = doc
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3].map((n) => {
    const page = doc.addPage(A4)
    page.drawText(`Annex ${n}`, { x: 64, y: 780, size: 14, font, color: ink })
    return page
  })
  const uri = (target: string) => ({ A: { S: 'URI', URI: PDFString.of(target) } })
  const targets = [
    { Dest: [pages[2].ref, 'Fit'] },
    uri('https://example.com/terms'),
    uri('file:///C:/Windows/System32/calc.exe'),
    { A: { S: 'JavaScript', JS: PDFString.of('app.alert(1)') } }
  ]
  const annots = targets.map((target, i) => {
    const y = 700 - i * 40
    pages[0].drawText(`Link ${i + 1}`, { x: 64, y: y + 6, size: 12, font, color: ink })
    return context.register(
      context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [64, y, 200, y + 20], Border: [0, 0, 0], ...target })
    )
  })
  pages[0].node.set(PDFName.of('Annots'), context.obj(annots))
  return save(dir, name, await doc.save())
}

// Bookmarks of every kind, and an attachment whose name tries to get out.
async function hostile(dir: string, name = 'hostile.pdf'): Promise<string> {
  const doc = await PDFDocument.create()
  const { context } = doc
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3].map((n) => {
    const page = doc.addPage(A4)
    page.drawText(`Schedule ${n}`, { x: 64, y: 780, size: 14, font, color: ink })
    return page
  })
  type Mark = { title: string; entry?: Record<string, unknown>; children?: Mark[] }
  const uri = (target: string) => ({ A: { S: 'URI', URI: PDFString.of(target) } })
  const marks: Mark[] = [
    {
      title: 'Closed group',
      children: [{ title: 'Third schedule', entry: { Dest: [pages[2].ref, 'Fit'] } }]
    },
    { title: 'Web terms', entry: uri('https://example.com/terms') },
    { title: 'Local program', entry: uri('file:///C:/Windows/System32/calc.exe') },
    { title: 'Script', entry: { A: { S: 'JavaScript', JS: PDFString.of('app.alert(1)') } } }
  ]
  const write = (list: Mark[], parent: PDFRef): [PDFRef, PDFRef] => {
    const refs = list.map(() => context.nextRef())
    list.forEach((mark, i) => {
      const kids = mark.children && write(mark.children, refs[i])
      context.assign(
        refs[i],
        context.obj({
          Title: PDFString.of(mark.title),
          Parent: parent,
          ...(mark.entry as object),
          ...(kids && { First: kids[0], Last: kids[1], Count: -mark.children!.length }),
          ...(i > 0 && { Prev: refs[i - 1] }),
          ...(i < list.length - 1 && { Next: refs[i + 1] })
        })
      )
    })
    return [refs[0], refs[refs.length - 1]]
  }
  const root = context.nextRef()
  const [first, last] = write(marks, root)
  context.assign(root, context.obj({ Type: 'Outlines', First: first, Last: last, Count: marks.length }))
  doc.catalog.set(PDFName.of('Outlines'), root)
  await doc.attach(Buffer.from('not a program\n'), '..\\..\\CON.exe', { mimeType: 'application/octet-stream' })
  const disguised = `invoice.pdf${' '.repeat(80)}\u200B.exe`
  await doc.attach(Buffer.from('nor this\n'), disguised, { mimeType: 'application/octet-stream' })
  return save(dir, name, await doc.save())
}

// A black square kept as JBIG2, which PDF.js decodes with WebAssembly.
async function jbig2(dir: string, name = 'jbig2.pdf'): Promise<string> {
  const u32 = (n: number): number[] => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const segment = (number: number, type: number, data: number[]): number[] => [
    ...u32(number), type, 0, 1, ...u32(data.length), ...data
  ]
  // Fax coding of 8 rows of 8 black dots: the first spelt out, the rest "as above".
  const bits = '001' + '00110101' + '000101' + '11'.repeat(7)
  const coded = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0').match(/.{8}/g)!.map((b) => parseInt(b, 2))
  const page = segment(0, 48, [...u32(8), ...u32(8), ...u32(0), ...u32(0), 0, 0, 0])
  const region = segment(1, 39, [...u32(8), ...u32(8), ...u32(0), ...u32(0), 0, 1, ...coded])

  const doc = await PDFDocument.create()
  const { context } = doc
  const sheet = doc.addPage([200, 200])
  const image = context.stream(new Uint8Array([...page, ...region]), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 8,
    Height: 8,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 1,
    Filter: 'JBIG2Decode'
  })
  sheet.node.normalizedEntries().Resources.set(PDFName.of('XObject'), context.obj({ Im0: context.register(image) }))
  sheet.node.addContentStream(context.register(context.stream('q 200 0 0 200 0 0 cm /Im0 Do Q')))
  return save(dir, name, await doc.save())
}

export const fixtures = {
  jbig2,
  hostile,
  links,
  foreign,
  lease,
  locked,
  scanned,
  long,
  empty: (dir: string, name = 'empty.pdf') => save(dir, name, ''),
  corrupt: (dir: string, name = 'corrupt.pdf') => save(dir, name, '%PDF-1.7\nthis is not really a document\n'),
  // A PNG renamed.
  fake: (dir: string, name = 'fake.pdf') => save(dir, name, scanPng(64, 64))
}
