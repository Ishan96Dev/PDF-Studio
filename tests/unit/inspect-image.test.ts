import { describe, expect, it } from 'vitest'
import { clean, estimateSkew, isUniform, luminance, regions } from '../../src/renderer/src/features/inspect/image'

// Lines of "text" that fall `degrees` to the right.
function lines(width: number, height: number, degrees: number): Uint8Array {
  const gray = new Uint8Array(width * height).fill(240)
  const slope = Math.tan((degrees * Math.PI) / 180)
  for (let line = 40; line < height - 60; line += 24) {
    for (let x = 30; x < width - 30; x++) {
      if ((x + line) % 37 < 6) continue
      const top = Math.round(line + (x - width / 2) * slope)
      for (let y = top; y < top + 8; y++) if (y >= 0 && y < height) gray[y * width + x] = 30
    }
  }
  return gray
}

const picture = (width: number, height: number, value: number): Uint8ClampedArray => {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let i = 0; i < width * height; i++) rgba.fill(value, i * 4, i * 4 + 3)
  return rgba
}
const dot = (rgba: Uint8ClampedArray, width: number, x: number, y: number, value: number): void =>
  void rgba.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3)

describe('estimateSkew', () => {
  it.each([-6, -2.3, 0, 1.5, 4])('finds a tilt of %d degrees', (degrees) => {
    expect(Math.abs(estimateSkew(lines(600, 500, degrees), 600, 500) - degrees)).toBeLessThanOrEqual(0.25)
  })

  it('leaves a blank page alone', () => {
    expect(estimateSkew(new Uint8Array(10000).fill(250), 100, 100)).toBe(0)
  })
})

describe('clean', () => {
  it('turns shaded paper white and keeps the ink dark', () => {
    const rgba = picture(64, 64, 190)
    for (let x = 10; x < 30; x++) for (let y = 10; y < 14; y++) dot(rgba, 64, x, y, 40)
    clean(rgba, 64, 64, { color: 'keep', whiten: true, despeckle: false })
    const gray = luminance(rgba)
    expect(gray[0]).toBeGreaterThan(250)
    expect(gray[11 * 64 + 15]).toBeLessThan(80)
  })

  it('takes the yellow out of old paper', () => {
    const rgba = picture(32, 32, 0)
    for (let i = 0; i < 32 * 32; i++) rgba.set([230, 215, 160], i * 4)
    clean(rgba, 32, 32, { color: 'keep', whiten: true, despeckle: false })
    expect([...rgba.slice(0, 3)]).toEqual([255, 255, 255])
  })

  it('makes black and white', () => {
    const rgba = picture(16, 16, 200)
    for (let x = 2; x < 8; x++) for (let y = 2; y < 8; y++) dot(rgba, 16, x, y, 90)
    clean(rgba, 16, 16, { color: 'bw', whiten: false, despeckle: false })
    expect([...new Set(luminance(rgba))].sort((a, b) => a - b)).toEqual([0, 255])
  })

  it('removes lone specks and keeps strokes', () => {
    const rgba = picture(16, 16, 255)
    dot(rgba, 16, 3, 3, 0)
    for (let x = 8; x < 13; x++) for (let y = 8; y < 10; y++) dot(rgba, 16, x, y, 0)
    clean(rgba, 16, 16, { color: 'keep', whiten: false, despeckle: true })
    const gray = luminance(rgba)
    expect(gray[3 * 16 + 3]).toBe(255)
    expect(gray[8 * 16 + 10]).toBe(0)
  })
})

describe('isUniform', () => {
  it('is true for a solid box and false where something shows', () => {
    const rgba = picture(20, 20, 0)
    const rect = { left: 2, top: 2, width: 10, height: 10 }
    expect(isUniform(rgba, 20, 20, rect)).toEqual({ uniform: true, level: 0 })
    dot(rgba, 20, 5, 5, 255)
    expect(isUniform(rgba, 20, 20, rect)?.uniform).toBe(false)
  })

  it('has nothing to say off the picture', () => {
    expect(isUniform(picture(8, 8, 0), 8, 8, { left: 20, top: 20, width: 5, height: 5 })).toBeNull()
  })
})

describe('regions', () => {
  it('boxes separate clusters of differences', () => {
    const mask = new Uint8Array(100 * 100)
    mask[5 * 100 + 5] = 1
    mask[6 * 100 + 20] = 1
    mask[80 * 100 + 80] = 1
    const found = regions(mask, 100, 100, 16)
    expect(found).toHaveLength(2)
    expect(found[0]).toEqual({ left: 0, top: 0, width: 32, height: 16 })
  })
})
