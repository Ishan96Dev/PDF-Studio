// @vitest-environment jsdom
// Nothing typed or marked is lost, and nothing risky happens unasked.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { runOp, runTask, loadPdf, toast } = vi.hoisted(() => ({
  runOp: vi.fn(),
  runTask: vi.fn(),
  loadPdf: vi.fn(),
  toast: vi.fn()
}))
vi.mock('../../src/renderer/src/edit/client', () => ({ runOp, runTask }))
vi.mock('../../src/renderer/src/doc/pdfjs', () => ({ loadPdf, PasswordCancelled: class extends Error {} }))
vi.mock('../../src/renderer/src/view/usePageSizes', () => ({ readPageSizes: vi.fn(async () => {}) }))
vi.mock('../../src/renderer/src/ui/Toast', () => ({ toast, Toaster: () => null }))
vi.mock('../../src/renderer/src/features/protect/apply', () => ({ applyMarks: vi.fn(async () => {}) }))

import { ConfirmDialog } from '../../src/renderer/src/app/confirm'
import { requestClose } from '../../src/renderer/src/app/closing'
import { applyEdit, save } from '../../src/renderer/src/doc/edit'
import { useSessions } from '../../src/renderer/src/doc/session'
import { FormLayer } from '../../src/renderer/src/features/annotate/FormLayer'
import { TextEditor } from '../../src/renderer/src/features/annotate/TextEditor'
import { writeOut } from '../../src/renderer/src/features/organize/actions'
import { applyMarks } from '../../src/renderer/src/features/protect/apply'
import '../../src/renderer/src/features/protect/pending'
import { keyOf, useProtect } from '../../src/renderer/src/features/protect/store'

const text = (value: string): Uint8Array => new TextEncoder().encode(value)
const ANNOTS = [
  { id: '9R', subtype: 'Widget', fieldName: 'Tenant', fieldType: 'Tx', rect: [50, 50, 250, 70], fieldValue: '' }
]
const page = { view: [0, 0, 600, 800], rotate: 0, getAnnotations: async () => ANNOTS }
const doc = () => ({ numPages: 1, getPage: async () => page, loadingTask: { destroy: async () => {} } })

const studio = {
  save: vi.fn(async (_path: string, _data: Uint8Array) => {}),
  saveDocumentAs: vi.fn(async () => 'C:\\copy.pdf'),
  exportFile: vi.fn(async (): Promise<string | null> => 'C:\\out.pdf'),
  removeRecent: vi.fn(),
  listRecents: async () => []
}

const session = () => useSessions.getState().sessions[0]
const open = async (bytes: string): Promise<string> => {
  await useSessions.getState().open({ path: 'C:\\a.pdf', name: 'a.pdf', size: bytes.length, data: text(bytes) })
  useSessions.getState().update(session().id, { overwriteOk: true })
  return session().id
}
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const saved = (): string => new TextDecoder().decode(studio.save.mock.calls.at(-1)![1])

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  loadPdf.mockImplementation(async () => doc())
  runOp.mockImplementation(async (_bytes, op, password) => ({
    bytes: text(`edited ${op.type} ${JSON.stringify(op.values ?? '')}`),
    password
  }))
  Object.assign(window, { studio })
  useSessions.setState({ sessions: [], activeId: null })
  useProtect.setState({ key: '', marks: [] })
  render(<ConfirmDialog />)
})
afterEach(cleanup)

const props = () =>
  ({
    session: session(),
    page: 1,
    rotation: 0,
    scale: 1,
    toViewRect: () => ({ left: 0, top: 0, width: 200, height: 20 })
  }) as never

