import { app, BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Size } from '../shared/api'
import { MAX_PRINT_BYTES, MAX_PRINT_PAGE_BYTES, MAX_PRINT_PAGES } from '../shared/limits'
import { jpegFrom } from './picture'
import { pageFiles, printOptions } from './printLayout'

// The largest page side a PDF may have, in points.
const MAX_POINTS = 14400

// What the page is told. Anything else stays in this process's log.
const FAILED = "The pages couldn't be printed."
const BUSY = 'A document is already being printed. Finish or cancel it in the Windows print dialog.'
const TOO_MANY = `At most ${MAX_PRINT_PAGES.toLocaleString('en-US')} pages can be printed at once.`
const TOO_LARGE = 'These pages are too large to print at once. Print fewer pages at a time.'

// The one job at a time. Its pages are on disk, not held here.
type Job = {
  id: string
  count: number
  sizes: Size[]
  bytes: number
  parent: BrowserWindow
  stop: AbortController
  stopped: Promise<false>
  folder: Promise<string>
  // Settles when every page taken so far is written.
  writing: Promise<unknown>
  finishing: boolean
  // The system dialog is up: its own Cancel is now the way out.
  handedOff: boolean
  window?: BrowserWindow
  release(): void
  gone?: Promise<void>
}

let current: Job | null = null
// How the last job handed to the system ended.
let last: { id: string; outcome: Promise<boolean> } | null = null

// Where the pictures wait to be printed: in the profile, not the shared temp
// folder, and swept at start in case an earlier run ended in the middle.
const printFolder = (): string => join(app.getPath('userData'), 'print')

export const clearPrintFiles = (): Promise<void> =>
  rm(printFolder(), { recursive: true, force: true, maxRetries: 3 }).catch(console.error)

// At quit there is no time left to wait for anything.
export function removePrintFilesSync(): void {
  try {
    rmSync(printFolder(), { recursive: true, force: true, maxRetries: 3 })
  } catch (error) {
    // The next start sweeps it.
    console.error(error)
  }
}

// Frees the place for another job at once; the window and files follow.
function discard(job: Job): Promise<void> {
  if (current === job) current = null
  job.gone ??= (async () => {
    job.release()
    if (job.window && !job.window.isDestroyed()) job.window.destroy()
    // Nothing may still be writing when the folder is removed.
    await job.writing.catch(() => {})
    const folder = await job.folder.catch(() => null)
    if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(console.error)
  })()
  return job.gone
}

const abort = (job: Job): Promise<void> => {
  job.stop.abort()
  return discard(job)
}

export function cancelPrint(): Promise<void> {
  return current && !current.handedOff ? abort(current) : Promise.resolve()
}

export async function beginPrint(count: unknown, parent: BrowserWindow): Promise<string> {
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) throw new Error(FAILED)
  if (count > MAX_PRINT_PAGES) throw new Error(TOO_MANY)
  if (current) throw new Error(BUSY)
  const stop = new AbortController()
  const folder = mkdir(printFolder(), { recursive: true }).then(() => mkdtemp(join(printFolder(), 'job-')))
  // Seen again where it is used.
  folder.catch(() => {})
  const job: Job = {
    id: randomUUID(),
    count,
    sizes: [],
    bytes: 0,
    parent,
    stop,
    stopped: new Promise((resolve) => stop.signal.addEventListener('abort', () => resolve(false))),
    folder,
    writing: Promise.resolve(),
    finishing: false,
    handedOff: false,
    release: () => {}
  }
  current = job
  // The app window closing ends the job: the hidden one must not keep the app
  // alive. A page that reloads or crashes cannot finish what it began.
  const end = (): void => void abort(job)
  const endUnlessHandedOff = (): void => void (job.handedOff || abort(job))
  parent.once('closed', end)
  parent.webContents.once('did-navigate', endUnlessHandedOff)
  parent.webContents.once('render-process-gone', endUnlessHandedOff)
  job.release = () => {
    parent.off('closed', end)
    // The window may be gone already, and its contents with it.
    parent.webContents?.off('did-navigate', endUnlessHandedOff)
    parent.webContents?.off('render-process-gone', endUnlessHandedOff)
  }
  return job.id
}

// The job this message is about, if it is the one under way and still filling.
function filling(id: unknown, parent: BrowserWindow): Job {
  if (!current || current.id !== id || current.parent !== parent || current.finishing) throw new Error(FAILED)
  return current
}

const isSide = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_POINTS

// One page, in order, written as it arrives. A bad one ends the job.
export async function printPage(value: unknown, parent: BrowserWindow): Promise<void> {
  const { job: id, index, data, size } = (value ?? {}) as Record<string, unknown>
  const job = filling(id, parent)
  const refuse = async (message: string): Promise<never> => {
    await abort(job)
    throw new Error(message)
  }
  if (index !== job.sizes.length || index >= job.count) return refuse(FAILED)
  if (data instanceof Uint8Array && data.byteLength > MAX_PRINT_PAGE_BYTES) return refuse(TOO_LARGE)
  const picture = jpegFrom(data, MAX_PRINT_PAGE_BYTES)
  const { w, h } = (size ?? {}) as { w?: unknown; h?: unknown }
  if (!picture || !isSide(w) || !isSide(h)) return refuse(FAILED)
  job.bytes += picture.byteLength
  if (job.bytes > MAX_PRINT_BYTES) return refuse(TOO_LARGE)
  const number = job.sizes.push({ w, h })
  const written = job.writing.then(async () => writeFile(join(await job.folder, `${number}.jpg`), picture))
  job.writing = written
  try {
    await written
  } catch (error) {
    console.error(error)
    return refuse(FAILED)
  }
}

function hiddenWindow(parent: BrowserWindow): BrowserWindow {
  const window = new BrowserWindow({
    parent,
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // The page is pictures and a style sheet.
      javascript: false
    }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-redirect', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return window
}

// Opens the system's print dialog. False if the user cancels there.
const systemPrint = (window: BrowserWindow, first: Size): Promise<boolean> =>
  new Promise((resolve, reject) => {
    window.webContents.print(printOptions(first), (success, reason) => {
      if (success) resolve(true)
      else if (/cancel/i.test(reason)) resolve(false)
      else reject(new Error(reason))
    })
  })

// Resolves true once the system dialog has the job, false if cancelled before.
export async function finishPrint(id: unknown, parent: BrowserWindow): Promise<boolean> {
  const job = filling(id, parent)
  if (job.sizes.length !== job.count) throw new Error(FAILED)
  job.finishing = true
  const { signal } = job.stop
  try {
    await job.writing
    const folder = await job.folder
    const { html, css } = pageFiles(job.sizes)
    await writeFile(join(folder, 'print.css'), css)
    await writeFile(join(folder, 'print.html'), html)
    if (signal.aborted) return false
    job.window = hiddenWindow(parent)
    await Promise.race([job.window.loadFile(join(folder, 'print.html')), job.stopped])
    if (signal.aborted) return false
    job.handedOff = true
    const outcome = Promise.race([systemPrint(job.window, job.sizes[0]), job.stopped])
      .catch((error) => {
        console.error(error)
        throw new Error(FAILED)
      })
      .finally(() => discard(job))
    outcome.catch(() => {})
    last = { id: job.id, outcome }
    return true
  } catch (error) {
    await discard(job)
    if (signal.aborted) return false
    console.error(error)
    throw new Error(FAILED)
  }
}

// How the system dialog ended. The window and the files are gone by then.
export async function printResult(id: unknown): Promise<boolean> {
  if (!last || last.id !== id) throw new Error(FAILED)
  return last.outcome
}
