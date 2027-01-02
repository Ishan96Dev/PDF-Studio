import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UNREADABLE, useLoading, usePasswordPrompt, useRecents, useSessions } from '../../src/renderer/src/doc/session'
import type { OpenedFile } from '../../src/shared/api'

const { load, toast, Cancelled } = vi.hoisted(() => ({
  load: vi.fn(),
  toast: vi.fn(),
  Cancelled: class PasswordCancelled extends Error {}
}))

vi.mock('../../src/renderer/src/doc/pdfjs', () => ({ loadPdf: load, PasswordCancelled: Cancelled }))
vi.mock('../../src/renderer/src/ui/Toast', () => ({ toast }))

const destroy = vi.fn(async () => {})
const doc = () => ({ numPages: 3, loadingTask: { destroy }, getPage: async () => ({}) })
const invalid = () => Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })
const prompt = () => usePasswordPrompt.getState().request
// Stands for PDF.js with a locked file: asks, then opens or waits to be stopped.
const locked =
  (opens = true) =>
  async (_data: Uint8Array, ask: (retry: boolean) => Promise<string | null>, signal: AbortSignal) => {
    if ((await ask(false)) === null) throw new Cancelled()
    if (opens) return doc()
    return new Promise((_, reject) => {
      if (signal.aborted) reject(new Cancelled())
      signal.addEventListener('abort', () => reject(new Cancelled()))
    })
  }
const file = (path: string): OpenedFile => ({ path, name: path.split('\\').pop()!, size: 10, data: new Uint8Array(10) })
const removeRecent = vi.fn(async () => {})
const state = () => useSessions.getState()
const paths = () => state().sessions.map((s) => s.path)

beforeEach(() => {
  vi.clearAllMocks()
  load.mockImplementation(async () => doc())
  vi.stubGlobal('window', { studio: { removeRecent, listRecents: async () => [] } })
  useSessions.setState({ sessions: [], activeId: null })
  useRecents.setState({ items: [], refresh: async () => {} })
})

