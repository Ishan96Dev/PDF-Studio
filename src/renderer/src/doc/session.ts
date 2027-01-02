import type { PDFDocumentProxy } from 'pdfjs-dist'
import { create } from 'zustand'
import type { OpenedFile, RecentFile } from '../../../shared/api'
import type { Snapshot } from '../edit/types'
import type { TaskId } from '../features/tasks'
import { toast } from '../ui/Toast'
import { readPageSizes } from '../view/usePageSizes'
import { createHistory, type History } from './history'
import { loadPdf, PasswordCancelled } from './pdfjs'

export type Session = {
  id: string
  name: string
  path: string
  size: number
  doc: PDFDocumentProxy
  page: number
  zoom: number | 'fit-width' | 'fit-page'
  rotation: 0 | 90 | 180 | 270
  layout: 'scroll' | 'single' | 'two'
  tool: 'select' | 'hand' | 'snapshot'
  night: boolean
  reader: boolean
  // The document as it now stands, and what opens it.
  bytes: Uint8Array
  password?: string
  // What is being typed and not yet written in.
  drafts: number
  // What the user has accepted that an edit will do to the file.
  agreed: { signature?: boolean; protection?: boolean }
  // Edited a signed file that has not since been saved as another.
  breaksSignature: boolean
  // The states undo and redo move between, and the one on disk.
  history: History<Snapshot>
  onDisk: Snapshot | null
  dirty: boolean
  canUndo: boolean
  canRedo: boolean
  // Counts the changes of the document, so that what is read from it is read again.
  revision: number
  // The user has agreed to this file being written over.
  overwriteOk: boolean
}

type Sessions = {
  sessions: Session[]
  activeId: string | null
  // The task chosen in the rail, whatever document is in front.
  task: TaskId
  open(file: OpenedFile): Promise<void>
  close(id: string): void
  setDrafts(id: string, drafts: number): void
  update(id: string, patch: Partial<Session>): void
  // A document made by a tool: it is no file until it is saved.
  openBytes(name: string, bytes: Uint8Array, password?: string, owner?: string): Promise<void>
  // Loads a snapshot and, once it has loaded, moves the history and shows it.
  show(id: string, snapshot: Snapshot, move: (history: History<Snapshot>) => void): Promise<void>
  // The snapshot is now what the file at this path holds.
  saved(id: string, snapshot: Snapshot, path: string): void
}

export const UNREADABLE = "This file isn't a readable PDF."

export const useRecents = create<{ items: RecentFile[]; refresh(): Promise<void> }>((set) => ({
  items: [],
  refresh: async () => set({ items: await window.studio.listRecents() })
}))

// The password the dialog is being asked for, one file at a time.
export type PasswordRequest = {
  name: string
  retry: boolean
  // A password has been given and is being tried.
  checking: boolean
  answer(password: string): void
  // Gives up on the file, even while a password is being tried.
  cancel(): void
}

export const usePasswordPrompt = create<{ request: PasswordRequest | null }>(() => ({ request: null }))

// There is one dialog, so a file keeps it from its first question until it has
// finished loading. Resolves with the function that gives it up.
let dialogFree = Promise.resolve()

function claimDialog(): Promise<() => void> {
  const before = dialogFree
  let done!: () => void
  dialogFree = new Promise((resolve) => (done = resolve))
  return before.then(() => () => {
    usePasswordPrompt.setState({ request: null })
    done()
  })
}

// The files being read and parsed, for the progress indicator.
export const useLoading = create<{ files: { id: number; name: string }[] }>(() => ({ files: [] }))

// Windows paths are not case-sensitive.
const key = (path: string): string => path.toLowerCase()

// Files still loading, so the same one arriving twice makes one tab.
const loading = new Map<string, Promise<void>>()

let lastId = 0

// The name at the end of a Windows path.
const fileName = (path: string): string => path.slice(path.lastIndexOf('\\') + 1)

