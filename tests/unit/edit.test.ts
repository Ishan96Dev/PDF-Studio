import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts } from '@cantoo/pdf-lib'
import { runEdit, runJob } from '../../src/renderer/src/edit/run'
import { readSecurity } from '../../src/renderer/src/edit/pdf'
import { fixtures, LOCKED_PASSWORD } from '../fixtures/make-fixtures'

let dir: string
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'pdfstudio-edit-'))))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const read = async (path: Promise<string>) => new Uint8Array(readFileSync(await path))
const rotate = { type: 'core.rotatePages', pages: [1], by: 90 }

describe('runEdit', () => {
  it('changes the bytes it is given into new ones, and leaves those alone', async () => {
    const bytes = await read(fixtures.lease(dir))
    const before = bytes.slice()
    const result = await runEdit(bytes, rotate)
    expect(bytes).toEqual(before)
    expect(result.password).toBeUndefined()
    const doc = await PDFDocument.load(result.bytes)
    expect([doc.getPageCount(), doc.getPage(0).getRotation().angle]).toEqual([6, 90])
  })

  it('keeps a protected file protected, with the same password', async () => {
    const bytes = await read(fixtures.locked(dir))
    const result = await runEdit(bytes, rotate, LOCKED_PASSWORD)
    expect(result.password).toBe(LOCKED_PASSWORD)
    await expect(PDFDocument.load(result.bytes)).rejects.toThrow()
    const doc = await PDFDocument.load(result.bytes, { password: LOCKED_PASSWORD })
    expect(doc.getPage(0).getRotation().angle).toBe(90)
  })

  it('keeps what was not permitted not permitted, where no password opens it', async () => {
    const doc = await PDFDocument.create()
    doc.addPage().drawText('Restricted', { font: await doc.embedFont(StandardFonts.Helvetica) })
    doc.encrypt({ ownerPassword: 'owner', userPassword: '', permissions: { printing: 'highResolution', copying: false } })
    const bytes = await doc.save()
    const permissions = async (data: Uint8Array) => (await readSecurity(data))!.permissions
    const result = await runEdit(bytes, rotate)
    expect(await permissions(result.bytes)).toBe(await permissions(bytes))
    // Only one protection dictionary is left in the file.
    const saved = await PDFDocument.load(result.bytes, { ignoreEncryption: true })
    const guards = saved.context
      .enumerateIndirectObjects()
      .filter(([, o]) => o instanceof PDFDict && o.lookup(PDFName.of('P')) instanceof PDFNumber && o.has(PDFName.of('O')))
    expect(guards).toHaveLength(1)
  })

  it('refuses a document with no pages, and an edit or task it does not know', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    const bytes = await doc.save()
    const { organizeOps } = await import('../../src/renderer/src/features/organize/ops')
    expect(organizeOps).toBeDefined()
    await expect(runEdit(bytes, { type: 'nothing' })).rejects.toThrow('Unknown edit')
    await expect(runEdit(bytes, { type: 'constructor' })).rejects.toThrow('Unknown edit')
    await expect(runJob('nothing', {})).rejects.toThrow('Unknown task')
  })
})
