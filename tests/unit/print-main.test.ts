import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelPrint, clearPrintFiles, printPages } from '../../src/main/print'
import { MAX_PRINT_PAGE_BYTES, MAX_PRINT_PAGES } from '../../src/shared/limits'

const state = vi.hoisted(() => ({
  userData: '',
  windows: [] as any[],
  // What the window does when asked to load and to print.
  load: async (_file: string): Promise<void> => {},
  print: (_callback: (ok: boolean, reason: string) => void): void => {}
}))

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  BrowserWindow: class {
    destroyed = false
    seen: Record<string, string> = {}
    file = ''
    events = new Map<string, (...args: any[]) => void>()
    openHandler: () => { action: string } = () => ({ action: 'allow' })
    printOptions: unknown
    constructor(public options: any) {
      state.windows.push(this)
    }
    webContents = {
      on: (name: string, listener: (...args: any[]) => void) => void this.events.set(name, listener),
      setWindowOpenHandler: (handler: () => { action: string }) => void (this.openHandler = handler),
      print: (options: unknown, callback: (ok: boolean, reason: string) => void) => {
        this.printOptions = options
        state.print(callback)
      }
    }
    async loadFile(file: string) {
      this.file = file
      for (const name of readdirSync(dirname(file))) {
        if (!name.endsWith('.png')) this.seen[name] = readFileSync(join(dirname(file), name), 'utf8')
        else this.seen[name] = String(readFileSync(join(dirname(file), name)).length)
      }
      await state.load(file)
    }
    isDestroyed = () => this.destroyed
    destroy = () => void (this.destroyed = true)
  }
}))

const root = mkdtempSync(join(tmpdir(), 'pdfstudio-print-unit-'))
state.userData = root
afterAll(() => rmSync(root, { recursive: true, force: true }))

function png(width = 10, height = 10, length = 40): Uint8Array {
  const bytes = Buffer.alloc(length)
  bytes.write('\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR', 'latin1')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  return new Uint8Array(bytes)
}

const A4 = { w: 595, h: 842 }
const job = (count = 2) => ({
  pages: Array.from({ length: count }, () => png()),
  sizes: Array.from({ length: count }, () => A4)
})

const parent = () => {
  const closed = new Set<() => void>()
  return {
    once: (_name: string, listener: () => void) => void closed.add(listener),
    off: (_name: string, listener: () => void) => void closed.delete(listener),
    close: () => closed.forEach((listener) => listener())
  }
}
const run = (value: unknown, from = parent()) => printPages(value, from as never)
const leftovers = () => (existsSync(join(root, 'print')) ? readdirSync(join(root, 'print')) : [])

