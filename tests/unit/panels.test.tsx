// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '../../src/renderer/src/doc/session'
import { Attachments } from '../../src/renderer/src/panels/Attachments'
import { Bookmarks } from '../../src/renderer/src/panels/Bookmarks'
import { Layers } from '../../src/renderer/src/panels/Layers'

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('../../src/renderer/src/ui/Toast', () => ({ toast, Toaster: () => null }))
vi.mock('pdfjs-dist', () => ({}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const session = (doc: object) => ({ id: 's', doc }) as unknown as Session

const layered = (order: string[]) =>
  session({
    getOptionalContentConfig: async () => ({
      getOrder: () => order,
      getGroup: (id: string) => ({ name: `Layer ${id}`, visible: true })
    })
  })

const attached = (count: number, content = new Uint8Array([1])) =>
  session({
    getAttachments: async () => new Map(Array.from({ length: count }, (_, i) => [`k${i}`, { filename: `f${i}.txt` }])),
    getAttachmentContent: async () => content
  })

describe('layers', () => {
  it('lists a layer the file names twice without confusing the two', async () => {
    const complain = vi.spyOn(console, 'error')
    render(<Layers session={layered(['a', 'a'])} />)
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2))
    expect(complain).not.toHaveBeenCalled()
  })

  it.each([
    [500, false],
    [501, true]
  ])('says when not all of %i are listed', async (count, cut) => {
    render(<Layers session={layered(Array.from({ length: count }, (_, i) => String(i)))} />)
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(500))
    expect(!!screen.queryByText('Only the first 500 layers are listed.')).toBe(cut)
  })
})

describe('attachments', () => {
  it.each([
    [500, false],
    [501, true]
  ])('says when not all of %i are listed', async (count, cut) => {
    render(<Attachments session={attached(count)} />)
    await waitFor(() => expect(screen.getAllByRole('button')).toHaveLength(500))
    expect(!!screen.queryByText('Only the first 500 attachments are listed.')).toBe(cut)
  })

  it('passes on why a file could not be saved', async () => {
    window.studio = { saveAs: async () => Promise.reject(new Error("f0.txt couldn't be saved.")) } as never
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Attachments session={attached(1)} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Save f0.txt' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith("f0.txt couldn't be saved.", 'error'))
  })
})

describe('a bookmark that is only a heading', () => {
  it('opens and closes on click and Enter', async () => {
    const group = { title: 'Group', count: -1, url: null, dest: null, items: [{ title: 'Child', dest: [0], url: null, items: [] }] }
    render(<Bookmarks session={session({ getOutline: async () => [group] })} />)
    const row = await screen.findByRole('treeitem', { name: 'Group' })
    expect(row.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(row.getAttribute('aria-expanded')).toBe('false')
  })
})
