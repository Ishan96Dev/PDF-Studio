import { describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts, degrees } from '@cantoo/pdf-lib'
import JSZip from 'jszip'
import { deflateSync, crc32 } from 'node:zlib'
import { runEdit, runJob } from '../../src/renderer/src/edit/run'
import { clickSelect, movePages, shiftPages } from '../../src/renderer/src/features/organize/core/order'
import { splitPlan } from '../../src/renderer/src/features/organize/core/split'
import { toUser, visibleBox } from '../../src/renderer/src/features/organize/core/boxes'
import { compress } from '../../src/renderer/src/features/organize/core/compress'
import { jpegOrientation, pictureType } from '../../src/renderer/src/features/organize/core/images'
import { analysePage, type TextItem } from '../../src/renderer/src/features/organize/word/layout'
import { toDocx } from '../../src/renderer/src/features/organize/word/docx'
import { runBatch } from '../../src/renderer/src/features/organize/batch'
import { loadPdfText } from './organize-text'

// n pages, each wide by its number so that they can be told apart.
async function sized(n: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= n; i++) doc.addPage([200 + i, 400]).drawText(`Sheet ${i}`, { x: 20, y: 360, size: 12, font })
  return doc.save()
}
const widths = async (bytes: Uint8Array, password?: string) =>
  (await PDFDocument.load(bytes, { password })).getPages().map((p) => p.getWidth() - 200)

const png = (width: number, height: number): Uint8Array => {
  const rows = Buffer.alloc((width + 1) * height, 120)
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0
  const chunk = (type: string, data: Buffer) => {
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
  header[8] = 8
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', Buffer.alloc(0))
    ])
  )
}

describe('selection and order', () => {
  const none = { pages: new Set<number>(), anchor: null }
  it('selects one, toggles with Ctrl and spans with Shift', () => {
    let s = clickSelect(none, 2, {})
    expect([...s.pages]).toEqual([2])
    s = clickSelect(s, 5, { ctrl: true })
    expect([...s.pages].sort()).toEqual([2, 5])
    s = clickSelect(s, 2, { ctrl: true })
    expect([...s.pages]).toEqual([5])
    s = clickSelect(clickSelect(none, 4, {}), 2, { shift: true })
    expect([...s.pages].sort()).toEqual([2, 3, 4])
    expect(s.anchor).toBe(4)
  })
  it('moves pages to a gap and one step', () => {
    expect(movePages(5, [1, 3], 5)).toEqual([2, 4, 1, 3, 5])
    expect(movePages(3, [3], 1)).toEqual([3, 1, 2])
    expect(shiftPages(4, [2, 3], -1)).toEqual([2, 3, 1, 4])
    expect(shiftPages(4, [2], 1)).toEqual([1, 3, 2, 4])
    expect(shiftPages(3, [1], -1)).toEqual([1, 2, 3])
  })
})

describe('page edits', () => {
  it('deletes, reorders and duplicates', async () => {
    const bytes = await sized(4)
    expect(await widths((await runEdit(bytes, { type: 'organize.deletePages', pages: [2, 4] })).bytes)).toEqual([1, 3])
    expect(await widths((await runEdit(bytes, { type: 'organize.reorder', order: [4, 2, 1, 3] })).bytes)).toEqual([4, 2, 1, 3])
    expect(await widths((await runEdit(bytes, { type: 'organize.duplicate', pages: [1, 3] })).bytes)).toEqual([1, 1, 2, 3, 3, 4])
    await expect(runEdit(bytes, { type: 'organize.deletePages', pages: [1, 2, 3, 4] })).rejects.toThrow('A PDF needs at least one page.')
    await expect(runEdit(bytes, { type: 'organize.reorder', order: [1, 1, 2, 3] })).rejects.toThrow()
    await expect(runEdit(bytes, { type: 'organize.deletePages', pages: [9] })).rejects.toThrow()
  })
  it('inserts pages of another file and blank pages', async () => {
    const bytes = await sized(2)
    const source = await sized(3)
    const inserted = await runEdit(bytes, { type: 'organize.insert', at: 1, source })
    expect(await widths(inserted.bytes)).toEqual([1, 1, 2, 3, 2])
    const blank = await runEdit(bytes, { type: 'organize.insertBlank', at: 2, width: 300, height: 500 })
    expect(await widths(blank.bytes)).toEqual([1, 2, 100])
  })
  it('extracts into a new file that keeps the protection', async () => {
    const doc = await PDFDocument.load(await sized(3))
    doc.encrypt({ userPassword: 'pw', ownerPassword: 'own' })
    const out = (await runJob('organize.extract', { bytes: await doc.save(), password: 'pw', groups: [[3, 1]] })) as Uint8Array[]
    await expect(PDFDocument.load(out[0])).rejects.toThrow()
    expect(await widths(out[0], 'pw')).toEqual([3, 1])
  })
})

