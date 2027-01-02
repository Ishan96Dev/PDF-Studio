// How a document is cut into parts: lists of page numbers, from 1.
import { parsePageRange } from '../../../read/pageRange'

export type SplitBy = { every: number } | { ranges: string } | { maxBytes: number } | { bookmarks: true }

const run = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)

// `marks` is the size of each page for maxBytes, and the pages the bookmarks
// begin on for bookmarks.
export function splitPlan(pageCount: number, by: SplitBy, marks: number[] = []): number[][] {
  if ('every' in by) {
    if (!Number.isInteger(by.every) || by.every < 1) throw new Error('Enter how many pages each file should have.')
    return Array.from({ length: Math.ceil(pageCount / by.every) }, (_, i) =>
      run(i * by.every + 1, Math.min(pageCount, (i + 1) * by.every))
    )
  }
  if ('ranges' in by) {
    const parts = by.ranges.split(/[,;]/).filter((part) => part.trim())
    const groups = parts.map((part) => parsePageRange(part, pageCount))
    if (!groups.length || groups.some((g) => !g)) {
      throw new Error(`Enter page ranges between 1 and ${pageCount}, such as 1-3, 4-6.`)
    }
    return groups as number[][]
  }
  if ('maxBytes' in by) {
    const groups: number[][] = []
    let size = Infinity
    for (let page = 1; page <= pageCount; page++) {
      const own = marks[page - 1] ?? 0
      if (size + own > by.maxBytes) {
        groups.push([])
        size = 0
      }
      groups[groups.length - 1].push(page)
      size += own
    }
    return groups
  }
  const starts = [...new Set(marks.filter((p) => p >= 1 && p <= pageCount))].sort((a, b) => a - b)
  if (!starts.length) throw new Error('This file has no bookmarks to split at.')
  // Pages before the first bookmark are a part of their own.
  if (starts[0] !== 1) starts.unshift(1)
  return starts.map((from, i) => run(from, (starts[i + 1] ?? pageCount + 1) - 1))
}