describe('text being typed', () => {
  it('in a form field marks the document unsaved and is saved with it', async () => {
    const id = await open('plain')
    render(<FormLayer {...(props() as Parameters<typeof FormLayer>[0])} />)
    await settle()
    expect(session().dirty).toBe(false)
    fireEvent.change(screen.getByRole('textbox', { name: 'Tenant' }), { target: { value: 'Rowan' } })
    expect(session().dirty).toBe(true)
    // Ctrl+S, with the field still in use.
    await act(async () => void (await save(id)))
    expect(saved()).toBe('edited annotate.fill {"Tenant":"Rowan"}')
    expect(session().dirty).toBe(false)
  })

  it('in a form field makes a closing tab ask', async () => {
    const id = await open('plain')
    render(<FormLayer {...(props() as Parameters<typeof FormLayer>[0])} />)
    await settle()
    fireEvent.change(screen.getByRole('textbox', { name: 'Tenant' }), { target: { value: 'Rowan' } })
    void requestClose(id)
    await settle()
    await press('Save')
    expect(saved()).toContain('Rowan')
    expect(useSessions.getState().sessions).toHaveLength(0)
  })

  it('on the page is written before saving', async () => {
    const id = await open('plain')
    render(
      <TextEditor
        sessionId={id}
        at={[0, 0]}
        page={{ width: 600, height: 800 }}
        onDone={(value) => (value ? applyEdit(id, { type: 'annotate.add', values: value }) : undefined)}
      />
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Text to add' }), { target: { value: 'Half a sen' } })
    expect(session().dirty).toBe(true)
    await act(async () => void (await save(id)))
    expect(saved()).toContain('Half a sen')
  })
})

describe('marks not yet applied', () => {
  const mark = (id: string): void =>
    useProtect.setState({
      key: keyOf(session()),
      marks: [{ id: 1, page: 1, rect: { x: 0, y: 0, w: 1, h: 1 }, kind: 'redact', color: '', label: '' }]
    }) ?? void id

  it('stop a save until the user says what to do', async () => {
    const id = await open('plain')
    await act(() => applyEdit(id, { type: 'x' }))
    mark(id)
    let done: Promise<boolean> = save(id)
    await settle()
    await press('Cancel')
    expect(await done).toBe(false)
    expect(studio.save).not.toHaveBeenCalled()

    done = save(id)
    await settle()
    await press('Save without them')
    expect(await done).toBe(true)
    expect(applyMarks).not.toHaveBeenCalled()

    await act(() => applyEdit(id, { type: 'y' }))
    mark(id)
    done = save(id)
    await settle()
    await press('Apply')
    expect(await done).toBe(true)
    expect(applyMarks).toHaveBeenCalledTimes(1)
  })

  const held = (): (() => void) => {
    let release!: () => void
    const wait = new Promise<void>((resolve) => (release = resolve))
    runOp.mockImplementationOnce(async () => {
      await wait
      return { bytes: text('turned') }
    })
    return release
  }

  it('cannot be applied once an edit that was under way has changed the pages', async () => {
    const id = await open('plain')
    mark(id)
    const release = held()
    const edit = applyEdit(id, { type: 'x' })
    const done = save(id)
    await settle()
    await act(async () => {
      release()
      await edit
    })
    await settle()
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    await press('Cancel')
    expect(await done).toBe(false)
    expect(applyMarks).not.toHaveBeenCalled()
  })

  it('are asked about again if the pages change while the question is open', async () => {
    const id = await open('plain')
    mark(id)
    const done = save(id)
    await settle()
    await act(() => applyEdit(id, { type: 'x' }))
    await press('Apply')
    expect(applyMarks).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    await press('Cancel')
    expect(await done).toBe(false)
  })

  it('are asked about when a clean tab is closed', async () => {
    const id = await open('plain')
    mark(id)
    void requestClose(id)
    await settle()
    await press('Cancel')
    expect(useSessions.getState().sessions).toHaveLength(1)
  })
})

describe('signed and protected files', () => {
  it('ask before the first edit of a signed file, and then save as a copy', async () => {
    const id = await open('x /ByteRange [0 1 2 3] y')
    const refused = applyEdit(id, { type: 'x' }).catch((error) => error.name)
    await settle()
    await press('Cancel')
    expect(await refused).toBe('Declined')
    expect(runOp).not.toHaveBeenCalled()

    const agreed = applyEdit(id, { type: 'x' })
    await settle()
    await press('Edit anyway')
    await agreed
    await act(() => applyEdit(id, { type: 'y' }))
    expect(runOp).toHaveBeenCalledTimes(2)
    await act(async () => void (await save(id)))
    expect(studio.save).not.toHaveBeenCalled()
    expect(studio.saveDocumentAs).toHaveBeenCalled()
  })

  it('warn before an owner password would be lost', async () => {
    runTask.mockResolvedValue({ user: '', owner: undefined })
    const id = await open('x /Encrypt 5 0 R')
    const refused = applyEdit(id, { type: 'x' }).catch((error) => error.name)
    await settle()
    expect(screen.getByRole('dialog').textContent).toContain('owner password')
    await press('Cancel')
    expect(await refused).toBe('Declined')
    expect(runOp).not.toHaveBeenCalled()
  })

  it('say nothing when both passwords are known', async () => {
    runTask.mockResolvedValue({ user: 'open', owner: 'boss' })
    const id = await open('x /Encrypt 5 0 R')
    await act(() => applyEdit(id, { type: 'x' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(runOp.mock.calls[0].slice(2)).toEqual(['open', expect.anything(), 'boss'])
  })
})

describe('exports', () => {
  it('say so when they fail', async () => {
    studio.exportFile.mockRejectedValueOnce(new Error("out.pdf couldn't be saved."))
    await writeOut([{ name: 'out.pdf', data: text('x') }])
    expect(toast).toHaveBeenCalledWith("out.pdf couldn't be saved.", 'error')
  })
})
