import { readFile, stat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import type { OpenedFile, OpenResult, RecentFile } from '../shared/api'
import { addRecent, isPdfPath, readRecents, samePath, writeRecents } from './recents'

// The PDFs named on a command line, as "Open with" passes them.
export function pdfPathsFromArgv(argv: string[]): string[] {
  return argv.filter((arg) => !arg.startsWith('-') && isPdfPath(arg))
}

const LONGEST_NAME = 200
// Names Windows keeps for devices, with or without an ending.
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i

// A file name out of a name a document suggests: no folders, nothing Windows
// refuses or reads as a device, and nothing that disguises the ending.
export function safeFileName(name: string): string {
  let safe = name
    .slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, '')
    .replace(/[<>:"|?*]/g, '_')
    // Windows drops trailing dots and spaces itself, which would change the name.
    .replace(/^\s+|(?<![\s.])[\s.]+$/g, '')
  if (/^[\s.]*$/.test(safe)) return 'attachment'
  if (RESERVED.test(safe)) safe = `_${safe}`
  if (safe.length > LONGEST_NAME) {
    const ending = /\.[^.]{1,16}$/.exec(safe)?.[0] ?? ''
    safe = safe.slice(0, LONGEST_NAME - ending.length) + ending
  }
  // A cut may have left half of a character.
  return safe.replace(/\p{Cs}/gu, '')
}

// Files the OS asked to open, held until the page takes them.
let queued: string[] = []

export function queueFiles(paths: string[]): void {
  queued.push(...paths)
}

export function takeQueued(): string[] {
  return queued.splice(0)
}

// The whole file is held in memory and copied to the page.
const MAX_BYTES = 1024 ** 3

// An error whose message is already written for the user.
class OpenError extends Error {}

async function readPdf(path: string): Promise<OpenedFile> {
  if (!isPdfPath(path) || !isAbsolute(path)) throw new OpenError('Only PDF files can be opened.')
  // A folder or device is not a file to read.
  const info = await stat(path)
  if (!info.isFile()) throw new Error('Not a file')
  if (info.size > MAX_BYTES) {
    throw new OpenError(`${basename(path)} is larger than 1 GB, which is too large to open.`)
  }
  // A copy, so the bytes own their buffer.
  const data = new Uint8Array(await readFile(path))
  return { path, name: basename(path), size: data.length, data }
}

const isMissing = (error: unknown): boolean =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')

// What the user is told; Node's own messages carry codes and full paths.
function explain(path: string, error: unknown): Error {
  if (error instanceof OpenError) return error
  return new Error(`${basename(path)} ${isMissing(error) ? 'no longer exists.' : "couldn't be opened."}`)
}

// A list that cannot be saved must not stop a file from opening.
function saveRecents(file: string, list: RecentFile[]): void {
  try {
    writeRecents(file, list)
  } catch (error) {
    console.error(error)
  }
}

function remember(recentsFile: string, path: string, now: number): void {
  saveRecents(recentsFile, addRecent(readRecents(recentsFile), path, now))
}

// Opens what it can and reports the rest.
export async function openPaths(paths: string[], recentsFile: string, now: number): Promise<OpenResult> {
  const result: OpenResult = { files: [], errors: [] }
  for (const path of paths) {
    try {
      result.files.push(await readPdf(path))
      remember(recentsFile, path, now)
    } catch (error) {
      result.errors.push({ name: basename(path), message: explain(path, error).message })
    }
  }
  return result
}

// Only ever removes from the list: for a file that turned out not to be a PDF.
export function removeRecent(path: unknown, recentsFile: string): void {
  if (typeof path !== 'string') return
  const list = readRecents(recentsFile)
  const rest = list.filter((recent) => !samePath(recent.path, path))
  if (rest.length < list.length) saveRecents(recentsFile, rest)
}

// The page may only name a path that is already in the list.
export async function openRecent(path: unknown, recentsFile: string, now: number): Promise<OpenedFile> {
  const recent =
    typeof path === 'string' ? readRecents(recentsFile).find((r) => samePath(r.path, path)) : undefined
  if (!recent) throw new Error('That file is not in your recent files.')
  try {
    const file = await readPdf(recent.path)
    remember(recentsFile, recent.path, now)
    return file
  } catch (error) {
    if (!isMissing(error)) throw explain(recent.path, error)
    saveRecents(
      recentsFile,
      readRecents(recentsFile).filter((r) => !samePath(r.path, recent.path))
    )
    throw new Error(`${recent.name} no longer exists. It was removed from recent files.`)
  }
}
