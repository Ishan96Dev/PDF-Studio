// Work on pixels, for straightening, cleaning and checking pages. No DOM.
export type Box = { left: number; top: number; width: number; height: number }

const lum = (rgba: Uint8ClampedArray, at: number): number =>
  (rgba[at] * 299 + rgba[at + 1] * 587 + rgba[at + 2] * 114) / 1000

export function luminance(rgba: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(rgba.length / 4)
  for (let i = 0; i < gray.length; i++) gray[i] = Math.round(lum(rgba, i * 4))
  return gray
}

// The level that best splits ink from paper (Otsu): ink is at or below it.
function split(gray: Uint8Array): number {
  const count = new Array<number>(256).fill(0)
  for (const value of gray) count[value]++
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * count[i]
  let below = 0
  let belowSum = 0
  let best = 0
  let level = 0
  for (let t = 0; t < 256; t++) {
    below += count[t]
    if (!below) continue
    const above = gray.length - below
    if (!above) break
    belowSum += t * count[t]
    const between = below * above * (belowSum / below - (sum - belowSum) / above) ** 2
    if (between > best) {
      best = between
      level = t
    }
  }
  return level
}

// How far the lines of a page fall to the right, in degrees (negative: they
// rise). Turning the picture back by this much straightens it.
export function estimateSkew(gray: Uint8Array, width: number, height: number, most = 10): number {
  const level = split(gray)
  const xs: number[] = []
  const ys: number[] = []
  let dark = 0
  for (const value of gray) if (value <= level) dark++
  const stride = Math.max(1, Math.ceil(dark / 60_000))
  let seen = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (gray[y * width + x] > level || seen++ % stride) continue
      xs.push(x - width / 2)
      ys.push(y)
    }
  }
  if (xs.length < 50) return 0

  // Dark pixels gathered along lines at this angle: the more they pile up in
  // few rows, the better the angle.
  const margin = Math.ceil((width / 2) * Math.tan((most * Math.PI) / 180)) + 2
  const rows = new Float64Array(height + 2 * margin)
  const score = (angle: number): number => {
    const slope = Math.tan((angle * Math.PI) / 180)
    rows.fill(0)
    for (let i = 0; i < xs.length; i++) {
      const at = ys[i] - xs[i] * slope + margin
      const row = Math.floor(at)
      const part = at - row
      rows[row] += 1 - part
      rows[row + 1] += part
    }
    let total = 0
    for (const value of rows) total += value * value
    return total
  }

  let best = 0
  let top = score(0)
  const attempt = (angle: number): void => {
    const value = score(angle)
    // A hair better is not worth turning the page for.
    if (value > top * 1.001) {
      top = value
      best = angle
    }
  }
  for (let a = -most; a <= most; a += 0.5) attempt(a)
  const coarse = best
  for (let i = -4; i <= 4; i++) attempt(coarse + i / 10)
  return Math.round(best * 10) / 10
}

export type Cleaning = {
  color: 'keep' | 'gray' | 'bw'
  // Evens out shaded or yellowed paper to white.
  whiten: boolean
  // Removes lone dots.
  despeckle: boolean
}

const TILE = 32

// The paper's level of one colour in each tile of the page.
function paper(gray: Uint8Array, width: number, height: number) {
  const columns = Math.ceil(width / TILE)
  const rows = Math.ceil(height / TILE)
  const levels = new Float64Array(columns * rows)
  const count = new Uint32Array(256)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      count.fill(0)
      let n = 0
      for (let y = row * TILE; y < Math.min(height, (row + 1) * TILE); y++) {
        for (let x = column * TILE; x < Math.min(width, (column + 1) * TILE); x++, n++) count[gray[y * width + x]]++
      }
      let level = 255
      for (let seen = 0; level > 0 && (seen += count[level]) < n * 0.1; ) level--
      // A tile that is nearly all dark is a picture or a bar, not paper.
      levels[row * columns + column] = level < 110 ? 255 : level
    }
  }
  const at = (column: number, row: number): number =>
    levels[Math.min(rows - 1, Math.max(0, row)) * columns + Math.min(columns - 1, Math.max(0, column))]
  // Blended between tile centres, so no edges show.
  return (x: number, y: number): number => {
    const u = x / TILE - 0.5
    const v = y / TILE - 0.5
    const column = Math.floor(u)
    const row = Math.floor(v)
    const a = u - column
    const b = v - row
    return (
      (at(column, row) * (1 - a) + at(column + 1, row) * a) * (1 - b) +
      (at(column, row + 1) * (1 - a) + at(column + 1, row + 1) * a) * b
    )
  }
}

