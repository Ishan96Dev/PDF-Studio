import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  decodePDFRawStream,
  degrees,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  rgb,
  StandardFonts
} from '@cantoo/pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { runEdit, runJob } from '../../src/renderer/src/edit/run'
import type { Finding } from '../../src/renderer/src/features/inspect/structure'
import { fixtures, LOCKED_PASSWORD } from '../fixtures/make-fixtures'

let dir: string
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'pdfstudio-inspect-'))))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const read = async (path: Promise<string>) => new Uint8Array(readFileSync(await path))

// A 1 by 1 white PNG.
const PIXEL = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC',
    'base64'
  )
)

async function textOf(bytes: Uint8Array, page = 1) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 })
  const doc = await task.promise
  const content = await (await doc.getPage(page)).getTextContent()
  const items = content.items.filter((i): i is Extract<typeof i, { str: string }> => 'str' in i && !!i.str.trim())
  await task.destroy()
  return items
}

const word = { text: 'Harbour', x: 64, y: 700, width: 80, size: 14, angle: 0 }

describe('inspect.addTextLayer', () => {
  it('adds text that can be found, where it was recognised', async () => {
    const bytes = await read(fixtures.scanned(dir))
    const result = await runEdit(bytes, {
      type: 'inspect.addTextLayer',
      pages: [{ page: 1, words: [word, { ...word, text: 'na\u00efve \uFB01x \u4e00', y: 650 }] }]
    })
    const items = await textOf(result.bytes)
    expect(items[0].str).toBe('Harbour')
    expect(items[0].transform[4]).toBeCloseTo(64)
    expect(items[0].transform[5]).toBeCloseTo(700)
    expect(items[0].width).toBeCloseTo(80, 0)
    expect(items.slice(1).map((i) => i.str).join('')).toBe('na\u00efve fix')
  })

  it('keeps a protected file protected', async () => {
    const bytes = await read(fixtures.locked(dir))
    const result = await runEdit(
      bytes,
      { type: 'inspect.addTextLayer', pages: [{ page: 1, words: [word] }] },
      LOCKED_PASSWORD
    )
    await expect(PDFDocument.load(result.bytes)).rejects.toThrow()
  })
})

describe('inspect.rebuildPages', () => {
  it('replaces a page with its picture, and leaves nothing of the old one behind', async () => {
    const source = await PDFDocument.create()
    const font = await source.embedFont(StandardFonts.Helvetica)
    const page = source.addPage([300, 400])
    page.drawText('Old words', { x: 20, y: 300, font })
    page.setRotation(degrees(90))
    source.addPage([300, 400]).drawText('Second', { x: 20, y: 300, font })
    const bytes = await source.save({ useObjectStreams: false })
    const result = await runEdit(bytes, {
      type: 'inspect.rebuildPages',
      pages: [{ page: 1, image: PIXEL, width: 400, height: 300, words: [{ ...word, y: 200 }] }]
    })
    const doc = await PDFDocument.load(result.bytes)
    expect(doc.getPage(0).getSize()).toEqual({ width: 400, height: 300 })
    expect(doc.getPage(0).getRotation().angle).toBe(0)
    expect((await textOf(result.bytes)).map((i) => i.str)).toEqual(['Harbour'])
    expect((await textOf(result.bytes, 2)).map((i) => i.str)).toEqual(['Second'])
    // The stream that drew "Old words" is gone from the file, not just unused.
    const drawn = doc.context
      .enumerateIndirectObjects()
      .map(([, o]) => (o instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(o).decode()).toString('latin1') : ''))
      .join('')
    expect(drawn.toUpperCase()).not.toContain(Buffer.from('Old words').toString('hex').toUpperCase())
    expect(drawn.toUpperCase()).toContain(Buffer.from('Second').toString('hex').toUpperCase())
  })
})

describe('inspect.buildScan', () => {
  it('makes a document of the pictures', async () => {
    const made = (await runJob('inspect.buildScan', {
      pages: [
        { image: PIXEL, width: 595, height: 842, words: [word] },
        { image: PIXEL, width: 842, height: 595, words: [] }
      ]
    })) as Uint8Array
    const doc = await PDFDocument.load(made)
    expect(doc.getPages().map((p) => p.getWidth())).toEqual([595, 842])
    expect((await textOf(made))[0].str).toBe('Harbour')
  })

  it('refuses no pictures', async () => {
    await expect(runJob('inspect.buildScan', { pages: [] })).rejects.toThrow('picture')
  })
})

describe('inspect.structure', () => {
  const check = async (bytes: Uint8Array, password?: string) =>
    (await runJob('inspect.structure', { bytes, password })) as Finding[]
  const ids = (found: Finding[]) => found.map((f) => f.id)

  it('reports leftover metadata, missing fonts and accessibility gaps', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage()
    page.drawText('Hello', { font, color: rgb(0, 0, 0) })
    doc.setAuthor('Rowan Vale')
    doc.catalog.set(
      PDFName.of('OpenAction'),
      doc.context.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') })
    )
    await doc.attach(Buffer.from('x'), 'notes.txt', { mimeType: 'text/plain' })
    const found = await check(await doc.save())
    expect(ids(found)).toEqual(
      expect.arrayContaining(['info', 'attachments', 'javascript', 'fonts-standard', 'untagged', 'language', 'title'])
    )
    const info = found.find((f) => f.id === 'info')!
    expect(info.detail).toContain('Author: Rowan Vale')
    expect(found.find((f) => f.id === 'fonts-standard')).toMatchObject({ group: 'fonts', page: 1 })
    expect(found.every((f) => f.detail.length > 30)).toBe(true)
  })

  it('names a font that is neither embedded nor standard', async () => {
    const found = await check(await read(fixtures.foreign(dir)))
    expect(found.find((f) => f.id === 'fonts-missing')?.detail).toContain('HeiseiMin-W3')
  })

  it('opens a protected file with its password', async () => {
    const found = await check(await read(fixtures.locked(dir)), LOCKED_PASSWORD)
    expect(ids(found)).toContain('untagged')
  })

  it('sees earlier saved versions', async () => {
    const bytes = await read(fixtures.lease(dir))
    const twice = new Uint8Array([...bytes, ...Buffer.from('\n%%EOF\n')])
    expect(ids(await check(twice))).toContain('revisions')
    expect(ids(await check(bytes))).not.toContain('revisions')
    expect(ids(await check(bytes))).toContain('fields')
  })
})
