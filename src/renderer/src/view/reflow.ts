// Puts the pieces PDF.js finds on a page back into paragraphs, for reader view.
export type TextPiece = { str: string; hasEOL: boolean; height: number; transform: number[] }
export type Block = { text: string; heading: boolean }

type Line = { text: string; y: number; height: number }

// Line spacing, in text heights, beyond which a new paragraph starts.
const PARAGRAPH_GAP = 1.9
// How much larger than the body a line is to count as a heading.
const HEADING = 1.25

function linesOf(pieces: TextPiece[]): Line[] {
  const lines: Line[] = []
  let open: Line | undefined
  for (const piece of pieces) {
    const y = piece.transform[5]
    if (open && piece.str && Math.abs(open.y - y) > Math.max(open.height, piece.height) / 2) open = undefined
    if (piece.str.trim()) {
      if (!open) lines.push((open = { text: '', y, height: 0 }))
      open.height = Math.max(open.height, piece.height)
    }
    if (open) open.text += piece.str
    if (piece.hasEOL) open = undefined
  }
  return lines
}

// The height most of the characters have.
function bodyHeight(lines: Line[]): number {
  const sorted = [...lines].sort((a, b) => a.height - b.height)
  let left = sorted.reduce((sum, line) => sum + line.text.length, 0) / 2
  return sorted.find((line) => (left -= line.text.length) <= 0)?.height ?? 0
}

export function reflow(pieces: TextPiece[]): Block[] {
  const lines = linesOf(pieces)
  const body = bodyHeight(lines)
  const blocks: Block[] = []
  let before: Line | undefined
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim()
    const heading = line.height > body * HEADING
    const last = blocks.at(-1)
    const gap = before ? before.y - line.y : 0
    // Going back up the page means a new column.
    const continues =
      before && last?.heading === heading && gap > 0 && gap <= PARAGRAPH_GAP * Math.max(before.height, line.height)
    if (!continues) blocks.push({ text, heading })
    else if (/\p{L}-$/u.test(last.text)) last.text = last.text.slice(0, -1) + text
    else last.text += ` ${text}`
    before = line
  }
  return blocks
}
