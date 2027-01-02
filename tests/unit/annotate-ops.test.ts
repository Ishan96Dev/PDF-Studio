import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, PDFHexString, PDFRawStream } from '@cantoo/pdf-lib'
import { runEdit } from '../../src/renderer/src/edit/run'
import type { Item } from '../../src/renderer/src/features/annotate/model'
import { fixtures, LOCKED_PASSWORD } from '../fixtures/make-fixtures'

let dir: string
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'pdfstudio-annotate-'))))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const read = async (path: Promise<string>) => new Uint8Array(readFileSync(await path))

async function blank(rotate = 0, pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([600, 800])
    page.setRotation({ type: 'degrees' as never, angle: rotate })
  }
  return doc.save()
}

const annots = async (bytes: Uint8Array, page = 0, password?: string) => {
  const doc = await PDFDocument.load(bytes, { password: password ?? '' })
  const list = doc.getPage(page).node.Annots()
  const dicts = list ? list.asArray().map((ref) => doc.context.lookup(ref, PDFDict)) : []
  const refs = list ? list.asArray().map((ref) => ref.toString().replace(/ 0 R$/, 'R')) : []
  return { doc, dicts, refs }
}

const name = (d: PDFDict, key: string) => String(d.get(PDFName.of(key)))
const text = (d: PDFDict, key: string) => (d.lookup(PDFName.of(key)) as PDFString | PDFHexString).decodeText()
const numbers = (d: PDFDict, key: string) =>
  (d.lookup(PDFName.of(key), PDFArray).asArray() as PDFNumber[]).map((n) => n.asNumber())
const appearance = (d: PDFDict) => d.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N')) as PDFRawStream

// A 2 by 2 black PNG.
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGNgYGD4D8UQBgAd9gP9ZjYGdQAAAABJRU5ErkJggg==',
    'base64'
  )
)

const EVERY: Item[] = [
  { kind: 'highlight', page: 1, color: '#FFD60A', turn: 0, quads: [{ x: 10, y: 700, w: 80, h: 12 }], text: 'lease' },
  { kind: 'underline', page: 1, color: '#C2412D', turn: 0, quads: [{ x: 10, y: 680, w: 80, h: 12 }] },
  { kind: 'strikeout', page: 1, color: '#C2412D', turn: 0, quads: [{ x: 10, y: 660, w: 80, h: 12 }] },
  { kind: 'note', page: 1, color: '#FFD60A', turn: 0, at: [100, 600], text: 'Check this: नमस्ते' },
  { kind: 'textbox', page: 1, color: '#1D4ED8', turn: 0, at: [100, 560], text: 'Two\nlines', size: 14 },
  { kind: 'ink', page: 1, color: '#000000', width: 2, paths: [[[10, 10], [20, 30], [40, 35]]] },
  { kind: 'square', page: 1, color: '#000000', width: 2, rect: { x: 200, y: 200, w: 100, h: 50 } },
  { kind: 'circle', page: 1, color: '#000000', width: 2, rect: { x: 200, y: 300, w: 100, h: 50 } },
  { kind: 'line', page: 1, color: '#000000', width: 2, from: [10, 100], to: [110, 100] },
  { kind: 'arrow', page: 1, color: '#000000', width: 2, from: [10, 150], to: [110, 150] },
  { kind: 'stamp', page: 1, color: '#B3261E', turn: 0, at: [300, 500], label: 'APPROVED', date: '2 Jan 2027' },
  { kind: 'mark', page: 1, color: '#000000', turn: 0, mark: 'tick', rect: { x: 50, y: 50, w: 14, h: 14 } },
  { kind: 'image', page: 1, color: '#000000', turn: 0, subject: 'signature', png: PNG, rect: { x: 300, y: 80, w: 120, h: 40 } },
  {
    kind: 'measure', page: 1, color: '#1D4ED8', turn: 0, width: 1, shape: 'area', label: '25 m²',
    points: [[100, 100], [200, 100], [200, 200]]
  }
]

