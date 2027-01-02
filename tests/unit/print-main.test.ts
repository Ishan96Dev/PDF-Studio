import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  beginPrint,
  cancelPrint,
  clearPrintFiles,
  finishPrint,
  printPage,
  printResult,
  removePrintFilesSync
} from '../../src/main/print'

const state = vi.hoisted(() => ({
  userData: '',
  windows: [] as any[],
  // What the window does when asked to load and to print.
  load: async (_file: string): Promise<void> => {},
  print: (_callback: (ok: boolean, reason: string) => void): void => {}
}))

// Small limits, so that the test does not write gigabytes to reach them.
vi.mock('../../src/shared/limits', async (original) => ({
  ...(await original<typeof import('../../src/shared/limits')>()),
  MAX_PRINT_PAGES: 5,
  MAX_PRINT_PAGE_BYTES: 1000,
  MAX_PRINT_BYTES: 2500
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
      for (const name of readdirSync(dirname(file))) this.seen[name] = String(readFileSync(join(dirname(file), name), 'utf8'))
      await state.load(file)
    }
    isDestroyed = () => this.destroyed
    destroy = () => void (this.destroyed = true)
  }
}))

const root = mkdtempSync(join(tmpdir(), 'pdfstudio-print-unit-'))
state.userData = root
afterAll(() => rmSync(root, { recursive: true, force: true }))

// The start of a baseline JPEG, which is all that is read of it.
function jpeg(width = 10, height = 10, length = 40, frame = 0xc0): Uint8Array {
  const bytes = Buffer.alloc(length)
  bytes.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, frame, 0, 11, 8])
  bytes.writeUInt16BE(height, 13)
  bytes.writeUInt16BE(width, 15)
  return new Uint8Array(bytes)
}

const A4 = { w: 595, h: 842 }
const FAILED = "The pages couldn't be printed."

const parent = () => {
  const listeners = new Map<string, () => void>()
  const on = (name: string, listener: () => void) => void listeners.set(name, listener)
  const off = (name: string) => void listeners.delete(name)
  return { once: on, off, webContents: { once: on, off }, emit: (name: string) => listeners.get(name)?.() }
}
let app = parent()

const begin = (count: unknown, from = app) => beginPrint(count, from as never)
const page = (job: string, index: number, data: unknown = jpeg(), size: unknown = A4, from = app) =>
  printPage({ job, index, data, size }, from as never)
const finish = (job: unknown, from = app) => finishPrint(job, from as never)
async function filled(count = 2): Promise<string> {
  const job = await begin(count)
  for (let i = 0; i < count; i++) await page(job, i)
  return job
}
const leftovers = () => (existsSync(join(root, 'print')) ? readdirSync(join(root, 'print')) : [])
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {})

