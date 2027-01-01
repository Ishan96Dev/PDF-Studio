import { readFile, stat } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import type { OpenedFile, RecentFile } from '../shared/api'
import { addRecent, isPdfPath, readRecents, samePath, writeRecents } from './recents'

// The PDFs named on a command line, as "Open with" passes them.
export function pdfPathsFromArgv(argv: string[]): string[] {
  return argv.filter((arg) => !arg.startsWith('-') && isPdfPath(arg))
}

// Files the OS asked to open, held until the page takes them.
let queued: string[] = []

export function queueFiles(paths: string[]): void {
  queued.push(...paths)
}

export function takeQueued(): string[] {
  return queued.splice(0)
}

async function readPdf(path: string): Promise<OpenedFile> {
  if (!isPdfPath(path) || !isAbsolute(path)) throw new Error('Only PDF files can be opened.')
  // A folder or device is not a file to read.
  if (!(await stat(path)).isFile()) throw new Error('Not a file')
  // A copy, so the bytes own their buffer.
  const data = new Uint8Array(await readFile(path))
  return { path, name: basename(path), size: data.length, data }
}

const isMissing = (error: unknown): boolean =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')

// What the user is told; Node's own messages carry codes and full paths.
function explain(path: string, error: unknown): Error {
  if (!isPdfPath(path)) return new Error('Only PDF files can be opened.')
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

// Opens what it can. It fails only if none of the paths could be opened.
export async function openPaths(paths: string[], recentsFile: string, now: number): Promise<OpenedFile[]> {
  const files: OpenedFile[] = []
  let failure: Error | undefined
  for (const path of paths) {
    try {
      files.push(await readPdf(path))
      remember(recentsFile, path, now)
    } catch (error) {
      failure ??= explain(path, error)
    }
  }
  if (failure && files.length === 0) throw failure
  return files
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