const release = (doc: PDFDocumentProxy): void => void doc.loadingTask.destroy().catch(console.error)

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((value, i) => value === b[i])

// What the history says about the document on show.
const standing = (history: History<Snapshot>, onDisk: Snapshot | null, drafts = 0) => ({
  dirty: history.current !== onDisk || drafts > 0,
  canUndo: history.canUndo,
  canRedo: history.canRedo
})

export const useSessions = create<Sessions>((set, get) => {
  // Reads bytes as a document, asking for a password if need be. A password
  // already known is tried first. Undefined if the user gave up.
  const parse = async (
    name: string,
    bytes: Uint8Array,
    known?: string,
    // A document already on show is read again without a progress indicator,
    // which would flash over it at every edit and undo.
    quiet = false
  ): Promise<{ doc: PDFDocumentProxy; password?: string } | undefined> => {
    let doc: PDFDocumentProxy | undefined
    let password: string | undefined
    let leaveDialog: (() => void) | undefined
    const stop = new AbortController()
    // The dialog stays up between tries, so it does not blink on a wrong password.
    const askPassword = async (retry: boolean): Promise<string | null> => {
      // Cancelled while a password was being tried: nothing more is asked.
      if (stop.signal.aborted) return null
      if (!retry && known !== undefined) return (password = known)
      leaveDialog ??= await claimDialog()
      return new Promise((resolve) => {
        const request: PasswordRequest = {
          name,
          retry,
          checking: false,
          answer: (given) => {
            usePasswordPrompt.setState({ request: { ...request, checking: true } })
            password = given
            resolve(given)
          },
          cancel: () => {
            stop.abort()
            usePasswordPrompt.setState({ request: null })
            resolve(null)
          }
        }
        usePasswordPrompt.setState({ request })
      })
    }
    const progress = { id: ++lastId, name }
    if (!quiet) useLoading.setState(({ files }) => ({ files: [...files, progress] }))
    try {
      // A copy: PDF.js hands what it is given to its worker.
      doc = await loadPdf(bytes.slice(), askPassword, stop.signal)
      // A file can have a sound index and pages that cannot be read.
      await doc.getPage(1)
      // Cancelled just as it arrived.
      if (stop.signal.aborted) throw new PasswordCancelled()
      return { doc, password }
    } catch (error) {
      if (doc) release(doc)
      if (error instanceof PasswordCancelled) return
      throw error
    } finally {
      leaveDialog?.()
      useLoading.setState(({ files }) => ({ files: files.filter((f) => f !== progress) }))
    }
  }

  // As parse, telling the user what is wrong with a file.
  const load = async (file: OpenedFile, known?: string) => {
    try {
      return await parse(file.name, file.data, known)
    } catch (error) {
      console.error(error)
      // Only PDF.js saying so makes it a bad file. Anything else may be our fault.
      if ((error as Error).name !== 'InvalidPDFException') {
        toast(`${file.name} couldn't be opened.`, 'error')
        return
      }
      toast(UNREADABLE, 'error')
      // The main process listed it before anything had looked inside.
      if (file.path) await window.studio.removeRecent(file.path)
    }
  }

  const add = (file: OpenedFile, doc: PDFDocumentProxy, password: string | undefined, owner?: string): void => {
    const snapshot: Snapshot = { bytes: file.data, password, owner }
    const history = createHistory<Snapshot>(snapshot)
    const onDisk = file.path ? snapshot : null
    const session: Session = {
      id: `doc-${++lastId}`,
      name: file.name,
      path: file.path,
      size: file.size,
      doc,
      page: 1,
      zoom: 'fit-width',
      rotation: 0,
      layout: 'scroll',
      tool: 'select',
      night: false,
      reader: false,
      bytes: file.data,
      password,
      drafts: 0,
      agreed: {},
      breaksSignature: false,
      history,
      onDisk,
      ...standing(history, onDisk),
      revision: 0,
      overwriteOk: false
    }
    set(({ sessions }) => ({ sessions: [...sessions, session], activeId: session.id }))
  }

  const find = (id: string): Session | undefined => get().sessions.find((s) => s.id === id)

  // Puts a loaded document in place of a tab's old one.
  const replace = async (
    id: string,
    doc: PDFDocumentProxy,
    patch: (session: Session) => Partial<Session>
  ): Promise<void> => {
    // Read ahead, so the pages do not jump about as the new document arrives.
    await readPageSizes(doc).catch(console.error)
    const session = find(id)
    if (!session) return release(doc)
    get().update(id, {
      doc,
      page: Math.min(session.page, doc.numPages),
      revision: session.revision + 1,
      ...patch(session)
    })
    release(session.doc)
  }

  // The same file, changed on disk since it was opened: its tab is read again.
  const reopen = async (session: Session, file: OpenedFile): Promise<void> => {
    const loaded = await load(file, session.password)
    if (!loaded) return
    const snapshot = { bytes: file.data, password: loaded.password }
    const history = createHistory<Snapshot>(snapshot)
    await replace(session.id, loaded.doc, () => ({
      ...snapshot,
      agreed: {},
      breaksSignature: false,
      size: file.size,
      history,
      onDisk: snapshot,
      ...standing(history, snapshot),
      overwriteOk: false
    }))
  }

  return {
    sessions: [],
    activeId: null,
    task: 'read',

    open: async (file) => {
      const id = key(file.path)
      const open = id ? get().sessions.find((session) => key(session.path) === id) : undefined
      if (open) {
        set({ activeId: open.id })
        // Changes of the user's own are not thrown away.
        if (open.dirty || !open.onDisk || sameBytes(open.onDisk.bytes, file.data)) return
      }
      let pending = loading.get(id)
      if (!pending) {
        // Forgotten as soon as it is loaded, so a tab closed during the refresh
        // can be opened again.
        const work = open
          ? reopen(open, file)
          : load(file).then((loaded) => loaded && add(file, loaded.doc, loaded.password))
        pending = work.finally(() => loading.delete(id)).then(() => useRecents.getState().refresh())
        loading.set(id, pending)
      }
      return pending
    },

    openBytes: async (name, bytes, password, owner) => {
      const file = { path: '', name, size: bytes.length, data: bytes }
      const loaded = await load(file, password)
      if (loaded) add(file, loaded.doc, loaded.password, owner)
    },

    show: async (id, snapshot, move) => {
      const name = find(id)?.name
      if (name === undefined) return
      const loaded = await parse(name, snapshot.bytes, snapshot.password, true)
      if (!loaded) return
      if (!find(id)) return release(loaded.doc)
      await replace(id, loaded.doc, ({ history, onDisk, drafts }) => {
        move(history)
        return {
          bytes: snapshot.bytes,
          password: snapshot.password,
          size: snapshot.bytes.length,
          ...standing(history, onDisk, drafts)
        }
      })
    },

    saved: (id, snapshot, path) => {
      const session = find(id)
      if (!session) return
      get().update(id, {
        path,
        name: fileName(path),
        onDisk: snapshot,
        dirty: session.history.current !== snapshot || session.drafts > 0,
        overwriteOk: true
      })
    },

    setDrafts: (id, drafts) => {
      const session = find(id)
      if (session) get().update(id, { drafts, dirty: session.history.current !== session.onDisk || drafts > 0 })
    },

    close: (id) => {
      const { sessions, activeId } = get()
      const at = sessions.findIndex((session) => session.id === id)
      if (at < 0) return
      const rest = sessions.filter((session) => session.id !== id)
      set({
        sessions: rest,
        // The tab that slides into its place, or the one before it.
        activeId: activeId === id ? ((rest[at] ?? rest[at - 1])?.id ?? null) : activeId
      })
      release(sessions[at].doc)
    },

    update: (id, patch) =>
      set(({ sessions }) => ({ sessions: sessions.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  }
})
