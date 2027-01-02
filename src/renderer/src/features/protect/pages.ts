// "1-3, 5" as page numbers; empty text means every page; null if it is not that.
export function parsePages(text: string, count: number): number[] | null {
  const pages = new Set<number>()
  for (const part of text.split(',').map((p) => p.trim()).filter(Boolean)) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part)
    const from = Number(match?.[1])
    const to = Number(match?.[2] ?? match?.[1])
    if (!match || from < 1 || to > count || from > to) return null
    for (let n = from; n <= to; n++) pages.add(n)
  }
  return [...pages].sort((a, b) => a - b)
}
