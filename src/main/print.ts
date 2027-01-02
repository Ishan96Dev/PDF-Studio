import { app, BrowserWindow } from 'electron'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Size } from '../shared/api'
import { MAX_PRINT_BYTES, MAX_PRINT_PAGE_BYTES, MAX_PRINT_PAGES } from '../shared/limits'
import { pictureFrom } from './picture'

// The largest page side a PDF may have, in points.
const MAX_POINTS = 14400

const FAILED = "The pages couldn't be printed."

type Job = { pages: Buffer[]; sizes: Size[] }

const isSide = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_POINTS

// What the page sent, if it is pages this app could have drawn.
function jobFrom(value: unknown): Job | null {
  const { pages, sizes } = (value ?? {}) as { pages?: unknown; sizes?: unknown }
  if (!Array.isArray(pages) || !Array.isArray(sizes)) return null
  if (!pages.length || pages.length > MAX_PRINT_PAGES || pages.length !== sizes.length) return null
  const job: Job = { pages: [], sizes: [] }
  let total = 0
  for (let i = 0; i < pages.length; i++) {
    const page = pictureFrom(pages[i], MAX_PRINT_PAGE_BYTES)
    const { w, h } = (sizes[i] ?? {}) as { w?: unknown; h?: unknown }
    if (!page || !isSide(w) || !isSide(h)) return null
    total += page.byteLength
    if (total > MAX_PRINT_BYTES) return null
    job.pages.push(page)
    job.sizes.push({ w, h })
  }
  return job
}

// Where the pictures wait to be printed: in the profile, not the shared temp
// folder, and swept at start in case an earlier run ended in the middle.
const printFolder = (): string => join(app.getPath('userData'), 'print')

export const clearPrintFiles = (): Promise<void> =>
  rm(printFolder(), { recursive: true, force: true, maxRetries: 3 }).catch(console.error)

// Only numbers and names made here go into these; nothing from a document.
function pageFiles(sizes: Size[]): { html: string; css: string } {
  const classes = new Map<string, string>()
  const rules: string[] = []
  const body = sizes.map(({ w, h }, i) => {
    const key = `${w.toFixed(2)}pt ${h.toFixed(2)}pt`
    let name = classes.get(key)
    if (!name) {
      name = `s${classes.size}`
      classes.set(key, name)
      // A hair short of the paper, or rounding spills onto a blank page.
      const height = Math.max(0.5, h - 0.5).toFixed(2)
      rules.push(`@page ${name} { size: ${key}; margin: 0 }`)
      rules.push(`.${name} { page: ${name}; width: ${w.toFixed(2)}pt; height: ${height}pt }`)
    }
    return `<div class="${name}"><img src="${i + 1}.png" alt=""></div>`
  })
  const css = [
    'html, body { margin: 0; padding: 0 }',
    'div { overflow: hidden; break-after: page }',
    'div:last-child { break-after: auto }',
    'img { display: block; width: 100%; height: 100% }',
    ...rules
  ].join('\n')
  const policy = "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'"
  const html = [
    '<!doctype html>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<title>PDF Studio</title>',
    '<link rel="stylesheet" href="print.css">',
    ...body
  ].join('\n')
  return { html, css }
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
const systemPrint = (window: BrowserWindow): Promise<boolean> =>
  new Promise((resolve, reject) => {
    window.webContents.print(
      { silent: false, printBackground: true, margins: { marginType: 'none' } },
      (success, reason) => {
        if (success) resolve(true)
        else if (/cancel/i.test(reason)) resolve(false)
        else reject(new Error(reason))
      }
    )
  })

// The one job at a time. Once the system dialog is up, its own Cancel is the way
// out: the window behind it must stay.
let current: { stop: AbortController; handedOff: boolean } | null = null

export function cancelPrint(): void {
  if (current && !current.handedOff) current.stop.abort()
}

// Resolves false if cancelled. The window and the files are gone by then,
// however it ends.
export async function printPages(value: unknown, parent: BrowserWindow): Promise<boolean> {
  const job = jobFrom(value)
  if (!job) throw new Error('Invalid print job')
  if (current) throw new Error('A document is already being printed.')
  const mine = { stop: new AbortController(), handedOff: false }
  current = mine
  const { signal } = mine.stop
  // Closing the app window ends the job too; the hidden one must not keep the app alive.
  const closed = (): void => mine.stop.abort()
  parent.once('closed', closed)
  const stopped = new Promise<boolean>((resolve) => signal.addEventListener('abort', () => resolve(false)))
  let folder: string | undefined
  let window: BrowserWindow | undefined

  const run = async (): Promise<boolean> => {
    await mkdir(printFolder(), { recursive: true })
    folder = await mkdtemp(join(printFolder(), 'job-'))
    for (let i = 0; i < job.pages.length; i++) {
      if (signal.aborted) return false
      await writeFile(join(folder, `${i + 1}.png`), job.pages[i])
    }
    const { html, css } = pageFiles(job.sizes)
    await writeFile(join(folder, 'print.css'), css)
    await writeFile(join(folder, 'print.html'), html)
    if (signal.aborted) return false
    window = hiddenWindow(parent)
    await Promise.race([window.loadFile(join(folder, 'print.html')), stopped])
    if (signal.aborted) return false
    mine.handedOff = true
    return Promise.race([systemPrint(window), stopped])
  }

  // Kept so that nothing is still writing when the folder is removed.
  const running = run()
  try {
    return await running
  } catch (error) {
    if (signal.aborted) return false
    console.error(error)
    throw new Error(FAILED)
  } finally {
    parent.off('closed', closed)
    if (window && !window.isDestroyed()) window.destroy()
    if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(console.error)
    current = null
  }
}
