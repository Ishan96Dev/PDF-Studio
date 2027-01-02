// Every file the app writes for the page goes through here. The page never
// names a place on disk that the user did not open or pick.
import { app, BrowserWindow, dialog, shell, type SaveDialogOptions } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { MAX_DOCUMENT_BYTES } from '../shared/limits'
import { safeFileName } from '../shared/fileName'
import { isPdfPath } from './recents'

// Windows paths are not case-sensitive.
const key = (path: string): string => path.toLowerCase()

// Opened or picked by the user this run: these may be saved over.
const writable = new Set<string>()
// Written this run: these may be shown in their folder.
const written = new Set<string>()
// Folders the user picked, by the token the page was given.
const folders = new Map<string, string>()

export const allowSaving = (path: string): void => void writable.add(key(path))

// The kinds of file the page may create. Nothing Windows would run.
const EXPORTS: Record<string, string> = {
  '.pdf': 'PDF files',
  '.docx': 'Word documents',
  '.txt': 'Text files',
  '.md': 'Markdown files',
  '.csv': 'CSV files',
  '.json': 'JSON files',
  '.png': 'PNG pictures',
  '.jpg': 'JPEG pictures',
  '.jpeg': 'JPEG pictures',
  '.webp': 'WebP pictures'
}

// Far longer than any real name; what is kept of it is much shorter.
const MAX_NAME = 32 * 1024

function bytesOf(data: unknown): Uint8Array {
  if (!(data instanceof Uint8Array) || !data.byteLength || data.byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error('Invalid file')
  }
  return data
}

function pdfOf(data: unknown): Uint8Array {
  const bytes = bytesOf(data)
  if (Buffer.from(bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error('Invalid file')
  return bytes
}

function exportName(name: unknown): string {
  if (typeof name !== 'string' || name.length > MAX_NAME || /[/\\]/.test(name)) throw new Error('Invalid file')
  const safe = safeFileName(name)
  if (!Object.hasOwn(EXPORTS, extname(safe).toLowerCase())) throw new Error('Invalid file')
  return safe
}

// Written beside the target and then given its name, so that a failure leaves
// whatever was there whole.
async function replace(path: string, data: Uint8Array): Promise<void> {
  const temp = join(dirname(path), `~${randomUUID()}.tmp`)
  try {
    await writeFile(temp, data, { flag: 'wx' })
    // A file that was downloaded keeps Windows' note of it.
    if (process.platform === 'win32') {
      const mark = await readFile(`${path}:Zone.Identifier`).catch(() => null)
      if (mark?.length) await writeFile(`${temp}:Zone.Identifier`, mark).catch(console.warn)
    }
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(console.error)
    console.error(error)
    throw new Error(`${basename(path)} couldn't be saved.`)
  }
  written.add(key(path))
}

export async function save(value: unknown): Promise<void> {
  const { path, data } = (value ?? {}) as { path?: unknown; data?: unknown }
  if (typeof path !== 'string' || !isAbsolute(path) || !isPdfPath(path) || !writable.has(key(path))) {
    throw new Error('That file cannot be saved to.')
  }
  await replace(path, pdfOf(data))
}

// The dialog itself asks before a file is replaced.
async function ask(options: SaveDialogOptions, window: BrowserWindow | null): Promise<string | null> {
  const result = await (window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options))
  return result.canceled || !result.filePath ? null : result.filePath
}

async function saveWhereChosen(
  name: string,
  data: Uint8Array,
  beside: unknown,
  window: BrowserWindow | null
): Promise<string | null> {
  // Suggested next to the file it came from, if the user opened that one.
  const folder =
    typeof beside === 'string' && writable.has(key(beside)) ? dirname(beside) : app.getPath('downloads')
  const ending = extname(name).toLowerCase()
  const path = await ask(
    { defaultPath: join(folder, name), filters: [{ name: EXPORTS[ending], extensions: [ending.slice(1)] }] },
    window
  )
  if (!path) return null
  await replace(path, data)
  return path
}

export async function saveDocumentAs(value: unknown, window: BrowserWindow | null): Promise<string | null> {
  const { name, data, beside } = (value ?? {}) as { name?: unknown; data?: unknown; beside?: unknown }
  const safe = exportName(name)
  if (!isPdfPath(safe)) throw new Error('Invalid file')
  const path = await saveWhereChosen(safe, pdfOf(data), beside, window)
  // From now on it is the document's own file.
  if (path && isPdfPath(path)) allowSaving(path)
  return path
}

export function exportFile(value: unknown, window: BrowserWindow | null): Promise<string | null> {
  const { name, data, beside } = (value ?? {}) as { name?: unknown; data?: unknown; beside?: unknown }
  return saveWhereChosen(exportName(name), bytesOf(data), beside, window)
}

export async function chooseFolder(window: BrowserWindow | null): Promise<string | null> {
  const options: Electron.OpenDialogOptions = { properties: ['openDirectory', 'createDirectory'] }
  const result = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))
  if (result.canceled || !result.filePaths[0]) return null
  const token = randomUUID()
  folders.set(token, result.filePaths[0])
  return token
}

// Never over an existing file: a clash is numbered.
export async function writeToFolder(value: unknown): Promise<string> {
  const { token, name, data } = (value ?? {}) as { token?: unknown; name?: unknown; data?: unknown }
  const folder = typeof token === 'string' ? folders.get(token) : undefined
  if (!folder) throw new Error('Choose a folder first.')
  const safe = exportName(name)
  const bytes = bytesOf(data)
  const ending = extname(safe)
  const stem = safe.slice(0, -ending.length)
  for (let n = 1; n < 10000; n++) {
    const path = join(folder, n === 1 ? safe : `${stem} (${n})${ending}`)
    try {
      await writeFile(path, bytes, { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      console.error(error)
      // Ours, and cut short.
      await rm(path, { force: true }).catch(console.error)
      throw new Error(`${safe} couldn't be saved.`)
    }
    written.add(key(path))
    return path
  }
  throw new Error(`${safe} couldn't be saved.`)
}

export function showInFolder(path: unknown): void {
  if (typeof path !== 'string' || !written.has(key(path))) throw new Error('Invalid file')
  shell.showItemInFolder(path)
}
