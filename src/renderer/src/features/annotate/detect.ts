// Finds the places a printed form leaves to be written in: lines, boxes and tick
// boxes. It looks at the picture of the page, so scans work too.
type Pixels = { data: Uint8ClampedArray; width: number; height: number }

export type Blank = { type: 'text' | 'checkbox'; left: number; top: number; width: number; height: number }

// A stretch of a ruled line: x1 and y1 are just past its end.
type Segment = { x0: number; x1: number; y0: number; y1: number }

const MOST = 300

// Places are in pixels; `perPoint` is how many make a point of the page.
export function findBlanks({ data, width, height }: Pixels, perPoint: number): Blank[] {
  const pt = (points: number): number => points * perPoint
  const ink = (x: number, y: number): boolean => {
    const i = (y * width + x) * 4
    return data[i + 3] > 128 && 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] < 170
  }
  // The share of an area that is inked.
  const inked = (x0: number, y0: number, x1: number, y1: number): number => {
    let count = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (ink(x, y)) count++
    return count / Math.max(1, (x1 - x0) * (y1 - y0))
  }

  const segments: Segment[] = []
  let open: Segment[] = []
  for (let y = 0; y < height; y++) {
    const next: Segment[] = []
    for (let x = 0; x < width; x++) {
      if (!ink(x, y)) continue
      const x0 = x
      while (x < width && ink(x, y)) x++
      if (x - x0 < pt(7)) continue
      const above = open.find((s) => Math.abs(s.x0 - x0) <= 3 && Math.abs(s.x1 - x) <= 3)
      if (above) above.y1 = y + 1
      const segment = above ?? { x0, x1: x, y0: y, y1: y + 1 }
      if (!above) segments.push(segment)
      next.push(segment)
    }
    open = next
  }
  // Anything thicker is a filled bar, not a line.
  const lines = segments.filter((s) => s.y1 - s.y0 <= pt(4))

  const found: Blank[] = []
  const used = new Set<Segment>()
  const upright = (x: number, y0: number, y1: number): boolean =>
    [-2, -1, 0, 1, 2].some((d) => x + d >= 0 && x + d < width && inked(x + d, y0, x + d + 1, y1) > 0.9)

  for (const top of lines) {
    const bottom = lines.find(
      (s) =>
        s.y0 - top.y1 >= pt(6) &&
        s.y0 - top.y1 <= pt(60) &&
        Math.abs(s.x0 - top.x0) <= 3 &&
        Math.abs(s.x1 - top.x1) <= 3 &&
        upright(top.x0, top.y1, s.y0) &&
        upright(top.x1 - 1, top.y1, s.y0)
    )
    if (!bottom) continue
    used.add(top).add(bottom)
    // Cut into cells where lines run down through it.
    let from = -1
    for (let x = top.x0; x <= top.x1; x++) {
      const wall = x === top.x1 || inked(x, top.y1, x + 1, bottom.y0) > 0.9
      if (!wall && from < 0) from = x
      if (wall && from >= 0) {
        const [w, h] = [x - from, bottom.y0 - top.y1]
        if (w >= pt(6) && inked(from, top.y1, x, bottom.y0) < 0.02) {
          const tick = w <= pt(24) && h <= pt(24) && Math.abs(w - h) <= pt(3)
          found.push({ type: tick ? 'checkbox' : 'text', left: from, top: top.y1, width: w, height: h })
        }
        from = -1
      }
    }
  }

  for (const line of lines) {
    if (used.has(line) || line.x1 - line.x0 < pt(40)) continue
    const tall = Math.round(pt(14))
    const clear = line.y0 - Math.round(pt(12))
    // Text resting on it makes it an underline or a rule, not a blank.
    if (clear < 0) continue
    let busy = 0
    for (let x = line.x0; x < line.x1; x++) if (inked(x, clear, x + 1, line.y0 - 1) > 0) busy++
    if (busy > (line.x1 - line.x0) * 0.04) continue
    found.push({ type: 'text', left: line.x0, top: line.y0 - tall, width: line.x1 - line.x0, height: tall })
  }
  return found.slice(0, MOST)
}
