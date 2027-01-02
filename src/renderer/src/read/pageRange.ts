// Far longer than any range someone would type.
const MAX_TEXT = 2000
const PART = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/

// The pages "1-3, 5" names, each once and in order; every page for no text. Null
// where the text is not a range within the document.
export function parsePageRange(text: string, pageCount: number): number[] | null {
  if (text.length > MAX_TEXT) return null
  const chosen = new Set<number>()
  for (const part of text.trim() ? text.split(',') : [`1-${pageCount}`]) {
    const match = PART.exec(part)
    if (!match) return null
    const from = Number(match[1])
    const to = match[2] === undefined ? from : Number(match[2])
    if (from < 1 || to < from || to > pageCount) return null
    for (let page = from; page <= to; page++) chosen.add(page)
  }
  return [...chosen].sort((a, b) => a - b)
}