describe('crop and resize', () => {
  it('maps the displayed page to the page as the file has it', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([100, 200])
    page.setRotation(degrees(90))
    const box = visibleBox(page)
    expect([box.width, box.height]).toEqual([200, 100])
    expect(toUser(box, 0, 0)).toEqual([100, 0])
    expect(toUser(box, 200, 100)).toEqual([0, 200])
  })
  it('trims each edge as seen on screen', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([100, 200]).setRotation(degrees(90))
    const out = await runEdit(await doc.save(), {
      type: 'organize.crop',
      pages: [1],
      box: { left: 10, top: 5, right: 0, bottom: 0 }
    })
    const crop = (await PDFDocument.load(out.bytes)).getPage(0).getCropBox()
    // Screen left is the page's bottom, screen top its left.
    expect([crop.x, crop.y, crop.width, crop.height]).toEqual([5, 10, 95, 190])
    await expect(
      runEdit(await doc.save(), { type: 'organize.crop', pages: [1], box: { left: 200, top: 0, right: 0, bottom: 0 } })
    ).rejects.toThrow(/nothing/i)
  })
  it('resizes to the size seen on screen', async () => {
    const out = await runEdit(await sized(2), { type: 'organize.resize', pages: [2], width: 595, height: 842, mode: 'fit' })
    const pages = (await PDFDocument.load(out.bytes)).getPages()
    expect(pages.map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([[201, 400], [595, 842]])
    expect(await loadPdfText(out.bytes)).toEqual(['Sheet 1', 'Sheet 2'])
  })
})

describe('split and merge', () => {
  it('plans by number, ranges, size and bookmarks', () => {
    expect(splitPlan(5, { every: 2 })).toEqual([[1, 2], [3, 4], [5]])
    expect(splitPlan(9, { ranges: '1-3, 5; 7-9' })).toEqual([[1, 2, 3], [5], [7, 8, 9]])
    expect(() => splitPlan(3, { ranges: '2-9' })).toThrow()
    expect(splitPlan(4, { maxBytes: 100 }, [60, 30, 200, 10])).toEqual([[1, 2], [3], [4]])
    expect(splitPlan(6, { bookmarks: true }, [3, 5, 3])).toEqual([[1, 2], [3, 4], [5, 6]])
    expect(() => splitPlan(6, { bookmarks: true }, [])).toThrow(/bookmark/i)
  })
  it('merges in order and reports what it could not read', async () => {
    const locked = await PDFDocument.load(await sized(1))
    locked.encrypt({ userPassword: 'x' })
    const result = (await runJob('organize.merge', {
      inputs: [
        { name: 'b.pdf', bytes: await sized(2) },
        { name: 'broken.pdf', bytes: new TextEncoder().encode('%PDF-1.7\nnope') },
        { name: 'locked.pdf', bytes: await locked.save() },
        { name: 'a.pdf', bytes: await sized(1) }
      ]
    })) as { bytes: Uint8Array; failed: { name: string }[] }
    expect(result.failed.map((f) => f.name)).toEqual(['broken.pdf', 'locked.pdf'])
    expect(await widths(result.bytes)).toEqual([1, 2, 1])
  })
  it('splits by size into files under the limit', async () => {
    const bytes = await sized(6)
    const out = (await runJob('organize.split', { bytes, by: { maxBytes: 1 } })) as { pages: number[]; bytes: Uint8Array }[]
    expect(out.map((p) => p.pages)).toEqual([[1], [2], [3], [4], [5], [6]])
    const two = (await runJob('organize.split', { bytes, by: { every: 4 } })) as { bytes: Uint8Array }[]
    expect(await widths(two[1].bytes)).toEqual([5, 6])
  })
})

