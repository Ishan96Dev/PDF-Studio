import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useSessions, type Session } from '../doc/session'
import { clampZoom, currentPage, fitScale, layoutPages, visiblePages, type Size } from './layout'
import { PageCanvas } from './PageCanvas'
import styles from './PageView.module.css'
import { ReaderView } from './ReaderView'
import { Ruler, UnitToggle } from './Rulers'
import { stepPage, useView } from './state'
import { useTools } from './tools'
import { useCopyText, useFocusPages, useScrollKeys, useSelectedPages } from './usePageInput'
import { usePageSizes } from './usePageSizes'

// CSS pixels in a point.
const PER_POINT = 96 / 72

// Where the view is in a document: the page, how far into it (and how tall it
// was then), and how far along the width the middle of the view is. Kept while
// the view is away, on another tab or in reader view, or the document is
// edited, and gone with the tab.
type Anchor = { page: number; into: number; height: number; along: number; jump: number }
const anchors = new WeakMap<object, Anchor>()

// The spacing between and around pages, from the theme's grid.
function spacing(): { gap: number; pad: number } {
  const style = getComputedStyle(document.documentElement)
  const px = (name: string): number => parseInt(style.getPropertyValue(name), 10) || 0
  return { gap: px('--s4'), pad: px('--s6') }
}

export function PageView({ sessionId }: { sessionId: string }) {
  const session = useSessions((s) => s.sessions.find((x) => x.id === sessionId))
  if (!session) return null
  return <Document session={session} />
}

function Document({ session }: { session: Session }) {
  useFocusPages()
  useScrollKeys(session.id)
  useCopyText(session.doc)
  // The reader keeps each page's text, so a changed document starts it again.
  return session.reader ? <ReaderView key={session.revision} session={session} /> : <Pages session={session} />
}

