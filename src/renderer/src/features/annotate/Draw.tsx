// The part of an overlay that takes the mouse while a tool draws or places.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import styles from './annotate.module.css'
import type { Point } from './geometry'

// Places are CSS pixels from the top left of the page.
export type Shape = 'drag-line' | 'drag-box' | 'drag-oval' | 'pen' | 'click' | 'points'

const at = (event: PointerEvent<HTMLElement>): Point => {
  const box = event.currentTarget.getBoundingClientRect()
  return [event.clientX - box.left, event.clientY - box.top]
}

export function Draw({
  shape,
  closed,
  most,
  onDone
}: {
  shape: Shape
  // A points shape that is an area.
  closed?: boolean
  // A points shape that ends by itself after so many.
  most?: number
  onDone(points: Point[]): void
}) {
  const [points, setState] = useState<Point[]>([])
  // Also kept here: the button may lift before the last move has been drawn.
  const latest = useRef<Point[]>([])
  const setPoints = (next: Point[]): void => {
    latest.current = next
    setState(next)
  }
  const [hover, setHover] = useState<Point | null>(null)
  const down = useRef(false)
  const layer = useRef<HTMLDivElement>(null)
  const clicks = shape === 'points'

  useEffect(() => {
    setPoints([])
    down.current = false
  }, [shape])

  const finish = (all: Point[]): void => {
    setPoints([])
    setHover(null)
    onDone(all)
  }

  // Enter ends a run of clicked points, Backspace takes one back, Esc gives up.
  useEffect(() => {
    if (!points.length) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPoints([])
      else if (event.key === 'Backspace') setPoints(points.slice(0, -1))
      else if (event.key === 'Enter' && clicks && points.length >= (closed ? 3 : 2)) finish(points)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || event.target !== event.currentTarget) return
    const point = at(event)
    if (clicks) {
      const last = points[points.length - 1]
      // A double click ends it.
      if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < 4) {
        if (points.length >= (closed ? 3 : 2)) finish(points)
        return
      }
      const all = [...points, point]
      if (most && all.length >= most) finish(all)
      else setPoints(all)
      return
    }
    down.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    setPoints([point])
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const point = at(event)
    if (clicks) return setHover(point)
    if (!down.current) return
    const all = latest.current
    setPoints(shape === 'pen' ? [...all, point] : [all[0], point])
  }

  const onPointerUp = (): void => {
    if (!down.current) return
    down.current = false
    if (shape === 'pen' || shape === 'click') return finish(latest.current)
    const [from, to] = latest.current
    // A slip of the hand is not a shape.
    if (!to || Math.hypot(to[0] - from[0], to[1] - from[1]) < 4) return setPoints([])
    finish([from, to])
  }

  const shown = clicks && hover && points.length ? [...points, hover] : points
  const [a, b] = shown
  const box = a && b && {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    width: Math.abs(b[0] - a[0]),
    height: Math.abs(b[1] - a[1])
  }
  const outline =
    shown.length > 1 &&
    (shape === 'drag-box' ? (
      <rect {...box!} />
    ) : shape === 'drag-oval' ? (
      <ellipse cx={box!.x + box!.width / 2} cy={box!.y + box!.height / 2} rx={box!.width / 2} ry={box!.height / 2} />
    ) : closed ? (
      <polygon points={shown.join(' ')} />
    ) : (
      <polyline points={shown.join(' ')} />
    ))

  return (
    <div
      ref={layer}
      className={styles.layer}
      data-drawing
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        down.current = false
        setPoints([])
      }}
    >
      {outline && (
        <svg className={styles.preview} aria-hidden="true">
          <g className={styles.guide}>{outline}</g>
          <g className={styles.line}>{outline}</g>
        </svg>
      )}
    </div>
  )
}
