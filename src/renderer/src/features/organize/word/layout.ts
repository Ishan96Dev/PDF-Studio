// Working out, from where the words sit on a page, what the page is made of:
// headings, paragraphs, tables and pictures, in reading order.
export type TextItem = {
  str: string
  // The left end of the baseline, in points from the bottom left of the page.
  x: number
  y: number
  w: number
  // The size of the type.
  h: number
  bold: boolean
  italic: boolean
}
export type PageImage = { x: number; y: number; w: number; h: number; bytes: Uint8Array }

export type Run = { text: string; bold: boolean; italic: boolean; size: number }
export type Align = 'left' | 'center' | 'right'
export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; runs: Run[]; align: Align }
  | { kind: 'paragraph'; runs: Run[]; align: Align }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'image'; bytes: Uint8Array; w: number; h: number }

type Line = { y: number; h: number; items: TextItem[]; x: number; right: number }

const line = (items: TextItem[]): Line => {
  const sorted = [...items].sort((a, b) => a.x - b.x)
  return {
    items: sorted,
    y: sorted[0].y,
    h: Math.max(...sorted.map((i) => i.h)),
    x: sorted[0].x,
    right: Math.max(...sorted.map((i) => i.x + i.w))
  }
}

// Items on one baseline, from the top of the page down.
function lines(items: TextItem[]): Line[] {
  const rows: TextItem[][] = []
  for (const item of [...items].sort((a, b) => b.y - a.y)) {
    const row = rows[rows.length - 1]
    if (row && row[0].y - item.y <= Math.max(row[0].h, item.h) * 0.4) row.push(item)
    else rows.push([item])
  }
  return rows.map(line)
}

// The stretches of a line that wide gaps separate.
function cells({ items }: Line): { x: number; right: number; items: TextItem[] }[] {
  const out: { x: number; right: number; items: TextItem[] }[] = []
  for (const item of items) {
    const last = out[out.length - 1]
    if (last && item.x - last.right <= item.h * 1.5) {
      last.items.push(item)
      last.right = Math.max(last.right, item.x + item.w)
    } else out.push({ x: item.x, right: item.x + item.w, items: [item] })
  }
  return out
}

function runsOf(items: TextItem[]): Run[] {
  const runs: Run[] = []
  let end = 0
  for (const item of items) {
    const last = runs[runs.length - 1]
    const space = last && item.x - end > item.h * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(item.str) ? ' ' : ''
    end = item.x + item.w
    if (last && last.bold === item.bold && last.italic === item.italic && Math.abs(last.size - item.h) < 0.5) {
      last.text += space + item.str
    } else {
      if (last) last.text += space
      runs.push({ text: item.str, bold: item.bold, italic: item.italic, size: item.h })
    }
  }
  return runs
}

const textOf = (items: TextItem[]): string =>
  runsOf(items)
    .map((r) => r.text)
    .join('')
    .trim()

// A run of at least three lines whose cells start in the same places.
function tableAt(all: Line[], from: number, width: number): { rows: string[][]; length: number } | null {
  const first = cells(all[from])
  if (first.length < 2) return null
  const rows = [first]
  for (let i = from + 1; i < all.length; i++) {
    const next = cells(all[i])
    const aligned =
      next.length === first.length && next.every((cell, c) => Math.abs(cell.x - first[c].x) < all[i].h * 1.5)
    if (!aligned || all[i - 1].y - all[i].y > all[i].h * 3.5) break
    rows.push(next)
  }
  if (rows.length < 3) return null
  // Two wide columns are text set side by side, not a table.
  if (first.length === 2 && rows.some((row) => row.some((cell) => cell.right - cell.x > width * 0.3))) return null
  return { rows: rows.map((row) => row.map((cell) => textOf(cell.items))), length: rows.length }
}

// The middle of a gap that runs down the page with text on both sides of it.
function gutter(items: TextItem[], width: number): number | null {
  let best: number | null = null
  let least = Infinity
  for (let x = width * 0.35; x <= width * 0.65; x += 4) {
    const crossing = items.filter((i) => i.x < x && i.x + i.w > x).length
    const left = items.filter((i) => i.x + i.w <= x)
    const right = items.filter((i) => i.x >= x)
    if (crossing > items.length * 0.15 || left.length < 3 || right.length < 3) continue
    const wide = (side: TextItem[]): boolean =>
      lines(side).reduce((sum, l) => sum + l.right - l.x, 0) / lines(side).length > width * 0.25
    if (crossing < least && wide(left) && wide(right)) [best, least] = [x, crossing]
  }
  return best
}

