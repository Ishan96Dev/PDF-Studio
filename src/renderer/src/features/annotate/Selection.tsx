// Picking what is already on a page: move it, size it, delete it.
import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useSessions, type Session } from '../../doc/session'
import type { PageOverlayProps, PdfRect, ViewRect } from '../overlay'
import { change } from './actions'
import styles from './annotate.module.css'
import { commentsOn, useOnPage, type Found } from './list'
import { useAnnot } from './state'

const MARKUP = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly'])
// Resizing these would not change what they show, or would make it untrue.
const FIXED = new Set([...MARKUP, 'Text', 'PolyLine', 'Polygon'])
const resizable = (a: Found): boolean => !FIXED.has(a.subtype) && !(a.subtype === 'Line' && a.contents)

export const NAMES: Record<string, string> = {
  Text: 'Note',
  FreeText: 'Text',
  StrikeOut: 'Strikethrough',
  Ink: 'Drawing',
  Square: 'Rectangle',
  Circle: 'Ellipse',
  PolyLine: 'Perimeter',
  Polygon: 'Area'
}

export const remove = (session: Session, item: { page: number; id: string }): Promise<boolean> => {
  useAnnot.setState({ selected: null })
  return change(session, 'Deleting', { type: 'annotate.delete', targets: [{ page: item.page, id: item.id }] })
}

// A direct object has no number to find it by again.
export const changeable = (id: string): boolean => /^\d+R\d*$/.test(id)

type Drag = { id: string; resize: boolean; x: number; y: number; box: ViewRect; now: ViewRect }

export function Selection(props: PageOverlayProps) {
  const { session, page, toViewRect, toPdfRect } = props
  const items = useOnPage(commentsOn, session.doc, page).filter((a) => !a.replyTo && changeable(a.id))
  const selected = useAnnot((s) => s.selected)
  const [drag, setDrag] = useState<Drag | null>(null)

  const select = (id: string): void => useAnnot.setState({ selected: { sessionId: session.id, page, id } })
  const move = (id: string, rect: PdfRect): Promise<boolean> =>
    change(session, 'Moving', { type: 'annotate.move', page, id, rect })

  const begin = (event: PointerEvent<HTMLElement>, item: Found, resize: boolean): void => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    select(item.id)
    const box = toViewRect(item.rect)
    setDrag({ id: item.id, resize, x: event.clientX, y: event.clientY, box, now: box })
  }

  const follow = (event: PointerEvent): void => {
    if (!drag) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    const { box } = drag
    setDrag({
      ...drag,
      now: drag.resize
        ? { ...box, width: Math.max(8, box.width + dx), height: Math.max(8, box.height + dy) }
        : { ...box, left: box.left + dx, top: box.top + dy }
    })
  }

  const finish = (): void => {
    if (!drag) return
    const { box, now, id } = drag
    const moved = Math.abs(now.left - box.left) + Math.abs(now.top - box.top) + Math.abs(now.width - box.width) + Math.abs(now.height - box.height)
    if (moved < 3) return setDrag(null)
    // The box stays where it was dropped until the page is redrawn.
    void move(id, toPdfRect(now)).finally(() => setDrag(null))
  }

  const onKeys = (event: KeyboardEvent, item: Found): void => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      void remove(session, item)
      return
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (event.key === 'Escape') useAnnot.setState({ selected: null })
    if (!step || MARKUP.has(item.subtype) || event.repeat) return
    // The page must not scroll or turn instead.
    event.preventDefault()
    event.stopPropagation()
    const box = toViewRect(item.rect)
    const far = (event.shiftKey ? 10 : 1) * props.scale
    void move(item.id, toPdfRect({ ...box, left: box.left + step[0] * far, top: box.top + step[1] * far }))
  }

  return items.map((item) => {
    const chosen = selected?.sessionId === session.id && selected.page === page && selected.id === item.id
    const box = drag?.id === item.id ? drag.now : toViewRect(item.rect)
    const name = NAMES[item.subtype] ?? item.subtype
    const fixed = MARKUP.has(item.subtype)
    return (
      <div key={item.id}>
        <button
          type="button"
          className={styles.hit}
          style={box}
          aria-pressed={chosen}
          aria-label={`${name}${item.contents ? `: ${item.contents}` : ''}`}
          onPointerDown={(e) => (fixed ? select(item.id) : begin(e, item, false))}
          onPointerMove={follow}
          onPointerUp={finish}
          onPointerCancel={() => setDrag(null)}
          onClick={() => select(item.id)}
          onDoubleClick={() => useSessions.getState().update(session.id, { page })}
          onKeyDown={(e) => onKeys(e, item)}
        />
        {chosen && resizable(item) && (
          <span
            className={styles.handle}
            data-resize
            style={{ left: box.left + box.width, top: box.top + box.height }}
            onPointerDown={(e) => begin(e, item, true)}
            onPointerMove={follow}
            onPointerUp={finish}
            onPointerCancel={() => setDrag(null)}
          />
        )}
      </div>
    )
  })
}
