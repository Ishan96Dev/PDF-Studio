// @vitest-environment jsdom
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { PrintError, rasterize } from '../../src/renderer/src/read/print'
import { layerConfig } from '../../src/renderer/src/view/layers'
import { MAX_PIXELS } from '../../src/shared/images'

// jsdom cannot encode a canvas; the picture's size is what is checked here.
const canvases: HTMLCanvasElement[] = []
const drawn: [number, number][] = []
const asked: unknown[] = []
beforeAll(() => {
  HTMLCanvasElement.prototype.toBlob = function (done, type, quality) {
    canvases.push(this)
    drawn.push([this.width, this.height])
    asked.push([type, quality])
    done({ arrayBuffer: async () => new ArrayBuffer(8), size: 8 } as Blob)
  }
})

type Group = { visible: boolean; userSet: boolean }
const config = (groups: Record<string, Group>) => ({
  [Symbol.iterator]: () =>
    Object.entries(groups).map(([id, g]) => [id, { visible: g.visible, serializable: g }] as const)[Symbol.iterator](),
  setVisibility: vi.fn()
})

function fake({ width = 595, height = 842, rotate = 0, layers = {} as Record<string, Group> } = {}) {
  const print = config({})
  const page = {
    rotate,
    getViewport: ({ scale, rotation }: { scale: number; rotation: number }) => {
      const turned = rotation % 180 !== 0
      return { width: (turned ? height : width) * scale, height: (turned ? width : height) * scale, rotation }
    },
    render: vi.fn((_: Record<string, any>) => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    cleanup: vi.fn()
  }
  const doc = {
    numPages: 3,
    getPage: vi.fn(async () => page),
    getOptionalContentConfig: vi.fn(async (options?: { intent: string }) =>
      options?.intent === 'print' ? print : config(layers)
    )
  }
  return { doc: doc as unknown as PDFDocumentProxy, page, print, raw: doc }
}

type Sent = { data: Uint8Array; size: { w: number; h: number }; index: number }

async function go(
  doc: PDFDocumentProxy,
  pages: number[],
  rotation = 0,
  signal = new AbortController().signal,
  after: () => void = () => {}
) {
  const sent: Sent[] = []
  const all = await rasterize(doc, pages, rotation, signal, async (data, size, index) => {
    sent.push({ data, size, index })
    after()
  })
  return { all, sent }
}

describe('rasterize', () => {
  it('draws the chosen pages at 200 dpi for print, handing over and freeing each', async () => {
    const { doc, page, raw } = fake()
    const { all, sent } = await go(doc, [2, 3])
    expect(all).toBe(true)
    expect(raw.getPage.mock.calls).toEqual([[2], [3]])
    expect(sent.map((p) => [p.index, p.size])).toEqual([
      [0, { w: 595, h: 842 }],
      [1, { w: 595, h: 842 }]
    ])
    expect(drawn.at(-1)).toEqual([Math.floor((595 * 200) / 72), Math.floor((842 * 200) / 72)])
    expect(asked.at(-1)).toEqual(['image/jpeg', 0.92])
    expect(page.render.mock.calls[0][0]).toMatchObject({ intent: 'print' })
    expect(page.cleanup).toHaveBeenCalledTimes(2)
    expect(canvases.every((canvas) => canvas.width === 0)).toBe(true)
  })

  it('draws the next page only once the last has been taken', async () => {
    const { doc, raw } = fake()
    let take!: () => void
    const result = rasterize(doc, [1, 2], 0, new AbortController().signal, () => new Promise<void>((r) => (take = r)))
    await vi.waitFor(() => expect(take).toBeTruthy())
    await new Promise((r) => setTimeout(r, 10))
    expect(raw.getPage).toHaveBeenCalledTimes(1)
    const first = take
    first()
    await vi.waitFor(() => expect(take).not.toBe(first))
    take()
    expect(await result).toBe(true)
  })

  it("turns the page as the user did, on top of the file's own turn", async () => {
    const { doc, page } = fake({ rotate: 90 })
    expect((await go(doc, [1], 0)).sent[0].size).toEqual({ w: 842, h: 595 })
    expect((await go(doc, [1], 90)).sent[0].size).toEqual({ w: 595, h: 842 })
    expect(page.render.mock.calls[1][0].viewport.rotation).toBe(180)
  })

  it('draws a very large page smaller than 200 dpi, not larger than a canvas can be', async () => {
    const { doc } = fake({ width: 3000, height: 3000 })
    await go(doc, [1])
    const [w, h] = drawn.at(-1)!
    expect(w * h).toBeLessThanOrEqual(MAX_PIXELS)
    expect(w).toBeGreaterThan(3000)
  })

  it('does not pass on what went wrong inside, only that it did', async () => {
    const { doc, page } = fake()
    page.render.mockImplementationOnce(() => ({
      promise: Promise.reject(new Error('Transferring ArrayBuffer failed in worker')),
      cancel: vi.fn()
    }))
    await expect(go(doc, [1])).rejects.toThrow(new PrintError("The pages couldn't be printed."))
  })

  it('passes on what the taker of the pages says', async () => {
    const { doc } = fake()
    const result = rasterize(doc, [1], 0, new AbortController().signal, async () => {
      throw new Error('These pages are too large to print at once.')
    })
    await expect(result).rejects.toThrow('too large')
  })

  it('keeps hidden the layers the user hid', async () => {
    const { doc, page, print } = fake({
      layers: {
        hidden: { visible: false, userSet: true },
        shown: { visible: true, userSet: true },
        untouched: { visible: false, userSet: false }
      }
    })
    // The user has looked at the layers.
    await layerConfig(doc)
    await go(doc, [1])
    expect(print.setVisibility.mock.calls).toEqual([
      ['hidden', false, false],
      ['shown', true, false]
    ])
    expect(await page.render.mock.calls[0][0].optionalContentConfigPromise).toBe(print)
  })

  it('stops when cancelled', async () => {
    const { doc, raw } = fake()
    const stop = new AbortController()
    expect((await go(doc, [1, 2, 3], 0, stop.signal, () => stop.abort())).all).toBe(false)
    expect(raw.getPage).toHaveBeenCalledTimes(1)
  })

  it('cancels the page being drawn', async () => {
    const { doc, page } = fake()
    const stop = new AbortController()
    let fail!: (error: Error) => void
    const cancel = vi.fn(() => fail(new Error('cancelled')))
    page.render.mockImplementationOnce(() => ({ promise: new Promise<void>((_, no) => (fail = no)), cancel }))
    const result = go(doc, [1], 0, stop.signal)
    await vi.waitFor(() => expect(page.render).toHaveBeenCalled())
    stop.abort()
    expect((await result).all).toBe(false)
    expect(cancel).toHaveBeenCalled()
  })
})
