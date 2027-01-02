import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { revealed, useFind } from '../read/findState'
import type { Match } from '../read/search'
import styles from './PageView.module.css'

// A piece of a match: its place as fractions of the page, so it holds at any size.
type Mark = { index: number; left: number; top: number; width: number; height: number }

// The parts of the text layer's elements that a match covers, as boxes.
function marksOf(host: HTMLElement, spans: HTMLElement[], starts: number[], match: Match, index: number): Mark[] {
  const page = host.getBoundingClientRect()
  const marks: Mark[] = []
  // The last piece that starts at or before the match.
  let low = 0
  for (let high = starts.length - 1; low < high; ) {
    const middle = (low + high + 1) >> 1
    if (starts[middle] <= match.start) low = middle
    else high = middle - 1
  }
  const range = document.createRange()
  for (let i = low; i < starts.length && starts[i] < match.end; i++) {
    const node = spans[i]?.firstChild
    if (!(node instanceof Text) || !node.isConnected) continue
    const from = Math.max(0, match.start - starts[i])
    const to = Math.min(node.length, match.end - starts[i])
    if (to <= from) continue
    range.setStart(node, from)
    range.setEnd(node, to)
    for (const box of range.getClientRects()) {
      marks.push({
        index,
        left: (box.left - page.left) / page.width,
        top: (box.top - page.top) / page.height,
        width: box.width / page.width,
        height: box.height / page.height
      })
    }
  }
  return marks
}

const percent = (fraction: number): string => `${fraction * 100}%`

// The matches of a search on one page, drawn over its text.
export function FindLayer({ sessionId, number, spans }: { sessionId: string; number: number; spans: HTMLElement[] | null }) {
  const state = useFind((s) => s.by[sessionId])
  const host = useRef<HTMLDivElement>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const matches = state?.matches
  const starts = state?.pages[number - 1]?.starts

  useLayoutEffect(() => {
    if (!spans || !starts || !matches) return setMarks([])
    setMarks(matches.flatMap((m, i) => (m.page === number ? marksOf(host.current!, spans, starts, m, i) : [])))
  }, [spans, starts, matches, number])

  // After the view has turned to the page, the match itself is brought into it.
  const reveal = state?.reveal
  const current = state?.current
  useEffect(() => {
    if (!reveal) return
    const mark = host.current!.querySelector('[data-match="current"]')
    const scroller = host.current!.closest<HTMLElement>('[role="region"]')
    if (!mark || !scroller) return
    const at = mark.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    if (at.top < view.top || at.bottom > view.top + scroller.clientHeight) {
      scroller.scrollTop += at.top - view.top - scroller.clientHeight / 2
    }
    if (at.left < view.left || at.right > view.left + scroller.clientWidth) {
      scroller.scrollLeft += at.left - view.left - scroller.clientWidth / 2
    }
    revealed(sessionId)
  }, [reveal, current, marks, sessionId])

  return (
    <div ref={host} className={styles.found} aria-hidden="true">
      {marks.map((mark, i) => (
        <div
          key={i}
          className={styles.match}
          data-match={mark.index === current ? 'current' : 'other'}
          style={{
            left: percent(mark.left),
            top: percent(mark.top),
            width: percent(mark.width),
            height: percent(mark.height)
          }}
        />
      ))}
    </div>
  )
}
