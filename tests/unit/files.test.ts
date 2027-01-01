import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openPaths, openRecent, pdfPathsFromArgv, queueFiles, removeRecent, takeQueued } from '../../src/main/files'
import { addRecent, readRecents, writeRecents } from '../../src/main/recents'

let dir: string
let recents: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pdfstudio-'))
  recents = join(dir, 'recents.json')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

const pdf = (name: string, text = '%PDF-1.4'): string => {
  const path = join(dir, name)
  writeFileSync(path, text)
  return path
}

describe('pdfPathsFromArgv', () => {
  it('returns only the PDF paths', () => {
    const argv = ['app.exe', '--flag', 'C:\\My Docs\\résumé ü.PDF', 'note.txt']
    expect(pdfPathsFromArgv(argv)).toEqual(['C:\\My Docs\\résumé ü.PDF'])
  })

  it('ignores switches that end in .pdf', () => {
    expect(pdfPathsFromArgv(['app.exe', '--log=C:\\a.pdf', '.'])).toEqual([])
  })
})

describe('addRecent', () => {
  it('puts the newest first with its name and time', () => {
    expect(addRecent([], 'C:\\docs\\a.pdf', 5)).toEqual([
      { path: 'C:\\docs\\a.pdf', name: 'a.pdf', openedAt: 5 }
    ])
  })

  it('moves a repeat to the front, whatever its letter case', () => {
    let list = addRecent([], 'C:\\a.pdf', 1)
    list = addRecent(list, 'C:\\b.pdf', 2)
    list = addRecent(list, 'c:\\A.pdf', 3)
    expect(list.map((r) => [r.path, r.openedAt])).toEqual([
      ['c:\\A.pdf', 3],
      ['C:\\b.pdf', 2]
    ])
  })

  it('caps at 12', () => {
    let list: ReturnType<typeof addRecent> = []
    for (let i = 0; i < 20; i++) list = addRecent(list, `C:\\${i}.pdf`, i)
    expect(list).toHaveLength(12)
    expect(list[0].name).toBe('19.pdf')
    expect(list[11].name).toBe('8.pdf')
  })
})

describe('recents file', () => {
  it.each(['', '{not json', 'null', '{}', '42'])('is empty for content %j', (text) => {
    writeFileSync(recents, text)
    expect(readRecents(recents)).toEqual([])
  })

  it('drops entries that are not PDF recents', () => {
    const good = { path: 'C:\\a.pdf', name: 'a.pdf', openedAt: 1 }
    const bad = [null, 'C:\\x.pdf', { path: 'C:\\secret.txt', openedAt: 1 }, { path: 'C:\\b.pdf' }]
    writeFileSync(recents, JSON.stringify([...bad, good]))
    expect(readRecents(recents)).toEqual([good])
  })

  it('round-trips', () => {
    const list = addRecent([], 'C:\\a.pdf', 1)
    writeRecents(recents, list)
    expect(readRecents(recents)).toEqual(list)
  })
})