describe('sessions', () => {
  it('opens a file as the active session with the default view', async () => {
    await state().open(file('C:\\a.pdf'))
    const [session] = state().sessions
    expect(session).toMatchObject({
      name: 'a.pdf',
      path: 'C:\\a.pdf',
      size: 10,
      page: 1,
      zoom: 'fit-width',
      rotation: 0,
      layout: 'scroll',
      tool: 'select',
      night: false,
      reader: false
    })
    expect(state().activeId).toBe(session.id)
  })

  it('focuses the existing tab when the same path is opened again', async () => {
    await state().open(file('C:\\a.pdf'))
    await state().open(file('C:\\b.pdf'))
    await state().open(file('c:\\A.pdf'))
    expect(paths()).toEqual(['C:\\a.pdf', 'C:\\b.pdf'])
    expect(state().activeId).toBe(state().sessions[0].id)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('opens one tab when the same path arrives again while it is loading', async () => {
    await Promise.all([state().open(file('C:\\a.pdf')), state().open(file('C:\\a.pdf'))])
    expect(paths()).toEqual(['C:\\a.pdf'])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('reports an unreadable file, adds no tab and drops it from recents', async () => {
    await state().open(file('C:\\a.pdf'))
    load.mockRejectedValueOnce(invalid())
    await state().open(file('C:\\bad.pdf'))
    expect(UNREADABLE).toBe("This file isn't a readable PDF.")
    expect(toast).toHaveBeenCalledWith(UNREADABLE, 'error')
    expect(removeRecent).toHaveBeenCalledWith('C:\\bad.pdf')
    expect(paths()).toEqual(['C:\\a.pdf'])
    expect(state().activeId).toBe(state().sessions[0].id)
  })

  it('treats a document whose first page cannot be read as unreadable', async () => {
    load.mockResolvedValueOnce({ ...doc(), getPage: async () => Promise.reject(invalid()) })
    await state().open(file('C:\\bad.pdf'))
    expect(paths()).toEqual([])
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it('keeps the recent when the failure is not the file being invalid', async () => {
    load.mockRejectedValueOnce(new Error('Setting up fake worker failed'))
    await state().open(file('C:\\a.pdf'))
    expect(toast).toHaveBeenCalledWith("a.pdf couldn't be opened.", 'error')
    expect(removeRecent).not.toHaveBeenCalled()
    expect(paths()).toEqual([])
  })

  it('opens a file again after it is closed, even while the recents are still refreshing', async () => {
    useRecents.setState({ refresh: () => new Promise<void>(() => {}) })
    void state().open(file('C:\\a.pdf'))
    await vi.waitFor(() => expect(paths()).toHaveLength(1))
    state().close(state().sessions[0].id)
    void state().open(file('C:\\a.pdf'))
    await vi.waitFor(() => expect(paths()).toHaveLength(1))
  })

  it('names the files being loaded until each is done', async () => {
    let finish!: (value: unknown) => void
    load.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const opening = state().open(file('C:\\a.pdf'))
    expect(useLoading.getState().files.map((f) => f.name)).toEqual(['a.pdf'])
    finish(doc())
    await opening
    expect(useLoading.getState().files).toEqual([])
  })

  it('asks for two locked files one after the other', async () => {
    load.mockImplementation(locked())
    const both = Promise.all([state().open(file('C:\\a.pdf')), state().open(file('C:\\b.pdf'))])
    await vi.waitFor(() => expect(prompt()?.name).toBe('a.pdf'))
    prompt()!.answer('studio')
    await vi.waitFor(() => expect(prompt()?.name).toBe('b.pdf'))
    expect(prompt()!.checking).toBe(false)
    prompt()!.answer('studio')
    await both
    expect(paths()).toEqual(['C:\\a.pdf', 'C:\\b.pdf'])
    expect(prompt()).toBeNull()
  })

  it('can be cancelled while the password is being checked', async () => {
    load.mockImplementation(locked(false))
    const opening = state().open(file('C:\\a.pdf'))
    await vi.waitFor(() => expect(prompt()).not.toBeNull())
    prompt()!.answer('studio')
    expect(prompt()!.checking).toBe(true)
    prompt()!.cancel()
    await opening
    expect(prompt()).toBeNull()
    expect(paths()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
    expect(removeRecent).not.toHaveBeenCalled()
  })

  it('adds no tab when the document arrives after Cancel', async () => {
    let finish!: () => void
    load.mockImplementation(async (_data, ask: (retry: boolean) => Promise<string | null>) => {
      await ask(false)
      await new Promise<void>((resolve) => (finish = resolve))
      return doc()
    })
    const opening = state().open(file('C:\\a.pdf'))
    await vi.waitFor(() => expect(prompt()).not.toBeNull())
    prompt()!.answer('studio')
    await vi.waitFor(() => expect(finish).toBeDefined())
    prompt()!.cancel()
    finish()
    await opening
    expect(paths()).toEqual([])
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it('stays quiet and keeps the recent when the password prompt is cancelled', async () => {
    load.mockRejectedValueOnce(new Cancelled())
    await state().open(file('C:\\locked.pdf'))
    expect(paths()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
    expect(removeRecent).not.toHaveBeenCalled()
  })

  it('destroys the document on close and activates a neighbour', async () => {
    for (const name of ['a', 'b', 'c']) await state().open(file(`C:\\${name}.pdf`))
    const [a, b, c] = state().sessions
    useSessions.setState({ activeId: b.id })
    state().close(b.id)
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(state().activeId).toBe(c.id)
    state().close(c.id)
    expect(state().activeId).toBe(a.id)
    state().close(a.id)
    expect(state().activeId).toBeNull()
    expect(destroy).toHaveBeenCalledTimes(3)
  })

  it('keeps the active tab when another one closes, and ignores an unknown id', async () => {
    await state().open(file('C:\\a.pdf'))
    await state().open(file('C:\\b.pdf'))
    const [a, b] = state().sessions
    state().close(a.id)
    state().close('nothing')
    expect(state().activeId).toBe(b.id)
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it('updates one session', async () => {
    await state().open(file('C:\\a.pdf'))
    state().update(state().sessions[0].id, { page: 2, rotation: 90 })
    expect(state().sessions[0]).toMatchObject({ page: 2, rotation: 90, name: 'a.pdf' })
  })
})

describe('asking for a password', () => {
  it('asks no more once cancelled while a password was being tried', async () => {
    let ask!: (retry: boolean) => Promise<string | null>
    load.mockImplementationOnce(async (_data, given, signal: AbortSignal) => {
      ask = given
      await given(false)
      return new Promise((_, reject) => {
        if (signal.aborted) reject(new Cancelled())
        signal.addEventListener('abort', () => reject(new Cancelled()))
      })
    })
    const opening = state().open(file('C:\\locked.pdf'))
    await vi.waitFor(() => expect(prompt()).not.toBeNull())
    prompt()!.answer('wrong')
    prompt()!.cancel()
    await expect(ask(true)).resolves.toBeNull()
    expect(prompt()).toBeNull()
    await opening
  })
})
