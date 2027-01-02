// The PDF.js side of the conversions, on real documents.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { fixtures } from '../fixtures/make-fixtures'
import { bookmarkStarts, extractImages, toText, toWord } from '../../src/renderer/src/features/organize/render'

vi.mock('pdfjs-dist', () => import('pdfjs-dist/legacy/build/pdf.mjs'))
vi.mock('../../src/renderer/src/doc/pdfjs', () => ({ loadPdf: () => {}, PasswordCancelled: class extends Error {} }))

let dir: string
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'pdfstudio-organize-'))))
afterAll(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

const open = async (path: Promise<string>) =>
  (await getDocument({ data: new Uint8Array(readFileSync(await path)), verbosity: 0 }).promise) as never

const words = async (docx: Uint8Array) => (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string')

describe('conversions', () => {
  it('turns a lease into headings and paragraphs, keeping bold', async () => {
    const xml = await words(await toWord(await open(fixtures.lease(dir)), [1, 2]))
    expect(xml).toMatch(/Heading1[\s\S]*Residential Lease Agreement/)
    expect(xml).toContain('Term and rent')
    expect(xml).toContain('<w:b/>')
    expect(xml).toContain('beginning on 1 March 2027.')
  })
  it('says so when there is no text', async () => {
    await expect(toText(await open(fixtures.scanned(dir, 'wordless.pdf')), [1])).rejects.toThrow('no text')
  })
  it('exports text in page order and finds bookmarks', async () => {
    const doc = await open(fixtures.lease(dir, 'again.pdf'))
    const text = await toText(doc, [1, 2])
    expect(text.indexOf('Parties and premises')).toBeLessThan(text.indexOf('Term and rent'))
    expect(await bookmarkStarts(doc)).toEqual([1, 2, 3, 4, 5, 6])
  })
  it('finds the picture of a scanned page, and says when there is none', async () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {},
        putImageData: () => {},
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
      }),
      toBlob: (done: (blob: Blob) => void) => done(new Blob([new Uint8Array([1])]))
    }
    vi.stubGlobal('document', { createElement: () => ({ ...canvas }) })
    const found = await extractImages(await open(fixtures.scanned(dir)), [1], 'scan')
    expect(found.map((f) => f.name)).toEqual(['scan-page-1-image-1.png'])
    await expect(extractImages(await open(fixtures.lease(dir, 'third.pdf')), [1], 'x')).rejects.toThrow('No pictures')
  })
})
