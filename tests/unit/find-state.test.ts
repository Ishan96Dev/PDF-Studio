import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessions, type Session } from '../../src/renderer/src/doc/session'
import { search, stepMatch, useFind } from '../../src/renderer/src/read/findState'
import { readPages } from '../../src/renderer/src/read/text'

vi.mock('../../src/renderer/src/doc/pdfjs', () => ({ loadPdf: vi.fn(), PasswordCancelled: class extends Error {} }))
vi.mock('../../src/renderer/src/ui/Toast', () => ({ toast: vi.fn() }))
vi.mock('../../src/renderer/src/read/search.worker?worker&url', () => ({ default: 'search.worker.js' }))

// Pages given as the pieces PDF.js would find; `hold` keeps a page waiting.
function fakeDoc(pages: string[][], hold?: Promise<unknown>) {
  const loadingTask = { destroyed: false, destroy: async () => void (loadingTask.destroyed = true) }
  const getPage = vi.fn(async (number: number) => ({
    getTextContent: async () => {
      await hold
      return { items: pages[number - 1].map((str) => ({ str, hasEOL: str.endsWith('.') })) }
    }
  }))
  return { doc: { numPages: pages.length, getPage, loadingTask } as unknown as PDFDocumentProxy, getPage, loadingTask }
}

const session = (id: string, doc: PDFDocumentProxy, page = 1) => ({ id, doc, page }) as unknown as Session
const o = { wholeWord: false, matchCase: false, pattern: false }
const of = (id: string) => useFind.getState().by[id]

class FakeWorker {
  static made: FakeWorker[] = []
  terminate = vi.fn()
  postMessage = vi.fn()
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    FakeWorker.made.push(this)
  }
}

beforeEach(() => {
  FakeWorker.made = []
  vi.stubGlobal('Worker', FakeWorker)
  useSessions.setState({ sessions: [], activeId: null })
  useFind.setState({ by: {} })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('readPages', () => {
  it('joins the pieces of each page and remembers where each starts', async () => {
    const { doc } = fakeDoc([['Rent ', 'due.', 'Now'], []])
    expect(await readPages(doc)).toEqual([
      { text: 'Rent due.\nNow', starts: [0, 5, 10] },
      { text: '', starts: [] }
    ])
  })

  it('reads each page once however often it is asked', async () => {
    const { doc, getPage } = fakeDoc([['a'], ['b']])
    await Promise.all([readPages(doc), readPages(doc)])
    await readPages(doc)
    expect(getPage).toHaveBeenCalledTimes(2)
  })

  it('reports how far it has got', async () => {
    const { doc } = fakeDoc([['a'], ['b']])
    const seen: number[] = []
    await readPages(doc, undefined, (done) => seen.push(done))
    expect(seen).toEqual([1, 2])
  })

  it('stops when asked to, and carries on later', async () => {
    const { doc, getPage } = fakeDoc([['a'], ['b'], ['c']])
    const stop = new AbortController()
    await expect(readPages(doc, stop.signal, () => stop.abort())).rejects.toThrow()
    expect(getPage).toHaveBeenCalledTimes(1)
    expect(await readPages(doc)).toHaveLength(3)
  })

  it('stops when the document is closed', async () => {
    const { doc, getPage, loadingTask } = fakeDoc([['a'], ['b'], ['c']])
    await expect(readPages(doc, undefined, () => void loadingTask.destroy())).rejects.toThrow()
    expect(getPage).toHaveBeenCalledTimes(1)
  })
})

describe('find', () => {
  const lease = () => fakeDoc([['rent one'], ['rent two rent']])

  it('lists the matches and starts at the page being read', async () => {
    await search(session('s', lease().doc, 2), 'rent', o)
    expect(of('s')).toMatchObject({ status: 'done', current: 1 })
    expect(of('s').matches).toHaveLength(3)
  })

  it('steps round the matches both ways', async () => {
    const { doc } = lease()
    useSessions.setState({ sessions: [{ id: 's', doc, page: 1, layout: 'scroll', reader: false } as Session] })
    await search(session('s', doc), 'rent', o)
    stepMatch('s', -1)
    expect(of('s').current).toBe(2)
    stepMatch('s', 1)
    expect(of('s').current).toBe(0)
  })

  it('says a document has no text to search', async () => {
    await search(session('s', fakeDoc([[], [' ']]).doc), 'rent', o)
    expect(of('s').status).toBe('no-text')
  })

  it('does not let an older search overwrite a newer one', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const slow = lease()
    const one = session('s', fakeDoc([['rent one']], held).doc)
    const older = search(one, 'one', o)
    await search(session('s', slow.doc), 'two', o)
    release()
    await older
    expect(of('s')).toMatchObject({ query: 'two', status: 'done' })
    expect(of('s').matches).toHaveLength(1)
  })

  it('gives up on a pattern after 2 s and stops its worker', async () => {
    const { doc } = lease()
    await readPages(doc)
    vi.useFakeTimers()
    const running = search(session('s', doc), '(a+)+$', { ...o, pattern: true })
    await vi.advanceTimersByTimeAsync(1999)
    expect(of('s').status).toBe('searching')
    await vi.advanceTimersByTimeAsync(1)
    await running
    expect(of('s')).toMatchObject({ status: 'error', error: 'That pattern takes too long.' })
    expect(FakeWorker.made[0].terminate).toHaveBeenCalled()
  })

  it('takes what the worker answers', async () => {
    const { doc } = lease()
    await readPages(doc)
    const running = search(session('s', doc), 'r.nt', { ...o, pattern: true })
    await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1))
    FakeWorker.made[0].onmessage!({ data: { matches: [{ page: 1, start: 0, end: 4 }], truncated: false } })
    await running
    expect(of('s')).toMatchObject({ status: 'done', current: 0 })
    expect(FakeWorker.made[0].terminate).toHaveBeenCalled()
  })

  it('stops the worker of a search that is replaced', async () => {
    const { doc } = lease()
    await readPages(doc)
    const older = search(session('s', doc), 'r.nt', { ...o, pattern: true })
    await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1))
    await search(session('s', doc), 'two', o)
    await older
    expect(FakeWorker.made[0].terminate).toHaveBeenCalled()
    expect(of('s').query).toBe('two')
  })

  it('reports a broken pattern without reading or starting anything', async () => {
    const { doc, getPage } = lease()
    await search(session('s', doc), '(', { ...o, pattern: true })
    expect(of('s')).toMatchObject({ status: 'error', error: "That pattern isn't valid." })
    expect(getPage).not.toHaveBeenCalled()
  })

  it('drops the complaint about an earlier pattern', async () => {
    const { doc } = lease()
    await search(session('s', doc), '(', { ...o, pattern: true })
    await search(session('s', doc), 'rent', o)
    expect(of('s').error).toBeUndefined()
  })

  it('forgets a document whose tab is closed', async () => {
    const { doc } = lease()
    useSessions.setState({ sessions: [{ id: 's', doc, page: 1 } as Session] })
    await search(session('s', doc), 'rent', o)
    useSessions.getState().close('s')
    expect(of('s')).toBeUndefined()
  })
})
