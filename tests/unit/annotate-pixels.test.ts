import { describe, expect, it } from 'vitest'
import { inkBounds, removeBackground } from '../../src/renderer/src/features/annotate/background'
import { findBlanks } from '../../src/renderer/src/features/annotate/detect'

function picture(width: number, height: number, level = 255) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([level, level, level, 255], i)
  const fill = (x: number, y: number, w: number, h: number, v = 0): void => {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) data.set([v, v, v, 255], (row * width + col) * 4)
    }
  }
  return { data, width, height, fill }
}

const alpha = (data: Uint8ClampedArray, width: number, x: number, y: number) => data[(y * width + x) * 4 + 3]

describe('removing the background of a photographed signature', () => {
  it('keeps the dark strokes in the chosen ink and clears the paper', () => {
    const p = picture(100, 60, 215)
    p.fill(20, 30, 50, 3, 40)
    const out = removeBackground(p, 60, [10, 20, 200])
    expect(alpha(out, 100, 5, 5)).toBe(0)
    expect(alpha(out, 100, 40, 31)).toBe(255)
    expect([...out.slice((31 * 100 + 40) * 4, (31 * 100 + 40) * 4 + 3)]).toEqual([10, 20, 200])
    expect(inkBounds(out, 100, 60)).toEqual({ x: 20, y: 30, w: 50, h: 3 })
  })

  it('copes with a photo that is darker on one side', () => {
    const p = picture(200, 80)
    for (let x = 0; x < 200; x++) p.fill(x, 0, 1, 80, Math.round(250 - x * 0.75))
    p.fill(150, 40, 30, 3, 20)
    const out = removeBackground(p, 60, [0, 0, 0])
    expect(alpha(out, 200, 190, 10)).toBe(0)
    expect(alpha(out, 200, 160, 41)).toBe(255)
  })

  it('finds nothing in a blank sheet', () => {
    const p = picture(50, 50, 240)
    expect(inkBounds(removeBackground(p, 60, [0, 0, 0]), 50, 50)).toBeNull()
  })
})

describe('finding blank lines and boxes', () => {
  // One pixel to the point.
  it('reports a line to write on, a text box and a tick box', () => {
    const p = picture(600, 400)
    p.fill(100, 100, 200, 1)
    // A box 250 by 30.
    p.fill(100, 160, 250, 1)
    p.fill(100, 189, 250, 1)
    p.fill(100, 160, 1, 30)
    p.fill(349, 160, 1, 30)
    // A square 12 by 12.
    p.fill(100, 250, 12, 1)
    p.fill(100, 261, 12, 1)
    p.fill(100, 250, 1, 12)
    p.fill(111, 250, 1, 12)
    const found = findBlanks(p, 1)
    expect(found).toHaveLength(3)
    const [line, box, tick] = [...found].sort((a, b) => a.top - b.top)
    expect(line).toMatchObject({ type: 'text', left: 100, width: 200 })
    expect(line.top + line.height).toBe(100)
    expect(line.height).toBeGreaterThanOrEqual(12)
    expect(box).toMatchObject({ type: 'text', left: 101, top: 161, width: 248, height: 28 })
    expect(tick).toMatchObject({ type: 'checkbox', left: 101, top: 251, width: 10, height: 10 })
  })

  it('leaves underlined words, filled bars and rules under text alone', () => {
    const p = picture(600, 300)
    // Letters standing on a line.
    for (let x = 100; x < 300; x += 12) p.fill(x, 90, 6, 9)
    p.fill(100, 100, 200, 1)
    // A thick bar.
    p.fill(100, 200, 200, 30)
    expect(findBlanks(p, 1)).toEqual([])
  })
})
