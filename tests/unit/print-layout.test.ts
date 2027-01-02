import { describe, expect, it } from 'vitest'
import { EDGE, fit, pageFiles, printOptions, sheetFor } from '../../src/main/printLayout'

const A4 = { w: 595, h: 842 }
const LETTER = { w: 612, h: 792 }

describe('paper', () => {
  it.each([
    ['A4', A4, 'A4', false],
    ['A4 landscape, as a rotated page is', { w: 842, h: 595 }, 'A4', true],
    ['Letter', LETTER, 'Letter', false],
    ['Letter landscape', { w: 792, h: 612 }, 'Letter', true],
    ['Legal', { w: 612, h: 1008 }, 'Legal', false],
    ['A3', { w: 842, h: 1191 }, 'A3', false],
    ['a business card', { w: 252, h: 144 }, 'A6', true],
    ['a poster', { w: 3000, h: 4000 }, 'A3', false]
  ])('is chosen for %s', (_name, size, pageSize, landscape) => {
    expect(printOptions(size)).toEqual({
      silent: false,
      printBackground: true,
      margins: { marginType: 'none' },
      pageSize,
      landscape
    })
  })

  it('turns the sheet to lie as the first page does', () => {
    const sheet = sheetFor({ w: 842, h: 595 })
    expect(sheet.w).toBeCloseTo(841.89)
    expect(sheet.h).toBeCloseTo(595.28)
  })
})

describe('fit', () => {
  const sheet = sheetFor(A4)

  it.each([A4, LETTER, { w: 842, h: 595 }, { w: 3000, h: 100 }, { w: 14400, h: 14400 }])(
    'keeps %j whole and clear of the edge a printer cannot reach',
    (size) => {
      const drawn = fit(size, sheet)
      expect(drawn.w).toBeLessThanOrEqual(sheet.w - 2 * EDGE + 1e-6)
      expect(drawn.h).toBeLessThanOrEqual(sheet.h - 2 * EDGE + 1e-6)
      expect(drawn.w / drawn.h).toBeCloseTo(size.w / size.h)
    }
  )

  it('does not enlarge a small page', () => {
    expect(fit({ w: 200, h: 100 }, sheet)).toEqual({ w: 200, h: 100 })
  })
})

describe('the page that is printed', () => {
  it('is one size of sheet, with every page fitted on its own', () => {
    const { html, css } = pageFiles([A4, { w: 842, h: 595 }, A4])
    expect(css).toContain('@page { size: 595.28pt 841.89pt; margin: 0 }')
    expect(css.match(/@page/g)).toHaveLength(1)
    // 842 wide into 595.28 less both edges.
    expect(css).toContain('width: 559.28pt; height: 395.22pt')
    expect(html.match(/src="\d\.jpg"/g)).toHaveLength(3)
    expect(html).toContain("default-src 'none'; img-src 'self'; style-src 'self'")
    expect(html).not.toContain('<script')
  })
})