describe('print', () => {
  beforeEach(() => {
    app = parent()
    state.windows.length = 0
    state.load = async () => {}
    state.print = (callback) => callback(true, '')
  })
  afterEach(async () => {
    app.emit('closed')
    await cancelPrint()
    await vi.waitFor(() => expect(leftovers()).toEqual([]))
    vi.restoreAllMocks()
  })

  it.each([0, -1, 1.5, '2', null, undefined, NaN])('refuses to start a job of %j pages', async (count) => {
    await expect(begin(count)).rejects.toThrow(FAILED)
    expect(leftovers()).toEqual([])
  })

  it('says how many pages are too many, before any is sent', async () => {
    await expect(begin(6)).rejects.toThrow('At most 5 pages')
    // Nothing is held by a refused job.
    await begin(1)
  })

  it('writes each page to disk as it arrives', async () => {
    const job = await begin(2)
    await page(job, 0)
    const [folder] = leftovers()
    expect(readdirSync(join(root, 'print', folder))).toEqual(['1.jpg'])
    await page(job, 1)
    expect(readdirSync(join(root, 'print', folder))).toEqual(['1.jpg', '2.jpg'])
  })

  it.each([
    ['a page that is not bytes', 'x', A4],
    ['a page that is not a JPEG', new Uint8Array(40), A4],
    ['a PNG', new Uint8Array(Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR\0\0\0\x0a\0\0\0\x0a', 'latin1')), A4],
    ['a JPEG with no frame header', jpeg().slice(0, 8), A4],
    ['a picture too large to decode', jpeg(20_000, 20_000), A4],
    ['a picture with no size', jpeg(0, 10), A4],
    ['a zero size', jpeg(), { w: 0, h: 842 }],
    ['an endless size', jpeg(), { w: Infinity, h: 842 }],
    ['a size that is not a number', jpeg(), { w: '595pt', h: 842 }],
    ['a size that is nothing', jpeg(), null],
    ['a size past what a PDF allows', jpeg(), { w: 1e9, h: 842 }]
  ])('refuses %s and drops the job', async (_name, data, size) => {
    const job = await begin(2)
    await expect(page(job, 0, data, size)).rejects.toThrow(FAILED)
    await expect(page(job, 0)).rejects.toThrow(FAILED)
    await begin(1)
  })

  it('reads the size of a progressive JPEG too', async () => {
    const job = await begin(1)
    await page(job, 0, jpeg(10, 10, 40, 0xc2))
  })

  it.each([
    ['a page over the byte limit', [1001]],
    ['more in all than the total limit', [900, 900, 900]]
  ])('says %s is too large', async (_name, lengths) => {
    const job = await begin(lengths.length)
    const sent = (async () => {
      for (const [i, length] of lengths.entries()) await page(job, i, jpeg(10, 10, length))
    })()
    await expect(sent).rejects.toThrow('fewer pages')
    await vi.waitFor(() => expect(leftovers()).toEqual([]))
  })

  it('takes pages only in order, and only as many as were announced', async () => {
    const job = await begin(2)
    await expect(page(job, 1)).rejects.toThrow(FAILED)
    const next = await begin(1)
    await page(next, 0)
    await expect(page(next, 1)).rejects.toThrow(FAILED)
  })

  it('ignores a page for another job, or from another window, without harm to this one', async () => {
    const job = await begin(1)
    await expect(page('nope', 0)).rejects.toThrow(FAILED)
    await expect(page(job, 0, jpeg(), A4, parent())).rejects.toThrow(FAILED)
    await expect(finish(job, parent())).rejects.toThrow(FAILED)
    await page(job, 0)
    expect(await finish(job)).toBe(true)
    expect(await printResult(job)).toBe(true)
  })

  it('will not finish a job with pages missing', async () => {
    const job = await begin(2)
    await page(job, 0)
    await expect(finish(job)).rejects.toThrow(FAILED)
    expect(state.windows).toHaveLength(0)
  })

  it('prints from a locked down hidden window on chosen paper and clears up', async () => {
    const job = await filled()
    expect(await finish(job)).toBe(true)
    expect(await printResult(job)).toBe(true)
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
    expect(window.printOptions).toMatchObject({ silent: false, pageSize: 'A4', landscape: false })
    expect(Object.keys(window.seen).sort()).toEqual(['1.jpg', '2.jpg', 'print.css', 'print.html'])
    expect(window.destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('refuses a second job while one is under way, saying why', async () => {
    await begin(1)
    await expect(begin(1)).rejects.toThrow('already being printed')
  })

  it('is free for a new job the moment one is cancelled', async () => {
    const job = await filled()
    const cancelled = cancelPrint()
    const next = begin(1)
    await expect(next).resolves.toBeTruthy()
    await cancelled
    await expect(page(job, 0)).rejects.toThrow(FAILED)
    await page(await next, 0)
    expect(leftovers()).toHaveLength(1)
  })

  it('answers no when the system dialog is cancelled', async () => {
    state.print = (callback) => callback(false, 'Print job canceled')
    const job = await filled()
    await finish(job)
    expect(await printResult(job)).toBe(false)
    expect(leftovers()).toEqual([])
  })

  it('clears up when printing fails, without passing the reason on', async () => {
    quiet()
    state.print = (callback) => callback(false, 'Invalid printer settings')
    const job = await filled()
    await finish(job)
    await expect(printResult(job)).rejects.toThrow(FAILED)
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('clears up when print() itself throws', async () => {
    quiet()
    state.print = () => {
      throw new RangeError('height and width properties must be minimum 352 microns.')
    }
    const job = await filled()
    await finish(job)
    await expect(printResult(job)).rejects.toThrow(FAILED)
    expect(leftovers()).toEqual([])
  })

  it('clears up when the page does not load', async () => {
    quiet()
    state.load = async () => {
      throw new Error('ERR_FAILED (-2) loading file:///C:/Users/someone/print.html')
    }
    const job = await filled()
    await expect(finish(job)).rejects.toThrow(new Error(FAILED))
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('stops on Cancel before the dialog, even if the load never ends', async () => {
    state.load = () => new Promise(() => {})
    const printed = vi.fn()
    state.print = printed
    const result = finish(await filled())
    await vi.waitFor(() => expect(state.windows[0]?.file).toBeTruthy())
    await cancelPrint()
    expect(await result).toBe(false)
    expect(printed).not.toHaveBeenCalled()
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it('leaves the window alone once the system dialog is up, until the app window closes', async () => {
    state.print = () => {}
    const job = await filled()
    expect(await finish(job)).toBe(true)
    const result = printResult(job)
    await cancelPrint()
    expect(state.windows[0].destroyed).toBe(false)
    await expect(begin(1)).rejects.toThrow('already being printed')
    app.emit('closed')
    expect(await result).toBe(false)
    expect(state.windows[0].destroyed).toBe(true)
    expect(leftovers()).toEqual([])
  })

  it.each(['did-navigate', 'render-process-gone'])('drops a half sent job when the page goes (%s)', async (event) => {
    await begin(2)
    app.emit(event)
    await begin(1)
  })

  it('removes what is there at once when the app quits', () => {
    mkdirSync(join(root, 'print', 'job-old'), { recursive: true })
    writeFileSync(join(root, 'print', 'job-old', '1.jpg'), 'x')
    removePrintFilesSync()
    expect(existsSync(join(root, 'print'))).toBe(false)
  })

  it('removes what an earlier run left behind', async () => {
    mkdirSync(join(root, 'print', 'job-old'), { recursive: true })
    await clearPrintFiles()
    expect(existsSync(join(root, 'print'))).toBe(false)
  })
})