describe('annotate.add', () => {
  it('writes every kind as a real annotation with an appearance', async () => {
    const result = await runEdit(await blank(), { type: 'annotate.add', items: EVERY })
    const { dicts } = await annots(result.bytes)
    expect(dicts.map((d) => name(d, 'Subtype'))).toEqual(
      ['Highlight', 'Underline', 'StrikeOut', 'Text', 'FreeText', 'Ink', 'Square', 'Circle', 'Line', 'Line', 'Stamp', 'Stamp', 'Stamp', 'Polygon'].map((n) => `/${n}`)
    )
    for (const d of dicts) {
      expect(name(d, 'Type')).toBe('/Annot')
      expect(appearance(d)).toBeInstanceOf(PDFRawStream)
    }
    expect(numbers(dicts[0], 'QuadPoints')).toEqual([10, 712, 90, 712, 10, 700, 90, 700])
    expect(text(dicts[0], 'Contents')).toBe('lease')
    expect(text(dicts[3], 'Contents')).toBe('Check this: नमस्ते')
    expect(text(dicts[4], 'Contents')).toBe('Two\nlines')
    expect(name(dicts[9], 'LE')).toContain('OpenArrow')
    expect(text(dicts[13], 'Contents')).toBe('25 m²')
  })

  it('keeps text upright on a turned page, and boxes it from the point clicked', async () => {
    const result = await runEdit(await blank(90), {
      type: 'annotate.add',
      items: [{ kind: 'textbox', page: 1, color: '#000000', turn: 90, at: [100, 100], text: 'Sideways', size: 12 }]
    })
    const { dicts } = await annots(result.bytes)
    const [x0, y0, x1, y1] = numbers(dicts[0], 'Rect')
    expect([x0, y0]).toEqual([100, 100])
    expect(y1 - y0).toBeGreaterThan(x1 - x0)
    const matrix = appearance(dicts[0]).dict.lookup(PDFName.of('Matrix'), PDFArray).toString()
    expect(matrix).toBe('[ 0 1 -1 0 0 0 ]')
  })

  it('keeps a protected file protected', async () => {
    const bytes = await read(fixtures.locked(dir))
    const result = await runEdit(bytes, { type: 'annotate.add', items: [EVERY[3]] }, LOCKED_PASSWORD)
    const { dicts } = await annots(result.bytes, 0, LOCKED_PASSWORD)
    expect(text(dicts[0], 'Contents')).toBe('Check this: नमस्ते')
  })

  it('says so when a text box cannot be written in the built-in font and has no picture', async () => {
    const item: Item = { kind: 'textbox', page: 1, color: '#000000', turn: 0, at: [10, 10], text: 'नमस्ते', size: 12 }
    await expect(runEdit(await blank(), { type: 'annotate.add', items: [item] })).rejects.toThrow('letters')
    const ok = await runEdit(await blank(), { type: 'annotate.add', items: [{ ...item, image: { png: PNG, w: 40, h: 14 } }] })
    const { dicts } = await annots(ok.bytes)
    expect(text(dicts[0], 'Contents')).toBe('नमस्ते')
  })
})

