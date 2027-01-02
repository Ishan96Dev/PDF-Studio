import { describe, expect, it } from 'vitest'
import { safeLink } from '../../src/shared/links'
import { currentPage, layoutPages } from '../../src/renderer/src/view/layout'
import { reflow } from '../../src/renderer/src/view/reflow'
import { rulerTicks } from '../../src/renderer/src/view/ruler'
import { nextZoom, outputScale } from '../../src/renderer/src/view/zoom'

describe('safeLink', () => {
  it.each(['http://example.com/', 'https://example.com/a?b=1', 'mailto:someone@example.com'])('allows %s', (url) => {
    expect(safeLink(url)).toBe(url)
  })

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'file:///C:/Windows/System32/calc.exe',
    'data:text/html,x',
    'ms-settings:privacy',
    'ftp://example.com/',
    'tel:123',
    '\\\\server\\share',
    'example.com',
    '',
    `https://example.com/${'a'.repeat(5000)}`,
    42,
    null,
    undefined,
    { toString: () => 'https://example.com/' },
    ['https://example.com/']
  ])('refuses %o', (url) => {
    expect(safeLink(url)).toBeNull()
  })
})

describe('mailto links', () => {
  it('keep only who, what and the copies', () => {
    expect(safeLink('mailto:a@example.com?subject=Hi%20there&attach=C:%5Cx&body=a+b&CC=b@example.com&bcc=c@example.com&to=d@example.com')).toBe(
      'mailto:a@example.com?subject=Hi%20there&body=a+b&CC=b@example.com&bcc=c@example.com&to=d@example.com'
    )
  })

  it.each([
    'mailto:a@example.com?attach=x',
    'mailto:a@example.com?%61ttachment=x',
    'mailto:a@example.com?in-reply-to=x&%=1',
    'mailto:a@example.com#?attach=x'
  ])('drop the rest of %s', (url) => {
    expect(safeLink(url)).toBe('mailto:a@example.com')
  })
})

describe('outputScale', () => {
  it('is the screen ratio for an ordinary page', () => expect(outputScale(800, 1100, 1.5)).toBe(1.5))

  it('keeps the area within 16 megapixels', () => {
    const scale = outputScale(6000, 8000, 2)
    expect(6000 * scale * 8000 * scale).toBeLessThanOrEqual(16 * 1024 * 1024 + 1)
  })

  it('keeps each side of a long thin page within what a canvas can be', () => {
    expect(100000 * outputScale(10, 100000, 2)).toBeLessThanOrEqual(16384)
    expect(100000 * outputScale(100000, 10, 2)).toBeLessThanOrEqual(16384)
  })
})

describe('currentPage', () => {
  const sizes = Array.from({ length: 5 }, () => ({ w: 100, h: 100 }))
  const boxes = layoutPages(sizes, 'scroll', 1, 10, 1)

  it('is the page most in view, and the first of equals', () => {
    expect(currentPage(boxes, 0, 300)).toBe(1)
    expect(currentPage(boxes, 60, 100)).toBe(2)
    expect(currentPage(boxes, 440, 100)).toBe(5)
  })

  it('is the left page of a pair', () => {
    expect(currentPage(layoutPages(sizes, 'two', 1, 10, 1), 110, 100)).toBe(3)
  })

  it('is 1 with nothing laid out', () => expect(currentPage([], 0, 100)).toBe(1))
})

describe('reflow', () => {
  const line = (str: string, y: number, height = 10) => ({ str, hasEOL: true, height, transform: [height, 0, 0, height, 0, y] })

  it('joins the lines of a paragraph and splits on a wider gap', () => {
    expect(reflow([line('The term is', 700), line('twelve months.', 686), line('Rent is due.', 650)])).toEqual([
      { text: 'The term is twelve months.', heading: false },
      { text: 'Rent is due.', heading: false }
    ])
  })

  it('marks larger text as a heading and keeps it apart', () => {
    expect(reflow([line('Lease', 730, 22), line('Between two parties', 712), line('and no more.', 698)])).toEqual([
      { text: 'Lease', heading: true },
      { text: 'Between two parties and no more.', heading: false }
    ])
  })

  it('joins pieces of one line as they come, and rejoins a hyphenated word', () => {
    const piece = { str: 'agree', hasEOL: false, height: 10, transform: [10, 0, 0, 10, 0, 700] }
    expect(reflow([piece, line('ment was un-', 700), line('signed.', 686)])).toEqual([
      { text: 'agreement was unsigned.', heading: false }
    ])
  })

  it('has nothing for a page with no text', () => expect(reflow([])).toEqual([]))
})

describe('rulerTicks', () => {
  it('labels every inch from the page edge, with eighths between', () => {
    const { major, minor } = rulerTicks(20, 300, 96, 'in')
    expect(major).toEqual([
      { at: 20, label: '0' },
      { at: 116, label: '1' },
      { at: 212, label: '2' }
    ])
    expect(minor).toContain(32)
  })

  it('labels every 10 mm, and fewer when zoomed out', () => {
    expect(rulerTicks(0, 200, 5, 'mm').major.map((t) => t.label)).toEqual(['0', '10', '20', '30', '40'])
    expect(rulerTicks(0, 200, 0.5, 'mm').major.map((t) => t.label)).toEqual(['0', '100', '200', '300', '400'])
  })

  it('counts up on both sides of the edge', () => {
    expect(rulerTicks(100, 200, 96, 'in').major.map((t) => t.label)).toEqual(['1', '0', '1'])
  })

  it('has no ticks without a scale', () => expect(rulerTicks(0, 100, 0, 'in').major).toEqual([]))
})

describe('nextZoom', () => {
  it('steps to the next stop either way and stays in range', () => {
    expect(nextZoom(1, 1)).toBe(1.1)
    expect(nextZoom(1.03, -1)).toBe(1)
    expect(nextZoom(8, 1)).toBe(8)
    expect(nextZoom(0.1, -1)).toBe(0.1)
  })
})
