// @vitest-environment jsdom
// The panels and overlays, against a stand-in document: what is clicked on a
// page becomes the right edit.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const applyEdit = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}))
vi.mock('../../src/renderer/src/doc/edit', () => ({ applyEdit }))
vi.mock('../../src/renderer/src/doc/pdfjs', () => ({ loadPdf: vi.fn(), PasswordCancelled: class extends Error {} }))
vi.mock('../../src/renderer/src/view/usePageSizes', () => ({ readPageSizes: vi.fn() }))

import { CommentPanel, CommentToolbar } from '../../src/renderer/src/features/annotate/CommentUi'
import { FillPanel, FillToolbar } from '../../src/renderer/src/features/annotate/FillUi'
import { MeasurePanel, MeasureToolbar } from '../../src/renderer/src/features/annotate/MeasureUi'
import { CommentOverlay, FillOverlay, MeasureOverlay } from '../../src/renderer/src/features/annotate/overlays'
import { SignatureDialog } from '../../src/renderer/src/features/annotate/SignatureDialog'
import { useAnnot } from '../../src/renderer/src/features/annotate/state'

const ANNOTS = [
  { id: '7R', subtype: 'Text', rect: [10, 10, 30, 30], contentsObj: { str: 'See clause two' }, titleObj: { str: 'Rowan' } },
  { id: '8R', subtype: 'Text', rect: [10, 10, 30, 30], contentsObj: { str: 'Done' }, inReplyTo: '7R' },
  { id: '9R', subtype: 'Widget', fieldName: 'Tenant', fieldType: 'Tx', rect: [50, 50, 250, 70], fieldValue: '' }
]
const page = { view: [0, 0, 600, 800], rotate: 0, getAnnotations: async () => ANNOTS }
const session = { id: 's1', revision: 0, page: 1, rotation: 0, doc: { numPages: 1, getPage: async () => page } } as never

// One CSS pixel to the point, the page as it is.
const props = {
  width: 600,
  height: 800,
  scale: 1,
  rotation: 0,
  toPdf: (left: number, top: number): [number, number] => [left, 800 - top],
  toView: (x: number, y: number): [number, number] => [x, 800 - y],
  toPdfRect: (r: { left: number; top: number; width: number; height: number }) => ({ x: r.left, y: 800 - r.top - r.height, w: r.width, h: r.height }),
  toViewRect: (r: { x: number; y: number; w: number; h: number }) => ({ left: r.x, top: 800 - r.y - r.h, width: r.w, height: r.h }),
  session,
  page: 1,
  fromClient: (x: number, y: number): [number, number] => [x, 800 - y],
  selectionRects: () => []
}

const drag = (from: [number, number], to: [number, number]): void => {
  const layer = document.querySelector('[data-drawing]')!
  fireEvent.pointerDown(layer, { button: 0, clientX: from[0], clientY: from[1] })
  fireEvent.pointerMove(layer, { clientX: to[0], clientY: to[1] })
  fireEvent.pointerUp(layer, { clientX: to[0], clientY: to[1] })
}
const lastOp = () => applyEdit.mock.calls.at(-1)![1] as { type: string; items?: any[]; [key: string]: unknown } // eslint-disable-line
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))))

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.setPointerCapture = () => {}
  // jsdom's pointer events carry no place of their own.
  window.PointerEvent ??= class extends MouseEvent {} as never
  ;(window as any).studio = { annotate: { listSignatures: async () => [] } } // eslint-disable-line
})
const initial = useAnnot.getState()
beforeEach(() => {
  useAnnot.setState(initial, true)
  applyEdit.mockClear()
})
afterEach(cleanup)

