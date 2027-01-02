// @vitest-environment jsdom
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { rasterize } from '../../src/renderer/src/read/print'
import { layerConfig } from '../../src/renderer/src/view/layers'
import { MAX_PIXELS } from '../../src/shared/images'

// jsdom cannot encode a canvas; the picture's size is what is checked here.
const canvases: HTMLCanvasElement[] = []
const drawn: [number, number][] = []
beforeAll(() => {
  HTMLCanvasElement.prototype.toBlob = function (done) {
    canvases.push(this)
    drawn.push([this.width, this.height])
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

const go = (doc: PDFDocumentProxy, pages: number[], rotation = 0, signal = new AbortController().signal) =>
  rasterize(doc, pages, rotation, signal, () => {})

describe('rasterize', () => {
  it('draws the chosen pages at 200 dpi for print, freeing each', async () => {
    const { doc, page, raw } = fake()
    const done: number[] = []
    const result = await rasterize(doc, [2, 3], 0, new AbortController().signal, (n) => done.push(n))
    expect(raw.getPage.mock.calls).toEqual([[2], [3]])
    expect(result!.sizes).toEqual([{ w: 595, h: 842 }, { w: 595, h: 842 }])
    expect(result!.pages).toHaveLength(2)
    expect(drawn.at(-1)).toEqual([Math.floor((595 * 200) / 72), Math.floor((842 * 200) / 72)])
    expect(page.render.mock.calls[0][0]).toMatchObject({ intent: 'print' })
    expect(page.cleanup).toHaveBeenCalledTimes(2)
    expect(canvases.every((canvas) => canvas.width === 0)).toBe(true)
    expect(done).toEqual([1, 2])
  })

  it("turns the page as the user did, on top of the file's own turn", async () => {
    const { doc, page } = fake({ rotate: 90 })
    const upright = await go(doc, [1], 0)
    expect(upright!.sizes).toEqual([{ w: 842, h: 595 }])
    const turned = await go(doc, [1], 90)
    expect(turned!.sizes).toEqual([{ w: 595, h: 842 }])
    expect(page.render.mock.calls[1][0].viewport.rotation).toBe(180)
  })

  it('draws a very large page smaller than 200 dpi, not larger than a canvas can be', async () => {
    const { doc } = fake({ width: 3000, height: 3000 })
    await go(doc, [1])
    const [w, h] = drawn.at(-1)!
    expect(w * h).toBeLessThanOrEqual(MAX_PIXELS)
    expect(w).toBeGreaterThan(3000)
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
    const result = await rasterize(doc, [1, 2, 3], 0, stop.signal, () => stop.abort())
    expect(result).toBeNull()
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
    expect(await result).toBeNull()
    expect(cancel).toHaveBeenCalled()
  })

  it('refuses more pages than can be printed at once', async () => {
    const { doc, raw } = fake()
    await expect(go(doc, Array.from({ length: 1001 }, (_, i) => i + 1))).rejects.toThrow('1,000 pages')
    expect(raw.getPage).not.toHaveBeenCalled()
  })

  it('stops as soon as the pictures are too large together', async () => {
    const { doc, raw } = fake()
    const encode = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = (done) => done({ size: 60 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(8) } as Blob)
    try {
      await expect(go(doc, Array(20).fill(1))).rejects.toThrow('fewer pages')
      expect(raw.getPage.mock.calls.length).toBeLessThan(20)
    } finally {
      HTMLCanvasElement.prototype.toBlob = encode
    }
  })
})
