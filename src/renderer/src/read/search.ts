// Finds text in the pages of a document. Plain logic: the page view, and the
// worker that runs patterns, both use it.

export type SearchOptions = { wholeWord: boolean; matchCase: boolean; pattern: boolean }
export type Match = { page: number; start: number; end: number }
export type Found = { matches: Match[]; error?: string; truncated: boolean }

export const INVALID = "That pattern isn't valid."
const LIMIT = 5000

// What a word is made of, in any alphabet.
const WORD = '[\\p{L}\\p{M}\\p{N}_]'

// Undefined when the pattern typed cannot be read.
export function toRegExp(query: string, o: SearchOptions): RegExp | undefined {
  const flags = o.matchCase ? 'gu' : 'giu'
  // Typed words match across a line break too.
  let source = o.pattern ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
  try {
    // Alone first: wrapping it must not make a broken pattern readable.
    new RegExp(source, flags)
    if (o.wholeWord) source = `(?<!${WORD})(?:${source})(?!${WORD})`
    return new RegExp(source, flags)
  } catch {
    return undefined
  }
}

export function findMatches(pages: string[], query: string, o: SearchOptions, limit = LIMIT): Found {
  const matches: Match[] = []
  if (!query) return { matches, truncated: false }
  const wanted = toRegExp(query, o)
  if (!wanted) return { matches, error: INVALID, truncated: false }
  for (let i = 0; i < pages.length; i++) {
    for (const found of pages[i].matchAll(wanted)) {
      // A match of no length has nothing to show.
      if (!found[0]) continue
      if (matches.length === limit) return { matches, truncated: true }
      matches.push({ page: i + 1, start: found.index, end: found.index + found[0].length })
    }
  }
  return { matches, truncated: false }
}