describe('comment', () => {
  it('lists comments with their replies, and replies', async () => {
    render(
      <>
        <CommentToolbar session={session} />
        <CommentPanel session={session} />
      </>
    )
    await settle()
    expect(screen.getByRole('heading', { name: 'Comments (1)' })).toBeTruthy()
    expect(screen.getByText('See clause two')).toBeTruthy()
    expect(screen.getByText('Done')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Reply' }), { target: { value: 'Thanks' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await settle()
    expect(lastOp()).toMatchObject({ type: 'annotate.reply', page: 1, id: '7R', text: 'Thanks' })
  })

  it('draws a rectangle where it is dragged, and deletes with the keyboard', async () => {
    useAnnot.setState({ commentTool: 'square' })
    const view = render(<CommentOverlay {...props} />)
    drag([100, 100], [200, 160])
    await settle()
    expect(lastOp().items![0]).toMatchObject({ kind: 'square', rect: { x: 100, y: 640, w: 100, h: 60 } })
    act(() => useAnnot.setState({ commentTool: 'select' }))
    view.rerender(<CommentOverlay {...props} />)
    await settle()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Note: See clause two' }), { key: 'Delete' })
    await settle()
    expect(lastOp()).toMatchObject({ type: 'annotate.delete', targets: [{ page: 1, id: '7R' }] })
  })

  it('writes a text box from what is typed', async () => {
    useAnnot.setState({ commentTool: 'textbox' })
    render(<CommentOverlay {...props} />)
    const layer = document.querySelector('[data-drawing]')!
    fireEvent.pointerDown(layer, { button: 0, clientX: 40, clientY: 50 })
    fireEvent.pointerUp(layer, { clientX: 40, clientY: 50 })
    const box = screen.getByRole('textbox', { name: 'Text to add' })
    fireEvent.change(box, { target: { value: 'Hello' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await settle()
    expect(lastOp().items![0]).toMatchObject({ kind: 'textbox', text: 'Hello', at: [40, 750] })
  })
})

describe('fill and sign', () => {
  it('fills a field on the page', async () => {
    render(
      <>
        <FillToolbar />
        <FillPanel session={session} />
        <FillOverlay {...props} />
      </>
    )
    await settle()
    const field = screen.getByRole('textbox', { name: 'Tenant' })
    fireEvent.change(field, { target: { value: 'Rowan Vale' } })
    fireEvent.blur(field)
    await settle()
    expect(lastOp()).toMatchObject({ type: 'annotate.fill', values: { Tenant: 'Rowan Vale' } })
  })

  it('places a tick, and asks for a signature before placing one', async () => {
    useAnnot.setState({ fillTool: 'tick' })
    const view = render(<FillOverlay {...props} />)
    drag([100, 100], [100, 100])
    await settle()
    const tick = lastOp().items![0]
    expect(tick).toMatchObject({ kind: 'mark', mark: 'tick', page: 1 })
    expect(tick.rect.x + tick.rect.w / 2).toBeCloseTo(100)
    expect(tick.rect.y + tick.rect.h / 2).toBeCloseTo(700)
    act(() => useAnnot.setState({ fillTool: 'sign' }))
    view.rerender(<FillOverlay {...props} />)
    drag([100, 100], [100, 100])
    expect(useAnnot.getState().creating).toBe('signature')
  })

  it('offers all three ways to make a signature', async () => {
    useAnnot.setState({ creating: 'signature' })
    render(<SignatureDialog />)
    expect(screen.getByRole('dialog', { name: 'New signature' })).toBeTruthy()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Draw', 'Type', 'Photo'])
  })
})

describe('measure', () => {
  it('measures between two clicks at the scale set', async () => {
    useAnnot.setState({ measureTool: 'distance', scales: { s1: { perPoint: 0.05, unit: 'm' } } })
    render(
      <>
        <MeasureToolbar />
        <MeasurePanel session={session} />
        <MeasureOverlay {...props} />
      </>
    )
    await settle()
    for (const x of [100, 300]) fireEvent.pointerDown(document.querySelector('[data-drawing]')!, { button: 0, clientX: x, clientY: 100 })
    await settle()
    expect(lastOp().items![0]).toMatchObject({ kind: 'measure', shape: 'distance', label: '10 m' })
  })

  it('takes a known length to set the scale', async () => {
    useAnnot.setState({ measureTool: 'calibrate' })
    render(
      <>
        <MeasurePanel session={session} />
        <MeasureOverlay {...props} />
      </>
    )
    await settle()
    for (const x of [100, 300]) fireEvent.pointerDown(document.querySelector('[data-drawing]')!, { button: 0, clientX: x, clientY: 100 })
    fireEvent.click(screen.getByRole('button', { name: 'Set scale' }))
    expect(useAnnot.getState().scales.s1).toEqual({ perPoint: 0.005, unit: 'm' })
    expect(applyEdit).not.toHaveBeenCalled()
  })
})