describe('openPaths', () => {
  it('reads the files and records them', async () => {
    const path = pdf('spaced résumé.pdf')
    const [file] = (await openPaths([path], recents, 7)).files
    expect(file).toMatchObject({ path, name: 'spaced résumé.pdf', size: 8 })
    expect(Buffer.from(file.data).toString()).toBe('%PDF-1.4')
    // Its own buffer, not a view into Node's shared pool.
    expect(file.data.buffer.byteLength).toBe(8)
    expect(readRecents(recents)).toEqual([{ path, name: 'spaced résumé.pdf', openedAt: 7 }])
  })

  it('keeps what it can open and reports each failure', async () => {
    const good = pdf('good.pdf')
    const folder = join(dir, 'folder.pdf')
    mkdirSync(folder)
    const paths = [pdf('note.txt'), join(dir, 'gone.pdf'), folder, good]
    const { files, errors } = await openPaths(paths, recents, 1)
    expect(files.map((f) => f.name)).toEqual(['good.pdf'])
    expect(errors).toEqual([
      { name: 'note.txt', message: 'Only PDF files can be opened.' },
      { name: 'gone.pdf', message: 'gone.pdf no longer exists.' },
      { name: 'folder.pdf', message: "folder.pdf couldn't be opened." }
    ])
    expect(readRecents(recents).map((r) => r.name)).toEqual(['good.pdf'])
  })

  it('refuses a relative path', async () => {
    const { files, errors } = await openPaths(['relative.pdf'], recents, 1)
    expect(files).toEqual([])
    expect(errors).toHaveLength(1)
  })

  it('refuses a file over 1 GiB with its own message', async () => {
    const path = pdf('huge.pdf')
    truncateSync(path, 1024 ** 3 + 1)
    const message = 'huge.pdf is larger than 1 GB, which is too large to open.'
    expect(await openPaths([path], recents, 1)).toEqual({
      files: [],
      errors: [{ name: 'huge.pdf', message }]
    })
    writeRecents(recents, addRecent([], path, 1))
    await expect(openRecent(path, recents, 2)).rejects.toThrow(message)
    expect(readRecents(recents)).toHaveLength(1)
  })

  it('still opens the file when the recents list cannot be saved', async () => {
    mkdirSync(recents)
    expect((await openPaths([pdf('a.pdf')], recents, 1)).files).toHaveLength(1)
  })
})

describe('openRecent', () => {
  it('opens a listed file and moves it to the front', async () => {
    const a = pdf('a.pdf')
    await openPaths([a, pdf('b.pdf')], recents, 1)
    expect((await openRecent(a, recents, 2)).name).toBe('a.pdf')
    expect(readRecents(recents).map((r) => r.name)).toEqual(['a.pdf', 'b.pdf'])
  })

  it('refuses a path that is not in the list', async () => {
    const path = pdf('private.pdf')
    await expect(openRecent(path, recents, 1)).rejects.toThrow('not in your recent files')
    await expect(openRecent(undefined, recents, 1)).rejects.toThrow('not in your recent files')
    expect(readRecents(recents)).toEqual([])
  })

  it('removes a deleted file and says so', async () => {
    const path = pdf('a.pdf')
    await openPaths([path, pdf('b.pdf')], recents, 1)
    rmSync(path)
    await expect(openRecent(path, recents, 2)).rejects.toThrow(
      'a.pdf no longer exists. It was removed from recent files.'
    )
    expect(readRecents(recents).map((r) => r.name)).toEqual(['b.pdf'])
  })

  it('keeps a file that exists but cannot be read', async () => {
    const path = pdf('a.pdf')
    await openPaths([path], recents, 1)
    rmSync(path)
    mkdirSync(path)
    const before = readFileSync(recents, 'utf8')
    await expect(openRecent(path, recents, 2)).rejects.toThrow("a.pdf couldn't be opened.")
    expect(readFileSync(recents, 'utf8')).toBe(before)
  })
})

describe('queued files', () => {
  it('hands each queued path over once', () => {
    queueFiles(['C:\\a.pdf'])
    queueFiles(['C:\\b.pdf'])
    expect(takeQueued()).toEqual(['C:\\a.pdf', 'C:\\b.pdf'])
    expect(takeQueued()).toEqual([])
  })
})

describe('removeRecent', () => {
  it('drops only the named path, whatever its letter case, and leaves the file', async () => {
    const path = pdf('a.pdf')
    await openPaths([path, pdf('b.pdf')], recents, 1)
    removeRecent(path.toUpperCase(), recents)
    expect(readRecents(recents).map((r) => r.name)).toEqual(['b.pdf'])
    expect(readFileSync(path, 'utf8')).toBe('%PDF-1.4')
  })

  it('ignores anything that is not a listed path', async () => {
    await openPaths([pdf('a.pdf')], recents, 1)
    for (const value of [undefined, 5, {}, 'C:\\other.pdf']) removeRecent(value, recents)
    expect(readRecents(recents).map((r) => r.name)).toEqual(['a.pdf'])
  })
})
