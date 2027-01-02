import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyAppearance, contrast } from '../../src/renderer/src/theme/theme'
import type { Appearance } from '../../src/shared/api'
import { themeTokens } from '../../src/shared/tokens'

const css = readFileSync('src/renderer/src/theme/tokens.css', 'utf8')
const themes = ['light', 'dark'] as const
const accents = ['coral', 'teal', 'violet', 'amber'] as const

describe('contrast', () => {
  it('matches the WCAG ratios', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5)
    expect(contrast('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5)
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })
})

describe('tokens.css', () => {
  for (const theme of themes) {
    for (const accent of accents) {
      it(`${theme} ${accent} is readable`, () => {
        const t = themeTokens(css, theme, accent)
        expect(contrast(t['--text'], t['--surface'])).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t['--text'], t['--bg'])).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t['--text-muted'], t['--surface'])).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t['--on-accent'], t['--accent'])).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t['--danger'], t['--surface'])).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t['--danger'], t['--bg'])).toBeGreaterThanOrEqual(4.5)
        // An icon, so the non-text minimum.
        expect(contrast(t['--success'], t['--surface'])).toBeGreaterThanOrEqual(3)
        // Control outlines (WCAG non-text contrast).
        expect(contrast(t['--border-strong'], t['--surface'])).toBeGreaterThanOrEqual(3)
        expect(contrast(t['--border-strong'], t['--bg'])).toBeGreaterThanOrEqual(3)
      })
    }
  }

  it('uses the specified base colours', () => {
    const pick = (theme: 'light' | 'dark') => {
      const t = themeTokens(css, theme, 'coral')
      return [t['--bg'], t['--surface'], t['--text'], t['--accent'], t['--on-accent']]
    }
    expect(pick('light')).toEqual(['#FAF7F2', '#FFFFFF', '#2B2A28', '#C2412D', '#FFFFFF'])
    expect(pick('dark')).toEqual(['#1E1D1B', '#292826', '#F2EEE7', '#F27A66', '#1E1D1B'])
  })

  const block = (selector: string) => {
    const body = css.slice(css.indexOf(`${selector} {`)).match(/\{([^}]*)\}/)![1]
    return Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, k, v]) => [k, v]))
  }

  it('defaults the accent to coral before an accent is chosen', () => {
    const root = block(':root')
    expect([root['--accent'], root['--on-accent']]).toEqual(['#C2412D', '#FFFFFF'])
  })

  it('is dark before data-theme is set when the system is dark', () => {
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme\]\) \{/)
    expect(block(':root:not([data-theme])')).toEqual({
      ...block(":root[data-theme='dark']"),
      ...block(":root[data-theme='dark'][data-accent='coral']")
    })
  })

  it('sizes controls by density', () => {
    expect(block(':root')['--control-height']).toBe('36px')
    expect(block(":root[data-density='compact']")['--control-height']).toBe('30px')
  })

  it('has the spacing, radius and motion scales', () => {
    const t = themeTokens(css, 'light', 'coral')
    for (let step = 1; step <= 8; step++) expect(t[`--s${step}`]).toBe(`${step * 4}px`)
    expect([t['--radius-sm'], t['--radius-md'], t['--radius-lg']]).toEqual(['6px', '10px', '14px'])
    expect(t['--font']).toBe('"Segoe UI Variable", "Inter Variable", "Segoe UI", sans-serif')
    expect(t['--duration']).toBe('120ms')
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{\s*--duration: 0ms;/)
  })
})

describe('applyAppearance', () => {
  afterEach(() => vi.unstubAllGlobals())

  const apply = (appearance: Appearance, systemDark: boolean) => {
    const dataset: Record<string, string> = {}
    vi.stubGlobal('document', { documentElement: { dataset } })
    applyAppearance(appearance, systemDark)
    return dataset
  }

  it('sets the attributes and follows the system', () => {
    const value: Appearance = { mode: 'system', accent: 'teal', density: 'compact', background: 'dots' }
    expect(apply(value, true)).toEqual({ theme: 'dark', accent: 'teal', density: 'compact', bg: 'dots' })
    expect(apply(value, false).theme).toBe('light')
  })

  it('lets an explicit mode win over the system', () => {
    const value: Appearance = { mode: 'light', accent: 'coral', density: 'comfortable', background: 'plain' }
    expect(apply(value, true).theme).toBe('light')
    expect(apply({ ...value, mode: 'dark' }, false).theme).toBe('dark')
  })
})