// Changes the pixels given.
export function clean(rgba: Uint8ClampedArray, width: number, height: number, how: Cleaning): void {
  if (how.whiten) {
    // Each colour by itself, so that yellowed paper comes out white too.
    const channel = new Uint8Array(width * height)
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < channel.length; i++) channel[i] = rgba[i * 4 + c]
      const background = paper(channel, width, height)
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const at = (y * width + x) * 4 + c
          rgba[at] = (rgba[at] * 255) / background(x, y)
        }
      }
    }
  }
  if (how.color !== 'keep') {
    const gray = luminance(rgba)
    const level = how.color === 'bw' ? split(gray) : 0
    for (let i = 0; i < gray.length; i++) {
      const value = how.color === 'gray' ? gray[i] : gray[i] <= level ? 0 : 255
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = value
    }
  }
  if (!how.despeckle) return
  const gray = luminance(rgba)
  const dark = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && gray[y * width + x] < 128
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!dark(x, y)) continue
      let neighbours = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && dark(x + dx, y + dy)) neighbours++
      }
      if (neighbours < 2) rgba.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
}

// Whether a box of the picture is one flat colour, and how bright. Null if the
// box is not on the picture.
export function isUniform(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: Box
): { uniform: boolean; level: number } | null {
  const left = Math.max(0, Math.floor(box.left))
  const top = Math.max(0, Math.floor(box.top))
  const right = Math.min(width, Math.ceil(box.left + box.width))
  const bottom = Math.min(height, Math.ceil(box.top + box.height))
  if (right <= left || bottom <= top) return null
  const low = [255, 255, 255]
  const high = [0, 0, 0]
  let sum = 0
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const at = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        if (rgba[at + c] < low[c]) low[c] = rgba[at + c]
        if (rgba[at + c] > high[c]) high[c] = rgba[at + c]
      }
      sum += lum(rgba, at)
    }
  }
  return {
    uniform: high.every((value, c) => value - low[c] < 24),
    level: Math.round(sum / ((right - left) * (bottom - top)))
  }
}

// Boxes around the clusters of set pixels in a mask, to the nearest cell.
export function regions(mask: Uint8Array, width: number, height: number, cell = 16): Box[] {
  const columns = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const dirty = new Uint8Array(columns * rows)
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) dirty[Math.floor(Math.floor(i / width) / cell) * columns + Math.floor((i % width) / cell)] = 1
  }
  const found: Box[] = []
  for (let start = 0; start < dirty.length; start++) {
    if (!dirty[start]) continue
    dirty[start] = 0
    const stack = [start]
    let [x0, y0, x1, y1] = [columns, rows, 0, 0]
    while (stack.length) {
      const at = stack.pop()!
      const x = at % columns
      const y = Math.floor(at / columns)
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const next = (y + dy) * columns + x + dx
          if (x + dx < 0 || x + dx >= columns || y + dy < 0 || y + dy >= rows || !dirty[next]) continue
          dirty[next] = 0
          stack.push(next)
        }
      }
    }
    found.push({
      left: x0 * cell,
      top: y0 * cell,
      width: Math.min(width, (x1 + 1) * cell) - x0 * cell,
      height: Math.min(height, (y1 + 1) * cell) - y0 * cell
    })
  }
  return found
}