describe('changing annotations', () => {
  const add = async () => (await runEdit(await blank(0, 3), { type: 'annotate.add', items: [EVERY[8], EVERY[12]] })).bytes

  it('moves and resizes, taking the geometry along', async () => {
    const bytes = await add()
    const { refs, dicts } = await annots(bytes)
    const [x0, y0, x1, y1] = numbers(dicts[0], 'Rect')
    const rect = { x: x0 + 10, y: y0 + 20, w: x1 - x0, h: y1 - y0 }
    const result = await runEdit(bytes, { type: 'annotate.move', page: 1, id: refs[0], rect })
    const after = await annots(result.bytes)
    expect(numbers(after.dicts[0], 'L')).toEqual([20, 120, 120, 120])
  })

  it('replies, and deletes a comment with its replies', async () => {
    const bytes = await add()
    const { refs } = await annots(bytes)
    const replied = await runEdit(bytes, { type: 'annotate.reply', page: 1, id: refs[0], text: 'Agreed', author: 'Rowan' })
    const with3 = await annots(replied.bytes)
    expect(with3.dicts).toHaveLength(3)
    expect(with3.dicts[2].get(PDFName.of('IRT'))?.toString().replace(/ 0 R$/, 'R')).toBe(refs[0])
    expect(text(with3.dicts[2], 'Contents')).toBe('Agreed')
    expect(text(with3.dicts[2], 'T')).toBe('Rowan')
    const gone = await runEdit(replied.bytes, { type: 'annotate.delete', targets: [{ page: 1, id: refs[0] }] })
    expect((await annots(gone.bytes)).dicts.map((d) => name(d, 'Subtype'))).toEqual(['/Stamp'])
    await expect(runEdit(bytes, { type: 'annotate.delete', targets: [{ page: 1, id: '999R' }] })).rejects.toThrow('no longer')
  })

  it('copies a signature to other pages, then makes it part of the page', async () => {
    const bytes = await add()
    const { refs } = await annots(bytes)
    const copied = await runEdit(bytes, { type: 'annotate.copy', page: 1, id: refs[1], pages: [1, 2, 3] })
    expect((await annots(copied.bytes, 0)).dicts).toHaveLength(2)
    for (const page of [1, 2]) {
      const { dicts } = await annots(copied.bytes, page)
      expect(numbers(dicts[0], 'Rect')).toEqual([300, 80, 420, 120])
    }
    const flat = await runEdit(copied.bytes, { type: 'annotate.flatten' })
    const first = await annots(flat.bytes, 0)
    // The line is a comment and stays; the signature is now page content.
    expect(first.dicts.map((d) => name(d, 'Subtype'))).toEqual(['/Line'])
    expect((await annots(flat.bytes, 2)).dicts).toHaveLength(0)
    expect(first.doc.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict).keys().length).toBeGreaterThan(0)
  })
})

describe('forms', () => {
  it('fills fields and gives them new appearances', async () => {
    const bytes = await read(fixtures.lease(dir))
    const result = await runEdit(bytes, {
      type: 'annotate.fill',
      values: { 'Tenant name': 'Rowan Vale', 'Keys received': true }
    })
    const doc = await PDFDocument.load(result.bytes)
    expect(doc.getForm().getTextField('Tenant name').getText()).toBe('Rowan Vale')
    expect(doc.getForm().getCheckBox('Keys received').isChecked()).toBe(true)
    await expect(runEdit(bytes, { type: 'annotate.fill', values: { 'Tenant name': 'नमस्ते' } })).rejects.toThrow('letters')
  })

  it('adds fields where asked, with names that are free, upright on turned pages', async () => {
    const rect = { x: 100, y: 100, w: 20, h: 150 }
    const first = await runEdit(await blank(90), {
      type: 'annotate.addFields',
      fields: [
        { page: 1, rect, type: 'text', turn: 90 },
        { page: 2, rect: { x: 10, y: 10, w: 12, h: 12 }, type: 'checkbox', turn: 0 }
      ]
    })
    const second = await runEdit(first.bytes, {
      type: 'annotate.addFields',
      fields: [{ page: 1, rect: { x: 300, y: 300, w: 100, h: 20 }, type: 'text', turn: 0 }]
    })
    const form = (await PDFDocument.load(second.bytes)).getForm()
    expect(form.getFields().map((f) => f.getName())).toEqual(['Field 1', 'Check 1', 'Field 2'])
    const r = form.getTextField('Field 1').acroField.getWidgets()[0].getRectangle()
    expect([r.x, r.y, r.width, r.height]).toEqual([100, 100, 20, 150])
  })
})
