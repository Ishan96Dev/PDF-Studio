import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPdf } from '../../src/renderer/src/doc/pdfjs'

const { made, task } = vi.hoisted(() => ({
  made: [] as { terminate: ReturnType<typeof vi.fn>; listeners: Map<string, unknown> }[],
  task: { promise: Promise.resolve({}) as Promise<unknown>, destroy: (() => new Promise(() => {})) as () => Promise<void> }
}))

vi.mock('pdfjs-dist', () => ({
  getDocument: () => task,
  PDFWorker: { create: () => ({ destroy: () => {} }) },
  PasswordResponses: {}
}))
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'worker.js' }))

beforeEach(() => {
  made.length = 0
  task.destroy = () => new Promise(() => {})
  vi.stubGlobal('document', { baseURI: 'app://studio/' })
  vi.stubGlobal(
    'Worker',
    class {
      listeners = new Map<string, unknown>()
      terminate = vi.fn()
      addEventListener = (type: string, listener: unknown) => this.listeners.set(type, listener)
      removeEventListener = (type: string) => this.listeners.delete(type)
      constructor() {
        made.push(this)
      }
    }
  )
})
afterEach(() => vi.useRealTimers())

describe('loadPdf', () => {
  it('stops listening to the worker once the document has loaded', async () => {
    task.promise = Promise.resolve({})
    await loadPdf(new Uint8Array(1), async () => null)
    expect(made[0].listeners.size).toBe(0)
  })

  it('terminates a worker that never answers, about a second after being asked to close', async () => {
    vi.useFakeTimers()
    task.promise = Promise.resolve({})
    await loadPdf(new Uint8Array(1), async () => null)
    void (task.destroy as () => Promise<void>)()
    await vi.advanceTimersByTimeAsync(900)
    expect(made[0].terminate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(made[0].terminate).toHaveBeenCalled()
  })

  it('terminates the worker of a failed load the same way', async () => {
    vi.useFakeTimers()
    task.promise = Promise.reject(new Error('bad'))
    await expect(loadPdf(new Uint8Array(1), async () => null)).rejects.toThrow('bad')
    await vi.advanceTimersByTimeAsync(1100)
    expect(made[0].terminate).toHaveBeenCalled()
    expect(made[0].listeners.size).toBe(0)
  })
})