describe('watermark and page numbers', () => {
  const mark = { type: 'organize.watermark', pages: [2], text: 'DRAFT', opacity: 0.3, angle: 45, size: 40, color: '#C2412D', position: 'center' }
  it('draws on exactly the chosen pages', async () => {
    const out = await runEdit(await sized(3), mark)
    expect(await loadPdfText(out.bytes)).toEqual(['Sheet 1', 'Sheet 2 DRAFT', 'Sheet 3'])
  })
  it('numbers from the start given', async () => {
    const out = await runEdit(await sized(3), {
      type: 'organize.pageNumbers', pages: [2, 3], format: 'n of N', position: 'bottom-center', start: 5, size: 10, color: '#000000'
    })
    expect(await loadPdfText(out.bytes)).toEqual(['Sheet 1', 'Sheet 2 5 of 6', 'Sheet 3 6 of 6'])
  })
  it('names the characters it cannot draw', async () => {
    await expect(runEdit(await sized(3), { ...mark, text: 'ok 漢' })).rejects.toThrow('漢')
  })
  it('tiles and takes a picture', async () => {
    const out = await runEdit(await sized(1), { ...mark, pages: [1], position: 'tile' })
    expect((await loadPdfText(out.bytes))[0].match(/DRAFT/g)!.length).toBeGreaterThan(1)
    const pic = await runEdit(await sized(1), { ...mark, pages: [1], text: undefined, image: png(8, 8) })
    expect(pic.bytes.length).toBeGreaterThan(0)
  })
})

describe('passwords', () => {
  it('sets one that is then needed, and removes it again', async () => {
    const out = await runEdit(await sized(2), { type: 'organize.setPassword', newPassword: 'secret' })
    expect(out.password).toBe('secret')
    await expect(PDFDocument.load(out.bytes)).rejects.toThrow()
    expect(new TextDecoder('latin1').decode(out.bytes)).toContain('AESV3')
    expect(await widths(out.bytes, 'secret')).toEqual([1, 2])
    const changed = await runEdit(out.bytes, { type: 'organize.setPassword', newPassword: 'other' }, 'secret')
    await expect(PDFDocument.load(changed.bytes, { password: 'secret' })).rejects.toThrow()
    const clear = await runEdit(changed.bytes, { type: 'organize.removePassword' }, 'other')
    expect(clear.password).toBeUndefined()
    expect(await widths(clear.bytes)).toEqual([1, 2])
    await expect(runEdit(await sized(1), { type: 'organize.setPassword', newPassword: '' })).rejects.toThrow()
  })
})

describe('pictures and compression', () => {
  it('knows a picture by its first bytes and reads the camera turn', () => {
    expect(pictureType(png(2, 2))).toBe('png')
    expect(pictureType(new TextEncoder().encode('hello'))).toBeNull()
    const exif = [0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]
    expect(jpegOrientation(new Uint8Array(exif))).toBe(6)
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe(1)
  })
  it('puts each picture on a page of its own', async () => {
    const out = (await runJob('organize.imagesToPdf', {
      images: [{ name: 'a.png', bytes: png(96, 48) }, { name: 'b.png', bytes: png(48, 96) }, { name: 'c.png', bytes: png(10, 10) }],
      page: 'fit',
      margin: 0
    })) as Uint8Array
    const pages = (await PDFDocument.load(out)).getPages()
    expect(pages.map((p) => [p.getWidth(), p.getHeight()])).toEqual([[72, 36], [36, 72], [7.5, 7.5]])
    const a4 = (await runJob('organize.imagesToPdf', { images: [{ name: 'a.png', bytes: png(96, 48) }], page: 'a4', margin: 36 })) as Uint8Array
    const page = (await PDFDocument.load(a4)).getPage(0)
    // A wide picture gets a wide page.
    expect([Math.round(page.getWidth()), Math.round(page.getHeight())]).toEqual([842, 595])
    await expect(
      runJob('organize.imagesToPdf', { images: [{ name: 'no.png', bytes: new Uint8Array([1, 2, 3]) }], page: 'fit', margin: 0 })
    ).rejects.toThrow('no.png')
  })
  it('recodes large pictures smaller, keeps the text, and never grows a file', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([144, 144])
    const noise = png(1200, 1200)
    page.drawImage(await doc.embedPng(noise), { x: 0, y: 0, width: 144, height: 144 })
    page.drawText('Kept words', { x: 10, y: 10, size: 10, font })
    const bytes = await doc.save()
    const asked: number[] = []
    const recode = async (_: unknown, to: { width: number; height: number }) => {
      asked.push(to.width)
      return new Uint8Array(100 + to.width)
    }
    const strong = await compress(bytes, 'strong', recode)
    const balanced = await compress(bytes, 'balanced', recode)
    expect(asked).toEqual([192, 300])
    expect(strong.after).toBeLessThan(balanced.after)
    expect(balanced.after).toBeLessThan(balanced.before)
    expect(await loadPdfText(strong.bytes)).toEqual(['Kept words'])
    const light = await compress(bytes, 'light', recode)
    expect(asked).toHaveLength(2)
    expect(light.after).toBeLessThanOrEqual(light.before)
    const grown = await compress(strong.bytes, 'strong', async () => new Uint8Array(1e6))
    expect(grown.bytes).toBe(strong.bytes)
  })
})

