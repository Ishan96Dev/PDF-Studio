import { describe, expect, it } from 'vitest'
import { rectFromDrag, toolForKey } from '../../src/renderer/src/view/tools'

const page = { w: 100, h: 200 }

describe('rectFromDrag', () => {
  it('normalizes a backwards drag', () => {
    expect(rectFromDrag({ x: 60, y: 90 }, { x: 10, y: 20 }, page)).toEqual({ x: 10, y: 20, w: 50, h: 70 })
  })

  it('clamps a drag past the page edges', () => {
    expect(rectFromDrag({ x: 50, y: 50 }, { x: 400, y: -30 }, page)).toEqual({ x: 50, y: 0, w: 50, h: 50 })
    expect(rectFromDrag({ x: -10, y: 500 }, { x: 20, y: 150 }, page)).toEqual({ x: 0, y: 150, w: 20, h: 50 })
  })

  it('is nothing under 4 px either way', () => {
    expect(rectFromDrag({ x: 10, y: 10 }, { x: 12, y: 12 }, page)).toBeNull()
    expect(rectFromDrag({ x: 10, y: 10 }, { x: 80, y: 13 }, page)).toBeNull()
    expect(rectFromDrag({ x: 10, y: 10 }, { x: 13, y: 80 }, page)).toBeNull()
    expect(rectFromDrag({ x: 10, y: 10 }, { x: 14, y: 14 }, page)).toEqual({ x: 10, y: 10, w: 4, h: 4 })
    // All of it off the page.
    expect(rectFromDrag({ x: 110, y: 10 }, { x: 180, y: 80 }, page)).toBeNull()
  })
})

describe('toolForKey', () => {
  it('knows V, H and S in either case', () => {
    expect(['v', 'H', 's'].map((key) => toolForKey(key, ''))).toEqual(['select', 'hand', 'snapshot'])
  })

  it('falls back to the key position on a layout without Latin letters', () => {
    expect(toolForKey('м', 'KeyV')).toBe('select')
    // A Latin layout is read by the letter, not the position.
    expect(toolForKey('a', 'KeyS')).toBeUndefined()
  })
})