function Pages({ session }: { session: Session }) {
  const { id, doc, layout, rotation, page } = session
  // Stays the same through edits of the document.
  const anchorKey: object = session.history ?? doc
  // Another task's tools are its own.
  const tool = useSessions((s) => (s.task === 'read' ? session.tool : 'select'))
  const held = useSelectedPages()
  const sizes = usePageSizes(doc)
  const rulers = useView((s) => s.rulers)
  const jump = useView((s) => s.jumps[id] ?? 0)
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<Size>({ w: 0, h: 0 })
  const [scroll, setScroll] = useState({ left: 0, top: 0 })
  const [{ gap, pad }] = useState(spacing)

  useLayoutEffect(() => {
    const element = scroller.current!
    // At a display scale such as 150% the room is not a whole number of pixels,
    // and clientWidth may round it up: a sheet that wide would scroll sideways.
    const measure = (entries?: ResizeObserverEntry[]): void => {
      const exact = entries?.[0]?.contentRect
      setView(
        exact
          ? { w: Math.floor(exact.width), h: Math.floor(exact.height) }
          : { w: element.clientWidth, h: element.clientHeight }
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // As shown: turned a quarter, width and height change places.
  const shown = useMemo(
    () => (sizes && rotation % 180 ? sizes.map(({ w, h }) => ({ w: h, h: w })) : sizes),
    [sizes, rotation]
  )
  const largest = useMemo(
    () => shown?.reduce((most, s) => ({ w: Math.max(most.w, s.w), h: Math.max(most.h, s.h) }), { w: 0, h: 0 }),
    [shown]
  )
  const single = layout === 'single'
  const ready = !!shown && view.w > 0 && view.h > 0

  let zoom = 1
  if (typeof session.zoom === 'number') zoom = session.zoom
  else if (ready) {
    // One page at a time fits the page shown. Scrolling fits the largest, so the
    // scale does not change on the way through.
    const target = single ? shown[page - 1] : largest!
    const room = { w: view.w - 2 * pad - (layout === 'two' ? gap : 0), h: view.h - 2 * pad }
    zoom = clampZoom(fitScale(target, room, session.zoom, layout) / PER_POINT)
  }
  const scale = zoom * PER_POINT
  const { selection, handlers } = useTools(tool, scale)

  useEffect(() => {
    if (ready) useView.setState(({ zoom: all }) => ({ zoom: { ...all, [id]: zoom } }))
  }, [ready, id, zoom])

  // Only one page at a time depends on which page that is.
  const only = single ? page : 1
  const boxes = useMemo(
    () => (ready ? layoutPages(shown, layout, scale, gap, only) : []),
    [ready, shown, layout, scale, gap, only]
  )
  const total = useMemo(
    () => boxes.reduce((most, b) => ({ w: Math.max(most.w, b.x + b.w), h: Math.max(most.h, b.y + b.h) }), { w: 0, h: 0 }),
    [boxes]
  )
  const offsetY = single ? Math.max(pad, (view.h - total.h) / 2) : pad
  const width = Math.max(view.w, Math.floor(total.w + 2 * pad))
  const height = Math.floor(total.h + offsetY + (single ? offsetY : pad))
  const offsetX = (width - total.w) / 2

  // Put back after a zoom, a resize, a turn or a return to this document.
  const anchor = useRef(anchors.get(anchorKey) ?? { page, into: -pad, height: 0, along: 0.5, jump })
  const last = useRef({ left: -1, top: -1 })
  const keep = (next: Anchor): void => {
    anchor.current = next
    anchors.set(anchorKey, next)
  }

  useLayoutEffect(() => {
    const element = scroller.current!
    if (!boxes.length) return
    let from = anchor.current
    // A jump, or a page chosen from outside, starts at the top of that page.
    if (from.jump !== jump || from.page !== page) from = { ...from, page, into: -pad, height: 0, jump }
    const box = boxes.find((b) => b.page === from.page) ?? boxes[0]
    const into = from.into < 0 || !from.height ? from.into : (from.into * box.h) / from.height
    element.scrollTop = box.y + offsetY + into
    element.scrollLeft = from.along * width - element.clientWidth / 2
    last.current = { left: element.scrollLeft, top: element.scrollTop }
    keep({ ...from, into, height: box.h })
    setScroll(last.current)
    // `page` is left out: scrolling changes it, and must not scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxes, offsetY, width, jump, pad])

  const onScroll = (): void => {
    const element = scroller.current!
    const now = { left: element.scrollLeft, top: element.scrollTop }
    setScroll(now)
    // Our own scrolling lands where `last` says, and changes nothing.
    const sideways = Math.abs(now.left - last.current.left) >= 1
    const down = Math.abs(now.top - last.current.top) >= 1
    last.current = now
    if (!boxes.length) return
    if (sideways) keep({ ...anchor.current, along: (now.left + element.clientWidth / 2) / width })
    if (!down) return
    const top = now.top - offsetY
    const shownPage = currentPage(boxes, top, view.h)
    const box = boxes.find((b) => b.page === shownPage)!
    keep({ ...anchor.current, page: shownPage, into: top - box.y, height: box.h, jump })
    if (shownPage !== page) useSessions.getState().update(id, { page: shownPage })
  }

  // With one page at a time, the keys that scroll also turn the page at an end.
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!single || event.target !== scroller.current || event.ctrlKey || event.altKey) return
    const element = scroller.current
    const forward = ['PageDown', 'ArrowRight'].includes(event.key)
    const back = ['PageUp', 'ArrowLeft'].includes(event.key)
    const sideways = element.scrollWidth > element.clientWidth && event.key.startsWith('Arrow')
    const atEnd = forward
      ? element.scrollTop + element.clientHeight >= element.scrollHeight - 1
      : element.scrollTop <= 0
    if ((!forward && !back) || sideways || !atEnd) return
    event.preventDefault()
    stepPage(id, forward ? 1 : -1)
  }

  // Ctrl and the wheel, or a pinch on a touchpad, zooms.
  useEffect(() => {
    const element = scroller.current!
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) return
      event.preventDefault()
      const from = useView.getState().zoom[id] ?? 1
      useSessions.getState().update(id, { zoom: clampZoom(from * Math.exp(-event.deltaY / 500)) })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [id])

  const near = new Set(visiblePages(boxes, scroll.top - offsetY, view.h, 1))
  const current = boxes.find((b) => b.page === page) ?? boxes[0]

  return (
    <div className={`${styles.frame} ${rulers ? styles.ruled : ''}`}>
      {rulers && (
        <>
          <UnitToggle />
          <Ruler side="top" origin={offsetX + (current?.x ?? 0) - scroll.left} length={view.w} zoom={zoom} />
          <Ruler side="left" origin={offsetY + (current?.y ?? 0) - scroll.top} length={view.h} zoom={zoom} />
        </>
      )}
      <div
        ref={scroller}
        className={styles.scroller}
        role="region"
        aria-label="Pages"
        tabIndex={0}
        data-night={session.night || undefined}
        data-tool={tool}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        {...handlers}
      >
        <div className={styles.sheet} style={{ width, height }}>
          {boxes
            .filter((box) => near.has(box.page) || held.includes(box.page))
            .map((box) => (
              <PageCanvas
                key={box.page}
                sessionId={id}
                doc={doc}
                number={box.page}
                scale={scale}
                rotation={rotation}
                left={offsetX + box.x}
                top={offsetY + box.y}
                width={box.w}
                height={box.h}
              />
            ))}
          {selection && <div className={styles.selection} data-selection style={selection} />}
        </div>
      </div>
    </div>
  )
}