describe('PDF to Word layout', () => {
  const size = { w: 600, h: 800 }
  const item = (str: string, x: number, y: number, more: Partial<TextItem> = {}): TextItem => ({
    str, x, y, w: str.length * 5, h: 10, bold: false, italic: false, ...more
  })
  const text = (b: { runs?: { text: string }[] }) => b.runs!.map((r) => r.text).join('')
  const long = 'a line that runs all the way to the right hand edge of the text column here ok'

  it('joins wrapped lines, rejoins hyphens and keeps styles', () => {
    const blocks = analysePage(
      [item(long, 60, 700), item(long + ' exam-', 60, 688), item('ple ends.', 60, 676), item('Bold', 60, 640, { bold: true }), item('slanted', 100, 640, { italic: true })],
      size
    )
    expect(blocks).toHaveLength(2)
    expect(text(blocks[0] as never)).toBe(`${long} ${long} example ends.`)
    expect((blocks[1] as never as { runs: object[] }).runs).toMatchObject([{ bold: true }, { italic: true }])
  })
  it('makes larger type a heading', () => {
    const blocks = analysePage([item('Title', 60, 750, { h: 20 }), item(long, 60, 700), item(long, 60, 688)], size)
    expect(blocks[0]).toMatchObject({ kind: 'heading', level: 1 })
    expect(blocks[1]).toMatchObject({ kind: 'paragraph' })
  })
  it('makes aligned columns a table', () => {
    const rows = ['A', 'B', 'C'].flatMap((row, i) => [0, 1, 2].map((c) => item(`${row}${c}`, 60 + c * 150, 700 - i * 14)))
    expect(analysePage(rows, size)).toEqual([
      { kind: 'table', rows: [['A0', 'A1', 'A2'], ['B0', 'B1', 'B2'], ['C0', 'C1', 'C2']] }
    ])
  })
  it('reads the left column before the right one', () => {
    const left = 'left column words that fill it'.padEnd(46, 'x')
    const right = 'right column words that fill it'.padEnd(46, 'y')
    const items = [0, 1, 2, 3].flatMap((i) => [item(left, 40, 700 - i * 12), item(right, 330, 700 - i * 12)])
    const blocks = analysePage(items, size)
    const all = blocks.map((b) => text(b as never)).join('|')
    expect(blocks.every((b) => b.kind !== 'table')).toBe(true)
    expect(all.indexOf('right')).toBeGreaterThan(all.lastIndexOf('left column'))
  })
  it('writes a document with the words, a table and a picture', async () => {
    const blocks = analysePage([item('Hello world', 60, 700)], size, [{ x: 60, y: 300, w: 100, h: 100, bytes: png(4, 4) }])
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'image'])
    const zip = await JSZip.loadAsync(await toDocx([[...blocks, { kind: 'table', rows: [['one', 'two']] }], blocks]))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('Hello world')
    expect(xml).toContain('<w:tbl>')
    expect(Object.keys(zip.files).filter((f) => f.startsWith('word/media/') && !f.endsWith('/')).length).toBeGreaterThan(0)
  })
})

describe('batch', () => {
  const files = ['one.pdf', 'bad.pdf', 'two.pdf'].map((name) => ({ name }))
  it('reports the file that failed and does the rest', async () => {
    const seen: string[] = []
    const results = await runBatch(
      files,
      async ({ name }) => {
        if (name === 'bad.pdf') throw new Error('It is locked.')
        return [{ name, data: new Uint8Array([1]) }]
      },
      async (name) => `C:\\out\\${name}`,
      (i, r) => seen.push(`${i}:${r.status}`)
    )
    expect(results.map((r) => r.status)).toEqual(['done', 'failed', 'done'])
    expect(results[1].message).toBe('It is locked.')
    expect(results[0].outputs).toEqual(['C:\\out\\one.pdf'])
    expect(seen).toContain('1:failed')
  })
  it('skips what is left once cancelled', async () => {
    const stop = new AbortController()
    const results = await runBatch(
      files,
      async ({ name }) => {
        stop.abort()
        return [{ name, data: new Uint8Array([1]) }]
      },
      async (name) => name,
      () => {},
      stop.signal
    )
    expect(results.map((r) => r.status)).toEqual(['skipped', 'skipped', 'skipped'])
  })
})
