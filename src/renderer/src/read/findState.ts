// What is being looked for in each open document, and what was found.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { create } from 'zustand'
import { useSessions, type Session } from '../doc/session'
import { scrollToPage } from '../view/state'
import { INVALID, findMatches, toRegExp, type Found, type Match, type SearchOptions } from './search'
import workerUrl from './search.worker?worker&url'
import { hasText, readPages, type PageText } from './text'

const TOO_LONG = 'That pattern takes too long.'
const FAILED = "The search didn't work."
const PATTERN_TIME = 2000

export type FindState = {
  query: string
  options: SearchOptions
  status: 'idle' | 'searching' | 'done' | 'no-text' | 'error'
  // Pages read so far.
  read: number
  matches: Match[]
  current: number
  truncated: boolean
  error?: string
  // The text the matches refer to.
  pages: PageText[]
  // The current match is still to be scrolled into view.
  reveal: boolean
}

export const NOTHING: FindState = {
  query: '',
  options: { wholeWord: false, matchCase: false, pattern: false },
  status: 'idle',
  read: 0,
  matches: [],
  current: 0,
  truncated: false,
  // Named, so that a new search clears the last one's complaint.
  error: undefined,
  pages: [],
  reveal: false
}

export const useFind = create<{ by: Record<string, FindState> }>(() => ({ by: {} }))

// The search under way for each document.
const running = new Map<string, AbortController>()

const patch = (id: string, changes: Partial<FindState>): void =>
  useFind.setState(({ by }) => ({ by: { ...by, [id]: { ...(by[id] ?? NOTHING), ...changes } } }))

function stopSearch(id: string): void {
  running.get(id)?.abort()
  running.delete(id)
}

export function clearFind(id: string): void {
  stopSearch(id)
  patch(id, { ...NOTHING, options: useFind.getState().by[id]?.options ?? NOTHING.options })
}

// The user's pattern, in a worker of its own that is stopped if it takes too long.
function runPattern(pages: string[], query: string, options: SearchOptions, signal: AbortSignal): Promise<Found> {
  const worker = new Worker(workerUrl, { type: 'module' })
  return new Promise<Found>((resolve, reject) => {
    const timer = setTimeout(() => end({ matches: [], error: TOO_LONG, truncated: false }), PATTERN_TIME)
    const stop = (): void => {
      clearTimeout(timer)
      worker.terminate()
      signal.removeEventListener('abort', cancel)
    }
    const end = (found: Found): void => {
      stop()
      resolve(found)
    }
    const cancel = (): void => {
      stop()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel)
    worker.onmessage = (event: MessageEvent<Found>) => end(event.data)
    worker.onerror = () => end({ matches: [], error: FAILED, truncated: false })
    worker.postMessage({ pages, query, options })
  })
}

// Replaces whatever search the document had. Resolves when it is over, and
// changes nothing if a newer one has taken its place.
export async function search(session: Pick<Session, 'id' | 'doc' | 'page'>, query: string, options: SearchOptions): Promise<void> {
  const { id, doc, page } = session
  stopSearch(id)
  const empty = { ...NOTHING, query, options }
  if (!query) return patch(id, empty)
  if (options.pattern && !toRegExp(query, options)) return patch(id, { ...empty, status: 'error', error: INVALID })
  const mine = new AbortController()
  running.set(id, mine)
  patch(id, { ...empty, status: 'searching' })
  try {
    const pages = await readTexts(doc, mine.signal, (read) => patch(id, { read }))
    if (!hasText(pages)) return patch(id, { status: 'no-text' })
    const texts = pages.map((p) => p.text)
    const found = options.pattern
      ? await runPattern(texts, query, options, mine.signal)
      : findMatches(texts, query, options)
    mine.signal.throwIfAborted()
    if (found.error) return patch(id, { status: 'error', error: found.error })
    // The first from the page being read, or the first of all.
    const from = found.matches.findIndex((m) => m.page >= page)
    patch(id, {
      status: 'done',
      pages,
      matches: found.matches,
      truncated: found.truncated,
      current: Math.max(0, from),
      reveal: found.matches.length > 0
    })
    if (found.matches.length) showPage(id)
  } catch (error) {
    if (mine.signal.aborted || doc.loadingTask.destroyed) return
    console.error(error)
    patch(id, { status: 'error', error: FAILED })
  }
}

// Progress is reported a few times a second, not once a page.
function readTexts(doc: PDFDocumentProxy, signal: AbortSignal, progress: (read: number) => void): Promise<PageText[]> {
  return readPages(doc, signal, (done) => {
    if (done % 25 === 0) progress(done)
  })
}

// Brings the page of the current match into view.
function showPage(id: string): void {
  const state = useFind.getState().by[id]
  const session = useSessions.getState().sessions.find((s) => s.id === id)
  const match = state?.matches[state.current]
  if (match && session && session.page !== match.page) scrollToPage(id, match.page)
}

export function stepMatch(id: string, direction: 1 | -1): void {
  const state = useFind.getState().by[id]
  const count = state?.matches.length
  if (!count) return
  patch(id, { current: (state.current + direction + count) % count, reveal: true })
  showPage(id)
}

export const revealed = (id: string): void => patch(id, { reveal: false })

// A closed document takes its search with it, and a changed one loses it.
useSessions.subscribe(({ sessions }, before) => {
  for (const session of sessions) {
    const old = before.sessions.find((s) => s.id === session.id)
    if (old && old.doc !== session.doc && useFind.getState().by[session.id]) clearFind(session.id)
  }
  const open = new Set(sessions.map((s) => s.id))
  for (const id of Object.keys(useFind.getState().by)) {
    if (open.has(id)) continue
    stopSearch(id)
    useFind.setState(({ by }) => {
      const { [id]: _, ...rest } = by
      return { by: rest }
    })
  }
})
