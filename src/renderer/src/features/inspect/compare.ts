// What differs between two documents' words. No DOM.
import { diffArrays } from 'diff'
import type { PdfRect } from '../overlay'
import type { Word } from './words'

export type Side = { page: number; text: string; rects: PdfRect[] }
export type Change = { kind: 'added' | 'removed' | 'changed'; left: Side; right: Side }

// One side of a run of changed words, page by page.
function byPage(words: Word[]): Side[] {
  const sides: Side[] = []
  for (const word of words) {
    let side = sides[sides.length - 1]
    if (side?.page !== word.page) sides.push((side = { page: word.page, text: '', rects: [] }))
    side.text += (side.text && ' ') + word.text
    side.rects.push(...word.rects)
  }
  return sides
}

export function compareWords(leftPages: Word[][], rightPages: Word[][], mostEdits = 20_000): Change[] {
  const left = leftPages.flat()
  const right = rightPages.flat()
  const parts = diffArrays(
    left.map((w) => w.text),
    right.map((w) => w.text),
    { maxEditLength: mostEdits }
  )
  if (!parts) throw new Error('These documents are too different to compare word by word.')
  const changes: Change[] = []
  let i = 0
  let j = 0
  let gone: Word[] = []
  let come: Word[] = []
  // The page each side has reached, where a change has no words of its own.
  let leftAt = 1
  let rightAt = 1
  const flush = (): void => {
    const a = byPage(gone)
    const b = byPage(come)
    for (let n = 0; n < Math.max(a.length, b.length); n++) {
      changes.push({
        kind: !a[n] ? 'added' : !b[n] ? 'removed' : 'changed',
        left: a[n] ?? { page: a[a.length - 1]?.page ?? leftAt, text: '', rects: [] },
        right: b[n] ?? { page: b[b.length - 1]?.page ?? rightAt, text: '', rects: [] }
      })
    }
    gone = []
    come = []
  }
  for (const part of parts) {
    const count = part.value.length
    if (part.removed) {
      gone.push(...left.slice(i, (i += count)))
    } else if (part.added) {
      come.push(...right.slice(j, (j += count)))
    } else {
      flush()
      leftAt = left[(i += count) - 1].page
      rightAt = right[(j += count) - 1].page
    }
  }
  flush()
  return changes
}

// Which page stands beside which: pages with the same text are matched, and
// those between them are taken in order. Null where one side has no page.
export function alignPages(left: string[], right: string[]): [number | null, number | null][] {
  const pairs: [number | null, number | null][] = []
  let i = 0
  let j = 0
  let gone: number[] = []
  let come: number[] = []
  const flush = (): void => {
    for (let n = 0; n < Math.max(gone.length, come.length); n++) pairs.push([gone[n] ?? null, come[n] ?? null])
    gone = []
    come = []
  }
  for (const part of diffArrays(left, right)) {
    for (let n = 0; n < part.value.length; n++) {
      if (part.removed) gone.push(++i)
      else if (part.added) come.push(++j)
      else {
        flush()
        pairs.push([++i, ++j])
      }
    }
  }
  flush()
  return pairs
}
