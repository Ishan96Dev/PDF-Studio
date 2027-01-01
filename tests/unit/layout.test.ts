import { describe, expect, it } from 'vitest'
import { clampZoom, fitScale, layoutPages, visiblePages, type Box, type Size } from '../../src/renderer/src/view/layout'

const page: Size = { w: 100, h: 200 }
const pages = (count: number): Size[] => Array.from({ length: count }, () => page)
const mixed: Size[] = [
  { w: 100, h: 200 },
  { w: 300, h: 100 },
  { w: 50, h: 50 },
  { w: 200, h: 400 },
  { w: 120, h: 80 }
]
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('layoutPages', () => {
  it('stacks pages centered with the gap between them in scroll', () => {
    const sizes = [page, { w: 300, h: 100 }, page]
    expect(layoutPages(sizes, 'scroll', 1, 16, 1)).toEqual([
      { page: 1, x: 100, y: 0, w: 100, h: 200 },
      { page: 2, x: 0, y: 216, w: 300, h: 100 },
      { page: 3, x: 100, y: 332, w: 100, h: 200 }
    ])
  })

  it('scales the pages but not the gap', () => {
    expect(layoutPages(pages(2), 'scroll', 2, 16, 1)).toEqual([
      { page: 1, x: 0, y: 0, w: 200, h: 400 },
      { page: 2, x: 0, y: 416, w: 200, h: 400 }
    ])
  })

  it('returns only the current page in single', () => {
    expect(layoutPages(mixed, 'single', 1, 16, 4)).toEqual([{ page: 4, x: 0, y: 0, w: 200, h: 400 }])
  })

  it('keeps the current page within the document in single', () => {
    expect(layoutPages(pages(3), 'single', 1, 16, 9).map((box) => box.page)).toEqual([3])
    expect(layoutPages(pages(3), 'single', 1, 16, 0).map((box) => box.page)).toEqual([1])
  })

  it('pairs pages in two and leaves an odd last page alone', () => {
    expect(layoutPages(pages(5), 'two', 1, 10, 1)).toEqual([
      { page: 1, x: 0, y: 0, w: 100, h: 200 },
      { page: 2, x: 110, y: 0, w: 100, h: 200 },
      { page: 3, x: 0, y: 210, w: 100, h: 200 },
      { page: 4, x: 110, y: 210, w: 100, h: 200 },
      { page: 5, x: 55, y: 420, w: 100, h: 200 }
    ])
  })

  it.each(['scroll', 'two'] as const)('does not overlap pages of mixed sizes in %s', (mode) => {
    const boxes = layoutPages(mixed, mode, 1.5, 16, 1)
    expect(boxes).toHaveLength(mixed.length)
    for (const [i, a] of boxes.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0)
      for (const b of boxes.slice(i + 1)) expect(overlap(a, b)).toBe(false)
    }
  })

  it.each(['scroll', 'single', 'two'] as const)('has no boxes for no pages in %s', (mode) => {
    expect(layoutPages([], mode, 1, 16, 1)).toEqual([])
  })
})

describe('fitScale', () => {
  const viewport: Size = { w: 800, h: 600 }

  it('fills the width, whatever the height', () => {
    expect(fitScale(page, viewport, 'fit-width', 'scroll')).toBe(8)
    expect(fitScale(page, viewport, 'fit-width', 'single')).toBe(8)
  })

  it('shows the whole page', () => {
    expect(fitScale(page, viewport, 'fit-page', 'scroll')).toBe(3)
    expect(fitScale({ w: 400, h: 100 }, viewport, 'fit-page', 'single')).toBe(2)
  })

  it('makes room for two pages side by side', () => {
    expect(fitScale(page, viewport, 'fit-width', 'two')).toBe(4)
    expect(fitScale(page, viewport, 'fit-page', 'two')).toBe(3)
    expect(fitScale({ w: 400, h: 100 }, viewport, 'fit-page', 'two')).toBe(1)
  })
})

describe('visiblePages', () => {
  const boxes = layoutPages(pages(1000), 'scroll', 1, 16, 1)

  it('returns only the pages near the view of a long document', () => {
    for (const scrollTop of [0, 5000, 100_000, 215_784]) {
      const visible = visiblePages(boxes, scrollTop, 600, 1)
      expect(visible.length).toBeGreaterThan(0)
      expect(visible.length).toBeLessThanOrEqual(5)
    }
  })

  it('returns the pages in view and the overscan on each side', () => {
    // Pages are 216 apart: 2 to 4 are in this view.
    expect(visiblePages(boxes, 300, 400, 0)).toEqual([2, 3, 4])
    expect(visiblePages(boxes, 300, 400, 1)).toEqual([1, 2, 3, 4, 5])
  })

  it('does not count a page that only touches the edge of the view', () => {
    expect(visiblePages(boxes, 200, 16, 0)).toEqual([])
    expect(visiblePages(boxes, 200, 16, 1)).toEqual([1, 2])
  })

  it('stays within the document at its ends', () => {
    expect(visiblePages(boxes, 0, 200, 2)).toEqual([1, 2, 3])
    expect(visiblePages(boxes, 10_000_000, 600, 1)).toEqual([1000])
    expect(visiblePages([], 0, 600, 1)).toEqual([])
  })

  it('keeps both pages of a pair together', () => {
    const sizes = [{ w: 100, h: 50 }, page, page, page, page, page]
    const pairs = layoutPages(sizes, 'two', 1, 16, 1)
    // Page 1 is above this view, but page 2 beside it is not.
    expect(visiblePages(pairs, 100, 50, 0)).toEqual([1, 2])
    expect(visiblePages(pairs, 100, 50, 1)).toEqual([1, 2, 3, 4])
  })
})

describe('clampZoom', () => {
  it('keeps zoom between 0.1 and 8', () => {
    expect(clampZoom(20)).toBe(8)
    expect(clampZoom(0.01)).toBe(0.1)
    expect(clampZoom(1.25)).toBe(1.25)
  })
})