// Columns are read one after the other; a line across both ends the columns.
function regions(items: TextItem[], width: number): TextItem[][] {
  const x = gutter(items, width)
  if (x === null) return [items]
  const out: TextItem[][] = []
  let left: TextItem[] = []
  let right: TextItem[] = []
  let across: TextItem[] = []
  const closeColumns = (): void => {
    if (left.length) out.push(left)
    if (right.length) out.push(right)
    left = []
    right = []
  }
  for (const row of lines(items)) {
    if (row.items.some((i) => i.x < x && i.x + i.w > x)) {
      closeColumns()
      across.push(...row.items)
    } else {
      if (across.length) out.push(across)
      across = []
      for (const item of row.items) (item.x < x ? left : right).push(item)
    }
  }
  closeColumns()
  if (across.length) out.push(across)
  return out
}

// The size most of the letters are.
function bodySize(items: TextItem[]): number {
  const count = new Map<number, number>()
  for (const item of items) {
    const size = Math.round(item.h * 2) / 2
    count.set(size, (count.get(size) ?? 0) + item.str.length)
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12
}

const join = (into: Run[], more: Run[]): void => {
  const last = into[into.length - 1]
  const [first, ...rest] = more
  // A word cut at the end of a line is made whole.
  if (/\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(first.text)) last.text = last.text.slice(0, -1)
  else last.text += ' '
  if (last.bold === first.bold && last.italic === first.italic && Math.abs(last.size - first.size) < 0.5) {
    last.text += first.text
    into.push(...rest)
  } else into.push(first, ...rest)
}

type Placed = { top: number; block: Block }

function regionBlocks(items: TextItem[], page: { w: number }, body: number): Placed[] {
  const all = lines(items)
  const left = Math.min(...all.map((l) => l.x))
  const right = Math.max(...all.map((l) => l.right))
  const align = (l: Line): Align => {
    const centred = Math.abs((l.x + l.right) / 2 - page.w / 2) < page.w * 0.02
    if (centred && l.x - left > page.w * 0.08) return 'center'
    return right - l.right < 2 && l.x - left > page.w * 0.3 ? 'right' : 'left'
  }
  const out: Placed[] = []
  let previous: Line | undefined
  for (let i = 0; i < all.length; ) {
    const table = tableAt(all, i, page.w)
    if (table) {
      out.push({ top: all[i].y, block: { kind: 'table', rows: table.rows } })
      i += table.length
      previous = undefined
      continue
    }
    const current = all[i++]
    const runs = runsOf(current.items)
    if (!runs.some((r) => r.text.trim())) continue
    const ratio = current.h / body
    const last = out[out.length - 1]?.block
    const wraps =
      previous &&
      (last?.kind === 'paragraph' || last?.kind === 'heading') &&
      Math.abs(previous.h - current.h) < 1 &&
      previous.y - current.y < current.h * 1.8 &&
      // A short line ends its paragraph, and an indented one begins another.
      (last.kind === 'heading' || (previous.right > right - (right - left) * 0.2 && current.x - previous.x < current.h))
    if (wraps) join((last as { runs: Run[] }).runs, runs)
    else if (ratio > 1.15) {
      const level = ratio >= 1.6 ? 1 : ratio >= 1.3 ? 2 : 3
      out.push({ top: current.y, block: { kind: 'heading', level, runs, align: align(current) } })
    } else out.push({ top: current.y, block: { kind: 'paragraph', runs, align: align(current) } })
    previous = current
  }
  return out
}

export function analysePage(items: TextItem[], page: { w: number; h: number }, images: PageImage[] = []): Block[] {
  const words = items.filter((item) => item.str.trim())
  const body = bodySize(words)
  // A table is looked for before columns, or its columns would be read apart.
  const rows = lines(words)
  const tabled = rows.some((_, i) => {
    const table = tableAt(rows, i, page.w)
    return table && table.rows[0].length > 2
  })
  const parts = !words.length ? [] : tabled ? [words] : regions(words, page.w)
  const placed = parts.flatMap((part) => regionBlocks(part, page, body))
  // Each picture goes before the first block that is below its top.
  for (const image of [...images].sort((a, b) => b.y + b.h - (a.y + a.h))) {
    const top = image.y + image.h
    const at = placed.findIndex((p) => p.top < top)
    placed.splice(at < 0 ? placed.length : at, 0, {
      top,
      block: { kind: 'image', bytes: image.bytes, w: image.w, h: image.h }
    })
  }
  return placed.map((p) => p.block)
}
