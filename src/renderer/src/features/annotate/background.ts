// Lifts a signature off a photograph of paper, on this computer.
type Pixels = { data: Uint8ClampedArray; width: number; height: number }

// How brightly lit the paper is in each part of the photo.
function paper(luma: Float32Array, width: number, height: number): (x: number, y: number) => number {
  const cell = Math.max(16, Math.round(Math.max(width, height) / 16))
  const across = Math.ceil(width / cell)
  const down = Math.ceil(height / cell)
  const own = new Float32Array(across * down)
  for (let cy = 0; cy < down; cy++) {
    for (let cx = 0; cx < across; cx++) {
      const seen: number[] = []
      for (let y = cy * cell; y < Math.min(height, (cy + 1) * cell); y++) {
        for (let x = cx * cell; x < Math.min(width, (cx + 1) * cell); x++) seen.push(luma[y * width + x])
      }
      seen.sort((a, b) => a - b)
      own[cy * across + cx] = seen[Math.floor(seen.length * 0.9)]
    }
  }
  // A part that is nearly all ink borrows the light of its neighbours.
  const level = own.map((value, i) => {
    const cx = i % across
    const cy = (i - cx) / across
    let most = value
    for (let y = Math.max(0, cy - 1); y <= Math.min(down - 1, cy + 1); y++) {
      for (let x = Math.max(0, cx - 1); x <= Math.min(across - 1, cx + 1); x++) most = Math.max(most, own[y * across + x])
    }
    return value < most * 0.6 ? most : value
  })
  const at = (x: number, y: number): number => level[y * across + x]
  return (x, y) => {
    const fx = Math.min(across - 1, Math.max(0, x / cell - 0.5))
    const fy = Math.min(down - 1, Math.max(0, y / cell - 0.5))
    const [x0, y0] = [Math.floor(fx), Math.floor(fy)]
    const [x1, y1] = [Math.min(across - 1, x0 + 1), Math.min(down - 1, y0 + 1)]
    const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * (fx - x0)
    const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * (fx - x0)
    return top + (bottom - top) * (fy - y0)
  }
}

// RGBA with the paper transparent and the strokes in `ink`. The threshold, 0 to
// 100, says how dark a pixel must be, against the paper around it, to be ink.
export function removeBackground(
  { data, width, height }: Pixels,
  threshold: number,
  ink: [number, number, number]
): Uint8ClampedArray<ArrayBuffer> {
  const luma = new Float32Array(width * height)
  for (let i = 0; i < luma.length; i++) {
    const clear = 1 - data[i * 4 + 3] / 255
    const grey = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]
    // What is already transparent counts as paper.
    luma[i] = grey * (1 - clear) + 255 * clear
  }
  const light = paper(luma, width, height)
  const cut = (threshold / 100) * 255
  const soft = 32
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const relative = Math.min(255, (luma[i] * 255) / Math.max(1, light(x, y)))
      const alpha = ((cut - relative) / soft) * 255
      out.set([ink[0], ink[1], ink[2], alpha], i * 4)
    }
  }
  return out
}

// The box around the ink, or null if there is none to speak of.
export function inkBounds(data: Uint8ClampedArray, width: number, height: number) {
  let [left, top, right, bottom, count] = [width, height, -1, -1, 0]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 64) continue
      count++
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  return count < 8 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
}
