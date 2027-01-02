// What the buttons and dialogs do.
import { create } from 'zustand'
import type { OpenedFile } from '../../../../shared/api'
import { runBusy } from '../../app/busy'
import { applyEdit, commitBytes, prepare } from '../../doc/edit'
import { permit } from '../../doc/guard'
import { useSessions, type Session } from '../../doc/session'
import { runTask } from '../../edit/client'
import type { EditOp } from '../../edit/types'
import { toast } from '../../ui'
import type { Compressed, Level } from './core/compress'
import type { Merged, Input } from './core/merge'
import type { SplitBy } from './core/split'
import type { PageChoice } from './core/images'
import * as render from './render'
import { showTask } from '../show'

export type Kind =
  | 'split'
  | 'crop'
  | 'resize'
  | 'insertBlank'
  | 'watermark'
  | 'numbers'
  | 'password'
  | 'compress'
  | 'grayscale'
  | 'word'
  | 'images'
  | 'text'
  | 'pictures'

export type Request =
  | { kind: Kind; sessionId: string; pages?: number[] }
  | { kind: 'merge'; sessionId?: string; files?: OpenedFile[] }
  | { kind: 'fromPictures'; files: OpenedFile[] }
  | { kind: 'done'; title: string; message: string; path?: string }

// The dialog of this area that is open, if any.
export const useDialog = create<{ request: Request | null }>(() => ({ request: null }))

export const ask = (request: Request): void => useDialog.setState({ request })
export const close = (): void => useDialog.setState({ request: null })

export const stem = (name: string): string => name.replace(/\.pdf$/i, '') || 'document'

const size = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

export const allPages = (session: Session): number[] => Array.from({ length: session.doc.numPages }, (_, i) => i + 1)

// One change to the open document. Resolves true once it has been made.
export async function edit(session: Session, label: string, op: EditOp): Promise<boolean> {
  const done = await runBusy(label, async (signal, progress) => {
    await applyEdit(session.id, op, { signal, progress })
    return true
  })
  return done === true
}

type Output = { name: string; data: Uint8Array }

// The document with everything typed into it, or undefined to stop here.
async function ready(session: Session, options?: { marks?: boolean }): Promise<Session | undefined> {
  if (!(await prepare(session.id, options))) return
  return useSessions.getState().sessions.find((s) => s.id === session.id)
}

// One file is saved where the user says; several go into a folder they choose.
export async function writeOut(outputs: Output[], beside?: string): Promise<void> {
  try {
    await write(outputs, beside)
  } catch (error) {
    console.error(error)
    toast(error instanceof Error ? error.message : 'The file could not be saved.', 'error')
  }
}

async function write(outputs: Output[], beside?: string): Promise<void> {
  let path: string | undefined
  if (outputs.length === 1) {
    path = (await window.studio.exportFile(outputs[0].name, outputs[0].data, beside || undefined)) ?? undefined
    if (!path) return
  } else {
    const folder = await window.studio.chooseFolder()
    if (!folder) return
    const written = await runBusy('Saving the files', async (signal, progress) => {
      const paths: string[] = []
      for (const { name, data } of outputs) {
        signal.throwIfAborted()
        paths.push(await window.studio.writeToFolder(folder, name, data))
        progress(paths.length, outputs.length)
      }
      return paths
    })
    path = written?.[0]
    if (!path) return
  }
  const name = path.slice(path.lastIndexOf('\\') + 1)
  ask({
    kind: 'done',
    title: 'Saved',
    message: outputs.length === 1 ? `${name} was saved.` : `${outputs.length} files were saved.`,
    path
  })
}

// Turns the pages of a document into files and saves them.
async function exportFrom(
  asked: Session,
  label: string,
  make: (doc: Session['doc'], work: render.Work) => Promise<Output[]>
): Promise<void> {
  const session = await ready(asked)
  if (!session) return
  const outputs = await runBusy(label, (signal, progress) =>
    // A copy of the document of its own, so that closing the tab does not stop it.
    render.withDoc(session.bytes, session.password, (doc) => make(doc, { signal, progress }))
  )
  if (outputs) await writeOut(outputs, session.path)
}

export const exportImages = (session: Session, pages: number[], options: { format: 'png' | 'jpeg'; dpi: number }) =>
  exportFrom(session, 'Making pictures', (doc, work) => render.toImages(doc, pages, options, stem(session.name), work))

export const exportPictures = (session: Session, pages: number[]) =>
  exportFrom(session, 'Finding pictures', (doc, work) => render.extractImages(doc, pages, stem(session.name), work))

export const exportText = (session: Session, pages: number[]) =>
  exportFrom(session, 'Reading the text', async (doc, work) => [
    { name: `${stem(session.name)}.txt`, data: new TextEncoder().encode(await render.toText(doc, pages, work)) }
  ])

export const exportWord = (session: Session, pages: number[]) =>
  exportFrom(session, 'Converting to Word', async (doc, work) => [
    { name: `${stem(session.name)}.docx`, data: await render.toWord(doc, pages, work) }
  ])

