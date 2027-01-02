// Merging and splitting: files made from pages of other files.
import { PDFDocument } from '@cantoo/pdf-lib'
import { copyPagesInto } from '../../../edit/copy'
import { openPdf, randomSecret, readSecurity, savePdf } from '../../../edit/pdf'
import { pick, prune } from './pages'
import { splitPlan, type SplitBy } from './split'

export type Input = { name: string; bytes: Uint8Array; password?: string; owner?: string }
export type Merged = { bytes: Uint8Array; password?: string; owner?: string; failed: { name: string; message: string }[] }

export const LOCKED = 'It needs a password.'
export const UNREADABLE = "It isn't a readable PDF."

export type Inspection = { pages: number } | { error: string; locked: boolean }

// Whether a file can be read, and how many pages it has.
export async function inspect({ bytes, password }: { bytes: Uint8Array; password?: string }): Promise<Inspection> {
  try {
    const doc = await openPdf(bytes, password)
    return { pages: doc.getPageCount() }
  } catch (error) {
    const locked = /password|encrypt/i.test((error as Error).message)
    return { error: locked ? LOCKED : UNREADABLE, locked }
  }
}

export async function merge(inputs: Input[], progress?: (done: number, total: number) => void): Promise<Merged> {
  const out = await PDFDocument.create()
  const failed: Merged['failed'] = []
  // A result with a protected file in it is protected as that file was.
  let guard: { security: Awaited<ReturnType<typeof readSecurity>>; password?: string; owner: string } | undefined
  for (const [i, { name, bytes, password, owner }] of inputs.entries()) {
    try {
      const doc = await openPdf(bytes, password)
      const copies = await copyPagesInto(out, doc, doc.getPageIndices())
      copies.forEach((page) => out.addPage(page))
      const security = await readSecurity(bytes)
      if (security && !guard) guard = { security: { ...security, ref: null }, password, owner: owner || randomSecret() }
    } catch (error) {
      console.error(error)
      const locked = /password|encrypt/i.test((error as Error).message)
      failed.push({ name, message: locked ? LOCKED : UNREADABLE })
    }
    progress?.(i + 1, inputs.length)
  }
  if (!out.getPageCount()) throw new Error('None of the files could be read.')
  await out.flush()
  prune(out)
  const result = await savePdf(out, guard?.security ?? null, guard?.password, guard?.owner)
  return { bytes: result, password: guard?.password, owner: guard?.owner, failed }
}

// New files, one for each group of pages, each as protected as the source.
export async function extract(
  { bytes, password, owner, groups }: { bytes: Uint8Array; password?: string; owner?: string; groups: number[][] },
  progress?: (done: number, total: number) => void
): Promise<Uint8Array[]> {
  const security = await readSecurity(bytes)
  const source = await openPdf(bytes, password)
  const out: Uint8Array[] = []
  for (const group of groups) {
    const part = await pick(source, group)
    out.push(await savePdf(part, security && { ...security, ref: null }, password, owner))
    progress?.(out.length, groups.length)
  }
  return out
}

export async function split(
  {
    bytes,
    password,
    owner,
    by,
    bookmarks
  }: { bytes: Uint8Array; password?: string; owner?: string; by: SplitBy; bookmarks?: number[] },
  progress?: (done: number, total: number) => void
): Promise<{ pages: number[]; bytes: Uint8Array }[]> {
  const source = await openPdf(bytes, password)
  const count = source.getPageCount()
  let marks = bookmarks
  if ('maxBytes' in by) {
    // Each page on its own; what pages share is counted every time, so a part
    // is never larger than the sum.
    marks = []
    for (let page = 1; page <= count; page++) {
      marks.push((await (await pick(source, [page])).save()).length)
      progress?.(page, count * 2)
    }
  }
  const groups = splitPlan(count, by, marks)
  const files = await extract({ bytes, password, owner, groups }, progress)
  return files.map((file, i) => ({ pages: groups[i], bytes: file }))
}
