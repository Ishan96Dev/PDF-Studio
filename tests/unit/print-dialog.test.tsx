// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../../src/renderer/src/app/commands'
import { PrintDialog } from '../../src/renderer/src/app/PrintDialog'
import { useSessions, type Session } from '../../src/renderer/src/doc/session'
import { PrintError, rasterize } from '../../src/renderer/src/read/print'
import { toast } from '../../src/renderer/src/ui/Toast'

vi.mock('../../src/renderer/src/doc/pdfjs', () => ({ loadPdf: vi.fn(), PasswordCancelled: class extends Error {} }))
vi.mock('../../src/renderer/src/ui/Toast', () => ({ toast: vi.fn(), Toaster: () => null }))
vi.mock('../../src/renderer/src/read/print', () => ({
  PRINT_FAILED: "The pages couldn't be printed.",
  PrintError: class PrintError extends Error {},
  rasterize: vi.fn()
}))

const studio = {
  beginPrint: vi.fn(),
  printPage: vi.fn(),
  finishPrint: vi.fn(),
  printResult: vi.fn(),
  cancelPrint: vi.fn()
}
type Settle = { resolve(value: boolean): void; reject(error: Error): void }
let result: Settle

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(window, { studio })
  studio.beginPrint.mockResolvedValue('job')
  studio.printPage.mockResolvedValue(undefined)
  studio.finishPrint.mockResolvedValue(true)
  studio.printResult.mockImplementation(() => new Promise<boolean>((resolve, reject) => (result = { resolve, reject })))
  studio.cancelPrint.mockResolvedValue(undefined)
  vi.mocked(rasterize).mockImplementation(async (_doc, numbers, _rotation, _signal, send) => {
    for (let i = 0; i < numbers.length; i++) await send(new Uint8Array(1), { w: 595, h: 842 }, i)
    return true
  })
  const session = { id: 'doc', doc: { numPages: 2 }, rotation: 0 } as unknown as Session
  useSessions.setState({ sessions: [session], activeId: 'doc' })
  useUi.setState({ print: 'doc' })
})
afterEach(() => {
  cleanup()
  useUi.setState({ print: null })
})

// The footer's button: the corner one is also named Close.
const button = (name: string) => screen.queryByRole('button', { name })
async function start(): Promise<void> {
  render(<PrintDialog />)
  await userEvent.click(button('Print')!)
}

describe('print dialog', () => {
  it('sends the pages one at a time to a job of their number', async () => {
    await start()
    await waitFor(() => expect(studio.finishPrint).toHaveBeenCalledWith('job'))
    expect(studio.beginPrint).toHaveBeenCalledWith(2)
    expect(studio.printPage.mock.calls.map(([job, index]) => [job, index])).toEqual([
      ['job', 0],
      ['job', 1]
    ])
  })

  it('says printing goes on in the Windows dialog, and offers no Cancel', async () => {
    await start()
    expect(await screen.findByText(/continues in the Windows print dialog/)).toBeTruthy()
    expect(button('Cancel')).toBeNull()
    expect(button('Print')).toBeNull()
    await userEvent.keyboard('{Escape}')
    expect(useUi.getState().print).toBeNull()
    expect(studio.cancelPrint).not.toHaveBeenCalled()
  })

  it('closes when the system dialog is done', async () => {
    await start()
    await screen.findByText(/continues in the Windows print dialog/)
    await act(async () => result.resolve(true))
    expect(useUi.getState().print).toBeNull()
  })

  it('tells of a failure that comes after it was dismissed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await start()
    await screen.findByText(/continues in the Windows print dialog/)
    await userEvent.keyboard('{Escape}')
    await act(async () => result.reject(new Error("The pages couldn't be printed.")))
    expect(toast).toHaveBeenCalledWith("The pages couldn't be printed.", 'error')
  })

  it('says so when Cancel came too late to stop the system dialog', async () => {
    let handOff!: (ok: boolean) => void
    studio.finishPrint.mockImplementation(() => new Promise((resolve) => (handOff = resolve)))
    await start()
    await waitFor(() => expect(studio.finishPrint).toHaveBeenCalled())
    await userEvent.click(button('Cancel')!)
    await act(async () => handOff(true))
    expect(toast).toHaveBeenCalledWith('Printing continues in the Windows print dialog.')
    // A new asking starts clean, whatever the old job is still doing.
    act(() => useUi.setState({ print: 'doc' }))
    expect(button('Print')).toBeTruthy()
    await act(async () => result.resolve(true))
    expect(useUi.getState().print).toBe('doc')
  })

  it('draws nothing when another job is still under way', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    studio.beginPrint.mockRejectedValue(new Error('A document is already being printed.'))
    await start()
    expect((await screen.findByRole('alert')).textContent).toBe('A document is already being printed.')
    expect(rasterize).not.toHaveBeenCalled()
  })

  it('drops the job when a page cannot be drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(rasterize).mockRejectedValue(new PrintError("The pages couldn't be printed."))
    await start()
    expect((await screen.findByRole('alert')).textContent).toBe("The pages couldn't be printed.")
    expect(studio.cancelPrint).toHaveBeenCalled()
  })

  it('draws nothing if cancelled before the job began', async () => {
    let begun!: (id: string) => void
    studio.beginPrint.mockImplementation(() => new Promise((resolve) => (begun = resolve)))
    await start()
    await userEvent.click(button('Cancel')!)
    await act(async () => begun('job'))
    expect(studio.cancelPrint).toHaveBeenCalled()
    expect(rasterize).not.toHaveBeenCalled()
  })
})
