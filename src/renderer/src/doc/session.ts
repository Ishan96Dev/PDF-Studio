import type { PDFDocumentProxy } from 'pdfjs-dist'
import { create } from 'zustand'
import type { OpenedFile, RecentFile } from '../../../shared/api'
import { toast } from '../ui/Toast'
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
}

type Sessions = {
  sessions: Session[]
  activeId: string | null
  open(file: OpenedFile): Promise<void>
  close(id: string): void
  update(id: string, patch: Partial<Session>): void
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

const release = (doc: PDFDocumentProxy): void => void doc.loadingTask.destroy().catch(console.error)

export const useSessions = create<Sessions>((set, get) => {
  const load = async (file: OpenedFile): Promise<void> => {
    let doc: PDFDocumentProxy | undefined
    let leaveDialog: (() => void) | undefined
    const stop = new AbortController()
    // The dialog stays up between tries, so it does not blink on a wrong password.
    const askPassword = async (retry: boolean): Promise<string | null> => {
      leaveDialog ??= await claimDialog()
      return new Promise((resolve) => {
        const request: PasswordRequest = {
          name: file.name,
          retry,
          checking: false,
          answer: (password) => {
            usePasswordPrompt.setState({ request: { ...request, checking: true } })
            resolve(password)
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
    const progress = { id: ++lastId, name: file.name }
    useLoading.setState(({ files }) => ({ files: [...files, progress] }))
    try {
      doc = await loadPdf(file.data, askPassword, stop.signal)
      // A file can have a sound index and pages that cannot be read.
      await doc.getPage(1)
      // Cancelled just as it arrived.
      if (stop.signal.aborted) throw new PasswordCancelled()
    } catch (error) {
      if (doc) release(doc)
      if (error instanceof PasswordCancelled) return
      console.error(error)
      // Only PDF.js saying so makes it a bad file. Anything else may be our fault.
      if ((error as Error).name !== 'InvalidPDFException') {
        toast(`${file.name} couldn't be opened.`, 'error')
        return
      }
      toast(UNREADABLE, 'error')
      // The main process listed it before anything had looked inside.
      await window.studio.removeRecent(file.path)
      return
    } finally {
      leaveDialog?.()
      useLoading.setState(({ files }) => ({ files: files.filter((f) => f !== progress) }))
    }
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
      reader: false
    }
    set(({ sessions }) => ({ sessions: [...sessions, session], activeId: session.id }))
  }

  return {
    sessions: [],
    activeId: null,

    open: async (file) => {
      const id = key(file.path)
      const open = get().sessions.find((session) => key(session.path) === id)
      if (open) return set({ activeId: open.id })
      let pending = loading.get(id)
      if (!pending) {
        // Forgotten as soon as it is loaded, so a tab closed during the refresh
        // can be opened again.
        pending = load(file)
          .finally(() => loading.delete(id))
          .then(() => useRecents.getState().refresh())
        loading.set(id, pending)
      }
      return pending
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
