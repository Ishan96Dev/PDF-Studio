// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { useSessions, type Session } from '../../src/renderer/src/doc/session'
import { PageCanvas } from '../../src/renderer/src/view/PageCanvas'

vi.mock('pdfjs-dist', () => ({
  TextLayer: class {
    render = (): Promise<void> => Promise.resolve()
    cancel(): void {}
  }
}))

beforeAll(() => {
  window.matchMedia = (() => ({ addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
})
afterEach(cleanup)

type Render = { canvas: HTMLCanvasElement; finish(): void; fail(error: Error): void }

// A one-page document whose drawing finishes only when told to.
function fakeDoc() {
  const renders: Render[] = []
  const pageCleanup = vi.fn()
  const viewport = (scale: number) => ({
    width: 100 * scale,
    height: 200 * scale,
    rotation: 0,
    rawDims: { pageWidth: 100, pageHeight: 200 },
    convertToViewportPoint: (x: number, y: number) => [x, y]
  })
  const page = {
    rotate: 0,
    cleanup: pageCleanup,
    getViewport: ({ scale }: { scale: number }) => viewport(scale),
    getAnnotations: async () => [],
    streamTextContent: () => null,
    render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
      let finish!: () => void
      let fail!: (error: Error) => void
      const promise = new Promise<void>((resolve, reject) => {
        finish = resolve
        fail = reject
      })
      renders.push({ canvas, finish, fail })
      // Cancelling settles a moment later, as PDF.js does.
      return { promise, cancel: () => queueMicrotask(() => fail(new Error('cancelled'))) }
    }
  }
  return { doc: { getPage: async () => page } as unknown as PDFDocumentProxy, renders, pageCleanup }
}

const view = (doc: PDFDocumentProxy, scale: number) => (
  <PageCanvas
    sessionId="s"
    doc={doc}
    number={1}
    scale={scale}
    rotation={0}
    left={0}
    top={0}
    width={100 * scale}
    height={200 * scale}
  />
)

const empty = (canvas: HTMLCanvasElement) => canvas.width === 0 && canvas.height === 0

describe('a page leaving the view', () => {
  it('frees its canvas and what PDF.js kept for it', async () => {
    const { doc, renders, pageCleanup } = fakeDoc()
    const { unmount, container } = render(view(doc, 1))
    await waitFor(() => expect(renders).toHaveLength(1))
    renders[0].finish()
    await waitFor(() => expect(container.querySelector('canvas')).toBeTruthy())
    expect(pageCleanup).not.toHaveBeenCalled()
    unmount()
    await waitFor(() => expect(pageCleanup).toHaveBeenCalled())
    expect(empty(renders[0].canvas)).toBe(true)
  })

  it('does so even while it is still being drawn', async () => {
    const { doc, renders, pageCleanup } = fakeDoc()
    const { unmount } = render(view(doc, 1))
    await waitFor(() => expect(renders).toHaveLength(1))
    unmount()
    await waitFor(() => expect(pageCleanup).toHaveBeenCalled())
    await waitFor(() => expect(empty(renders[0].canvas)).toBe(true))
  })
})

describe('canvases no longer shown', () => {
  it('are emptied when a new drawing replaces them', async () => {
    const { doc, renders } = fakeDoc()
    const { rerender, container } = render(view(doc, 1))
    await waitFor(() => expect(renders).toHaveLength(1))
    renders[0].finish()
    await waitFor(() => expect(container.querySelector('canvas')).toBeTruthy())
    rerender(view(doc, 2))
    await waitFor(() => expect(renders).toHaveLength(2))
    // The old picture stays until the new one is ready.
    expect(empty(renders[0].canvas)).toBe(false)
    renders[1].finish()
    await waitFor(() => expect(container.querySelector('canvas')).toBe(renders[1].canvas))
    expect(empty(renders[0].canvas)).toBe(true)
  })

  it('are emptied when a drawing is cancelled or fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { doc, renders } = fakeDoc()
    const { rerender } = render(view(doc, 1))
    await waitFor(() => expect(renders).toHaveLength(1))
    rerender(view(doc, 2))
    await waitFor(() => expect(empty(renders[0].canvas)).toBe(true))
    await waitFor(() => expect(renders).toHaveLength(2))
    renders[1].fail(new Error('broken'))
    await waitFor(() => expect(empty(renders[1].canvas)).toBe(true))
    vi.restoreAllMocks()
  })
})

describe('a page whose document changes, as after an edit or undo', () => {
  it('keeps the old picture on screen until the new one is drawn', async () => {
    const before = fakeDoc()
    const after = fakeDoc()
    const { rerender, container } = render(view(before.doc, 1))
    await waitFor(() => expect(before.renders).toHaveLength(1))
    before.renders[0].finish()
    await waitFor(() => expect(container.querySelector('canvas')).toBeTruthy())
    rerender(view(after.doc, 1))
    await waitFor(() => expect(after.renders).toHaveLength(1))
    expect(container.querySelector('canvas')).toBe(before.renders[0].canvas)
    expect(empty(before.renders[0].canvas)).toBe(false)
    after.renders[0].finish()
    await waitFor(() => expect(container.querySelector('canvas')).toBe(after.renders[0].canvas))
    expect(empty(before.renders[0].canvas)).toBe(true)
  })
})

describe('a page coming back, as after a tab switch', () => {
  afterEach(() => useSessions.setState({ sessions: [] }))
  const open = (): void => useSessions.setState({ sessions: [{ id: 's' } as Session] })

  it('shows its last picture from the first frame', async () => {
    open()
    const { doc, renders } = fakeDoc()
    const first = render(view(doc, 1))
    await waitFor(() => expect(renders).toHaveLength(1))
    renders[0].finish()
    await waitFor(() => expect(first.container.querySelector('canvas')).toBeTruthy())
    first.unmount()
    const { container } = render(view(doc, 1))
    // Not waited for: blank paper for even a frame is the fault.
    expect(container.querySelector('canvas')).toBe(renders[0].canvas)
    expect(empty(renders[0].canvas)).toBe(false)
    await waitFor(() => expect(renders).toHaveLength(2))
    renders[1].finish()
    await waitFor(() => expect(container.querySelector('canvas')).toBe(renders[1].canvas))
    expect(empty(renders[0].canvas)).toBe(true)
  })

  it('gives the picture up when its document is closed', async () => {
    open()
    const { doc, renders } = fakeDoc()
    const { unmount, container } = render(view(doc, 1))
    await waitFor(() => expect(renders).toHaveLength(1))
    renders[0].finish()
    await waitFor(() => expect(container.querySelector('canvas')).toBeTruthy())
    unmount()
    expect(empty(renders[0].canvas)).toBe(false)
    useSessions.setState({ sessions: [] })
    expect(empty(renders[0].canvas)).toBe(true)
  })
})