describe('print', () => {
  beforeEach(() => {
    state.windows.length = 0
    state.load = async () => {}
    state.print = (callback) => callback(true, '')
  })

  it.each([
    ['nothing', undefined],
    ['no pages', { pages: [], sizes: [] }],
    ['pages that are not a list', { pages: png(), sizes: [A4] }],
    ['a size missing', { pages: [png(), png()], sizes: [A4] }],
    ['a page that is not bytes', { pages: ['x'], sizes: [A4] }],
    ['a page that is not a PNG', { pages: [new Uint8Array(40)], sizes: [A4] }],
    ['a short page', { pages: [png().slice(0, 12)], sizes: [A4] }],
    ['a picture too large to decode', { pages: [png(20_000, 20_000)], sizes: [A4] }],
    ['a page over the byte limit', { pages: [png(10, 10, MAX_PRINT_PAGE_BYTES + 1)], sizes: [A4] }],
    ['too many pages', job(MAX_PRINT_PAGES + 1)],
    ['a zero size', { pages: [png()], sizes: [{ w: 0, h: 842 }] }],
    ['a negative size', { pages: [png()], sizes: [{ w: 595, h: -1 }] }],
    ['an endless size', { pages: [png()], sizes: [{ w: Infinity, h: 842 }] }],
    ['a size that is not a number', { pages: [png()], sizes: [{ w: '595pt', h: 842 }] }],
    ['a size that is nothing', { pages: [png()], sizes: [null] }],
    ['a size past what a PDF allows', { pages: [png()], sizes: [{ w: 1e9, h: 842 }] }]
  ])('refuses %s and opens no window', async (_name, value) => {
    await expect(run(value)).rejects.toThrow('Invalid print job')
    expect(state.windows).toHaveLength(0)
  })

  it('refuses more bytes in all than the total limit', async () => {
    // The same page many times over, so the test itself stays small.
    const page = png(10, 10, MAX_PRINT_PAGE_BYTES)
    await expect(run({ pages: Array(9).fill(page), sizes: Array(9).fill(A4) })).rejects.toThrow('Invalid print job')
    expect(state.windows).toHaveLength(0)
  })

  it('prints from a locked down hidden window and clears up', async () => {
    expect(await run({ pages: [png(), png()], sizes: [A4, { w: 842, h: 595 }] })).toBe(true)
    const [window] = state.windows
    expect(window.options).toMatchObject({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false }
    })
    expect(window.options.webPreferences.preload).toBeUndefined()
    const blocked = vi.fn()
    window.events.get('will-navigate')!({ preventDefault: blocked })
    window.events.get('will-redirect')!({ preventDefault: blocked })
    expect(blocked).toHaveBeenCalledTimes(2)
    expect(window.openHandler()).toEqual({ action: 'deny' })
    // A system dialog, never a silent job.
    expect(window.printOptions).toMatchObject({ silent: false })

    const html = window.seen['print.html']
    expect(html).toContain("default-src 'none'; img-src 'self'; style-src 'self'")
    expect(html).not.toContain('<script')
    expect(html.match(/<img /g)).toHaveLength(2)
    const css = window.seen['print.css']
    expect(css).toContain('size: 595.00pt 842.00pt')
    expect(css).toContain('size: 842.00pt 595.00pt')

    expect(window.destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('answers no when the system dialog is cancelled', async () => {
    state.print = (callback) => callback(false, 'Print job canceled')
    expect(await run(job())).toBe(false)
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('clears up when printing fails', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    state.print = (callback) => callback(false, 'Invalid printer settings')
    await expect(run(job())).rejects.toThrow("couldn't be printed")
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('clears up when the page does not load', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    state.load = async () => {
      throw new Error('ERR_FAILED')
    }
    await expect(run(job())).rejects.toThrow("couldn't be printed")
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('stops on Cancel before the dialog, even if the load never ends', async () => {
    state.load = () => new Promise(() => {})
    const printed = vi.fn()
    state.print = printed
    const result = run(job())
    await vi.waitFor(() => expect(state.windows[0]?.file).toBeTruthy())
    cancelPrint()
    expect(await result).toBe(false)
    expect(printed).not.toHaveBeenCalled()
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('stops on a Cancel that arrives while the files are written', async () => {
    const result = run(job(20))
    cancelPrint()
    expect(await result).toBe(false)
    expect(state.windows.every((w) => w.destroyed)).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('leaves the window alone once the system dialog is up, until the app window closes', async () => {
    state.print = () => {}
    const from = parent()
    const result = run(job(), from)
    await vi.waitFor(() => expect(state.windows[0]?.printOptions).toBeTruthy())
    cancelPrint()
    expect(state.windows[0].destroyed).toBe(false)
    await expect(run(job())).rejects.toThrow('already')
    from.close()
    expect(await result).toBe(false)
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('removes what an earlier run left behind', async () => {
    mkdirSync(join(root, 'print', 'job-old'), { recursive: true })
    writeFileSync(join(root, 'print', 'job-old', '1.png'), 'x')
    await clearPrintFiles()
    expect(existsSync(join(root, 'print'))).toBe(false)
  })
})