export async function extractPages(asked: Session, pages: number[]): Promise<void> {
  const session = await ready(asked)
  if (!session) return
  const out = await runBusy('Extracting pages', (signal, progress) =>
    runTask<Uint8Array[]>(
      'organize.extract',
      { bytes: session.bytes, password: session.password, owner: session.history.current.owner, groups: [pages] },
      { signal, progress }
    )
  )
  if (out) await writeOut([{ name: `${stem(session.name)}-pages.pdf`, data: out[0] }], session.path)
}

export async function splitDocument(asked: Session, by: SplitBy): Promise<void> {
  const session = await ready(asked)
  if (!session) return
  const parts = await runBusy('Splitting', async (signal, progress) => {
    const bookmarks = 'bookmarks' in by ? await render.bookmarkStarts(session.doc) : undefined
    return runTask<{ bytes: Uint8Array }[]>(
      'organize.split',
      { bytes: session.bytes, password: session.password, owner: session.history.current.owner, by, bookmarks },
      { signal, progress }
    )
  })
  if (!parts) return
  await writeOut(
    parts.map(({ bytes }, i) => ({ name: `${stem(session.name)}-part-${i + 1}.pdf`, data: bytes })),
    session.path
  )
}

// `open` is the input that is the document in front, taken as it now stands.
export async function mergeFiles(given: Input[], open?: { sessionId: string; index: number }): Promise<void> {
  let inputs = given
  const front = open && useSessions.getState().sessions.find((s) => s.id === open.sessionId)
  if (front && open.index >= 0) {
    const session = await ready(front)
    if (!session) return
    const { bytes, password } = session
    const owner = session.history.current.owner
    inputs = given.map((input, i) => (i === open.index ? { ...input, bytes, password, owner } : input))
  }
  const result = await runBusy('Merging', (signal, progress) =>
    runTask<Merged>('organize.merge', { inputs }, { signal, progress })
  )
  if (!result) return
  for (const { name, message } of result.failed) toast(`${name} was left out. ${message}`, 'error')
  await useSessions.getState().openBytes('merged.pdf', result.bytes, result.password, result.owner)
  showTask('read')
  toast('Merged. Save it to keep it.', 'success')
}

export async function picturesToPdf(
  pictures: OpenedFile[],
  options: { page: PageChoice; margin: number }
): Promise<void> {
  const bytes = await runBusy('Making the PDF', async (signal, progress) => {
    const images: { name: string; bytes: Uint8Array }[] = []
    for (const file of pictures) {
      signal.throwIfAborted()
      images.push(await render.usablePicture(file.name, file.data))
    }
    return runTask<Uint8Array>('organize.imagesToPdf', { images, ...options }, { signal, progress })
  })
  if (!bytes) return
  await useSessions.getState().openBytes('pictures.pdf', bytes)
  showTask('read')
  toast('The PDF is ready. Save it to keep it.', 'success')
}

export async function compressDocument(asked: Session, level: Level): Promise<void> {
  let session = await ready(asked, { marks: false })
  if (!session) return
  try {
    // Asked before the work, which is made with what is then known.
    await permit(session.id)
  } catch {
    return
  }
  session = useSessions.getState().sessions.find((s) => s.id === asked.id)!
  const owner = session.history.current.owner
  const result = await runBusy('Compressing', async (signal, progress) => {
    const result = await runTask<Compressed>(
      'organize.compress',
      { bytes: session.bytes, password: session.password, owner, level },
      { signal, progress }
    )
    if (result.after < result.before) await commitBytes(session.id, result.bytes, session.password, { owner })
    return result
  })
  if (!result) return
  const { before, after } = result
  ask({
    kind: 'done',
    title: after < before ? 'Compressed' : 'Already small',
    message:
      after < before
        ? `${size(before)} is now ${size(after)}, ${Math.max(1, Math.round((100 * (before - after)) / before))}% smaller. Save to keep it, or undo.`
        : `This file is already as small as this level can make it (${size(before)}). Nothing was changed.`
  })
}

export async function makeGrey(asked: Session): Promise<void> {
  let session = await ready(asked, { marks: false })
  if (!session) return
  try {
    await permit(session.id)
  } catch {
    return
  }
  session = useSessions.getState().sessions.find((s) => s.id === asked.id)!
  const owner = session.history.current.owner
  const done = await runBusy('Removing colour', async (signal, progress) => {
    const sheets = await render.withDoc(session.bytes, session.password, (doc) =>
      render.greySheets(doc, { signal, progress })
    )
    const bytes = await runTask<Uint8Array>(
      'organize.fromPictures',
      { sheets, like: session.bytes, password: session.password, owner },
      { signal }
    )
    signal.throwIfAborted()
    await commitBytes(session.id, bytes, session.password, { owner })
    return true
  })
  if (done) toast('The pages are now grey. Save to keep it, or undo.', 'success')
}
