// Blur and pixelate: the marked pixels are averaged into coarse cells, so that the
// shapes of letters are gone, with a little noise so that a guess can't be
// matched exactly. Only what is inside the box is read.
export type Strength = 'light' | 'medium' | 'strong'

// The side of a cell for a box `height` pixels tall, drawn at `scale` pixels to the point.
export function cellSize(height: number, scale: number, strength: Strength): number {
  const points = { light: 6, medium: 10, strong: 16 }[strength]
  const share = { light: 0.4, medium: 0.55, strong: 0.85 }[strength]
  return Math.max(2, Math.round(Math.max(points * scale, Math.min(height, 40 * scale) * share)))
}

// RGBA pixels, `width` by `height`, coarsened in place.
export function coarsen(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cell: number,
  noise: () => number = () => crypto.getRandomValues(new Uint8Array(1))[0] / 255
): void {
  for (let top = 0; top < height; top += cell) {
    for (let left = 0; left < width; left += cell) {
      const right = Math.min(width, left + cell)
      const bottom = Math.min(height, top + cell)
      const sum = [0, 0, 0]
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) for (let c = 0; c < 3; c++) sum[c] += data[(y * width + x) * 4 + c]
      }
      const count = (right - left) * (bottom - top)
      const shift = (noise() - 0.5) * 36
      const flat = sum.map((s) => s / count + shift)
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const at = (y * width + x) * 4
          for (let c = 0; c < 3; c++) data[at + c] = flat[c]
          data[at + 3] = 255
        }
      }
    }
  }
}
