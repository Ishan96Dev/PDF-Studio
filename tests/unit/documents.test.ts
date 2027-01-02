import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  allowSaving,
  chooseFolder,
  exportFile,
  save,
  saveDocumentAs,
  showInFolder,
  writeToFolder
} from '../../src/main/documents'

const { saveDialog, openDialog, reveal, fail } = vi.hoisted(() => ({
  saveDialog: vi.fn(),
  openDialog: vi.fn(),
  reveal: vi.fn(),
  fail: { rename: false }
}))

vi.mock('electron', () => ({
  app: { getPath: () => 'C:\\Downloads' },
  BrowserWindow: {},
  dialog: { showSaveDialog: saveDialog, showOpenDialog: openDialog },
  shell: { showItemInFolder: reveal }
}))

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  return {
    ...fs,
    rename: (from: string, to: string) => (fail.rename ? Promise.reject(new Error('EPERM')) : fs.rename(from, to))
  }
})

let dir: string
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.7\n${text}`)

beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'pdfstudio-documents-'))))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(() => {
  vi.clearAllMocks()
  fail.rename = false
})

describe('save', () => {
  it('writes only to a path the user opened or picked', async () => {
    const path = join(dir, 'mine.pdf')
    writeFileSync(path, 'old')
    await expect(save({ path, data: pdf('new') })).rejects.toThrow('cannot be saved to')
    allowSaving(path)
    await save({ path: path.toUpperCase(), data: pdf('new') })
    expect(readFileSync(path, 'utf8')).toBe('%PDF-1.7\nnew')
  })

  it('refuses a relative path, and anything that is not the bytes of a PDF', async () => {
    const path = join(dir, 'kept.pdf')
    writeFileSync(path, 'old')
    allowSaving(path)
    allowSaving('kept.pdf')
    await expect(save({ path: 'kept.pdf', data: pdf('x') })).rejects.toThrow()
    for (const data of [undefined, 'text', [1, 2], new Uint8Array(0), new TextEncoder().encode('MZ')]) {
      await expect(save({ path, data })).rejects.toThrow('Invalid file')
    }
    expect(readFileSync(path, 'utf8')).toBe('old')
  })

  it('leaves the old file whole when writing fails', async () => {
    const path = join(dir, 'safe.pdf')
    writeFileSync(path, 'old')
    allowSaving(path)
    fail.rename = true
    await expect(save({ path, data: pdf('new') })).rejects.toThrow("safe.pdf couldn't be saved.")
    expect(readFileSync(path, 'utf8')).toBe('old')
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('may save over what Save as wrote', async () => {
    const path = join(dir, 'chosen.pdf')
    saveDialog.mockResolvedValue({ canceled: false, filePath: path })
    await expect(saveDocumentAs({ name: 'a.pdf', data: pdf('one') }, null)).resolves.toBe(path)
    await save({ path, data: pdf('two') })
    expect(readFileSync(path, 'utf8')).toContain('two')
    await expect(saveDocumentAs({ name: 'a.exe', data: pdf('x') }, null)).rejects.toThrow('Invalid file')
  })
})

describe('export', () => {
  it('creates only the kinds of file the app makes', async () => {
    saveDialog.mockResolvedValue({ canceled: true })
    await expect(exportFile({ name: 'a.docx', data: pdf('') }, null)).resolves.toBeNull()
    for (const name of ['a.exe', 'a.lnk', 'a', '..\\a.txt', 7]) {
      expect(() => exportFile({ name, data: pdf('') }, null)).toThrow('Invalid file')
    }
  })

  it('numbers a clash in a chosen folder, and refuses other places', async () => {
    const folder = mkdtempSync(join(dir, 'out-'))
    openDialog.mockResolvedValue({ canceled: false, filePaths: [folder] })
    const token = (await chooseFolder(null))!
    expect(token).not.toContain(folder)
    writeFileSync(join(folder, 'page.png'), 'theirs')
    const path = await writeToFolder({ token, name: 'page.png', data: new Uint8Array([1]) })
    expect(path).toBe(join(folder, 'page (2).png'))
    expect(readFileSync(join(folder, 'page.png'), 'utf8')).toBe('theirs')
    await expect(writeToFolder({ token: 'nope', name: 'a.png', data: new Uint8Array([1]) })).rejects.toThrow()
    await expect(writeToFolder({ token, name: '..\\a.png', data: new Uint8Array([1]) })).rejects.toThrow('Invalid file')
    showInFolder(path)
    expect(reveal).toHaveBeenCalledWith(path)
    expect(() => showInFolder('C:\\Windows\\win.ini')).toThrow('Invalid file')
  })
})
